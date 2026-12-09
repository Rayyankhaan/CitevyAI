import type { SupabaseClient } from '@supabase/supabase-js';
import type { OrgRole } from '@/src/server/authContext';
import { detectOverlappingCheckpoint } from '@/src/server/checkpoints/checkpointService';
import { buildDeterministicContentBrief } from '@/src/server/content/contentBriefService';
import { publishDraftToCms } from '@/src/server/content/contentPublishingService';
import { generateAndSaveContentDraft } from '@/src/server/content/contentService';
import type { LookupFn } from '@/src/server/crawler/ssrfGuard';
import { serverLog } from '@/src/server/logger';
import type {
  AutoPilotActionType,
  AutoPilotLifecycleState,
  ContentFormatType,
  IntegrationProviderId,
  LiveAutoPilotActionRecord,
} from '@/src/types/rankpilot';
import {
  executeAdapterWrite,
  INTEGRATION_CATALOG,
  resolveAdapterReadiness,
  type AdapterTransportFn,
  type CmsPublishProvider,
} from './adapters';
import { buildStructuredDiff, computeChangeHash } from './cryptoAndHash';
import { getKillSwitchState, getOrInitSafetyPolicy } from './safetyService';
import {
  assertValidTransition,
  evaluateExecutionSafetyGate,
  hasRequiredRole,
  lifecycleToLegacyStatus,
} from './stateMachine';

const INTERNAL_WORKFLOW_ACTION_TYPES = new Set<AutoPilotActionType>([
  'create_recommendation',
  'create_content_brief',
  'generate_content_draft',
  'create_citation_opportunity',
  'create_notification',
  'schedule_content',
  'publish_cms_content',
  'trigger_recrawl',
  'generate_report',
]);

export function isInternalWorkflowActionType(actionType: AutoPilotActionType): boolean {
  return INTERNAL_WORKFLOW_ACTION_TYPES.has(actionType);
}

export function resolveFullTargetUrl(rawTarget: string, domain: string): string {
  const trimmed = rawTarget.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  const path = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return domain ? `https://${domain}${path}` : path;
}

export function normalizeUrlForOverlap(rawUrl: string, domain: string): string {
  const full = resolveFullTargetUrl(rawUrl, domain);
  try {
    const parsed = new URL(full);
    const cleanPath = parsed.pathname.replace(/\/+$/, '') || '/';
    return `${parsed.hostname.toLowerCase()}${cleanPath}`;
  } catch {
    return full.toLowerCase().replace(/\/+$/, '');
  }
}

export async function listAutoPilotWorkspace(
  supabase: SupabaseClient,
  organizationId: string,
  websiteId: string
) {
  const [
    actionsRes,
    executionsRes,
    verificationsRes,
    rollbacksRes,
    auditEventsRes,
    integrationsRes,
    safetyPolicy,
    killSwitchState,
  ] = await Promise.all([
    supabase
      .from('autopilot_actions')
      .select('*')
      .eq('website_id', websiteId)
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('autopilot_executions')
      .select(
        'id, autopilot_action_id, rule_id, actor_user_id, worker_id, execution_type, idempotency_key, adapter_provider, adapter_capability, http_status, response_summary, error_details, retry_count, succeeded, attempt_number, started_at, completed_at, created_at'
      )
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('autopilot_verifications')
      .select('*')
      .eq('website_id', websiteId)
      .order('verified_at', { ascending: false })
      .limit(60),
    supabase
      .from('autopilot_rollbacks')
      .select('*')
      .eq('website_id', websiteId)
      .order('rolled_back_at', { ascending: false })
      .limit(60),
    supabase
      .from('autopilot_audit_events')
      .select('*')
      .eq('website_id', websiteId)
      .order('created_at', { ascending: false })
      .limit(120),
    supabase
      .from('integrations')
      .select(
        'id, provider, status, account_detail, endpoint_url, capabilities, adapter_metadata, last_synced_at, last_error'
      )
      .eq('website_id', websiteId),
    getOrInitSafetyPolicy(supabase, organizationId, websiteId),
    getKillSwitchState(supabase, organizationId, websiteId),
  ]);

  const rowsByProvider = new Map<string, Record<string, unknown>>();
  for (const row of integrationsRes.data ?? []) {
    rowsByProvider.set(String(row.provider), row as Record<string, unknown>);
  }

  const integrations = INTEGRATION_CATALOG.map((desc) => {
    const row = rowsByProvider.get(desc.provider);
    const metadata = ((row?.adapter_metadata ?? {}) as Record<string, unknown>) || {};
    return {
      id: row?.id ? String(row.id) : undefined,
      provider: desc.provider,
      name: desc.name,
      category: desc.category,
      status: ((row?.status as string) ?? 'not_connected') as 'connected' | 'token_expired' | 'not_connected',
      account_detail: row?.account_detail ? String(row.account_detail) : null,
      endpoint_url: row?.endpoint_url ? String(row.endpoint_url) : null,
      capabilities: desc.supportedActionTypes,
      adapter_metadata: metadata,
      last_synced_at: row?.last_synced_at ? String(row.last_synced_at) : null,
      last_error: row?.last_error ? String(row.last_error) : null,
      has_credentials: Boolean(metadata.has_credentials),
    };
  });

  return {
    actions: (actionsRes.data ?? []) as LiveAutoPilotActionRecord[],
    executions: executionsRes.data ?? [],
    verifications: verificationsRes.data ?? [],
    rollbacks: rollbacksRes.data ?? [],
    auditEvents: auditEventsRes.data ?? [],
    integrations,
    safetyPolicy,
    killSwitchState,
  };
}

