import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as aeoAnalyzePost } from '@/app/api/aeo/analyze/route';
import { POST as aioRecsPost } from '@/app/api/aio/recommendations/route';
import { GET as aiPromptsGet } from '@/app/api/ai/prompts/route';
import { POST as aiVisibilityRunPost } from '@/app/api/ai/visibility/run/route';
import { POST as contentGeneratePost } from '@/app/api/content/generate/route';
import { POST as startCrawlPost } from '@/app/api/crawl/route';
import { POST as geoAnalyzePost } from '@/app/api/geo/analyze/route';
import { POST as aiWorkerPost } from '@/app/api/jobs/ai-worker/route';
import { POST as workerPost } from '@/app/api/jobs/crawl-worker/route';
import { POST as knowledgeExtractPost } from '@/app/api/knowledge/extract/route';
import { GET as landingAuditsGet } from '@/app/api/landing/audits/route';
import { POST as landingAuditPost } from '@/app/api/landing/audit/route';
import { POST as landingOptimizePost } from '@/app/api/landing/optimize/route';
import { PATCH as recommendationPatch } from '@/app/api/recommendations/[id]/route';
import { PATCH as checkpointPatch } from '@/app/api/seo/checkpoints/[id]/route';
import { GET as checkpointsGet, POST as checkpointsPost } from '@/app/api/seo/checkpoints/route';
import { GET as seoFindingsGet } from '@/app/api/seo/findings/route';
import { POST as strategyAnalyzePost } from '@/app/api/seo/strategy/analyze/route';
import { POST as strategyKeywordsPost } from '@/app/api/seo/strategy/keywords/route';
import { GET as strategyOppsGet } from '@/app/api/seo/strategy/opportunities/route';
import { GET as strategyPagesGet } from '@/app/api/seo/strategy/pages/route';
import { POST as strategyPlanPost } from '@/app/api/seo/strategy/plan/route';
import { startCrawlSchema, updateRecommendationStatusSchema } from '@/src/lib/validation/schemas';
import { crawlRateLimiter, enforceCrawlStartLimits } from '@/src/server/crawler/rateLimiter';

