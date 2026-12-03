import type { SupabaseClient } from '@supabase/supabase-js';
import type { OrgRole } from '@/src/server/authContext';
import { detectOverlappingCheckpoint } from '@/src/server/checkpoints/checkpointService';
import type { LookupFn } from '@/src/server/crawler/ssrfGuard';
import { serverLog } from '@/src/server/logger';
import type {
  AutoPilotActionType,
  AutoPilotLifecycleState,
  IntegrationProviderId,
  LiveAutoPilotActionRecord,
} from '@/src/types/rankpilot';
import {
  executeAdapterWrite,
  INTEGRATION_CATALOG,
  resolveAdapterReadiness,
  type AdapterTransportFn,
} from './adapters';
import { buildStructuredDiff, computeChangeHash } from './cryptoAndHash';
import { getOrInitSafetyPolicy } from './safetyService';
import {
  assertValidTransition,
  evaluateExecutionSafetyGate,
  hasRequiredRole,
  lifecycleToLegacyStatus,
} from './stateMachine';

export function resolveFullTargetUrl(rawTarget: string, domain: string): string {
  const trimmed = rawTarget.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  const path = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return `https://${domain}${path}`;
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
  ] = await Promise.all([
    supabase
      .from('autopilot_actions')
      .select('*')
      .eq('website_id', websiteId)
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('autopilot_executions')
      .select('id, autopilot_action_id, actor_user_id, execution_type, idempotency_key, adapter_provider, adapter_capability, http_status, response_summary, succeeded, attempt_number, started_at, completed_at, created_at')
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
      .select('id, provider, status, account_detail, endpoint_url, capabilities, adapter_metadata, last_synced_at, last_error')
      .eq('website_id', websiteId),
    getOrInitSafetyPolicy(supabase, organizationId, websiteId),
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
  previousSnapshot?: Record<string, unknown> | null;
  proposedPayload: Record<string, unknown>;
  diffLines?: string[];
  initialState: 'DISCOVERED' | 'PLANNED' | 'AWAITING_APPROVAL';
  idempotencyKey?: string;
  expiresInDays: number;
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

  const readinessCheck = resolveAdapterReadiness({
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
      target_connector:
        params.adapterProvider === 'manual_preview'
          ? 'Preview Only (Connect CMS/Webhook Adapter)'
          : `${params.adapterProvider.toUpperCase()} Adapter`,
      adapter_provider: params.adapterProvider,
      evidence: params.evidence,
      diff_lines: diffLines,
      previous_snapshot: params.previousSnapshot ?? null,
      proposed_payload: params.proposedPayload,
      change_hash: changeHash,
      idempotency_key: params.idempotencyKey ?? null,
      expires_at: expiresAt,
    })
    .select('*')
    .single();

  if (error || !created) {
    throw new Error(error?.message ?? 'Failed creating AutoPilot action.');
  }

  await params.supabase.from('autopilot_audit_events').insert({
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
    },
  });

  return created as LiveAutoPilotActionRecord;
}

