import type { SupabaseClient } from '@supabase/supabase-js';
import * as cheerio from 'cheerio';
import type { OrgRole } from '@/src/server/authContext';
import {
  secureFetch,
  type LookupFn,
  type SecureFetchOptions,
} from '@/src/server/crawler/ssrfGuard';
import type {
  AutoPilotActionType,
  LiveAutoPilotActionRecord,
} from '@/src/types/rankpilot';
import { executeAdapterWrite, type AdapterTransportFn } from './adapters';
import { resolveFullTargetUrl } from './executionService';
import { getOrInitSafetyPolicy } from './safetyService';
import {
  assertValidTransition,
  hasRequiredRole,
  lifecycleToLegacyStatus,
} from './stateMachine';

export interface ObservedLivePageSignals {
  title: string | null;
  metaDescription: string | null;
  canonicalUrl: string | null;
  robotsMeta: string | null;
  h1Texts: string[];
  jsonLdTypes: string[];
  jsonLdTexts: string[];
  internalLinks: string[];
  bodyTextSample: string;
}

export function extractLiveHtmlSignals(html: string): ObservedLivePageSignals {
  const $ = cheerio.load(html);
  const title = $('title').first().text().trim() || null;
  const metaDescription =
    $('meta[name="description"]').attr('content')?.trim() ||
    $('meta[property="og:description"]').attr('content')?.trim() ||
    null;
  const canonicalUrl = $('link[rel="canonical"]').attr('href')?.trim() || null;
  const robotsMeta = $('meta[name="robots"]').attr('content')?.trim() || null;
  const h1Texts = $('h1')
    .map((_, el) => $(el).text().trim())
    .get()
    .filter(Boolean);

  const jsonLdTypes: string[] = [];
  const jsonLdTexts: string[] = [];

  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).text().trim();
    if (!raw) return;
    jsonLdTexts.push(raw);
    try {
      const parsed = JSON.parse(raw) as unknown;
      const collectTypes = (node: unknown) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) {
          node.forEach(collectTypes);
          return;
        }
        const obj = node as Record<string, unknown>;
        if (typeof obj['@type'] === 'string') {
          jsonLdTypes.push(obj['@type']);
        } else if (Array.isArray(obj['@type'])) {
          obj['@type'].forEach((t) => typeof t === 'string' && jsonLdTypes.push(t));
        }
        if (Array.isArray(obj['@graph'])) {
          obj['@graph'].forEach(collectTypes);
        }
      };
      collectTypes(parsed);
    } catch {
      // Ignore malformed third-party script block
    }
  });

  const internalLinks = $('a[href]')
    .map((_, el) => $(el).attr('href')?.trim() || '')
    .get()
    .filter(Boolean)
    .slice(0, 200);

  const bodyTextSample = $('body').text().replace(/\s+/g, ' ').trim().slice(0, 12000);

  return {
    title,
    metaDescription,
    canonicalUrl,
    robotsMeta,
    h1Texts,
    jsonLdTypes,
    jsonLdTexts,
    internalLinks,
    bodyTextSample,
  };
}