describe('Validation, Rate Limiting & API Security Guards', () => {
  beforeEach(() => {
    crawlRateLimiter.resetForTests();
  });

  it('validates crawl config bounds and recommendation transitions via Zod', () => {
    const validCrawl = startCrawlSchema.safeParse({
      websiteId: '11111111-1111-4111-8111-111111111111',
      maxPages: 30,
      maxDepth: 3,
    });
    expect(validCrawl.success).toBe(true);

    const invalidCrawl = startCrawlSchema.safeParse({
      websiteId: 'not-a-uuid',
      maxPages: 9999,
    });
    expect(invalidCrawl.success).toBe(false);

    expect(updateRecommendationStatusSchema.safeParse({ status: 'approved' }).success).toBe(true);
    expect(updateRecommendationStatusSchema.safeParse({ status: 'auto_published' }).success).toBe(false);
  });

  it('enforces per-domain cooldown and concurrent crawl caps per organization', () => {
    const orgId = 'org-test-1';
    expect(enforceCrawlStartLimits({ orgId, domain: 'example.com' }).ok).toBe(true);
    expect(enforceCrawlStartLimits({ orgId, domain: 'example.com' }).ok).toBe(true);

    // 3rd call within 2 minutes on same domain hits cooldown
    const cooldown = enforceCrawlStartLimits({ orgId, domain: 'example.com' });
    expect(cooldown.ok).toBe(false);

    // Concurrent crawl cap
    crawlRateLimiter.markCrawlStarted(orgId, 'job-1');
    crawlRateLimiter.markCrawlStarted(orgId, 'job-2');
    const concurrentBlocked = enforceCrawlStartLimits({ orgId, domain: 'other.com' });
    expect(concurrentBlocked.ok).toBe(false);

    crawlRateLimiter.markCrawlFinished(orgId, 'job-1');
    expect(enforceCrawlStartLimits({ orgId, domain: 'other.com' }).ok).toBe(true);
  });

  it('rejects unauthenticated or unauthorized requests across Phase 2 & Phase 3 API routes', async () => {
    // 1. POST /api/crawl without auth session (returns 401 or 503 when Supabase not configured)
    const crawlReq = new NextRequest('http://localhost:3000/api/crawl', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        websiteId: '11111111-1111-4111-8111-111111111111',
        maxPages: 10,
      }),
    });
    const crawlRes = await startCrawlPost(crawlReq);
    expect([401, 503]).toContain(crawlRes.status);

    // 2. GET /api/seo/findings rejects missing websiteId with 400
    const badFindingsReq = new NextRequest('http://localhost:3000/api/seo/findings');
    const badFindingsRes = await seoFindingsGet(badFindingsReq);
    expect(badFindingsRes.status).toBe(400);

    // 3. PATCH /api/recommendations/[id] rejects unauthenticated call with 401/503 and bad UUID with 400
    const badRecReq = new NextRequest('http://localhost:3000/api/recommendations/bad-id', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'approved' }),
    });
    const badRecRes = await recommendationPatch(badRecReq, {
      params: Promise.resolve({ id: 'bad-id' }),
    });
    expect(badRecRes.status).toBe(400);

    const unauthRecReq = new NextRequest(
      'http://localhost:3000/api/recommendations/11111111-1111-4111-8111-111111111111',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'approved' }),
      }
    );
    const unauthRecRes = await recommendationPatch(unauthRecReq, {
      params: Promise.resolve({ id: '11111111-1111-4111-8111-111111111111' }),
    });
    expect([401, 503]).toContain(unauthRecRes.status);

    // 4. Phase 3 endpoints reject unauthenticated requests & malformed payloads
    const sitePayload = JSON.stringify({ websiteId: '11111111-1111-4111-8111-111111111111' });
    const phase3Responses = await Promise.all([
      aiPromptsGet(new NextRequest('http://localhost:3000/api/ai/prompts')), // 400 missing websiteId
      aiVisibilityRunPost(
        new NextRequest('http://localhost:3000/api/ai/visibility/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: sitePayload,
        })
      ),
      geoAnalyzePost(
        new NextRequest('http://localhost:3000/api/geo/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: sitePayload,
        })
      ),
      aeoAnalyzePost(
        new NextRequest('http://localhost:3000/api/aeo/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: sitePayload,
        })
      ),
      aioRecsPost(
        new NextRequest('http://localhost:3000/api/aio/recommendations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: sitePayload,
        })
      ),
      contentGeneratePost(
        new NextRequest('http://localhost:3000/api/content/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            websiteId: '11111111-1111-4111-8111-111111111111',
            topic: 'Implants',
            format: 'SEO Article',
            targetUrl: '/implants',
          }),
        })
      ),
      knowledgeExtractPost(
        new NextRequest('http://localhost:3000/api/knowledge/extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: sitePayload,
        })
      ),
    ]);

    expect(phase3Responses[0].status).toBe(400);
    for (let i = 1; i < phase3Responses.length; i++) {
      expect([401, 503]).toContain(phase3Responses[i].status);
    }

    // 5. POST /api/jobs/crawl-worker & /api/jobs/ai-worker reject invalid bearer secret
    vi.stubEnv('CRON_SECRET', 'super-secret-cron-token-123456');
    const workerReq = new NextRequest('http://localhost:3000/api/jobs/crawl-worker', {
      method: 'POST',
      headers: { Authorization: 'Bearer wrong-token' },
    });
    const workerRes = await workerPost(workerReq);
    expect(workerRes.status).toBe(401);

    const aiWorkerReq = new NextRequest('http://localhost:3000/api/jobs/ai-worker', {
      method: 'POST',
      headers: { Authorization: 'Bearer wrong-token' },
    });
    const aiWorkerRes = await aiWorkerPost(aiWorkerReq);
    expect(aiWorkerRes.status).toBe(401);
    vi.unstubAllEnvs();

    // 6. Phase 4 SEO Strategy, Landing Page Intelligence & Checkpoint routes enforce validation & auth
    const phase4BadQueries = await Promise.all([
      strategyPagesGet(new NextRequest('http://localhost:3000/api/seo/strategy/pages')),
      strategyOppsGet(new NextRequest('http://localhost:3000/api/seo/strategy/opportunities')),
      landingAuditsGet(new NextRequest('http://localhost:3000/api/landing/audits')),
      checkpointsGet(new NextRequest('http://localhost:3000/api/seo/checkpoints')),
      checkpointPatch(
        new NextRequest('http://localhost:3000/api/seo/checkpoints/not-a-uuid', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'approve' }),
        }),
        { params: Promise.resolve({ id: 'not-a-uuid' }) }
      ),
    ]);
    for (const res of phase4BadQueries) {
      expect(res.status).toBe(400);
    }

    const phase4Unauth = await Promise.all([
      strategyAnalyzePost(
        new NextRequest('http://localhost:3000/api/seo/strategy/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: sitePayload,
        })
      ),
      strategyKeywordsPost(
        new NextRequest('http://localhost:3000/api/seo/strategy/keywords', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            websiteId: '11111111-1111-4111-8111-111111111111',
            keyword: 'dental implants',
            researchSource: 'Manual',
          }),
        })
      ),
      strategyPlanPost(
        new NextRequest('http://localhost:3000/api/seo/strategy/plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            websiteId: '11111111-1111-4111-8111-111111111111',
            pageName: 'Implants Guide',
            targetUrl: '/guides/implants',
          }),
        })
      ),
      landingAuditPost(
        new NextRequest('http://localhost:3000/api/landing/audit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            websiteId: '11111111-1111-4111-8111-111111111111',
            pageUrl: '/pricing',
          }),
        })
      ),
      landingOptimizePost(
        new NextRequest('http://localhost:3000/api/landing/optimize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            websiteId: '11111111-1111-4111-8111-111111111111',
            pageUrl: '/pricing',
            audience: 'SaaS leaders',
            offer: '14-day trial',
          }),
        })
      ),
      checkpointsPost(
        new NextRequest('http://localhost:3000/api/seo/checkpoints', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            websiteId: '11111111-1111-4111-8111-111111111111',
            affectedUrl: '/pricing',
            changeType: 'title_meta',
            originalValue: 'Old Title',
            proposedValue: 'New Title',
            reason: 'Align buyer keyword in title',
            evidence: ['Crawl check'],
            expectedOutcome: 'Measure CTR at 14d',
            measurementMetric: 'GSC clicks',
            rollbackCondition: 'Clicks drop >30%',
          }),
        })
      ),
    ]);
    for (const res of phase4Unauth) {
      expect([401, 503]).toContain(res.status);
    }
  });
});

