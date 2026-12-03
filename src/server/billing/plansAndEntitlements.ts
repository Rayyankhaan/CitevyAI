import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  PlanEntitlements,
  PlanTierId,
  SubscriptionPlanConfig,
  UsageMetricKey,
} from '@/src/types/rankpilot';

export type DbPlanId = SubscriptionPlanConfig['id'];

export const USAGE_METRIC_DEFINITIONS: Array<{
  metric: UsageMetricKey;
  label: string;
  unitLabel: string;
}> = [
  { metric: 'websites', label: 'Connected Websites', unitLabel: 'sites' },
  { metric: 'crawl_pages', label: 'Crawled Pages (Monthly)', unitLabel: 'pages' },
  { metric: 'ai_prompts', label: 'AI Visibility Prompts', unitLabel: 'prompts' },
  { metric: 'ai_provider_calls', label: 'AI Provider Runs', unitLabel: 'calls' },
  { metric: 'content_generations', label: 'Content Studio Generations', unitLabel: 'drafts' },
  { metric: 'competitors', label: 'Tracked Competitors', unitLabel: 'domains' },
  { metric: 'tracked_keywords', label: 'Tracked SEO Keywords', unitLabel: 'keywords' },
  { metric: 'reports', label: 'Generated Reports', unitLabel: 'reports' },
  { metric: 'api_requests', label: 'Developer API Requests', unitLabel: 'requests' },
  { metric: 'team_members', label: 'Team Seats', unitLabel: 'seats' },
  { metric: 'client_workspaces', label: 'Agency Client Workspaces', unitLabel: 'clients' },
  { metric: 'business_locations', label: 'Business Locations', unitLabel: 'locations' },
  { metric: 'autopilot_executions', label: 'AutoPilot Executions', unitLabel: 'actions' },
];

export function normalizeDbPlanId(raw: string | null | undefined): DbPlanId {
  const clean = (raw ?? 'free').trim().toLowerCase();
  if (clean === 'starter') return 'starter';
  if (clean === 'growth') return 'growth';
  if (clean === 'agency') return 'agency';
  if (clean === 'business_pro' || clean === 'business-pro') return 'business_pro';
  return 'free';
}

export function toUiPlanId(dbId: string | null | undefined): PlanTierId {
  const norm = normalizeDbPlanId(dbId);
  return norm === 'business_pro' ? 'business-pro' : norm;
}