export async function stageAutoPilotAction(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  domain: string;
  actorUserId: string;
  actionType: AutoPilotActionType;
  title: string;
  inspectorTitle?: string;
  description: string;
  category: string;
  impact: 'High Impact' | 'Medium Impact' | 'Low Impact';
  confidence: number;
  targetUrl: string;
  adapterProvider: IntegrationProviderId;
  evidence: string[];
  triggerEvidence?: Record<string, unknown>;
  previousSnapshot?: Record<string, unknown> | null;
  proposedPayload: Record<string, unknown>;
  diffLines?: string[];
  initialState: 'DISCOVERED' | 'PLANNED' | 'AWAITING_APPROVAL';
  idempotencyKey?: string;
  expiresInDays: number;
  ruleId?: string | null;
  approvalStatus?: 'not_required' | 'pending' | 'approved' | 'rejected' | 'changes_requested';
  initiatingIdentity?: 'user' | 'automation_rule' | 'worker' | 'system';
  initiatedByUserId?: string | null;
}) {
  const fullTargetUrl = resolveFullTargetUrl(params.targetUrl, params.domain);
  const { data: integrationRow } =
    params.adapterProvider !== 'manual_preview'
      ? await params.supabase
          .from('integrations')
          .select('status, endpoint_url, encrypted_credentials')
          .eq('website_id', params.websiteId)
          .eq('provider', params.adapterProvider)
          .maybeSingle()
      : { data: null };

  const readinessCheck = isInternalWorkflowActionType(params.actionType)
    ? { readiness: 'ready_for_approval' as const }
    : resolveAdapterReadiness({
        actionType: params.actionType,
        provider: params.adapterProvider,
        integrationRow,
      });

  const changeHash = computeChangeHash({
    websiteId: params.websiteId,
    targetUrl: fullTargetUrl,
    actionType: params.actionType,
    adapterProvider: params.adapterProvider,
    proposedPayload: params.proposedPayload,
  });

  const diffLines =
    params.diffLines && params.diffLines.length > 0
      ? params.diffLines
      : buildStructuredDiff(params.previousSnapshot, params.proposedPayload);

  const actionCode = `RP-${Math.random().toString(36).slice(2, 6).toUpperCase()}-${Date.now().toString(36).slice(-3).toUpperCase()}`;
  const expiresAt = new Date(Date.now() + params.expiresInDays * 24 * 60 * 60 * 1000).toISOString();

  const { data: created, error } = await params.supabase
    .from('autopilot_actions')
    .insert({
      action_code: actionCode,
      organization_id: params.organizationId,
      website_id: params.websiteId,
      rule_id: params.ruleId ?? null,
      status: lifecycleToLegacyStatus(params.initialState),
      lifecycle_state: params.initialState,
      action_type: params.actionType,
      readiness: readinessCheck.readiness,
      category: params.category,
      impact: params.impact,
      confidence: params.confidence,
      title: params.title,
      inspector_title: params.inspectorTitle ?? `${params.actionType} • ${fullTargetUrl}`,
      description: params.description,
      target_url: fullTargetUrl,
      target_connector: isInternalWorkflowActionType(params.actionType)
        ? 'Citevy Internal Workflow Engine'
        : params.adapterProvider === 'manual_preview'
        ? 'Preview Only (Connect CMS/Webhook Adapter)'
        : `${params.adapterProvider.toUpperCase()} Adapter`,
      adapter_provider: params.adapterProvider,
      evidence: params.evidence,
      trigger_evidence: params.triggerEvidence ?? {},
      diff_lines: diffLines,
      previous_snapshot: params.previousSnapshot ?? null,
      proposed_payload: params.proposedPayload,
      change_hash: changeHash,
      approval_status: params.approvalStatus ?? 'pending',
      initiating_identity: params.initiatingIdentity ?? 'user',
      initiated_by_user_id: params.initiatedByUserId ?? params.actorUserId,
      idempotency_key: params.idempotencyKey ?? null,
      expires_at: expiresAt,
    })
    .select('*')
    .single();

  if (error || !created) {
    throw new Error(error?.message ?? 'Failed creating AutoPilot action.');
  }

  await Promise.all([
    params.supabase.from('autopilot_audit_events').insert({
      organization_id: params.organizationId,
      website_id: params.websiteId,
      autopilot_action_id: created.id,
      actor_user_id: params.actorUserId,
      event_type: 'autopilot.staged',
      from_state: null,
      to_state: params.initialState,
      change_hash: changeHash,
      details: {
        action_type: params.actionType,
        readiness: readinessCheck.readiness,
        adapter_provider: params.adapterProvider,
        rule_id: params.ruleId ?? null,
        initiating_identity: params.initiatingIdentity ?? 'user',
      },
    }),
    params.initialState === 'AWAITING_APPROVAL'
      ? params.supabase.from('automation_approvals').insert({
          organization_id: params.organizationId,
          website_id: params.websiteId,
          autopilot_action_id: created.id,
          decision: 'submitted',
          reason: params.ruleId
            ? 'Staged by automation rule for human review.'
            : 'Staged for human approval.',
          proposed_diff_snapshot: diffLines,
          evidence_snapshot: params.evidence,
          actor_user_id: params.actorUserId,
        })
      : Promise.resolve(),
  ]);

  return created as LiveAutoPilotActionRecord;
}

