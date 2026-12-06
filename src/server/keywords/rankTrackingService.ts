import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_PLAN_CATALOG,
  loadPlanCatalog,
  resolvePlanFromCatalog,
} from '@/src/server/billing/plansAndEntitlements';
import { normalizeKeywordQuery } from '@/src/server/strategy/keywordPlanner';
import { checkSerpRankingWithProviders } from './providers';
import type { SearchProviderId, SerpRankCheckResult } from './providers/types';

export async function addTrackedKeyword(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  planId: string;
  keyword: string;
  targetUrl?: string;
  country: string;
  language: string;
  device: 'desktop' | 'mobile';
}) {
  const cleanKw = params.keyword.trim();
  const normKw = normalizeKeywordQuery(cleanKw);
  const country = params.country.trim().toUpperCase();
  const language = (params.language || 'en').trim().toLowerCase().slice(0, 2);

  // Enforce plan tracked_keywords quota
  const plans = await loadPlanCatalog(params.supabase).catch(() => DEFAULT_PLAN_CATALOG);
  const plan = resolvePlanFromCatalog(plans, params.planId);
  const maxKeywords = plan.quotas.tracked_keywords ?? 25;

  const [{ count: existingCount }, { data: existingDup }, { data: researchRow }] = await Promise.all([
    params.supabase
      .from('tracked_keywords')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', params.organizationId),
    params.supabase
      .from('tracked_keywords')
      .select('*')
      .eq('website_id', params.websiteId)
      .ilike('keyword', cleanKw)
      .maybeSingle(),
    params.supabase
      .from('keyword_research_records')
      .select('monthly_volume')
      .eq('website_id', params.websiteId)
      .eq('normalized_keyword', normKw)
      .eq('country_database', country)
      .maybeSingle(),
  ]);

  if (!existingDup && (existingCount ?? 0) >= maxKeywords) {
    return {
      ok: false as const,
      statusCode: 402,
      error: `Tracked keyword limit reached (${existingCount}/${maxKeywords} on ${plan.name} plan). Upgrade your plan to track additional keywords.`,
    };
  }

  if (existingDup) {
    const { data: updated, error: updErr } = await params.supabase
      .from('tracked_keywords')
      .update({
        target_url: params.targetUrl?.trim() || existingDup.target_url,
        country,
        language,
        device: params.device,
        search_volume:
          researchRow?.monthly_volume !== null && researchRow?.monthly_volume !== undefined
            ? Number(researchRow.monthly_volume)
            : existingDup.search_volume,
      })
      .eq('id', existingDup.id)
      .select('*')
      .single();

    if (updErr || !updated) {
      return { ok: false as const, statusCode: 500, error: updErr?.message ?? 'Failed updating tracked keyword.' };
    }
    return { ok: true as const, trackedKeyword: updated, created: false };
  }

  const { data: inserted, error: insErr } = await params.supabase
    .from('tracked_keywords')
    .insert({
      organization_id: params.organizationId,
      website_id: params.websiteId,
      keyword: cleanKw,
      search_volume:
        researchRow?.monthly_volume !== null && researchRow?.monthly_volume !== undefined
          ? Number(researchRow.monthly_volume)
          : null,
      current_position: null,
      previous_position: null,
      position_change: null,
      target_url: params.targetUrl?.trim() || null,
      country,
      language,
      device: params.device,
      is_measured: false,
    })
    .select('*')
    .single();

  if (insErr || !inserted) {
    return { ok: false as const, statusCode: 500, error: insErr?.message ?? 'Failed adding tracked keyword.' };
  }

  return { ok: true as const, trackedKeyword: inserted, created: true };
}

export async function runRankCheckForKeywords(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  domain: string;
  keywordIds?: string[];
  preferredProvider?: SearchProviderId | 'auto';
  deps?: { fetchFn?: typeof fetch };
}) {
  let query = params.supabase
    .from('tracked_keywords')
    .select('*')
    .eq('website_id', params.websiteId)
    .order('updated_at', { ascending: false })
    .limit(15);

  if (params.keywordIds && params.keywordIds.length > 0) {
    query = query.in('id', params.keywordIds);
  }

  const { data: keywords, error: listErr } = await query;
  if (listErr) {
    return { ok: false as const, error: listErr.message, checks: [] as SerpRankCheckResult[] };
  }

  const targets = keywords ?? [];
  if (targets.length === 0) {
    return { ok: false as const, error: 'No tracked keywords found to check.', checks: [] as SerpRankCheckResult[] };
  }

  const checks: SerpRankCheckResult[] = [];
  let anyMeasured = false;
  let lastError: string | null = null;

  for (const row of targets) {
    const check = await checkSerpRankingWithProviders({
      request: {
        keyword: String(row.keyword),
        domain: params.domain,
        country: String(row.country ?? 'US'),
        language: String(row.language ?? 'en'),
        device: (row.device === 'mobile' ? 'mobile' : 'desktop') as 'desktop' | 'mobile',
      },
      preferredProvider: params.preferredProvider,
      supabase: params.supabase,
      websiteId: params.websiteId,
      deps: params.deps,
    });

    checks.push(check);
    const prevPos =
      row.current_position !== null && row.current_position !== undefined
        ? Number(row.current_position)
        : null;

    const newPos = check.measured ? check.organicPosition : prevPos;
    const positionDelta =
      check.measured && check.organicPosition !== null && prevPos !== null
        ? Number((prevPos - check.organicPosition).toFixed(1))
        : null;

    if (check.measured) anyMeasured = true;
    if (check.error) lastError = check.error;

    await params.supabase.from('rank_tracking_history').insert({
      organization_id: params.organizationId,
      website_id: params.websiteId,
      tracked_keyword_id: row.id,
      keyword: String(row.keyword),
      country: check.country,
      device: check.device,
      ranking_url: check.rankingUrl,
      organic_position: check.organicPosition,
      previous_position: prevPos,
      position_delta: positionDelta,
      serp_features_json: check.serpFeatures,
      provider_id: check.providerId,
      provider_label: check.providerLabel,
      is_measured: check.measured,
      measured_at: check.checkedAt,
      raw_metadata_json: check.rawMetadata ?? (check.error ? { error: check.error } : {}),
    });

    await params.supabase
      .from('tracked_keywords')
      .update({
        previous_position: check.measured ? prevPos : row.previous_position,
        current_position: newPos,
        position_change: positionDelta,
        ranking_url: check.measured ? check.rankingUrl : row.ranking_url,
        serp_features_json: check.measured ? check.serpFeatures : row.serp_features_json ?? [],
        provider_id: check.providerId,
        is_measured: check.measured,
        last_checked_at: check.checkedAt,
        last_error: check.error ?? null,
      })
      .eq('id', row.id);
  }

  return {
    ok: anyMeasured,
    measuredCount: checks.filter((c) => c.measured).length,
    totalChecked: checks.length,
    providerLabel: checks[0]?.providerLabel ?? 'Not connected',
    error: anyMeasured ? null : lastError,
    checks,
  };
}