export const DEFAULT_PLAN_CATALOG: SubscriptionPlanConfig[] = [
  {
    id: 'free',
    uiId: 'free',
    name: 'Free Audit',
    tagline: 'Diagnostic baseline',
    audience: 'Beginners & solo evaluation',
    monthlyPriceInr: 0,
    annualPriceInr: 0,
    monthlyPriceUsd: 0,
    annualPriceUsd: 0,
    trialDays: 0,
    gracePeriodDays: 3,
    highlighted: false,
    isActive: true,
    quotas: {
      websites: 1,
      crawl_pages: 50,
      ai_prompts: 5,
      ai_provider_calls: 15,
      content_generations: 10,
      competitors: 2,
      tracked_keywords: 25,
      reports: 2,
      api_requests: 0,
      team_members: 1,
      client_workspaces: 0,
      business_locations: 1,
      autopilot_executions: 5,
    },
    entitlements: {
      autoPilotCms: false,
      whiteLabelReports: false,
      developerApi: false,
      agencyMode: false,
      scheduledReports: false,
      overageAllowed: false,
    },
    features: [
      '1 website baseline',
      '50 crawl pages / month',
      '5 tracked AI prompts',
      'AI crawler robots.txt check',
    ],
  },
  {
    id: 'starter',
    uiId: 'starter',
    name: 'Starter',
    tagline: 'Focused search growth',
    audience: 'Small businesses & local shops',
    monthlyPriceInr: 499,
    annualPriceInr: 4790,
    monthlyPriceUsd: 9,
    annualPriceUsd: 86,
    trialDays: 7,
    gracePeriodDays: 7,
    highlighted: false,
    isActive: true,
    quotas: {
      websites: 1,
      crawl_pages: 500,
      ai_prompts: 25,
      ai_provider_calls: 100,
      content_generations: 25,
      competitors: 5,
      tracked_keywords: 150,
      reports: 10,
      api_requests: 0,
      team_members: 3,
      client_workspaces: 0,
      business_locations: 3,
      autopilot_executions: 30,
    },
    entitlements: {
      autoPilotCms: false,
      whiteLabelReports: false,
      developerApi: false,
      agencyMode: false,
      scheduledReports: true,
      overageAllowed: false,
    },
    features: [
      '1 website · 500 pages / month',
      '25 tracked AI prompts',
      '3 team seats · 3 locations',
      'GSC & GA4 telemetry sync',
    ],
  },
  {
    id: 'growth',
    uiId: 'growth',
    name: 'Growth',
    tagline: 'Autonomous AI visibility',
    audience: 'Growing businesses & D2C teams',
    monthlyPriceInr: 1499,
    annualPriceInr: 14390,
    monthlyPriceUsd: 29,
    annualPriceUsd: 278,
    trialDays: 14,
    gracePeriodDays: 7,
    highlighted: true,
    isActive: true,
    quotas: {
      websites: 3,
      crawl_pages: 2500,
      ai_prompts: 100,
      ai_provider_calls: 400,
      content_generations: 100,
      competitors: 15,
      tracked_keywords: 500,
      reports: 30,
      api_requests: 2500,
      team_members: 6,
      client_workspaces: 0,
      business_locations: 10,
      autopilot_executions: 150,
    },
    entitlements: {
      autoPilotCms: true,
      whiteLabelReports: false,
      developerApi: true,
      agencyMode: false,
      scheduledReports: true,
      overageAllowed: true,
    },
    features: [
      '3 websites · 2,500 pages / month',
      '100 tracked AI prompts',
      'AutoPilot CMS publishing',
      'Developer API (2,500 req/mo)',
    ],
  },
  {
    id: 'agency',
    uiId: 'agency',
    name: 'Agency',
    tagline: 'Multi-client command center',
    audience: 'SEO agencies & consultants',
    monthlyPriceInr: 3999,
    annualPriceInr: 38390,
    monthlyPriceUsd: 79,
    annualPriceUsd: 758,
    trialDays: 14,
    gracePeriodDays: 10,
    highlighted: false,
    isActive: true,
    quotas: {
      websites: 15,
      crawl_pages: 15000,
      ai_prompts: 500,
      ai_provider_calls: 2000,
      content_generations: 300,
      competitors: 50,
      tracked_keywords: 2500,
      reports: 150,
      api_requests: 25000,
      team_members: 15,
      client_workspaces: 15,
      business_locations: 50,
      autopilot_executions: 600,
    },
    entitlements: {
      autoPilotCms: true,
      whiteLabelReports: true,
      developerApi: true,
      agencyMode: true,
      scheduledReports: true,
      overageAllowed: true,
    },
    features: [
      '15 client workspaces & websites',
      '500 tracked AI prompts',
      'White-label branded PDF reports',
      'Developer API (25,000 req/mo)',
    ],
  },
  {
    id: 'business_pro',
    uiId: 'business-pro',
    name: 'Business Pro',
    tagline: 'Enterprise search autonomy',
    audience: 'Larger organizations & multi-location brands',
    monthlyPriceInr: 7999,
    annualPriceInr: 76790,
    monthlyPriceUsd: 149,
    annualPriceUsd: 1430,
    trialDays: 14,
    gracePeriodDays: 14,
    highlighted: false,
    isActive: true,
    quotas: {
      websites: 50,
      crawl_pages: 50000,
      ai_prompts: 2000,
      ai_provider_calls: 8000,
      content_generations: 1000,
      competitors: 150,
      tracked_keywords: 10000,
      reports: 500,
      api_requests: 100000,
      team_members: 50,
      client_workspaces: 50,
      business_locations: 200,
      autopilot_executions: 2500,
    },
    entitlements: {
      autoPilotCms: true,
      whiteLabelReports: true,
      developerApi: true,
      agencyMode: true,
      scheduledReports: true,
      overageAllowed: true,
    },
    features: [
      '50 websites · 50,000 pages / month',
      '2,000 tracked AI prompts',
      '200 business locations',
      'Dedicated API & 50 team seats',
    ],
  },
];