export async function transitionAutoPilotApproval(params: {
  supabase: SupabaseClient;
  actionId: string;
  actorUserId: string;
  actorRole: OrgRole;
  decision: 'approve' | 'reject' | 'cancel' | 'request_approval' | 'request_changes';
  reason?: string;
  expectedChangeHash?: string;
}) {
  const { data: action, error } = await params.supabase
    .from('autopilot_actions')
    .select('*')
    .eq('id', params.actionId)
    .maybeSingle();

  if (error || !action) {
    return { ok: false as const, statusCode: 404, error: 'AutoPilot action not found.' };
  }

  const typed = action as LiveAutoPilotActionRecord;
  const safetyPolicy = await getOrInitSafetyPolicy(
    params.supabase,
    typed.organization_id,
    typed.website_id
  );

  const requiredRole: OrgRole =
    params.decision === 'approve' ? safetyPolicy.min_approver_role : 'editor';

  if (!hasRequiredRole(params.actorRole, requiredRole)) {
    return {
      ok: false as const,
      statusCode: 403,
      error: `Role "${params.actorRole}" is not permitted to ${params.decision}. Requires "${requiredRole}" or higher.`,
    };
  }

  const targetState: AutoPilotLifecycleState =
    params.decision === 'approve'
      ? 'APPROVED'
      : params.decision === 'reject'
      ? 'REJECTED'
      : params.decision === 'cancel'
      ? 'CANCELLED'
      : 'AWAITING_APPROVAL';

  const isSameStateRequestChanges =
    params.decision === 'request_changes' && typed.lifecycle_state === 'AWAITING_APPROVAL';

  if (!isSameStateRequestChanges) {
    const valid = assertValidTransition(typed.lifecycle_state, targetState);
    if (!valid.ok) {
      return { ok: false as const, statusCode: 409, error: valid.error };
    }
  }

  const currentChangeHash =
    typed.change_hash ||
    computeChangeHash({
      websiteId: typed.website_id,
      targetUrl: typed.target_url ?? '',
      actionType: typed.action_type,
      adapterProvider: typed.adapter_provider,
      proposedPayload: typed.proposed_payload,
    });

  if (params.expectedChangeHash && params.expectedChangeHash !== currentChangeHash) {
    return {
      ok: false as const,
      statusCode: 409,
      error: 'Action payload hash changed since you opened it. Refresh and review the diff before approving.',
    };
  }

  const nowIso = new Date().toISOString();
  const updates: Record<string, unknown> = {
    lifecycle_state: targetState,
    status: lifecycleToLegacyStatus(targetState),
    change_hash: currentChangeHash,
  };

  if (params.decision === 'approve') {
    updates.approved_by = params.actorUserId;
    updates.approved_at = nowIso;
    updates.approved_change_hash = currentChangeHash;
    updates.approval_status = 'approved';
    updates.changes_requested_reason = null;
    updates.last_error = null;
  } else if (params.decision === 'reject') {
    updates.rejected_by = params.actorUserId;
    updates.rejected_at = nowIso;
    updates.rejected_reason = params.reason ?? 'Rejected during human approval review.';
    updates.approval_status = 'rejected';
    updates.approved_by = null;
    updates.approved_at = null;
    updates.approved_change_hash = null;
  } else if (params.decision === 'request_changes') {
    updates.approval_status = 'changes_requested';
    updates.changes_requested_reason =
      params.reason?.trim() || 'Changes requested during review before execution.';
    updates.approved_by = null;
    updates.approved_at = null;
    updates.approved_change_hash = null;
    updates.last_error = null;
  } else if (params.decision === 'cancel') {
    updates.cancelled_by = params.actorUserId;
    updates.cancelled_at = nowIso;
    updates.error_note = params.reason ?? 'Cancelled prior to execution.';
  } else {
    updates.approval_status = 'pending';
    updates.changes_requested_reason = null;
    updates.approved_by = null;
    updates.approved_at = null;
    updates.approved_change_hash = null;
    updates.last_error = null;
  }

  const { data: updated, error: updateErr } = await params.supabase
    .from('autopilot_actions')
    .update(updates)
    .eq('id', typed.id)
    .eq('lifecycle_state', typed.lifecycle_state)
    .select('*')
    .maybeSingle();

  if (updateErr || !updated) {
    return {
      ok: false as const,
      statusCode: 409,
      error: 'Concurrent modification detected while updating approval state.',
    };
  }

  // Keep linked SEO checkpoint in sync if present
  if (typed.checkpoint_id && (params.decision === 'approve' || params.decision === 'reject')) {
    await params.supabase
      .from('seo_change_checkpoints')
      .update(
        params.decision === 'approve'
          ? { approval_status: 'approved', approved_by: params.actorUserId, approved_at: nowIso }
          : { approval_status: 'rejected' }
      )
      .eq('id', typed.checkpoint_id);
  }

  const execType =
    params.decision === 'approve'
      ? 'approve'
      : params.decision === 'reject'
      ? 'reject'
      : params.decision === 'request_changes'
      ? 'request_changes'
      : params.decision === 'cancel'
      ? 'cancel'
      : 'plan';

  const approvalLogDecision =
    params.decision === 'approve'
      ? 'approved'
      : params.decision === 'reject'
      ? 'rejected'
      : params.decision === 'request_changes'
      ? 'changes_requested'
      : params.decision === 'cancel'
      ? 'cancelled'
      : 'submitted';

  await Promise.all([
    params.supabase.from('automation_approvals').insert({
      organization_id: typed.organization_id,
      website_id: typed.website_id,
      autopilot_action_id: typed.id,
      decision: approvalLogDecision,
      reason: params.reason ?? null,
      proposed_diff_snapshot: typed.diff_lines ?? [],
      evidence_snapshot: typed.evidence ?? [],
      actor_user_id: params.actorUserId,
      actor_role: params.actorRole,
    }),
    params.supabase.from('autopilot_executions').insert({
      organization_id: typed.organization_id,
      website_id: typed.website_id,
      autopilot_action_id: typed.id,
      rule_id: typed.rule_id ?? null,
      actor_user_id: params.actorUserId,
      execution_type: execType,
      response_summary: params.reason ?? `Transitioned ${typed.lifecycle_state} -> ${targetState}`,
      succeeded: true,
      completed_at: nowIso,
    }),
    params.supabase.from('autopilot_audit_events').insert({
      organization_id: typed.organization_id,
      website_id: typed.website_id,
      autopilot_action_id: typed.id,
      actor_user_id: params.actorUserId,
      event_type: `autopilot.${params.decision}`,
      from_state: typed.lifecycle_state,
      to_state: targetState,
      change_hash: currentChangeHash,
      details: { reason: params.reason ?? null },
    }),
    params.supabase.from('audit_logs').insert({
      organization_id: typed.organization_id,
      actor_user_id: params.actorUserId,
      event_type: `autopilot.${params.decision}`,
      resource_type: 'autopilot_action',
      resource_id: typed.id,
      metadata: {
        action_code: typed.action_code,
        from_state: typed.lifecycle_state,
        to_state: targetState,
        change_hash: currentChangeHash,
      },
    }),
  ]);

  return { ok: true as const, action: updated as LiveAutoPilotActionRecord };
}

