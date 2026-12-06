import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseAdminClient } from '@/src/lib/supabase/server';
import {
  DEFAULT_PLAN_CATALOG,
  USAGE_METRIC_DEFINITIONS,
  loadPlanCatalog,
  resolvePlanFromCatalog,
} from '@/src/server/billing/plansAndEntitlements';
import type {
  SubscriptionPlanConfig,
  UsageMetricKey,
  UsageMetricSummary,
  UsageOverviewPayload,
} from '@/src/types/rankpilot';

export interface QuotaConsumeResult {
  allowed: boolean;
  metric: UsageMetricKey;
  used: number;
  limit: number;
  remaining: number;
  overage: number;
  warningThresholdReached?: 80 | 100 | null;
}

export function currentUtcPeriodMonth(now = new Date()): string {
  return now.toISOString().slice(0, 7);
}

/**
 * Pure concurrency-safe in-memory quota lock store (also used directly in unit tests
 * to verify serialized race-free enforcement under Promise.all concurrency).
 */
export class InMemoryAtomicQuotaStore {
  private counters = new Map<string, number>();
  private overages = new Map<string, number>();
  private chains = new Map<string, Promise<void>>();

  async consume(params: {
    organizationId: string;
    metric: UsageMetricKey;
    units: number;
    limit: number;
    allowOverage?: boolean;
    periodMonth?: string;
  }): Promise<QuotaConsumeResult> {
    const period = params.periodMonth ?? currentUtcPeriodMonth();
    const lockKey = `${params.organizationId}:${period}:${params.metric}`;

    const prev = this.chains.get(lockKey) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.chains.set(lockKey, prev.then(() => gate));

    await prev;
    try {
      const current = this.counters.get(lockKey) ?? 0;
      const next = current + params.units;
      if (params.limit >= 0 && next > params.limit && !params.allowOverage) {
        return {
          allowed: false,
          metric: params.metric,
          used: current,
          limit: params.limit,
          remaining: Math.max(0, params.limit - current),
          overage: 0,
        };
      }

      let overage = 0;
      if (params.limit >= 0 && next > params.limit) {
        overage = Math.max(0, next - Math.max(params.limit, current));
        this.overages.set(lockKey, (this.overages.get(lockKey) ?? 0) + overage);
      }

      this.counters.set(lockKey, next);
      const pct = params.limit > 0 ? (next / params.limit) * 100 : 0;
      const warningThresholdReached = pct >= 100 ? 100 : pct >= 80 ? 80 : null;

      return {
        allowed: true,
        metric: params.metric,
        used: next,
        limit: params.limit,
        remaining: params.limit < 0 ? -1 : Math.max(0, params.limit - next),
        overage,
        warningThresholdReached,
      };
    } finally {
      release();
    }
  }
}

export async function consumeOrgQuota(params: {
  supabase: SupabaseClient;
  organizationId: string;
  metric: UsageMetricKey;
  units: number;
  planId: string;
  websiteId?: string | null;
  actorUserId?: string | null;
  sourceRoute?: string | null;
  allowOverageOverride?: boolean;
}): Promise<QuotaConsumeResult> {
  const plans = await loadPlanCatalog(params.supabase);
  const plan = resolvePlanFromCatalog(plans, params.planId);
  const limit = plan.quotas[params.metric] ?? 0;
  const allowOverage = params.allowOverageOverride ?? plan.entitlements.overageAllowed;

  const { data, error } = await params.supabase.rpc('consume_org_quota', {
    p_org_id: params.organizationId,
    p_metric: params.metric,
    p_units: Math.max(1, Math.round(params.units)),
    p_limit: limit,
    p_allow_overage: allowOverage,
    p_website_id: params.websiteId ?? null,
    p_actor_user_id: params.actorUserId ?? null,
    p_source_route: params.sourceRoute ?? null,
  });

  if (error || !data) {
    throw new Error(error?.message ?? 'Failed to verify and consume organization quota.');
  }

  const res = data as {
    allowed: boolean;
    used: number;
    limit: number;
    remaining?: number;
    overage: number;
  };

  const pct = res.limit > 0 ? (res.used / res.limit) * 100 : 0;
  const warningThresholdReached = pct >= 100 ? 100 : pct >= 80 ? 80 : null;

  if (warningThresholdReached && res.allowed) {
    try {
      const notifDb = createSupabaseAdminClient() ?? params.supabase;
      await notifDb.from('notifications').insert({
        organization_id: params.organizationId,
        category: 'quota_warning',
        severity: warningThresholdReached === 100 ? 'error' : 'warning',
        title:
          warningThresholdReached === 100
            ? `Monthly ${params.metric} quota reached (${res.used}/${res.limit})`
            : `Approaching ${params.metric} monthly quota (${Math.round(pct)}%)`,
        subtitle: allowOverage
          ? `Your workspace has consumed ${res.used} of ${res.limit} included ${params.metric}. Overages are tracked on your billing period.`
          : `Your workspace has consumed ${res.used} of ${res.limit} included ${params.metric}. Upgrade your plan to avoid interruptions.`,
        target_section: '/dashboard?section=billing',
      });
    } catch {
      // Notification creation must not fail quota consumption
    }
  }

  return {
    allowed: Boolean(res.allowed),
    metric: params.metric,
    used: Number(res.used ?? 0),
    limit: Number(res.limit ?? limit),
    remaining: Number(res.remaining ?? 0),
    overage: Number(res.overage ?? 0),
    warningThresholdReached,
  };
}