export async function transitionAutoPilotApproval(params: {
  supabase: SupabaseClient;
  actionId: string;
  actorUserId: string;
  actorRole: OrgRole;
  decision: 'approve' | 'reject' | 'cancel' | 'request_approval';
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

  const valid = assertValidTransition(typed.lifecycle_state, targetState);
  if (!valid.ok) {
    return { ok: false as const, statusCode: 409, error: valid.error };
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
    updates.last_error = null;
  } else if (params.decision === 'reject') {
    updates.rejected_by = params.actorUserId;
    updates.rejected_at = nowIso;
    updates.rejected_reason = params.reason ?? 'Rejected during human approval review.';
    updates.approved_by = null;
    updates.approved_at = null;
    updates.approved_change_hash = null;
  } else if (params.decision === 'cancel') {
    updates.cancelled_by = params.actorUserId;
    updates.cancelled_at = nowIso;
    updates.error_note = params.reason ?? 'Cancelled prior to execution.';
  } else {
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
      : params.decision === 'cancel'
      ? 'cancel'
      : 'plan';

  await Promise.all([
    params.supabase.from('autopilot_executions').insert({
      organization_id: typed.organization_id,
      website_id: typed.website_id,
      autopilot_action_id: typed.id,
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

export async function executeAutoPilotAction(params: {
  supabase: SupabaseClient;
  actionId: string;
  actorUserId: string;
  actorRole: OrgRole;
  idempotencyKey: string;
  expectedChangeHash?: string;
  queueOnly?: boolean;
  allowOverlap?: boolean;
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
        : { code: 'DUPLICATE_IDEMPOTENCY_FAILED', error: String(priorExec.response_summary ?? 'Previous attempt with this idempotency key failed.') }),
    };
  }

  // 2. Compute authoritative server change hash & fetch safety policy + today's execution count
  const [{ data: website }, safetyPolicy, todayExecRes] = await Promise.all([
    params.supabase
      .from('websites')
      .select('id, domain')
      .eq('id', action.website_id)
      .maybeSingle(),
    getOrInitSafetyPolicy(params.supabase, action.organization_id, action.website_id),
    params.supabase
      .from('autopilot_executions')
      .select('id', { count: 'exact', head: true })
      .eq('website_id', action.website_id)
      .eq('execution_type', 'execute')
      .gte('created_at', new Date(new Date().setUTCHours(0, 0, 0, 0)).toISOString()),
  ]);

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

  // 3. Overlapping change detection on same target URL
  if (safetyPolicy.block_overlapping_changes && !params.allowOverlap && action.target_url) {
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
        job_type: 'autopilot_execute',
        payload: {
          action_id: action.id,
          idempotency_key: params.idempotencyKey,
          actor_user_id: params.actorUserId,
          actor_role: params.actorRole,
          allow_overlap: Boolean(params.allowOverlap),
        },
        status: 'queued',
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

  // 6. Fetch integration credentials server-side & execute adapter write
  const { data: integrationRow } =
    action.adapter_provider !== 'manual_preview'
      ? await params.supabase
          .from('integrations')
          .select('status, endpoint_url, encrypted_credentials, adapter_metadata')
          .eq('website_id', action.website_id)
          .eq('provider', action.adapter_provider)
          .maybeSingle()
      : { data: null };

  const adapterResult = await executeAdapterWrite({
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

  const finishedIso = new Date().toISOString();
  const { data: execRecord } = await params.supabase
    .from('autopilot_executions')
    .insert({
      organization_id: action.organization_id,
      website_id: action.website_id,
      autopilot_action_id: action.id,
      actor_user_id: params.actorUserId,
      execution_type: 'execute',
      idempotency_key: params.idempotencyKey,
      adapter_provider: action.adapter_provider,
      adapter_capability: adapterResult.capability,
      request_summary: {
        target_url: action.target_url,
        action_type: action.action_type,
        change_hash: currentChangeHash,
      },
      response_payload: adapterResult.responsePayload,
      http_status: adapterResult.httpStatus,
      response_summary: adapterResult.summary,
      succeeded: adapterResult.ok,
      attempt_number: (action.retry_count ?? 0) + 1,
      started_at: nowIso,
      completed_at: finishedIso,
    })
    .select('*')
    .single();

  if (!adapterResult.ok) {
    const { data: failedAction } = await params.supabase
      .from('autopilot_actions')
      .update({
        lifecycle_state: 'FAILED',
        status: 'failed',
        retry_count: (action.retry_count ?? 0) + 1,
        last_error: adapterResult.summary,
        error_note: adapterResult.summary,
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
        error_code: adapterResult.errorCode,
        http_status: adapterResult.httpStatus,
        summary: adapterResult.summary,
      },
    });

    serverLog('warn', 'autopilot.execution_failed', {
      actionId: action.id,
      provider: action.adapter_provider,
      code: adapterResult.errorCode,
    });

    return {
      ok: false as const,
      statusCode: adapterResult.httpStatus === 422 ? 422 : 502,
      code: adapterResult.errorCode ?? 'ADAPTER_EXECUTION_FAILED',
      error: adapterResult.summary,
      action: (failedAction ?? executingAction) as LiveAutoPilotActionRecord,
      execution: execRecord,
    };
  }

  // 7. Transition EXECUTING -> VERIFYING & update linked 14/30d SEO checkpoint
  const { data: verifyingAction } = await params.supabase
    .from('autopilot_actions')
    .update({
      lifecycle_state: 'VERIFYING',
      status: 'published',
      readiness: 'published',
      published_at: finishedIso,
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
      to_state: 'VERIFYING',
      change_hash: currentChangeHash,
      details: {
        provider: action.adapter_provider,
        http_status: adapterResult.httpStatus,
        idempotency_key: params.idempotencyKey,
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
        provider: action.adapter_provider,
        http_status: adapterResult.httpStatus,
      },
    }),
  ]);

  return {
    ok: true as const,
    statusCode: 200,
    idempotentReplay: false,
    action: (verifyingAction ?? executingAction) as LiveAutoPilotActionRecord,
    execution: execRecord,
  };
}