async function executeInternalWorkflowAction(params: {
  supabase: SupabaseClient;
  action: LiveAutoPilotActionRecord;
  website: { id: string; domain: string; business_name?: string; industry?: string } | null;
  actorUserId: string;
  lookupFn?: LookupFn;
  transportFn?: AdapterTransportFn;
  encryptionKeyOverride?: string;
}): Promise<{
  ok: boolean;
  httpStatus: number;
  capability: string;
  summary: string;
  responsePayload: Record<string, unknown>;
  errorCode?: string;
}> {
  const payload = (params.action.proposed_payload ?? {}) as Record<string, unknown>;
  const domain = params.website?.domain ?? 'example.com';
  const businessName = params.website?.business_name ?? domain;
  const industry = params.website?.industry ?? 'SaaS';

  switch (params.action.action_type) {
    case 'create_recommendation': {
      const engineRaw = String(payload.engine ?? 'SEO').toUpperCase();
      const engine = ['SEO', 'AEO', 'GEO', 'Local'].includes(engineRaw) ? engineRaw : 'SEO';
      const title = String(payload.title ?? params.action.title).slice(0, 180);
      const summary = String(payload.summary ?? params.action.description).slice(0, 800);
      const effortRaw = String(payload.effort ?? 'Medium');
      const effort = ['Low', 'Medium', 'High'].includes(effortRaw) ? effortRaw : 'Medium';

      const { data: rec, error } = await params.supabase
        .from('recommendations')
        .insert({
          organization_id: params.action.organization_id,
          website_id: params.action.website_id,
          engine,
          title,
          summary,
          evidence: params.action.evidence ?? [],
          estimated_uplift:
            typeof payload.estimatedUplift === 'string'
              ? payload.estimatedUplift
              : 'Measured after implementation',
          confidence: params.action.confidence,
          effort,
          status: 'new',
        })
        .select('id, title, engine')
        .single();

      if (error || !rec) {
        return {
          ok: false,
          httpStatus: 500,
          capability: 'internal:create_recommendation',
          summary: error?.message ?? 'Failed inserting recommendation.',
          responsePayload: {},
          errorCode: 'INTERNAL_RECOMMENDATION_FAILED',
        };
      }
      return {
        ok: true,
        httpStatus: 201,
        capability: 'internal:create_recommendation',
        summary: `Created ${rec.engine} recommendation "${rec.title}".`,
        responsePayload: { recommendationId: rec.id },
      };
    }

    case 'create_content_brief': {
      const primaryKeyword = String(payload.primaryKeyword ?? payload.keyword ?? params.action.title).slice(0, 160);
      const intentRaw = String(payload.searchIntent ?? 'Commercial');
      const searchIntent = (
        ['Transactional', 'Commercial', 'Local', 'Informational', 'Navigational'].includes(intentRaw)
          ? intentRaw
          : 'Commercial'
      ) as 'Transactional' | 'Commercial' | 'Local' | 'Informational' | 'Navigational';

      const briefData = buildDeterministicContentBrief({
        domain,
        businessName,
        industry,
        primaryKeyword,
        secondaryKeywords: Array.isArray(payload.secondaryKeywords)
          ? payload.secondaryKeywords.map(String)
          : [],
        searchIntent,
        topicTitle: typeof payload.topicTitle === 'string' ? payload.topicTitle : params.action.title,
        targetUrl: params.action.target_url ?? '/',
        crawledPages: [],
        competitorPages: [],
        citationOpportunities: [],
        aeoQuestions: [],
      });

      const { data: brief, error } = await params.supabase
        .from('content_briefs')
        .insert({
          organization_id: params.action.organization_id,
          website_id: params.action.website_id,
          seo_title: briefData.seoTitle,
          slug: briefData.slug,
          target_url: briefData.targetUrl,
          meta_description: briefData.metaDescription,
          search_intent: briefData.searchIntent,
          primary_keyword: briefData.primaryKeyword,
          secondary_keywords: briefData.secondaryKeywords,
          h1: briefData.h1,
          outline_json: briefData.outlineJson,
          questions_to_answer: briefData.questionsToAnswer,
          recommended_sections: briefData.recommendedSections,
          internal_linking_suggestions: briefData.internalLinkingSuggestions,
          external_references_json: briefData.externalReferencesJson,
          schema_recommendations: briefData.schemaRecommendations,
          competitor_observations: briefData.competitorObservations,
          ai_citation_opportunities: briefData.aiCitationOpportunities,
          quality_requirements: briefData.qualityRequirements,
          target_word_count: briefData.targetWordCount,
          ai_provider: 'deterministic_brief_engine',
          model_id: 'deterministic-v1',
          status: 'draft',
          created_by: params.actorUserId,
        })
        .select('id, seo_title, slug')
        .single();

      if (error || !brief) {
        return {
          ok: false,
          httpStatus: 500,
          capability: 'internal:create_content_brief',
          summary: error?.message ?? 'Failed creating content brief.',
          responsePayload: {},
          errorCode: 'INTERNAL_BRIEF_FAILED',
        };
      }
      return {
        ok: true,
        httpStatus: 201,
        capability: 'internal:create_content_brief',
        summary: `Created structured content brief "${brief.seo_title}".`,
        responsePayload: { briefId: brief.id, slug: brief.slug },
      };
    }

    case 'generate_content_draft': {
      try {
        const rawFormat = typeof payload.format === 'string' ? payload.format : 'SEO Article';
        const resolvedFormat: ContentFormatType =
          rawFormat === 'Article'
            ? 'SEO Article'
            : rawFormat === 'Landing Page'
            ? 'Landing Page Copy'
            : rawFormat === 'Schema JSON-LD'
            ? 'FAQPage Schema'
            : (rawFormat as ContentFormatType);
        const res = await generateAndSaveContentDraft({
          supabase: params.supabase,
          organizationId: params.action.organization_id,
          websiteId: params.action.website_id,
          userId: params.actorUserId,
          planId: 'growth',
          promptsLimit: 500,
          domain,
          businessName,
          industry,
          topic: String(payload.topic ?? params.action.title),
          format: resolvedFormat,
          targetUrl: params.action.target_url ?? '/',
          targetKeyword: typeof payload.primaryKeyword === 'string' ? payload.primaryKeyword : undefined,
          searchIntent: typeof payload.searchIntent === 'string' ? payload.searchIntent : 'Commercial',
          instructions: typeof payload.instructions === 'string' ? payload.instructions : params.action.description,
        });
        return {
          ok: true,
          httpStatus: 201,
          capability: 'internal:generate_content_draft',
          summary: `Generated Content Studio draft for "${params.action.title}".`,
          responsePayload: { draftId: res.draft?.id ?? null },
        };
      } catch (err) {
        return {
          ok: false,
          httpStatus: 503,
          capability: 'internal:generate_content_draft',
          summary: err instanceof Error ? err.message : 'AI content generation failed.',
          responsePayload: {},
          errorCode: 'CONTENT_GENERATION_UNAVAILABLE',
        };
      }
    }

    case 'create_citation_opportunity': {
      const opTypeRaw = String(payload.opportunityType ?? 'competitor_only_citation');
      const allowedTypes = [
        'missing_brand_mention',
        'competitor_only_citation',
        'missing_answer_page',
        'missing_comparison_page',
        'outdated_cited_page',
        'weak_schema_citation',
      ];
      const opportunityType = allowedTypes.includes(opTypeRaw) ? opTypeRaw : 'competitor_only_citation';
      const priorityRaw = String(payload.priority ?? 'High');
      const priority = ['Critical', 'High', 'Medium', 'Low'].includes(priorityRaw) ? priorityRaw : 'High';

      const { data: opp, error } = await params.supabase
        .from('ai_citation_opportunities')
        .insert({
          organization_id: params.action.organization_id,
          website_id: params.action.website_id,
          opportunity_type: opportunityType,
          title: String(payload.title ?? params.action.title).slice(0, 200),
          description: String(payload.description ?? params.action.description).slice(0, 1000),
          priority,
          confidence_level: 'high',
          suggested_improvement: String(
            payload.recommendedAction ?? 'Create authoritative answer section with structured schema.'
          ),
          target_url: params.action.target_url ?? '/',
          status: 'open',
        })
        .select('id, title')
        .single();

      if (error || !opp) {
        return {
          ok: false,
          httpStatus: 500,
          capability: 'internal:create_citation_opportunity',
          summary: error?.message ?? 'Failed creating AI citation opportunity.',
          responsePayload: {},
          errorCode: 'INTERNAL_CITATION_OPP_FAILED',
        };
      }
      return {
        ok: true,
        httpStatus: 201,
        capability: 'internal:create_citation_opportunity',
        summary: `Logged AI citation opportunity "${opp.title}".`,
        responsePayload: { opportunityId: opp.id },
      };
    }

    case 'create_notification': {
      const severityRaw = String(payload.severity ?? 'warning');
      const severity =
        severityRaw === 'critical'
          ? 'error'
          : ['info', 'warning', 'error', 'success'].includes(severityRaw)
          ? severityRaw
          : 'warning';
      const { data: notif, error } = await params.supabase
        .from('notifications')
        .insert({
          organization_id: params.action.organization_id,
          category: 'autopilot_execution',
          severity,
          title: String(payload.title ?? params.action.title).slice(0, 160),
          subtitle: String(payload.body ?? params.action.description).slice(0, 1000),
          target_section:
            typeof payload.actionUrl === 'string'
              ? payload.actionUrl
              : '/dashboard?section=autopilot',
        })
        .select('id, title')
        .single();

      if (error || !notif) {
        return {
          ok: false,
          httpStatus: 500,
          capability: 'internal:create_notification',
          summary: error?.message ?? 'Failed creating workspace notification.',
          responsePayload: {},
          errorCode: 'INTERNAL_NOTIFICATION_FAILED',
        };
      }
      return {
        ok: true,
        httpStatus: 201,
        capability: 'internal:create_notification',
        summary: `Dispatched workspace notification "${notif.title}".`,
        responsePayload: { notificationId: notif.id },
      };
    }

    case 'schedule_content': {
      const publishAt =
        typeof payload.scheduledPublishAt === 'string'
          ? payload.scheduledPublishAt
          : new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      const { data: item, error } = await params.supabase
        .from('content_calendar_items')
        .insert({
          organization_id: params.action.organization_id,
          website_id: params.action.website_id,
          draft_id: typeof payload.draftId === 'string' ? payload.draftId : null,
          brief_id: typeof payload.briefId === 'string' ? payload.briefId : null,
          title: String(payload.title ?? params.action.title).slice(0, 200),
          topic: String(payload.topic ?? params.action.title).slice(0, 200),
          target_keyword: typeof payload.primaryKeyword === 'string' ? payload.primaryKeyword : null,
          target_url: params.action.target_url ?? '/',
          workflow_state: 'approved',
          scheduled_publish_at: publishAt,
          notes: `Scheduled by AutoPilot action ${params.action.action_code}.`,
          created_by: params.actorUserId,
        })
        .select('id, title, scheduled_publish_at')
        .single();

      if (error || !item) {
        return {
          ok: false,
          httpStatus: 500,
          capability: 'internal:schedule_content',
          summary: error?.message ?? 'Failed scheduling content item.',
          responsePayload: {},
          errorCode: 'INTERNAL_SCHEDULE_CONTENT_FAILED',
        };
      }
      return {
        ok: true,
        httpStatus: 201,
        capability: 'internal:schedule_content',
        summary: `Scheduled "${item.title}" for ${item.scheduled_publish_at}.`,
        responsePayload: { calendarItemId: item.id, scheduledPublishAt: item.scheduled_publish_at },
      };
    }

    case 'publish_cms_content': {
      const draftId = typeof payload.draftId === 'string' ? payload.draftId : '';
      const providerRaw = String(
        payload.provider ??
          (params.action.adapter_provider !== 'manual_preview' ? params.action.adapter_provider : 'webhook')
      );
      const allowedProviders = ['wordpress', 'webflow', 'shopify', 'custom_cms', 'webhook'];
      const provider = (
        allowedProviders.includes(providerRaw) ? providerRaw : 'webhook'
      ) as CmsPublishProvider;

      if (!draftId) {
        return {
          ok: false,
          httpStatus: 422,
          capability: `cms_publish:${provider}`,
          summary: 'Cannot publish CMS content without payload.draftId referencing an approved draft.',
          responsePayload: {},
          errorCode: 'MISSING_DRAFT_ID',
        };
      }

      const targetStatus =
        payload.targetStatus === 'publish' || payload.targetStatus === 'scheduled'
          ? payload.targetStatus
          : 'draft';

      const pub = await publishDraftToCms({
        supabase: params.supabase,
        organizationId: params.action.organization_id,
        websiteId: params.action.website_id,
        userId: params.actorUserId,
        draftId,
        provider,
        targetStatus,
        scheduledFor: typeof payload.scheduledFor === 'string' ? payload.scheduledFor : undefined,
        userConfirmedPublish: true,
        lookupFn: params.lookupFn,
        transportFn: params.transportFn,
        encryptionKeyOverride: params.encryptionKeyOverride,
      });

      return {
        ok: pub.ok,
        httpStatus: pub.statusCode,
        capability: `cms_publish:${provider}`,
        summary: pub.ok
          ? `Published draft ${draftId} via ${provider} adapter.`
          : pub.error ?? 'CMS publish failed.',
        responsePayload: { job: pub.job },
        ...(pub.ok ? {} : { errorCode: 'CMS_PUBLISH_FAILED' }),
      };
    }

    case 'trigger_recrawl': {
      const { data: job, error } = await params.supabase
        .from('background_jobs')
        .insert({
          organization_id: params.action.organization_id,
          website_id: params.action.website_id,
          rule_id: params.action.rule_id ?? null,
          job_type: 'scheduled_crawl',
          priority: 75,
          payload: {
            website_id: params.action.website_id,
            target_url: params.action.target_url,
            triggered_by_action_id: params.action.id,
          },
          status: 'queued',
          idempotency_key: `recrawl-${params.action.id}`,
        })
        .select('id')
        .single();

      if (error || !job) {
        return {
          ok: false,
          httpStatus: 500,
          capability: 'internal:trigger_recrawl',
          summary: error?.message ?? 'Failed enqueuing website recrawl job.',
          responsePayload: {},
          errorCode: 'INTERNAL_RECRAWL_QUEUE_FAILED',
        };
      }
      return {
        ok: true,
        httpStatus: 202,
        capability: 'internal:trigger_recrawl',
        summary: `Queued website recrawl job (${job.id}).`,
        responsePayload: { jobId: job.id },
      };
    }

    case 'generate_report': {
      const { data: job, error } = await params.supabase
        .from('background_jobs')
        .insert({
          organization_id: params.action.organization_id,
          website_id: params.action.website_id,
          rule_id: params.action.rule_id ?? null,
          job_type: 'report_generate',
          priority: 55,
          payload: {
            website_id: params.action.website_id,
            title: String(payload.title ?? `Automated SEO & AI Visibility Report (${domain})`),
            triggered_by_action_id: params.action.id,
          },
          status: 'queued',
          idempotency_key: `report-${params.action.id}`,
        })
        .select('id')
        .single();

      if (error || !job) {
        return {
          ok: false,
          httpStatus: 500,
          capability: 'internal:generate_report',
          summary: error?.message ?? 'Failed enqueuing report generation job.',
          responsePayload: {},
          errorCode: 'INTERNAL_REPORT_QUEUE_FAILED',
        };
      }
      return {
        ok: true,
        httpStatus: 202,
        capability: 'internal:generate_report',
        summary: `Queued executive visibility report job (${job.id}).`,
        responsePayload: { jobId: job.id },
      };
    }

    default:
      return {
        ok: false,
        httpStatus: 422,
        capability: 'internal:unsupported',
        summary: `Unsupported internal action type: ${params.action.action_type}`,
        responsePayload: {},
        errorCode: 'UNSUPPORTED_ACTION_TYPE',
      };
  }
}