function normalizeStr(v: unknown): string {
  return String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function compareExpectedVsObserved(params: {
  actionType: AutoPilotActionType;
  proposedPayload: Record<string, unknown>;
  observed: ObservedLivePageSignals;
  rawBody: string;
  httpStatus: number;
}): {
  matched: boolean;
  evidence: string[];
  mismatchDetails: string | null;
} {
  if (params.httpStatus < 200 || params.httpStatus >= 300) {
    return {
      matched: false,
      evidence: [`Live URL returned HTTP ${params.httpStatus}`],
      mismatchDetails: `Expected HTTP 2xx, observed HTTP ${params.httpStatus}.`,
    };
  }

  const p = params.proposedPayload;
  const evidence: string[] = [`Live page returned HTTP ${params.httpStatus}`];

  if (params.actionType === 'title_description' || params.actionType === 'seo_metadata') {
    const mismatches: string[] = [];
    if (typeof p.title === 'string' && p.title.trim()) {
      const obsTitle = normalizeStr(params.observed.title);
      const expTitle = normalizeStr(p.title);
      evidence.push(`Observed <title>: "${params.observed.title ?? 'missing'}"`);
      if (!obsTitle.includes(expTitle)) {
        mismatches.push(`Expected <title> "${p.title}", observed "${params.observed.title ?? 'missing'}"`);
      }
    }
    if (typeof p.metaDescription === 'string' && p.metaDescription.trim()) {
      const obsDesc = normalizeStr(params.observed.metaDescription);
      const expDesc = normalizeStr(p.metaDescription);
      evidence.push(`Observed meta description: "${params.observed.metaDescription ?? 'missing'}"`);
      if (!obsDesc.includes(expDesc)) {
        mismatches.push(
          `Expected meta description "${p.metaDescription}", observed "${params.observed.metaDescription ?? 'missing'}"`
        );
      }
    }
    if (typeof p.h1 === 'string' && p.h1.trim()) {
      const expH1 = normalizeStr(p.h1);
      const hasH1 = params.observed.h1Texts.some((h) => normalizeStr(h).includes(expH1));
      evidence.push(`Observed H1s: ${params.observed.h1Texts.join(' | ') || 'none'}`);
      if (!hasH1) {
        mismatches.push(`Expected H1 "${p.h1}" not present on live page.`);
      }
    }
    return {
      matched: mismatches.length === 0,
      evidence,
      mismatchDetails: mismatches.length > 0 ? mismatches.join(' ; ') : null,
    };
  }

  if (params.actionType === 'canonical_change') {
    const expCanonical = normalizeStr(p.canonicalUrl ?? p.canonical ?? p.url);
    const obsCanonical = normalizeStr(params.observed.canonicalUrl);
    evidence.push(`Observed <link rel="canonical">: "${params.observed.canonicalUrl ?? 'missing'}"`);
    const matched = Boolean(expCanonical) && obsCanonical === expCanonical;
    return {
      matched,
      evidence,
      mismatchDetails: matched
        ? null
        : `Expected canonical "${p.canonicalUrl ?? p.canonical}", observed "${params.observed.canonicalUrl ?? 'missing'}".`,
    };
  }

  if (params.actionType === 'robots_directive') {
    const expDirective = normalizeStr(p.directive ?? p.robotsMeta ?? p.botName);
    const bodyLower = normalizeStr(params.rawBody);
    const metaLower = normalizeStr(params.observed.robotsMeta);
    const matched = Boolean(expDirective) && (bodyLower.includes(expDirective) || metaLower.includes(expDirective));
    evidence.push(`Observed robots content/meta snippet matched: ${matched}`);
    return {
      matched,
      evidence,
      mismatchDetails: matched ? null : `Expected robots directive "${p.directive ?? p.robotsMeta}" not found on live URL.`,
    };
  }

  if (params.actionType === 'json_ld_schema') {
    const expType = normalizeStr(
      p.schemaType ?? (p.jsonLd as Record<string, unknown> | undefined)?.['@type'] ?? 'FAQPage'
    );
    const hasType = params.observed.jsonLdTypes.some((t) => normalizeStr(t) === expType);
    evidence.push(`Observed JSON-LD @types: ${params.observed.jsonLdTypes.join(', ') || 'none'}`);
    return {
      matched: hasType,
      evidence,
      mismatchDetails: hasType
        ? null
        : `Expected JSON-LD schema "@type": "${expType}" not found in live page scripts.`,
    };
  }

  if (params.actionType === 'internal_linking') {
    const targets = Array.isArray(p.internalLinkTargets)
      ? (p.internalLinkTargets as string[])
      : typeof p.targetHref === 'string'
      ? [p.targetHref]
      : [];
    const missing = targets.filter(
      (t) => !params.observed.internalLinks.some((href) => normalizeStr(href).includes(normalizeStr(t)))
    );
    evidence.push(`Checked ${targets.length} internal link target(s); missing: ${missing.length}`);
    return {
      matched: targets.length > 0 && missing.length === 0,
      evidence,
      mismatchDetails:
        missing.length > 0 ? `Missing expected internal links on live page: ${missing.join(', ')}` : null,
    };
  }

  // faq_content_update / cms_content_update / landing_page_copy
  const textCandidate = normalizeStr(p.body ?? p.headline ?? p.answer ?? p.recommendedChange ?? p.title);
  const sampleNeedle = textCandidate.slice(0, 60);
  const bodyNorm = normalizeStr(params.observed.bodyTextSample);
  const matched = Boolean(sampleNeedle) && bodyNorm.includes(sampleNeedle);
  evidence.push(`Checked live body text for proposed copy snippet ("${sampleNeedle}")`);
  return {
    matched,
    evidence,
    mismatchDetails: matched ? null : 'Proposed content/copy snippet was not found on the live page HTML.',
  };
}

export async function verifyAutoPilotAction(params: {
  supabase: SupabaseClient;
  actionId: string;
  actorUserId: string;
  actorRole: OrgRole;
  overrideUrl?: string;
  lookupFn?: LookupFn;
  mockTransport?: SecureFetchOptions['mockTransport'];
}) {
  if (!hasRequiredRole(params.actorRole, 'editor')) {
    return { ok: false as const, statusCode: 403, error: 'Viewer role cannot verify AutoPilot changes.' };
  }

  const { data: actionRaw, error } = await params.supabase
    .from('autopilot_actions')
    .select('*')
    .eq('id', params.actionId)
    .maybeSingle();

  if (error || !actionRaw) {
    return { ok: false as const, statusCode: 404, error: 'AutoPilot action not found.' };
  }

  const action = actionRaw as LiveAutoPilotActionRecord;
  if (action.lifecycle_state !== 'VERIFYING') {
    return {
      ok: false as const,
      statusCode: 409,
      error: `Cannot verify action from ${action.lifecycle_state} state. Execute the approved change first.`,
    };
  }

  const { data: website } = await params.supabase
    .from('websites')
    .select('domain')
    .eq('id', action.website_id)
    .maybeSingle();

  const targetUrl = params.overrideUrl ?? resolveFullTargetUrl(action.target_url ?? '/', String(website?.domain ?? ''));
  const fetchRes = await secureFetch(targetUrl, {
    method: 'GET',
    timeoutMs: 10000,
    maxBytes: 2 * 1024 * 1024,
    lookupFn: params.lookupFn,
    mockTransport: params.mockTransport,
  });

  const observed = fetchRes.ok
    ? extractLiveHtmlSignals(fetchRes.body)
    : {
        title: null,
        metaDescription: null,
        canonicalUrl: null,
        robotsMeta: null,
        h1Texts: [],
        jsonLdTypes: [],
        jsonLdTexts: [],
        internalLinks: [],
        bodyTextSample: '',
      };

  const comparison = fetchRes.ok
    ? compareExpectedVsObserved({
        actionType: action.action_type,
        proposedPayload: (action.proposed_payload ?? {}) as Record<string, unknown>,
        observed,
        rawBody: fetchRes.body,
        httpStatus: fetchRes.status,
      })
    : {
        matched: false,
        evidence: [fetchRes.error ?? 'Failed fetching live URL for verification.'],
        mismatchDetails: fetchRes.error ?? 'SSRF/network fetch failed during verification.',
      };

  const nowIso = new Date().toISOString();
  const nextState = comparison.matched ? 'VERIFIED' : 'FAILED';

  const [{ data: verification }, { data: updatedAction }] = await Promise.all([
    params.supabase
      .from('autopilot_verifications')
      .insert({
        organization_id: action.organization_id,
        website_id: action.website_id,
        autopilot_action_id: action.id,
        live_url: fetchRes.finalUrl || targetUrl,
        http_status: fetchRes.status,
        verified_matched: comparison.matched,
        expected_snapshot: action.proposed_payload ?? {},
        observed_snapshot: {
          title: observed.title,
          metaDescription: observed.metaDescription,
          canonicalUrl: observed.canonicalUrl,
          robotsMeta: observed.robotsMeta,
          h1Texts: observed.h1Texts,
          jsonLdTypes: observed.jsonLdTypes,
        },
        evidence: comparison.evidence,
        mismatch_details: comparison.mismatchDetails,
        verified_by: params.actorUserId,
        verified_at: nowIso,
      })
      .select('*')
      .single(),
    params.supabase
      .from('autopilot_actions')
      .update({
        lifecycle_state: nextState,
        status: lifecycleToLegacyStatus(nextState),
        readiness: comparison.matched ? 'verified' : action.readiness,
        verified_at: comparison.matched ? nowIso : null,
        last_error: comparison.mismatchDetails,
        error_note: comparison.mismatchDetails,
      })
      .eq('id', action.id)
      .select('*')
      .single(),
  ]);

  await Promise.all([
    params.supabase.from('autopilot_executions').insert({
      organization_id: action.organization_id,
      website_id: action.website_id,
      autopilot_action_id: action.id,
      actor_user_id: params.actorUserId,
      execution_type: 'verify',
      http_status: fetchRes.status,
      response_summary: comparison.matched
        ? `Live verification passed on ${fetchRes.finalUrl}`
        : `Live verification failed: ${comparison.mismatchDetails}`,
      succeeded: comparison.matched,
      completed_at: nowIso,
    }),
    params.supabase.from('autopilot_audit_events').insert({
      organization_id: action.organization_id,
      website_id: action.website_id,
      autopilot_action_id: action.id,
      actor_user_id: params.actorUserId,
      event_type: comparison.matched ? 'autopilot.verified' : 'autopilot.verification_failed',
      from_state: 'VERIFYING',
      to_state: nextState,
      change_hash: action.change_hash,
      details: {
        live_url: fetchRes.finalUrl || targetUrl,
        http_status: fetchRes.status,
        mismatch_details: comparison.mismatchDetails,
      },
    }),
  ]);

  return {
    ok: comparison.matched,
    statusCode: comparison.matched ? 200 : 422,
    action: (updatedAction ?? action) as LiveAutoPilotActionRecord,
    verification,
    ...(comparison.matched ? {} : { error: comparison.mismatchDetails ?? 'Verification mismatch.' }),
  };
}

export async function rollbackAutoPilotAction(params: {
  supabase: SupabaseClient;
  actionId: string;
  actorUserId: string;
  actorRole: OrgRole;
  idempotencyKey: string;
  forceOverwriteConflict?: boolean;
  reason?: string;
  lookupFn?: LookupFn;
  mockFetchTransport?: SecureFetchOptions['mockTransport'];
  adapterTransportFn?: AdapterTransportFn;
  encryptionKeyOverride?: string;
}) {
  if (!hasRequiredRole(params.actorRole, 'editor')) {
    return { ok: false as const, statusCode: 403, code: 'FORBIDDEN_ROLE', error: 'Viewer role cannot roll back AutoPilot changes.' };
  }

  const { data: actionRaw, error } = await params.supabase
    .from('autopilot_actions')
    .select('*')
    .eq('id', params.actionId)
    .maybeSingle();

  if (error || !actionRaw) {
    return { ok: false as const, statusCode: 404, code: 'NOT_FOUND', error: 'AutoPilot action not found.' };
  }

  const action = actionRaw as LiveAutoPilotActionRecord;

  // Idempotency check for rollback
  const { data: priorRollback } = await params.supabase
    .from('autopilot_executions')
    .select('*')
    .eq('autopilot_action_id', action.id)
    .eq('execution_type', 'rollback')
    .eq('idempotency_key', params.idempotencyKey)
    .maybeSingle();

  if (priorRollback) {
    return {
      ok: Boolean(priorRollback.succeeded),
      statusCode: priorRollback.succeeded ? 200 : 409,
      idempotentReplay: true,
      action,
      ...(priorRollback.succeeded ? {} : { code: 'DUPLICATE_ROLLBACK_FAILED', error: String(priorRollback.response_summary ?? 'Previous rollback failed.') }),
    };
  }

  const transitionCheck = assertValidTransition(action.lifecycle_state, 'ROLLBACK_PENDING');
  if (!transitionCheck.ok) {
    return {
      ok: false as const,
      statusCode: 409,
      code: 'INVALID_STATE',
      error: transitionCheck.error,
    };
  }

  const safetyPolicy = await getOrInitSafetyPolicy(
    params.supabase,
    action.organization_id,
    action.website_id
  );

  // Require valid previous_snapshot
  const prevSnapshot = action.previous_snapshot;
  if (
    safetyPolicy.require_safe_snapshot_for_rollback &&
    (!prevSnapshot || Object.keys(prevSnapshot).length === 0)
  ) {
    return {
      ok: false as const,
      statusCode: 422,
      code: 'MISSING_PREVIOUS_SNAPSHOT',
      error: 'Safe rollback requires a recorded previous_snapshot. No prior state snapshot exists for this action.',
    };
  }

  const { data: website } = await params.supabase
    .from('websites')
    .select('domain')
    .eq('id', action.website_id)
    .maybeSingle();

  const targetUrl = resolveFullTargetUrl(action.target_url ?? '/', String(website?.domain ?? ''));

  // Fetch live page before rollback to detect conflicting third-party edits
  let liveSnapshot: Record<string, unknown> = {};
  let thirdPartyConflict = false;
  let conflictDetails: string | null = null;

  if (action.target_url) {
    const liveFetch = await secureFetch(targetUrl, {
      method: 'GET',
      timeoutMs: 8000,
      lookupFn: params.lookupFn,
      mockTransport: params.mockFetchTransport,
    });

    if (liveFetch.ok) {
      const obs = extractLiveHtmlSignals(liveFetch.body);
      liveSnapshot = {
        httpStatus: liveFetch.status,
        title: obs.title,
        metaDescription: obs.metaDescription,
        canonicalUrl: obs.canonicalUrl,
        jsonLdTypes: obs.jsonLdTypes,
      };

      const proposedMatchesLive = compareExpectedVsObserved({
        actionType: action.action_type,
        proposedPayload: (action.proposed_payload ?? {}) as Record<string, unknown>,
        observed: obs,
        rawBody: liveFetch.body,
        httpStatus: liveFetch.status,
      }).matched;

      const previousMatchesLive =
        prevSnapshot && Object.keys(prevSnapshot).length > 0
          ? compareExpectedVsObserved({
              actionType: action.action_type,
              proposedPayload: prevSnapshot,
              observed: obs,
              rawBody: liveFetch.body,
              httpStatus: liveFetch.status,
            }).matched
          : false;

      if (!proposedMatchesLive && !previousMatchesLive) {
        thirdPartyConflict = true;
        conflictDetails =
          'Live page element differs from both the AutoPilot deployed payload and the stored previous_snapshot, indicating an external third-party edit occurred after deployment.';
      }
    }
  }

  const nowIso = new Date().toISOString();

  if (thirdPartyConflict && !params.forceOverwriteConflict) {
    await Promise.all([
      params.supabase.from('autopilot_rollbacks').insert({
        organization_id: action.organization_id,
        website_id: action.website_id,
        autopilot_action_id: action.id,
        checkpoint_id: action.checkpoint_id,
        previous_snapshot: prevSnapshot ?? {},
        live_state_before_rollback: liveSnapshot,
        third_party_conflict_detected: true,
        conflict_details: conflictDetails,
        force_overwritten: false,
        status: 'blocked_conflict',
        rolled_back_by: params.actorUserId,
        rolled_back_at: nowIso,
      }),
      params.supabase.from('autopilot_audit_events').insert({
        organization_id: action.organization_id,
        website_id: action.website_id,
        autopilot_action_id: action.id,
        actor_user_id: params.actorUserId,
        event_type: 'autopilot.rollback_blocked_conflict',
        from_state: action.lifecycle_state,
        to_state: action.lifecycle_state,
        change_hash: action.change_hash,
        details: { conflict_details: conflictDetails, live_snapshot: liveSnapshot },
      }),
    ]);

    return {
      ok: false as const,
      statusCode: 409,
      code: 'THIRD_PARTY_EDIT_CONFLICT',
      error: conflictDetails!,
      liveSnapshot,
    };
  }

  // Transition -> ROLLBACK_PENDING
  await params.supabase
    .from('autopilot_actions')
    .update({
      lifecycle_state: 'ROLLBACK_PENDING',
      status: lifecycleToLegacyStatus('ROLLBACK_PENDING'),
    })
    .eq('id', action.id);

  const { data: integrationRow } =
    action.adapter_provider !== 'manual_preview'
      ? await params.supabase
          .from('integrations')
          .select('status, endpoint_url, encrypted_credentials, adapter_metadata')
          .eq('website_id', action.website_id)
          .eq('provider', action.adapter_provider)
          .maybeSingle()
      : { data: null };

  const adapterRes = await executeAdapterWrite({
    mode: 'rollback',
    actionId: action.id,
    actionCode: action.action_code,
    actionType: action.action_type,
    targetUrl,
    provider: action.adapter_provider,
    idempotencyKey: params.idempotencyKey,
    changeHash: action.change_hash ?? '',
    payload: (prevSnapshot ?? {}) as Record<string, unknown>,
    integrationRow: integrationRow as {
      status: string;
      endpoint_url: string | null;
      encrypted_credentials: string | null;
      adapter_metadata?: Record<string, unknown> | null;
    } | null,
    lookupFn: params.lookupFn,
    transportFn: params.adapterTransportFn,
    encryptionKeyOverride: params.encryptionKeyOverride,
  });

  const finishedIso = new Date().toISOString();
  const finalState = adapterRes.ok ? 'ROLLED_BACK' : 'FAILED';

  const [{ data: updatedAction }, { data: rollbackRecord }] = await Promise.all([
    params.supabase
      .from('autopilot_actions')
      .update({
        lifecycle_state: finalState,
        status: lifecycleToLegacyStatus(finalState),
        rollback_at: adapterRes.ok ? finishedIso : null,
        last_error: adapterRes.ok ? null : adapterRes.summary,
        error_note: adapterRes.ok ? null : adapterRes.summary,
      })
      .eq('id', action.id)
      .select('*')
      .single(),
    params.supabase
      .from('autopilot_rollbacks')
      .insert({
        organization_id: action.organization_id,
        website_id: action.website_id,
        autopilot_action_id: action.id,
        checkpoint_id: action.checkpoint_id,
        previous_snapshot: prevSnapshot ?? {},
        live_state_before_rollback: liveSnapshot,
        third_party_conflict_detected: thirdPartyConflict,
        conflict_details: conflictDetails,
        force_overwritten: thirdPartyConflict && Boolean(params.forceOverwriteConflict),
        status: adapterRes.ok ? 'completed' : 'failed',
        error_message: adapterRes.ok ? null : adapterRes.summary,
        rolled_back_by: params.actorUserId,
        rolled_back_at: finishedIso,
      })
      .select('*')
      .single(),
  ]);

  if (adapterRes.ok && action.checkpoint_id) {
    await params.supabase
      .from('seo_change_checkpoints')
      .update({
        approval_status: 'rolled_back',
        evaluation_outcome: 'rolled_back',
        rollback_recommendation_note: params.reason ?? `Rolled back via AutoPilot on ${finishedIso}`,
      })
      .eq('id', action.checkpoint_id);
  }

  await Promise.all([
    params.supabase.from('autopilot_executions').insert({
      organization_id: action.organization_id,
      website_id: action.website_id,
      autopilot_action_id: action.id,
      actor_user_id: params.actorUserId,
      execution_type: 'rollback',
      idempotency_key: params.idempotencyKey,
      adapter_provider: action.adapter_provider,
      adapter_capability: adapterRes.capability,
      http_status: adapterRes.httpStatus,
      response_summary: adapterRes.summary,
      succeeded: adapterRes.ok,
      completed_at: finishedIso,
    }),
    params.supabase.from('autopilot_audit_events').insert({
      organization_id: action.organization_id,
      website_id: action.website_id,
      autopilot_action_id: action.id,
      actor_user_id: params.actorUserId,
      event_type: adapterRes.ok ? 'autopilot.rolled_back' : 'autopilot.rollback_failed',
      from_state: 'ROLLBACK_PENDING',
      to_state: finalState,
      change_hash: action.change_hash,
      details: {
        force_overwritten: Boolean(params.forceOverwriteConflict),
        third_party_conflict: thirdPartyConflict,
        summary: adapterRes.summary,
      },
    }),
    params.supabase.from('audit_logs').insert({
      organization_id: action.organization_id,
      actor_user_id: params.actorUserId,
      event_type: adapterRes.ok ? 'autopilot.rolled_back' : 'autopilot.rollback_failed',
      resource_type: 'autopilot_action',
      resource_id: action.id,
      metadata: {
        action_code: action.action_code,
        third_party_conflict: thirdPartyConflict,
      },
    }),
  ]);

  return {
    ok: adapterRes.ok,
    statusCode: adapterRes.ok ? 200 : 502,
    action: (updatedAction ?? action) as LiveAutoPilotActionRecord,
    rollback: rollbackRecord,
    ...(adapterRes.ok ? {} : { code: adapterRes.errorCode ?? 'ROLLBACK_FAILED', error: adapterRes.summary }),
  };
}
