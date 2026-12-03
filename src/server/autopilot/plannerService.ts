import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AutoPilotActionType,
  IntegrationProviderId,
} from '@/src/types/rankpilot';
import { resolveAdapterReadiness } from './adapters';
import { buildStructuredDiff, computeChangeHash } from './cryptoAndHash';

export type PlannerSourceKey =
  | 'seo_findings'
  | 'recommendations'
  | 'seo_page_maps'
  | 'landing_audits'
  | 'content_drafts'
  | 'aeo_opportunities'
  | 'crawler_policies';

interface PlannedCandidate {
  sourceType: PlannerSourceKey;
  sourceId: string;
  actionType: AutoPilotActionType;
  title: string;
  inspectorTitle: string;
  description: string;
  category: string;
  impact: 'High Impact' | 'Medium Impact' | 'Low Impact';
  confidence: number;
  targetUrl: string;
  evidence: string[];
  previousSnapshot: Record<string, unknown>;
  proposedPayload: Record<string, unknown>;
  findingId?: string;
  recommendationId?: string;
}

function pickPreferredProvider(
  actionType: AutoPilotActionType,
  integrations: Array<{
    provider: string;
    status: string;
    endpoint_url: string | null;
    encrypted_credentials: string | null;
  }>
): {
  provider: IntegrationProviderId;
  integrationRow: (typeof integrations)[number] | null;
} {
  for (const row of integrations) {
    if (row.status !== 'connected') continue;
    const provider = row.provider as IntegrationProviderId;
    const check = resolveAdapterReadiness({
      actionType,
      provider,
      integrationRow: row,
    });
    if (check.supportedByIntegration) {
      return { provider, integrationRow: row };
    }
  }
  return { provider: 'manual_preview', integrationRow: null };
}

function mapFindingRuleToActionType(ruleId: string, category: string): AutoPilotActionType {
  const lower = `${ruleId} ${category}`.toLowerCase();
  if (lower.includes('canonical')) return 'canonical_change';
  if (lower.includes('robots') || lower.includes('noindex')) return 'robots_directive';
  if (lower.includes('schema') || lower.includes('json-ld') || lower.includes('faq')) return 'json_ld_schema';
  if (lower.includes('title') || lower.includes('meta_description') || lower.includes('h1')) {
    return 'title_description';
  }
  if (lower.includes('link')) return 'internal_linking';
  return 'seo_metadata';
}