export async function executeAutoPilotAction(params: {
  supabase: SupabaseClient;
  actionId: string;
  actorUserId: string;
  actorRole: OrgRole;
  idempotencyKey: string;
  expectedChangeHash?: string;
  queueOnly?: boolean;
  allowOverlap?: boolean;
  workerId?: string;
  lookupFn?: LookupFn;
  transportFn?: AdapterTransportFn;
  encryptionKeyOverride?: string;
  nowMs?: number;
}) {
  const { data: actionRaw, error: fetchErr } = await params.supabase
    .from('autopilot_actions')
    .select('*')
    .eq('id', params.actionId)
    .maybeSingle();

  if (fetchErr || !actionRaw) {
    return { ok: false as const, statusCode: 404, code: 'NOT_FOUND', error: 'AutoPilot action not found.' };
  }

  const action = actionRaw as LiveAutoPilotActionRecord;

  // 1. Idempotency replay check: never double-execute same idempotency_key
  const { data: priorExec } = await params.supabase
    .from('autopilot_executions')
    .select('*')
    .eq('autopilot_action_id', action.id)
    .eq('execution_type', 'execute')
    .eq('idempotency_key', params.idempotencyKey)
    .maybeSingle();

  if (priorExec) {
    return {
      ok: Boolean(priorExec.succeeded),
      statusCode: priorExec.succeeded ? 200 : 409,
      idempotentReplay: true,
      action,
      execution: priorExec,
      ...(priorExec.succeeded
        ? {}
        : {
            code: 'DUPLICATE_IDEMPOTENCY_FAILED',
            error: String(priorExec.response_summary ?? 'Previous attempt with this idempotency key failed.'),
          }),
    };
  }

  // 2. Fetch website, org kill switch, safety policy & today's execution count
  const [{ data: website }, killSwitchState, safetyPolicy, todayExecRes] = await Promise.all([
    params.supabase
      .from('websites')
      .select('id, domain, business_name, industry')
      .eq('id', action.website_id)
      .maybeSingle(),
    getKillSwitchState(params.supabase, action.organization_id, action.website_id),
    getOrInitSafetyPolicy(params.supabase, action.organization_id, action.website_id),
    params.supabase
      .from('autopilot_executions')
      .select('id', { count: 'exact', head: true })
      .eq('website_id', action.website_id)
      .eq('execution_type', 'execute')
      .gte('created_at', new Date(new Date().setUTCHours(0, 0, 0, 0)).toISOString()),
  ]);

  if (killSwitchState.organizationKillSwitchActive || !killSwitchState.organizationGlobalEnabled) {
    return {
      ok: false as const,
      statusCode: 423,
      code: 'EMERGENCY_STOP_ACTIVE',
      error: `Organization Global Kill Switch is active${
        killSwitchState.organizationKillSwitchReason ? `: ${killSwitchState.organizationKillSwitchReason}` : ''
      }. Deactivate Kill Switch before executing actions.`,
    };
  }

  const domain = String(website?.domain ?? '');
  const currentChangeHash = computeChangeHash({
    websiteId: action.website_id,
    targetUrl: action.target_url ?? '',
    actionType: action.action_type,
    adapterProvider: action.adapter_provider,
    proposedPayload: action.proposed_payload,
  });

  const gate = evaluateExecutionSafetyGate({
    action,
    currentChangeHash,
    expectedChangeHash: params.expectedChangeHash,
    actorRole: params.actorRole,
    safetyPolicy,
    executionsTodayCount: todayExecRes.count ?? 0,
    nowMs: params.nowMs,
  });

  if (!gate.ok) {
    if (gate.invalidateApproval) {
      await Promise.all([
        params.supabase
          .from('autopilot_actions')
          .update({
            lifecycle_state: 'AWAITING_APPROVAL',
            status: 'awaiting_approval',
            approval_status: 'pending',
            approved_by: null,
            approved_at: null,
            approved_change_hash: null,
            change_hash: currentChangeHash,
            last_error: gate.message,
          })
          .eq('id', action.id),
        params.supabase.from('autopilot_audit_events').insert({
          organization_id: action.organization_id,
          website_id: action.website_id,
          autopilot_action_id: action.id,
          actor_user_id: params.actorUserId,
          event_type: 'autopilot.approval_invalidated',
          from_state: action.lifecycle_state,
          to_state: 'AWAITING_APPROVAL',
          change_hash: currentChangeHash,
          details: {
            reason: gate.message,
            previous_approved_hash: action.approved_change_hash,
          },
        }),
      ]);
    } else if (gate.code === 'EXPIRED' && action.lifecycle_state !== 'EXPIRED') {
      await Promise.all([
        params.supabase
          .from('autopilot_actions')
          .update({
            lifecycle_state: 'EXPIRED',
            status: lifecycleToLegacyStatus('EXPIRED'),
            last_error: gate.message,
          })
          .eq('id', action.id),
        params.supabase.from('autopilot_audit_events').insert({
          organization_id: action.organization_id,
          website_id: action.website_id,
          autopilot_action_id: action.id,
          actor_user_id: params.actorUserId,
          event_type: 'autopilot.expired',
          from_state: action.lifecycle_state,
          to_state: 'EXPIRED',
          change_hash: currentChangeHash,
          details: { reason: gate.message },
        }),
      ]);
    }

    return {
      ok: false as const,
      statusCode: gate.statusCode,
      code: gate.code,
      error: gate.message,
    };
  }

  // 3. Overlapping change detection on same target URL (for page/CMS writes)
  if (
    !isInternalWorkflowActionType(action.action_type) &&
    safetyPolicy.block_overlapping_changes &&
    !params.allowOverlap &&
    action.target_url
  ) {
    const normTarget = normalizeUrlForOverlap(action.target_url, domain);
    const [{ data: activeActions }, { data: checkpoints }] = await Promise.all([
      params.supabase
        .from('autopilot_actions')
        .select('id, action_code, target_url, lifecycle_state')
        .eq('website_id', action.website_id)
        .in('lifecycle_state', ['EXECUTING', 'VERIFYING', 'ROLLBACK_PENDING'])
        .neq('id', action.id),
      params.supabase
        .from('seo_change_checkpoints')
        .select('id, affected_url, approval_status, deployed_at, checkpoint_14d_at, created_at, revert_order')
        .eq('website_id', action.website_id),
    ]);

    const concurrent = (activeActions ?? []).find(
      (other) => other.target_url && normalizeUrlForOverlap(String(other.target_url), domain) === normTarget
    );
    if (concurrent) {
      return {
        ok: false as const,
        statusCode: 409,
        code: 'OVERLAPPING_CONCURRENT_ACTION',
        error: `Another AutoPilot action (${concurrent.action_code}) is currently ${concurrent.lifecycle_state} on ${action.target_url}. Wait for completion or verification before stacking changes.`,
      };
    }

    const filteredCheckpoints = (checkpoints ?? []).filter((cp) => cp.id !== action.checkpoint_id);
    const overlap = detectOverlappingCheckpoint({
      affectedUrl: action.target_url,
      existingCheckpoints: filteredCheckpoints,
      nowMs: params.nowMs,
    });

    if (overlap.overlapsCheckpointId) {
      return {
        ok: false as const,
        statusCode: 409,
        code: 'OVERLAPPING_CHECKPOINT_WINDOW',
        error: overlap.overlapWarning ?? 'Overlapping 14-day SEO measurement window detected on target URL.',
      };
    }
  }

  // 4. Optional durable background queue dispatch
  if (params.queueOnly) {
    const { data: job, error: jobErr } = await params.supabase
      .from('background_jobs')
      .insert({
        organization_id: action.organization_id,
        website_id: action.website_id,
        rule_id: action.rule_id ?? null,
        job_type: 'autopilot_execute',
        priority: 70,
        payload: {
          action_id: action.id,
          idempotency_key: params.idempotencyKey,
          actor_user_id: params.actorUserId,
          actor_role: params.actorRole,
          allow_overlap: Boolean(params.allowOverlap),
        },
        status: 'queued',
        idempotency_key: `exec-${action.id}-${params.idempotencyKey}`,
      })
      .select('id')
      .single();

    if (jobErr || !job) {
      return {
        ok: false as const,
        statusCode: 500,
        code: 'QUEUE_FAILED',
        error: jobErr?.message ?? 'Failed enqueuing background execution job.',
      };
    }

    await params.supabase.from('autopilot_audit_events').insert({
      organization_id: action.organization_id,
      website_id: action.website_id,
      autopilot_action_id: action.id,
      actor_user_id: params.actorUserId,
      event_type: 'autopilot.execution_queued',
      from_state: action.lifecycle_state,
      to_state: action.lifecycle_state,
      change_hash: currentChangeHash,
      details: { job_id: job.id, idempotency_key: params.idempotencyKey },
    });

    return { ok: true as const, statusCode: 202, queued: true, jobId: String(job.id), action };
  }

  // 5. Optimistic transition -> EXECUTING
  const transitionOk = assertValidTransition(action.lifecycle_state, 'EXECUTING');
  if (!transitionOk.ok) {
    return {
      ok: false as const,
      statusCode: 409,
      code: 'INVALID_STATE',
      error: transitionOk.error,
    };
  }

  const nowIso = new Date().toISOString();
  const { data: executingAction, error: lockErr } = await params.supabase
    .from('autopilot_actions')
    .update({
      lifecycle_state: 'EXECUTING',
      status: lifecycleToLegacyStatus('EXECUTING'),
      started_at: nowIso,
      executed_at: nowIso,
      last_error: null,
    })
    .eq('id', action.id)
    .eq('lifecycle_state', action.lifecycle_state)
    .select('*')
    .maybeSingle();

  if (lockErr || !executingAction) {
    return {
      ok: false as const,
      statusCode: 409,
      code: 'CONCURRENT_EXECUTION',
      error: 'Action state changed concurrently before execution lock was acquired.',
    };
  }

  // 6. Execute either Internal Workflow Action or External CMS Adapter Write
  const isInternal = isInternalWorkflowActionType(action.action_type);
  let execResult: {
    ok: boolean;
    httpStatus: number;
    capability: string;
    summary: string;
    responsePayload: Record<string, unknown>;
    errorCode?: string;
  };

  if (isInternal) {
    execResult = await executeInternalWorkflowAction({
      supabase: params.supabase,
      action,
      website: website as { id: string; domain: string; business_name?: string; industry?: string } | null,
      actorUserId: params.actorUserId,
      lookupFn: params.lookupFn,
      transportFn: params.transportFn,
      encryptionKeyOverride: params.encryptionKeyOverride,
    });
  } else {
    const { data: integrationRow } =
      action.adapter_provider !== 'manual_preview'
        ? await params.supabase
            .from('integrations')
            .select('status, endpoint_url, encrypted_credentials, adapter_metadata')
            .eq('website_id', action.website_id)
            .eq('provider', action.adapter_provider)
            .maybeSingle()
        : { data: null };

    execResult = await executeAdapterWrite({
      mode: 'deploy',
      actionId: action.id,
      actionCode: action.action_code,
      actionType: action.action_type,
      targetUrl: resolveFullTargetUrl(action.target_url ?? '/', domain),
      provider: action.adapter_provider,
      idempotencyKey: params.idempotencyKey,
      changeHash: currentChangeHash,
      payload: (action.proposed_payload ?? {}) as Record<string, unknown>,
      integrationRow: integrationRow as {
        status: string;
        endpoint_url: string | null;
        encrypted_credentials: string | null;
        adapter_metadata?: Record<string, unknown> | null;
      } | null,
      lookupFn: params.lookupFn,
      transportFn: params.transportFn,
      encryptionKeyOverride: params.encryptionKeyOverride,
    });
  }

  const finishedIso = new Date().toISOString();
  const { data: execRecord } = await params.supabase
    .from('autopilot_executions')
    .insert({
      organization_id: action.organization_id,
      website_id: action.website_id,
      autopilot_action_id: action.id,
      rule_id: action.rule_id ?? null,
      actor_user_id: params.actorUserId,
      worker_id: params.workerId ?? null,
      execution_type: 'execute',
      idempotency_key: params.idempotencyKey,
      adapter_provider: isInternal ? 'citevy_internal' : action.adapter_provider,
      adapter_capability: execResult.capability,
      request_summary: {
        target_url: action.target_url,
        action_type: action.action_type,
        change_hash: currentChangeHash,
      },
      response_payload: execResult.responsePayload,
      http_status: execResult.httpStatus,
      response_summary: execResult.summary,
      error_details: execResult.ok ? null : { error_code: execResult.errorCode ?? 'FAILED' },
      retry_count: action.retry_count ?? 0,
      succeeded: execResult.ok,
      attempt_number: (action.retry_count ?? 0) + 1,
      started_at: nowIso,
      completed_at: finishedIso,
    })
    .select('*')
    .single();

  if (!execResult.ok) {
    const { data: failedAction } = await params.supabase
      .from('autopilot_actions')
      .update({
        lifecycle_state: 'FAILED',
        status: 'failed',
        retry_count: (action.retry_count ?? 0) + 1,
        last_error: execResult.summary,
        error_note: execResult.summary,
        completed_at: finishedIso,
      })
      .eq('id', action.id)
      .select('*')
      .single();

    await params.supabase.from('autopilot_audit_events').insert({
      organization_id: action.organization_id,
      website_id: action.website_id,
      autopilot_action_id: action.id,
      actor_user_id: params.actorUserId,
      event_type: 'autopilot.execution_failed',
      from_state: 'EXECUTING',
      to_state: 'FAILED',
      change_hash: currentChangeHash,
      details: {
        error_code: execResult.errorCode,
        http_status: execResult.httpStatus,
        summary: execResult.summary,
      },
    });

    serverLog('warn', 'autopilot.execution_failed', {
      actionId: action.id,
      provider: action.adapter_provider,
      code: execResult.errorCode,
    });

    return {
      ok: false as const,
      statusCode: execResult.httpStatus === 422 ? 422 : execResult.httpStatus === 503 ? 503 : 502,
      code: execResult.errorCode ?? 'ADAPTER_EXECUTION_FAILED',
      error: execResult.summary,
      action: (failedAction ?? executingAction) as LiveAutoPilotActionRecord,
      execution: execRecord,
    };
  }

  // 7. Transition EXECUTING -> VERIFIED (internal) or VERIFYING (external CMS/HTML)
  const finalState: AutoPilotLifecycleState = isInternal ? 'VERIFIED' : 'VERIFYING';
  const { data: finalAction } = await params.supabase
    .from('autopilot_actions')
    .update({
      lifecycle_state: finalState,
      status: isInternal ? 'verified' : 'published',
      readiness: isInternal ? 'verified' : 'published',
      published_at: finishedIso,
      ...(isInternal ? { verified_at: finishedIso, completed_at: finishedIso } : {}),
      last_error: null,
      error_note: null,
    })
    .eq('id', action.id)
    .select('*')
    .single();

  if (action.checkpoint_id) {
    const d14 = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
    const d30 = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    await params.supabase
      .from('seo_change_checkpoints')
      .update({
        approval_status: 'deployed',
        deployed_at: finishedIso,
        checkpoint_14d_at: d14,
        checkpoint_30d_at: d30,
        evaluation_outcome: 'monitoring',
      })
      .eq('id', action.checkpoint_id);
  }

  await Promise.all([
    params.supabase.from('autopilot_audit_events').insert({
      organization_id: action.organization_id,
      website_id: action.website_id,
      autopilot_action_id: action.id,
      actor_user_id: params.actorUserId,
      event_type: 'autopilot.executed',
      from_state: 'EXECUTING',
      to_state: finalState,
      change_hash: currentChangeHash,
      details: {
        provider: isInternal ? 'citevy_internal' : action.adapter_provider,
        http_status: execResult.httpStatus,
        idempotency_key: params.idempotencyKey,
        summary: execResult.summary,
      },
    }),
    params.supabase.from('audit_logs').insert({
      organization_id: action.organization_id,
      actor_user_id: params.actorUserId,
      event_type: 'autopilot.executed',
      resource_type: 'autopilot_action',
      resource_id: action.id,
      metadata: {
        action_code: action.action_code,
        provider: isInternal ? 'citevy_internal' : action.adapter_provider,
        http_status: execResult.httpStatus,
      },
    }),
  ]);

  return {
    ok: true as const,
    statusCode: 200,
    idempotentReplay: false,
    action: (finalAction ?? executingAction) as LiveAutoPilotActionRecord,
    execution: execRecord,
  };
}