function mapDbPlanRow(row: Record<string, unknown>): SubscriptionPlanConfig {
  const dbId = normalizeDbPlanId(String(row.id ?? 'free'));
  const fallback = DEFAULT_PLAN_CATALOG.find((p) => p.id === dbId) ?? DEFAULT_PLAN_CATALOG[0];
  const rawQuotas = (row.quotas_json as Record<string, unknown> | undefined) ?? {};
  const rawEnt = (row.entitlements_json as Record<string, unknown> | undefined) ?? {};
  const rawFeatures = Array.isArray(row.features_json) ? row.features_json.map(String) : fallback.features;

  const mergedQuotas = { ...fallback.quotas };
  for (const def of USAGE_METRIC_DEFINITIONS) {
    if (typeof rawQuotas[def.metric] === 'number' && Number.isFinite(rawQuotas[def.metric])) {
      mergedQuotas[def.metric] = Number(rawQuotas[def.metric]);
    }
  }

  return {
    id: dbId,
    uiId: toUiPlanId(dbId),
    name: String(row.name ?? fallback.name),
    tagline: String(row.tagline ?? fallback.tagline),
    audience: String(row.audience ?? fallback.audience),
    monthlyPriceInr: Number(row.monthly_price_inr ?? fallback.monthlyPriceInr),
    annualPriceInr: Number(row.annual_price_inr ?? fallback.annualPriceInr),
    monthlyPriceUsd: Number(row.monthly_price_usd ?? fallback.monthlyPriceUsd),
    annualPriceUsd: Number(row.annual_price_usd ?? fallback.annualPriceUsd),
    trialDays: Number(row.trial_days ?? fallback.trialDays),
    gracePeriodDays: Number(row.grace_period_days ?? fallback.gracePeriodDays),
    highlighted: Boolean(row.highlighted ?? fallback.highlighted),
    isActive: Boolean(row.is_active ?? true),
    quotas: mergedQuotas,
    entitlements: {
      autoPilotCms: Boolean(rawEnt.autoPilotCms ?? fallback.entitlements.autoPilotCms),
      whiteLabelReports: Boolean(rawEnt.whiteLabelReports ?? fallback.entitlements.whiteLabelReports),
      developerApi: Boolean(rawEnt.developerApi ?? fallback.entitlements.developerApi),
      agencyMode: Boolean(rawEnt.agencyMode ?? fallback.entitlements.agencyMode),
      scheduledReports: Boolean(rawEnt.scheduledReports ?? fallback.entitlements.scheduledReports),
      overageAllowed: Boolean(rawEnt.overageAllowed ?? fallback.entitlements.overageAllowed),
    },
    features: rawFeatures,
  };
}

export async function loadPlanCatalog(supabase?: SupabaseClient | null): Promise<SubscriptionPlanConfig[]> {
  if (!supabase) return DEFAULT_PLAN_CATALOG;
  const { data, error } = await supabase
    .from('subscription_plans')
    .select('*')
    .eq('is_active', true)
    .order('sort_order', { ascending: true });

  if (error || !data || data.length === 0) {
    return DEFAULT_PLAN_CATALOG;
  }
  return data.map((row) => mapDbPlanRow(row as Record<string, unknown>));
}

export function resolvePlanFromCatalog(
  plans: SubscriptionPlanConfig[],
  rawPlanId: string | null | undefined
): SubscriptionPlanConfig {
  const dbId = normalizeDbPlanId(rawPlanId);
  return plans.find((p) => p.id === dbId) ?? DEFAULT_PLAN_CATALOG.find((p) => p.id === dbId) ?? DEFAULT_PLAN_CATALOG[0];
}

export function checkPlanEntitlement(
  plan: SubscriptionPlanConfig,
  feature: keyof PlanEntitlements,
  subscriptionStatus?: string | null
): { allowed: boolean; reason?: string } {
  if (subscriptionStatus === 'canceled') {
    return {
      allowed: false,
      reason: 'Subscription is canceled. Reactivate or select an active plan to use this capability.',
    };
  }
  if (!plan.entitlements[feature]) {
    const labelMap: Record<keyof PlanEntitlements, string> = {
      autoPilotCms: 'Autonomous CMS publishing',
      whiteLabelReports: 'White-label branded reporting',
      developerApi: 'Developer API access',
      agencyMode: 'Multi-client Agency Workspace',
      scheduledReports: 'Scheduled report delivery',
      overageAllowed: 'Pay-as-you-go overages',
    };
    return {
      allowed: false,
      reason: `${labelMap[feature]} is not included in the ${plan.name} plan. Upgrade your subscription to unlock this feature.`,
    };
  }
  return { allowed: true };
}

export function getPlanChargeMinorUnits(params: {
  plan: SubscriptionPlanConfig;
  billingCycle: 'monthly' | 'annual';
  currency: 'INR' | 'USD';
}): number {
  const major =
    params.currency === 'INR'
      ? params.billingCycle === 'annual'
        ? params.plan.annualPriceInr
        : params.plan.monthlyPriceInr
      : params.billingCycle === 'annual'
      ? params.plan.annualPriceUsd
      : params.plan.monthlyPriceUsd;
  return Math.max(0, Math.round(major * 100));
}