export async function runAutoPilotPlanner(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  domain: string;
  actorUserId: string;
  maxActions?: number;
  includeSources?: PlannerSourceKey[];
}): Promise<{
  createdCount: number;
  skippedDuplicates: number;
  actions: unknown[];
}> {
  const limit = Math.min(Math.max(params.maxActions ?? 12, 1), 25);
  const enabledSources = new Set<PlannerSourceKey>(
    params.includeSources ?? [
      'seo_findings',
      'recommendations',
      'seo_page_maps',
      'landing_audits',
      'content_drafts',
      'aeo_opportunities',
      'crawler_policies',
    ]
  );

  const [
    findingsRes,
    recsRes,
    pageMapsRes,
    landingRes,
    draftsRes,
    aeoRes,
    crawlerRes,
    integrationsRes,
    existingRes,
  ] = await Promise.all([
    enabledSources.has('seo_findings')
      ? params.supabase
          .from('seo_findings')
          .select('id, rule_id, category, severity, title, description, affected_url, evidence, recommended_fix, confidence')
          .eq('website_id', params.websiteId)
          .eq('status', 'open')
          .order('detected_at', { ascending: false })
          .limit(10)
      : Promise.resolve({ data: [] }),
    enabledSources.has('recommendations')
      ? params.supabase
          .from('recommendations')
          .select('id, engine, title, summary, evidence, confidence, severity, relevant_url, suggested_action')
          .eq('website_id', params.websiteId)
          .in('status', ['pending', 'new'])
          .order('created_at', { ascending: false })
          .limit(8)
      : Promise.resolve({ data: [] }),
    enabledSources.has('seo_page_maps')
      ? params.supabase
          .from('seo_page_maps')
          .select('id, page_url, primary_query, first_change, internal_link_targets_json, redirect_plan')
          .eq('website_id', params.websiteId)
          .eq('status', 'Proposed')
          .order('updated_at', { ascending: false })
          .limit(6)
      : Promise.resolve({ data: [] }),
    enabledSources.has('landing_audits')
      ? params.supabase
          .from('landing_page_audits')
          .select('id, page_url, overall_score, analysis_json')
          .eq('website_id', params.websiteId)
          .order('created_at', { ascending: false })
          .limit(4)
      : Promise.resolve({ data: [] }),
    enabledSources.has('content_drafts')
      ? params.supabase
          .from('content_drafts')
          .select('id, title, format, target_url, body, aeo_score, metadata_json')
          .eq('website_id', params.websiteId)
          .in('status', ['approved', 'draft'])
          .order('updated_at', { ascending: false })
          .limit(5)
      : Promise.resolve({ data: [] }),
    enabledSources.has('aeo_opportunities')
      ? params.supabase
          .from('aeo_opportunities')
          .select('id, question, relevant_url, existing_answer_evidence, suggested_answer, recommended_schema, confidence, priority')
          .eq('website_id', params.websiteId)
          .eq('status', 'open')
          .order('created_at', { ascending: false })
          .limit(6)
      : Promise.resolve({ data: [] }),
    enabledSources.has('crawler_policies')
      ? params.supabase
          .from('crawler_policies')
          .select('id, bot_name, policy_status, source_evidence, explanation')
          .eq('website_id', params.websiteId)
          .in('policy_status', ['blocked', 'unspecified'])
          .limit(4)
      : Promise.resolve({ data: [] }),
    params.supabase
      .from('integrations')
      .select('provider, status, endpoint_url, encrypted_credentials')
      .eq('website_id', params.websiteId),
    params.supabase
      .from('autopilot_actions')
      .select('idempotency_key')
      .eq('website_id', params.websiteId)
      .not('idempotency_key', 'is', null),
  ]);

  const existingKeys = new Set(
    (existingRes.data ?? []).map((r) => String(r.idempotency_key))
  );
  const integrations = (integrationsRes.data ?? []) as Array<{
    provider: string;
    status: string;
    endpoint_url: string | null;
    encrypted_credentials: string | null;
  }>;

  const candidates: PlannedCandidate[] = [];
  const defaultPageUrl = `https://${params.domain}/`;

  // 1. SEO Findings
  for (const f of findingsRes.data ?? []) {
    const actionType = mapFindingRuleToActionType(String(f.rule_id ?? ''), String(f.category ?? ''));
    const targetUrl = String(f.affected_url || defaultPageUrl);
    candidates.push({
      sourceType: 'seo_findings',
      sourceId: String(f.id),
      findingId: String(f.id),
      actionType,
      title: String(f.title),
      inspectorTitle: `${String(f.category).toUpperCase()} Fix • ${targetUrl}`,
      description: String(f.recommended_fix || f.description),
      category: `Technical SEO (${String(f.category)})`,
      impact:
        f.severity === 'Critical' || f.severity === 'High'
          ? 'High Impact'
          : f.severity === 'Low'
          ? 'Low Impact'
          : 'Medium Impact',
      confidence: Number(f.confidence ?? 88),
      targetUrl,
      evidence: Array.isArray(f.evidence) && f.evidence.length > 0
        ? (f.evidence as string[]).slice(0, 5)
        : [String(f.description)],
      previousSnapshot: {
        url: targetUrl,
        findingRule: String(f.rule_id ?? 'technical'),
        currentState: String(f.description).slice(0, 220),
      },
      proposedPayload: {
        url: targetUrl,
        actionType,
        recommendedChange: String(f.recommended_fix || f.title),
      },
    });
  }

  // 2. Strategy Page Maps
  for (const pm of pageMapsRes.data ?? []) {
    if (!pm.first_change || pm.first_change === 'None') continue;
    const targetUrl = String(pm.page_url || defaultPageUrl);
    const hasLinks = Array.isArray(pm.internal_link_targets_json) && pm.internal_link_targets_json.length > 0;
    const actionType: AutoPilotActionType = hasLinks ? 'internal_linking' : 'title_description';
    candidates.push({
      sourceType: 'seo_page_maps',
      sourceId: String(pm.id),
      actionType,
      title: `Strategy Update: ${String(pm.first_change).slice(0, 110)}`,
      inspectorTitle: `SEO Strategy Plan • ${targetUrl}`,
      description: `Execute planned SEO Strategy update for primary query "${pm.primary_query ?? 'unassigned'}".`,
      category: 'SEO Strategy Planner',
      impact: 'High Impact',
      confidence: 86,
      targetUrl,
      evidence: [
        `Primary query: ${pm.primary_query ?? 'None assigned'}`,
        ...(pm.redirect_plan ? [`301 Redirect plan: ${pm.redirect_plan}`] : []),
      ],
      previousSnapshot: {
        url: targetUrl,
        primaryQuery: pm.primary_query ?? null,
        status: 'Proposed',
      },
      proposedPayload: {
        url: targetUrl,
        firstChange: pm.first_change,
        internalLinkTargets: pm.internal_link_targets_json ?? [],
      },
    });
  }

  // 3. Landing Page Audits
  for (const la of landingRes.data ?? []) {
    const analysis = (la.analysis_json ?? {}) as {
      seoMeta?: { proposedTitle?: string; proposedMetaDescription?: string };
      extractedSignals?: { currentTitle?: string | null; currentMetaDescription?: string | null };
      headlineAlternatives?: string[];
    };
    const targetUrl = String(la.page_url || defaultPageUrl);
    if (analysis.seoMeta?.proposedTitle) {
      candidates.push({
        sourceType: 'landing_audits',
        sourceId: String(la.id),
        actionType: 'title_description',
        title: `Update Landing Meta & Title on ${targetUrl}`,
        inspectorTitle: `Landing Meta Optimization • ${targetUrl}`,
        description: `Apply conversion-focused title and meta description from Landing Page Intelligence audit (score ${la.overall_score}/100).`,
        category: 'Landing Intelligence',
        impact: 'High Impact',
        confidence: 85,
        targetUrl,
        evidence: [
          `Audit score: ${la.overall_score}/100`,
          `Current title: ${analysis.extractedSignals?.currentTitle ?? 'Missing'}`,
        ],
        previousSnapshot: {
          title: analysis.extractedSignals?.currentTitle ?? '',
          metaDescription: analysis.extractedSignals?.currentMetaDescription ?? '',
        },
        proposedPayload: {
          title: analysis.seoMeta.proposedTitle,
          metaDescription: analysis.seoMeta.proposedMetaDescription ?? '',
        },
      });
    }
  }

  // 4. AEO Opportunities -> FAQ / Schema updates
  for (const aeo of aeoRes.data ?? []) {
    const targetUrl = String(aeo.relevant_url || defaultPageUrl);
    const jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: String(aeo.question),
          acceptedAnswer: {
            '@type': 'Answer',
            text: String(aeo.suggested_answer),
          },
        },
      ],
    };
    candidates.push({
      sourceType: 'aeo_opportunities',
      sourceId: String(aeo.id),
      actionType: 'json_ld_schema',
      title: `Inject FAQPage Answer & Schema: ${String(aeo.question).slice(0, 90)}`,
      inspectorTitle: `AEO Direct Answer & FAQPage Schema • ${targetUrl}`,
      description: 'Add concise direct answer block and valid FAQPage JSON-LD schema for answer-engine retrieval.',
      category: 'AEO / Schema',
      impact: aeo.priority === 'High' || aeo.priority === 'Critical' ? 'High Impact' : 'Medium Impact',
      confidence: Number(aeo.confidence ?? 80),
      targetUrl,
      evidence: [
        `Question gap identified on ${targetUrl}`,
        ...(aeo.existing_answer_evidence ? [`Existing snippet: ${String(aeo.existing_answer_evidence).slice(0, 140)}`] : []),
      ],
      previousSnapshot: {
        schemaTypes: [],
        faqQuestion: null,
      },
      proposedPayload: {
        schemaType: 'FAQPage',
        jsonLd,
      },
    });
  }

  // 5. Content Studio Drafts
  for (const draft of draftsRes.data ?? []) {
    const targetUrl = String(draft.target_url || defaultPageUrl);
    const isSchema = String(draft.format).includes('Schema');
    const actionType: AutoPilotActionType = isSchema
      ? 'json_ld_schema'
      : String(draft.format).includes('Landing')
      ? 'landing_page_copy'
      : 'cms_content_update';
    candidates.push({
      sourceType: 'content_drafts',
      sourceId: String(draft.id),
      actionType,
      title: `Publish Content Draft: ${String(draft.title || draft.format)}`,
      inspectorTitle: `Content Studio (${draft.format}) • ${targetUrl}`,
      description: `Stage Content Studio draft (${draft.format}) for review and CMS deployment.`,
      category: 'Content Studio',
      impact: 'Medium Impact',
      confidence: Number(draft.aeo_score ?? 82),
      targetUrl,
      evidence: [`Format: ${draft.format}`, `AEO readiness score: ${draft.aeo_score ?? 'N/A'}`],
      previousSnapshot: {
        url: targetUrl,
        previousContentState: 'Live baseline prior to draft deployment',
      },
      proposedPayload: {
        title: draft.title ?? draft.format,
        body: String(draft.body).slice(0, 4000),
        metadata: draft.metadata_json ?? {},
      },
    });
  }

  // 6. Recommendations
  for (const rec of recsRes.data ?? []) {
    const targetUrl = String(rec.relevant_url || defaultPageUrl);
    candidates.push({
      sourceType: 'recommendations',
      sourceId: String(rec.id),
      recommendationId: String(rec.id),
      actionType: 'seo_metadata',
      title: String(rec.title),
      inspectorTitle: `${String(rec.engine)} Recommendation • ${targetUrl}`,
      description: String(rec.suggested_action || rec.summary),
      category: `${String(rec.engine)} AIO`,
      impact: rec.severity === 'Critical' || rec.severity === 'High' ? 'High Impact' : 'Medium Impact',
      confidence: Number(rec.confidence ?? 82),
      targetUrl,
      evidence: Array.isArray(rec.evidence) && rec.evidence.length > 0
        ? (rec.evidence as string[]).slice(0, 4)
        : [String(rec.summary)],
      previousSnapshot: {
        url: targetUrl,
        recommendationSummary: String(rec.summary).slice(0, 180),
      },
      proposedPayload: {
        url: targetUrl,
        recommendedChange: String(rec.suggested_action || rec.summary),
      },
    });
  }

  // 7. Crawler Policies (blocked search/AI fetchers)
  for (const cp of crawlerRes.data ?? []) {
    candidates.push({
      sourceType: 'crawler_policies',
      sourceId: String(cp.id),
      actionType: 'robots_directive',
      title: `Review robots.txt directive for ${cp.bot_name}`,
      inspectorTitle: `Robots.txt Policy • ${cp.bot_name}`,
      description: String(cp.explanation || `Update robots.txt rule for ${cp.bot_name} (currently ${cp.policy_status}).`),
      category: 'Crawler Auditor',
      impact: 'Medium Impact',
      confidence: 80,
      targetUrl: `https://${params.domain}/robots.txt`,
      evidence: [
        `Current policy status: ${cp.policy_status}`,
        ...(cp.source_evidence ? [String(cp.source_evidence)] : []),
      ],
      previousSnapshot: {
        botName: cp.bot_name,
        policyStatus: cp.policy_status,
      },
      proposedPayload: {
        botName: cp.bot_name,
        directive: 'Allow: /',
      },
    });
  }

  const createdActions: unknown[] = [];
  let skippedDuplicates = 0;
  const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();

  for (const cand of candidates) {
    if (createdActions.length >= limit) break;

    const idempotencyKey = `plan:${cand.sourceType}:${cand.sourceId}`;
    if (existingKeys.has(idempotencyKey)) {
      skippedDuplicates += 1;
      continue;
    }

    const { provider, integrationRow } = pickPreferredProvider(cand.actionType, integrations);
    const readinessCheck = resolveAdapterReadiness({
      actionType: cand.actionType,
      provider,
      integrationRow,
    });

    const changeHash = computeChangeHash({
      websiteId: params.websiteId,
      targetUrl: cand.targetUrl,
      actionType: cand.actionType,
      adapterProvider: provider,
      proposedPayload: cand.proposedPayload,
    });
    const diffLines = buildStructuredDiff(cand.previousSnapshot, cand.proposedPayload);
    const actionCode = `RP-${Math.random().toString(36).slice(2, 6).toUpperCase()}-${Date.now().toString(36).slice(-3).toUpperCase()}`;

    const { data: inserted, error } = await params.supabase
      .from('autopilot_actions')
      .insert({
        action_code: actionCode,
        organization_id: params.organizationId,
        website_id: params.websiteId,
        finding_id: cand.findingId ?? null,
        recommendation_id: cand.recommendationId ?? null,
        source_type: cand.sourceType,
        source_id: cand.sourceId,
        status: 'awaiting_approval',
        lifecycle_state: 'AWAITING_APPROVAL',
        action_type: cand.actionType,
        readiness: readinessCheck.readiness,
        category: cand.category,
        impact: cand.impact,
        confidence: cand.confidence,
        title: cand.title,
        inspector_title: cand.inspectorTitle,
        description: cand.description,
        target_url: cand.targetUrl,
        target_connector:
          provider === 'manual_preview'
            ? 'Preview Only (Connect CMS/Webhook Adapter)'
            : `${provider.toUpperCase()} Adapter`,
        adapter_provider: provider,
        evidence: cand.evidence,
        diff_lines: diffLines,
        previous_snapshot: cand.previousSnapshot,
        proposed_payload: cand.proposedPayload,
        change_hash: changeHash,
        idempotency_key: idempotencyKey,
        expires_at: expiresAt,
      })
      .select('*')
      .maybeSingle();

    if (!error && inserted) {
      existingKeys.add(idempotencyKey);
      createdActions.push(inserted);
      await params.supabase.from('autopilot_audit_events').insert({
        organization_id: params.organizationId,
        website_id: params.websiteId,
        autopilot_action_id: inserted.id,
        actor_user_id: params.actorUserId,
        event_type: 'autopilot.planned',
        from_state: 'DISCOVERED',
        to_state: 'AWAITING_APPROVAL',
        change_hash: changeHash,
        details: {
          source_type: cand.sourceType,
          source_id: cand.sourceId,
          readiness: readinessCheck.readiness,
          adapter_provider: provider,
        },
      });
    }
  }

  return {
    createdCount: createdActions.length,
    skippedDuplicates,
    actions: createdActions,
  };
}