export async function getOrgUsageOverview(params: {
  supabase: SupabaseClient;
  organizationId: string;
  planId: string;
  periodMonth?: string;
}): Promise<UsageOverviewPayload> {
  const periodMonth = params.periodMonth ?? currentUtcPeriodMonth();
  const plans: SubscriptionPlanConfig[] = await loadPlanCatalog(params.supabase).catch(
    () => DEFAULT_PLAN_CATALOG
  );
  const plan = resolvePlanFromCatalog(plans, params.planId);

  const [
    { data: periodRow },
    { data: legacyRecords },
    { data: eventRows },
    { count: websiteCount },
    { count: memberCount },
    { count: clientCount },
    { count: locationCount },
    { count: competitorCount },
    { count: keywordCount },
  ] = await Promise.all([
    params.supabase
      .from('usage_periods')
      .select('counters_json, overage_json, overage_policy')
      .eq('organization_id', params.organizationId)
      .eq('period_month', periodMonth)
      .maybeSingle(),
    params.supabase
      .from('usage_records')
      .select('metric, quantity')
      .eq('organization_id', params.organizationId)
      .eq('period_month', periodMonth),
    params.supabase
      .from('usage_events')
      .select('id, metric, units, included_units, overage_units, source_route, created_at')
      .eq('organization_id', params.organizationId)
      .eq('period_month', periodMonth)
      .order('created_at', { ascending: false })
      .limit(25),
    params.supabase
      .from('websites')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', params.organizationId),
    params.supabase
      .from('organization_members')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', params.organizationId)
      .eq('status', 'active'),
    params.supabase
      .from('agency_clients')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', params.organizationId)
      .neq('status', 'archived'),
    params.supabase
      .from('business_locations')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', params.organizationId),
    params.supabase
      .from('competitors')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', params.organizationId),
    params.supabase
      .from('keyword_research_records')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', params.organizationId),
  ]);

  const counters = ((periodRow?.counters_json ?? {}) as Record<string, unknown>) || {};
  const overages = ((periodRow?.overage_json ?? {}) as Record<string, unknown>) || {};

  // Merge legacy usage_records counts (pages_crawled, ai_prompts, content_generations)
  const legacyTotals = new Map<string, number>();
  for (const row of legacyRecords ?? []) {
    const key = row.metric === 'pages_crawled' ? 'crawl_pages' : String(row.metric);
    legacyTotals.set(key, (legacyTotals.get(key) ?? 0) + Number(row.quantity ?? 0));
  }

  const liveCounts: Partial<Record<UsageMetricKey, number>> = {
    websites: websiteCount ?? 0,
    team_members: memberCount ?? 0,
    client_workspaces: clientCount ?? 0,
    business_locations: locationCount ?? 0,
    competitors: competitorCount ?? 0,
    tracked_keywords: keywordCount ?? 0,
  };

  const metrics: UsageMetricSummary[] = USAGE_METRIC_DEFINITIONS.map((def) => {
    const periodVal = Number(counters[def.metric] ?? 0);
    const legacyVal = legacyTotals.get(def.metric) ?? 0;
    const countVal = liveCounts[def.metric] ?? 0;
    const used = Math.max(periodVal, legacyVal, countVal);
    const limit = plan.quotas[def.metric] ?? 0;
    const overageUsed = Math.max(
      Number(overages[def.metric] ?? 0),
      limit >= 0 ? Math.max(0, used - limit) : 0
    );
    const includedUsed = Math.max(0, used - overageUsed);
    const percent = limit <= 0 ? (used > 0 ? 100 : 0) : Math.min(100, Math.round((used / limit) * 100));
    const status: UsageMetricSummary['status'] =
      limit === 0 && used === 0 ? 'ok' : used > limit ? 'exceeded' : percent >= 80 ? 'warning' : 'ok';

    return {
      metric: def.metric,
      label: def.label,
      used,
      limit,
      includedUsed,
      overageUsed,
      percent,
      status,
    };
  });

  return {
    periodMonth,
    overagePolicy: ((periodRow?.overage_policy as string) ?? 'block') as UsageOverviewPayload['overagePolicy'],
    metrics,
    recentEvents: (eventRows ?? []) as UsageOverviewPayload['recentEvents'],
  };
}
