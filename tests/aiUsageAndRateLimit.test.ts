import { beforeEach, describe, expect, it } from 'vitest';
import {
  assertOrgMonthlyAiQuota,
  checkAndConsumeOrgAiRateLimit,
  estimateTokenCostUsd,
  getPlanMonthlyContentLimit,
  resetOrgAiRateLimitsForTests,
} from '@/src/server/ai/pricingAndLimiter';
import { AiProviderError } from '@/src/server/ai/types';

describe('AI Token Accounting, Rate Limiter & Quota Controls', () => {
  beforeEach(() => {
    resetOrgAiRateLimitsForTests();
  });

  it('calculates non-negative token cost estimates accurately', () => {
    const cost = estimateTokenCostUsd('gemini-4-hydrogen', 1000, 500);
    expect(cost).toBeCloseTo(0.00045, 6);
    expect(estimateTokenCostUsd('gemini-4-hydrogen', 0, 0)).toBe(0);
  });

  it('enforces sliding-window per-organization rate limits cleanly', () => {
    const orgId = 'org-rate-1';
    for (let i = 0; i < 3; i++) {
      const check = checkAndConsumeOrgAiRateLimit(orgId, {
        windowMs: 10_000,
        maxRequestsPerWindow: 3,
        nowMs: 1_000_000 + i * 100,
      });
      expect(check.allowed).toBe(true);
    }

    const blocked = checkAndConsumeOrgAiRateLimit(orgId, {
      windowMs: 10_000,
      maxRequestsPerWindow: 3,
      nowMs: 1_001_000,
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);

    // After window expires, requests are allowed again
    const recovered = checkAndConsumeOrgAiRateLimit(orgId, {
      windowMs: 10_000,
      maxRequestsPerWindow: 3,
      nowMs: 1_015_000,
    });
    expect(recovered.allowed).toBe(true);
  });

  it('enforces monthly AI prompt and content generation quotas per plan', async () => {
    expect(getPlanMonthlyContentLimit('free')).toBe(10);
    expect(getPlanMonthlyContentLimit('growth')).toBe(100);

    const mockSupabase = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              eq: async () => ({
                data: [{ quantity: 4 }, { quantity: 1 }],
                error: null,
              }),
            }),
          }),
        }),
      }),
    };

    await expect(
      assertOrgMonthlyAiQuota({
        supabase: mockSupabase as never,
        organizationId: 'org-1',
        planId: 'free',
        promptsLimit: 5,
        metric: 'ai_prompts',
        requestedUnits: 1,
      })
    ).rejects.toMatchObject({
      code: 'QUOTA_EXCEEDED',
      statusCode: 429,
    });

    const allowed = await assertOrgMonthlyAiQuota({
      supabase: mockSupabase as never,
      organizationId: 'org-1',
      planId: 'starter',
      promptsLimit: 25,
      metric: 'ai_prompts',
      requestedUnits: 3,
    });
    expect(allowed).toEqual({ used: 5, limit: 25 });
    expect(AiProviderError).toBeDefined();
  });
});
