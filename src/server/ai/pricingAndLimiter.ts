import type { SupabaseClient } from '@supabase/supabase-js';
import { AiProviderError, type AiFeatureCategory, type SupportedAiProviderId } from './types';

// Published reference estimates per 1M tokens (USD) for internal accounting only.
// When provider usageMetadata omits counts, recorded token/cost values remain 0.
const MODEL_PRICING_PER_1M: Record<string, { inputUsd: number; outputUsd: number }> = {
  'gemini-4-hydrogen': { inputUsd: 0.15, outputUsd: 0.60 },
  'gemini-4-neon': { inputUsd: 0.30, outputUsd: 1.20 },
  'gemini-4-carbon': { inputUsd: 1.25, outputUsd: 5.00 },
  'gemini-4-argon': { inputUsd: 2.00, outputUsd: 8.00 },
  'gemini-3-flash-preview': { inputUsd: 0.15, outputUsd: 0.60 },
  'gemini-3.1-pro-preview': { inputUsd: 1.25, outputUsd: 5.00 },
  'gemini-2.5-flash': { inputUsd: 0.15, outputUsd: 0.60 },
  'gemini-2.5-pro': { inputUsd: 1.25, outputUsd: 5.00 },
  'gpt-4o-mini': { inputUsd: 0.15, outputUsd: 0.60 },
  'gpt-4o': { inputUsd: 2.50, outputUsd: 10.00 },
  'gpt-4.1-mini': { inputUsd: 0.40, outputUsd: 1.60 },
  'claude-3-5-sonnet-latest': { inputUsd: 3.00, outputUsd: 15.00 },
  'claude-3-5-haiku-latest': { inputUsd: 0.80, outputUsd: 4.00 },
  sonar: { inputUsd: 1.00, outputUsd: 1.00 },
  'sonar-pro': { inputUsd: 3.00, outputUsd: 15.00 },
};

export const MAX_PROMPTS_PER_VISIBILITY_RUN = 25;

export function estimateTokenCostUsd(
  modelId: string,
  promptTokens: number,
  completionTokens: number
): number {
  const pricing = MODEL_PRICING_PER_1M[modelId] ?? MODEL_PRICING_PER_1M['gemini-4-hydrogen'];
  const inputCost = (Math.max(0, promptTokens) / 1_000_000) * pricing.inputUsd;
  const outputCost = (Math.max(0, completionTokens) / 1_000_000) * pricing.outputUsd;
  return Number((inputCost + outputCost).toFixed(6));
}

// Per-organization sliding-window rate limiter (server memory, resets per instance)
interface RateBucket {
  timestamps: number[];
}

const RATE_BUCKETS = new Map<string, RateBucket>();

export const DEFAULT_AI_RATE_LIMIT = {
  windowMs: 60_000,
  maxRequestsPerWindow: 24,
};

export function checkAndConsumeOrgAiRateLimit(
  organizationId: string,
  options?: { windowMs?: number; maxRequestsPerWindow?: number; nowMs?: number }
): { allowed: boolean; remaining: number; retryAfterMs: number } {
  const windowMs = options?.windowMs ?? DEFAULT_AI_RATE_LIMIT.windowMs;
  const maxRequests = options?.maxRequestsPerWindow ?? DEFAULT_AI_RATE_LIMIT.maxRequestsPerWindow;
  const now = options?.nowMs ?? Date.now();
  const cutoff = now - windowMs;

  const existing = RATE_BUCKETS.get(organizationId) ?? { timestamps: [] };
  const active = existing.timestamps.filter((t) => t > cutoff);

  if (active.length >= maxRequests) {
    const oldest = active[0] ?? now;
    const retryAfterMs = Math.max(1000, oldest + windowMs - now);
    RATE_BUCKETS.set(organizationId, { timestamps: active });
    return { allowed: false, remaining: 0, retryAfterMs };
  }

  active.push(now);
  RATE_BUCKETS.set(organizationId, { timestamps: active });
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - active.length),
    retryAfterMs: 0,
  };
}

export function resetOrgAiRateLimitsForTests() {
  RATE_BUCKETS.clear();
}

export function getPlanMonthlyContentLimit(planId: string): number {
  switch (planId) {
    case 'starter':
      return 25;
    case 'growth':
      return 100;
    case 'agency':
      return 300;
    case 'business_pro':
    case 'business-pro':
      return 1000;
    default:
      return 10;
  }
}

export async function assertOrgMonthlyAiQuota(params: {
  supabase: SupabaseClient;
  organizationId: string;
  planId: string;
  promptsLimit: number;
  metric: 'ai_prompts' | 'content_generations';
  requestedUnits: number;
  provider?: SupportedAiProviderId;
}): Promise<{ used: number; limit: number }> {
  const periodMonth = new Date().toISOString().slice(0, 7);
  const limit =
    params.metric === 'ai_prompts'
      ? Math.max(1, params.promptsLimit || 5)
      : getPlanMonthlyContentLimit(params.planId);

  const { data, error } = await params.supabase
    .from('usage_records')
    .select('quantity')
    .eq('organization_id', params.organizationId)
    .eq('metric', params.metric)
    .eq('period_month', periodMonth);

  if (error) {
    throw new AiProviderError({
      message: 'Failed to verify monthly AI quota.',
      code: 'UPSTREAM_ERROR',
      statusCode: 500,
      provider: params.provider ?? 'gemini',
    });
  }

  const used = (data ?? []).reduce((sum, r) => sum + Number(r.quantity ?? 0), 0);
  if (used + params.requestedUnits > limit) {
    const label = params.metric === 'ai_prompts' ? 'AI prompt sampling' : 'Content Studio generation';
    throw new AiProviderError({
      message: `Monthly ${label} quota exceeded (${used}/${limit} used this month on current plan).`,
      code: 'QUOTA_EXCEEDED',
      statusCode: 429,
      provider: params.provider ?? 'gemini',
    });
  }

  return { used, limit };
}

export async function recordAiUsageAndQuota(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId?: string | null;
  feature: AiFeatureCategory;
  provider: SupportedAiProviderId;
  modelId: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  latencyMs: number;
  status: 'success' | 'error' | 'rate_limited' | 'timeout';
  errorCode?: string | null;
  quotaMetric?: 'ai_prompts' | 'content_generations' | null;
  quotaUnits?: number;
}): Promise<void> {
  const periodMonth = new Date().toISOString().slice(0, 7);

  await params.supabase.from('ai_provider_usage').insert({
    organization_id: params.organizationId,
    website_id: params.websiteId ?? null,
    feature: params.feature,
    provider: params.provider,
    model_id: params.modelId,
    prompt_tokens: Math.max(0, Math.round(params.promptTokens)),
    completion_tokens: Math.max(0, Math.round(params.completionTokens)),
    total_tokens: Math.max(0, Math.round(params.totalTokens)),
    estimated_cost_usd: params.estimatedCostUsd,
    latency_ms: Math.max(0, Math.round(params.latencyMs)),
    status: params.status,
    error_code: params.errorCode ?? null,
  });

  if (params.quotaMetric && (params.quotaUnits ?? 0) > 0 && params.status === 'success') {
    await params.supabase.from('usage_records').insert({
      organization_id: params.organizationId,
      metric: params.quotaMetric,
      quantity: Math.round(params.quotaUnits ?? 1),
      period_month: periodMonth,
    });
  }
}
