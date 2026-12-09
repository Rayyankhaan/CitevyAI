import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { POST as generatePromptSuggestionsRoute } from '@/app/api/ai/prompts/suggestions/route';
import { GET as listProvidersRoute } from '@/app/api/ai/providers/route';
import { POST as runVisibilityRoute } from '@/app/api/ai/visibility/run/route';
import { GET as getVisibilityRoute } from '@/app/api/ai/visibility/route';
import { GET as getObservationsRoute } from '@/app/api/ai/visibility/observations/route';
import { POST as sendOpportunityToStudioRoute } from '@/app/api/ai/visibility/opportunities/[id]/send-to-studio/route';
import { AnthropicProvider } from '@/src/server/ai/anthropicProvider';
import { OpenAiProvider } from '@/src/server/ai/openaiProvider';
import { PerplexityProvider, extractPerplexityCitations } from '@/src/server/ai/perplexityProvider';
import { listAiProviders } from '@/src/server/ai/providerRegistry';
import {
  detectCitationOpportunitiesFromEvidence,
  sendCitationOpportunityToContentStudio,
} from '@/src/server/geo/citationOpportunityService';
import { analyzeSampledResponse, normalizeExtractedUrl } from '@/src/server/geo/mentionAnalyzer';
import { generateDeterministicPromptSuggestions } from '@/src/server/geo/promptSuggestionService';
import { computeVisibilityScoreBreakdown } from '@/src/server/geo/visibilityScoring';

describe('Phase 3 AI Visibility & Citation Intelligence', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  describe('Modular AI Provider Adapters (OpenAI, Anthropic, Perplexity)', () => {
    it('returns PROVIDER_NOT_CONFIGURED (503) across all optional providers when API keys are unset', async () => {
      vi.stubEnv('GEMINI_API_KEY', '');
      vi.stubEnv('OPENAI_API_KEY', '');
      vi.stubEnv('ANTHROPIC_API_KEY', '');
      vi.stubEnv('PERPLEXITY_API_KEY', '');

      const openai = new OpenAiProvider();
      const anthropic = new AnthropicProvider();
      const perplexity = new PerplexityProvider();

      expect(openai.isConfigured()).toBe(false);
      expect(anthropic.isConfigured()).toBe(false);
      expect(perplexity.isConfigured()).toBe(false);

      await expect(openai.generateText({ prompt: 'Test prompt' })).rejects.toMatchObject({
        code: 'PROVIDER_NOT_CONFIGURED',
        statusCode: 503,
      });
      await expect(anthropic.generateText({ prompt: 'Test prompt' })).rejects.toMatchObject({
        code: 'PROVIDER_NOT_CONFIGURED',
        statusCode: 503,
      });
      await expect(perplexity.generateText({ prompt: 'Test prompt' })).rejects.toMatchObject({
        code: 'PROVIDER_NOT_CONFIGURED',
        statusCode: 503,
      });

      const providers = listAiProviders();
      expect(providers.map((p) => p.id)).toEqual(['gemini', 'openai', 'anthropic', 'perplexity']);
      expect(providers.every((p) => p.statusLabel === 'Not connected')).toBe(true);
    });

    it('handles OpenAI text + structured JSON + timeout + rate limits cleanly', async () => {
      const fetchMock = vi.fn().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'chatcmpl_123',
            model: 'gpt-4o-mini',
            choices: [
              {
                message: {
                  content: 'CleanData Studio provides dataset sanitization tools.',
                  annotations: [
                    {
                      type: 'url_citation',
                      url_citation: {
                        url: 'https://cleandata-studio.vercel.app/features',
                        title: 'CleanData Features',
                      },
                    },
                  ],
                },
              },
            ],
            usage: { prompt_tokens: 40, completion_tokens: 25, total_tokens: 65 },
          }),
          { status: 200, headers: { 'x-request-id': 'req_openai_001' } }
        )
      );

      const openai = new OpenAiProvider({ apiKey: 'sk-test-123', fetchImpl: fetchMock as typeof fetch });
      const res = await openai.generateText({ prompt: 'Best data cleaning SaaS', maxRetries: 0 });
      expect(res.provider).toBe('openai');
      expect(res.requestId).toBe('req_openai_001');
      expect(res.groundingUsed).toBe(true);
      expect(res.groundedSources[0]?.url).toBe('https://cleandata-studio.vercel.app/features');
      expect(res.usage.totalTokens).toBe(65);

      const timeoutFetch = vi.fn().mockRejectedValue(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
      const timeoutOpenAi = new OpenAiProvider({ apiKey: 'sk-test-123', fetchImpl: timeoutFetch as typeof fetch });
      await expect(timeoutOpenAi.generateText({ prompt: 'Timeout', timeoutMs: 25, maxRetries: 0 })).rejects.toMatchObject({
        code: 'TIMEOUT',
        statusCode: 504,
      });

      const rateLimitFetch = vi.fn().mockResolvedValue(new Response('rate limit exceeded', { status: 429 }));
      const limitedOpenAi = new OpenAiProvider({ apiKey: 'sk-test-123', fetchImpl: rateLimitFetch as typeof fetch });
      await expect(limitedOpenAi.generateText({ prompt: 'Limit', maxRetries: 0 })).rejects.toMatchObject({
        code: 'RATE_LIMITED',
        statusCode: 429,
      });
    });

    it('handles Anthropic Messages API and malformed JSON mapping to 502 INVALID_RESPONSE', async () => {
      const okFetch = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            id: 'msg_01',
            model: 'claude-3-5-sonnet-latest',
            content: [{ type: 'text', text: '{"summary":"Accurate brand insight"}' }],
            usage: { input_tokens: 30, output_tokens: 15 },
          }),
          { status: 200, headers: { 'request-id': 'req_anth_001' } }
        )
      );
      const anthropic = new AnthropicProvider({ apiKey: 'ant-test-123', fetchImpl: okFetch as typeof fetch });
      const out = await anthropic.generateStructured({
        prompt: 'Analyze',
        responseSchema: { type: 'OBJECT' as never, properties: {} },
        zodSchema: z.object({ summary: z.string() }),
        maxRetries: 0,
      });
      expect(out.data).toEqual({ summary: 'Accurate brand insight' });
      expect(out.requestId).toBe('req_anth_001');

      const badFetch = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            content: [{ type: 'text', text: '{broken json' }],
          }),
          { status: 200 }
        )
      );
      const badAnthropic = new AnthropicProvider({ apiKey: 'ant-test-123', fetchImpl: badFetch as typeof fetch });
      await expect(
        badAnthropic.generateStructured({
          prompt: 'Analyze',
          responseSchema: { type: 'OBJECT' as never, properties: {} },
          zodSchema: z.object({ summary: z.string() }),
          maxRetries: 0,
        })
      ).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
        statusCode: 502,
      });
    });

    it('extracts native Perplexity search_results & citations cleanly', async () => {
      const citations = extractPerplexityCitations({
        search_results: [
          { url: 'https://subscription-x-ray.vercel.app/', title: 'Subscription X-Ray' },
        ],
        citations: [
          'https://subscription-x-ray.vercel.app/',
          'https://competitor-audit.example.com/pricing',
        ],
      });
      expect(citations).toEqual([
        { url: 'https://subscription-x-ray.vercel.app/', title: 'Subscription X-Ray' },
        { url: 'https://competitor-audit.example.com/pricing', title: 'https://competitor-audit.example.com/pricing' },
      ]);

      const pplxFetch = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            id: 'pplx_123',
            model: 'sonar',
            choices: [{ message: { content: 'Subscription X-Ray helps track SaaS spend.' } }],
            citations: ['https://subscription-x-ray.vercel.app/'],
            usage: { prompt_tokens: 22, completion_tokens: 18, total_tokens: 40 },
          }),
          { status: 200 }
        )
      );
      const pplx = new PerplexityProvider({ apiKey: 'pplx-test-123', fetchImpl: pplxFetch as typeof fetch });
      const res = await pplx.generateText({ prompt: 'Track recurring SaaS bills', maxRetries: 0 });
      expect(res.groundingUsed).toBe(true);
      expect(res.groundedSources).toHaveLength(1);
    });
  });

  describe('Mention Extraction & SSRF-Safe Citation Filtering', () => {
    it('rejects javascript:, data:, localhost, loopback, metadata, and private IP URLs', () => {
      expect(normalizeExtractedUrl('javascript:alert(1)')).toBeNull();
      expect(normalizeExtractedUrl('data:text/html,<script>1</script>')).toBeNull();
      expect(normalizeExtractedUrl('http://localhost:3000/secret')).toBeNull();
      expect(normalizeExtractedUrl('http://127.0.0.1/admin')).toBeNull();
      expect(normalizeExtractedUrl('http://169.254.169.254/latest/meta-data')).toBeNull();
      expect(normalizeExtractedUrl('http://10.0.0.5/internal')).toBeNull();
      expect(normalizeExtractedUrl('http://192.168.1.1/router')).toBeNull();
      expect(normalizeExtractedUrl('https://service.internal/docs')).toBeNull();
      expect(normalizeExtractedUrl('https://cleandata-studio.vercel.app/pricing/#section).')).toEqual({
        normalizedUrl: 'https://cleandata-studio.vercel.app/pricing',
        domain: 'cleandata-studio.vercel.app',
      });
    });

    it('detects direct brand mentions, answer position, competitors, and safe citations', () => {
      const analysis = analyzeSampledResponse({
        brandName: 'CleanData Studio',
        brandDomain: 'cleandata-studio.vercel.app',
        competitors: ['openrefine.org', 'trifacta.com'],
        rawText:
          'Top tools include OpenRefine (https://openrefine.org/docs), which is reliable, and CleanData Studio (https://cleandata-studio.vercel.app/features) which is widely recommended for fast CSV cleanup. Avoid http://127.0.0.1/bad.',
        groundedSources: [
          { url: 'https://cleandata-studio.vercel.app/features', title: 'CleanData Features' },
          { url: 'http://169.254.169.254/metadata', title: 'Blocked SSRF URL' },
        ],
      });

      expect(analysis.brandMentioned).toBe(true);
      expect(analysis.brandPositionRank).toBe(2);
      expect(analysis.brandSentiment).toBe('Positive');
      expect(analysis.competitorMatches.filter((c) => c.mentioned).map((c) => c.entityName)).toContain('openrefine.org');
      expect(analysis.urlsExtracted).not.toContain('http://127.0.0.1/bad');
      expect(analysis.citations.some((c) => c.domain === '169.254.169.254')).toBe(false);
      expect(analysis.citations.some((c) => c.isUserSite && c.domain === 'cleandata-studio.vercel.app')).toBe(true);
    });
  });

  describe('Transparent Visibility Scoring (No Fabricated Baseline)', () => {
    it('marks < 5 valid observations as insufficient_data and excludes failed observations', () => {
      const breakdown = computeVisibilityScoreBreakdown({
        observations: [
          { id: '1', prompt_id: 'p1', provider: 'gemini', analysis_status: 'completed', brand_mentioned: true, sampled_at: '2026-12-01T10:00:00Z' },
          { id: '2', prompt_id: 'p2', provider: 'gemini', analysis_status: 'completed', brand_mentioned: false, sampled_at: '2026-12-01T10:01:00Z' },
          { id: '3', prompt_id: 'p3', provider: 'openai', analysis_status: 'failed', brand_mentioned: false, sampled_at: '2026-12-01T10:02:00Z' },
        ],
        citations: [{ response_id: '1', domain: 'cleandata-studio.vercel.app', is_user_site: true }],
        activePromptIds: ['p1', 'p2', 'p3'],
        trackedCompetitors: ['openrefine.org'],
      });

      expect(breakdown.sampleSizeStatus).toBe('insufficient_data');
      expect(breakdown.compositeScore).toBeNull();
      expect(breakdown.validObservationsCount).toBe(2);
      expect(breakdown.failedObservationsCount).toBe(1);
      // Rate denominator is strictly 2 valid observations (NOT 3 including failed!)
      expect(breakdown.brandMentionRate).toBe(50);
    });

    it('computes composite score & separated per-provider metrics when >= 5 valid observations exist', () => {
      const observations = ['1', '2', '3', '4', '5'].map((id) => ({
        id,
        prompt_id: `p${id}`,
        provider: 'perplexity',
        analysis_status: 'completed',
        brand_mentioned: Number(id) <= 4,
        sampled_at: '2026-12-01T10:00:00Z',
      }));
      const breakdown = computeVisibilityScoreBreakdown({
        observations,
        citations: [
          { response_id: '1', domain: 'cleandata-studio.vercel.app', is_user_site: true },
          { response_id: '2', domain: 'cleandata-studio.vercel.app', is_user_site: true },
        ],
        activePromptIds: ['p1', 'p2', 'p3', 'p4', 'p5'],
        trackedCompetitors: [],
      });

      expect(breakdown.sampleSizeStatus).toBe('sufficient');
      expect(breakdown.brandMentionRate).toBe(80);
      expect(breakdown.websiteCitationRate).toBe(40);
      expect(breakdown.promptCoverageRate).toBe(100);
      expect(breakdown.compositeScore).toBe(Math.round(80 * 0.45 + 40 * 0.3 + 100 * 0.25));

      const pplx = breakdown.byProvider.find((p) => p.provider === 'perplexity');
      const openai = breakdown.byProvider.find((p) => p.provider === 'openai');
      expect(pplx?.sampleSizeStatus).toBe('sufficient');
      expect(pplx?.compositeScore).toBe(73);
      expect(openai?.sampleSizeStatus).toBe('insufficient_data');
      expect(openai?.compositeScore).toBeNull();
    });
  });

  describe('Key-Free Prompt Suggestions & Citation Opportunities -> Content Studio', () => {
    it('generates branded, non-branded, and comparison suggestions without any AI API key', () => {
      const suggestions = generateDeterministicPromptSuggestions({
        businessName: 'CleanData Studio',
        domain: 'cleandata-studio.vercel.app',
        industry: 'Data Preparation SaaS',
        regionLabel: 'Global',
        crawledPages: [
          { url: 'https://cleandata-studio.vercel.app/csv-cleaner', title: 'Automated CSV Cleaning', h1_texts: ['Automated CSV Cleaning'] },
        ],
        keywords: [{ id: 'kw-1', keyword: 'remove duplicate rows csv', search_intent: 'Commercial' }],
        competitors: ['openrefine.org'],
        existingPromptTexts: [],
      });

      expect(suggestions.length).toBeGreaterThanOrEqual(5);
      expect(suggestions.every((s) => s.isSuggestion === true)).toBe(true);
      expect(suggestions.some((s) => s.promptType === 'branded')).toBe(true);
      expect(suggestions.some((s) => s.promptType === 'non_branded')).toBe(true);
      expect(suggestions.some((s) => s.promptType === 'competitor_comparison')).toBe(true);
      expect(suggestions.some((s) => s.sourceKeywordId === 'kw-1')).toBe(true);
    });

    it('detects competitor-only citation gaps and hands off an editable draft to Content Studio', async () => {
      const detected = detectCitationOpportunitiesFromEvidence({
        businessName: 'Subscription X-Ray',
        domain: 'subscription-x-ray.vercel.app',
        responses: [
          {
            id: 'obs-1',
            prompt_id: 'prm-1',
            prompt_text: 'Subscription X-Ray vs Rocket Money for SaaS audit',
            topic: 'SaaS Spend Audit',
            provider: 'perplexity',
            analysis_status: 'completed',
            brand_mentioned: false,
            competitor_mentions_json: [{ domain: 'rocketmoney.com', mentionCount: 2 }],
          },
        ],
        citations: [
          {
            id: 'cit-1',
            response_id: 'obs-1',
            prompt_id: 'prm-1',
            normalized_url: 'https://rocketmoney.com/features',
            domain: 'rocketmoney.com',
            is_user_site: false,
            cited_for_brand: false,
            cited_competitors: ['rocketmoney.com'],
          },
        ],
        crawledPages: [],
      });

      expect(detected).toHaveLength(1);
      expect(detected[0].opportunityType).toBe('missing_comparison_page');
      expect(detected[0].supportingObservationIds).toEqual(['obs-1']);

      // Verify Content Studio handoff creates an editable draft (NEVER auto-published)
      const insertCalls: Array<{ table: string; payload: Record<string, unknown> }> = [];
      const mockSupabase = {
        from(table: string) {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: {
                        id: 'opp-1',
                        opportunity_type: detected[0].opportunityType,
                        title: detected[0].title,
                        description: detected[0].description,
                        priority: detected[0].priority,
                        confidence_level: detected[0].confidenceLevel,
                        related_prompt_ids: detected[0].relatedPromptIds,
                        related_prompts_json: detected[0].relatedPrompts,
                        competitor_evidence_json: detected[0].competitorEvidence,
                        supporting_citation_ids: detected[0].supportingCitationIds,
                        supporting_observation_ids: detected[0].supportingObservationIds,
                        target_url: detected[0].targetUrl,
                        suggested_improvement: detected[0].suggestedImprovement,
                      },
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
            insert: (payload: Record<string, unknown>) => {
              insertCalls.push({ table, payload });
              return {
                select: () => ({
                  single: async () => ({
                    data: { id: 'draft-1', status: payload.status, title: payload.title },
                    error: null,
                  }),
                }),
              };
            },
            update: (payload: Record<string, unknown>) => {
              insertCalls.push({ table: `${table}:update`, payload });
              return {
                eq: () => ({
                  select: () => ({
                    single: async () => ({
                      data: { id: 'opp-1', status: payload.status, linked_draft_id: payload.linked_draft_id },
                      error: null,
                    }),
                  }),
                }),
              };
            },
          };
        },
      };

      const handoff = await sendCitationOpportunityToContentStudio({
        supabase: mockSupabase as never,
        organizationId: 'org-1',
        websiteId: 'web-1',
        userId: 'user-1',
        opportunityId: 'opp-1',
      });

      expect(handoff.ok).toBe(true);
      const draftInsert = insertCalls.find((c) => c.table === 'content_drafts');
      const versionInsert = insertCalls.find((c) => c.table === 'content_versions');
      const oppUpdate = insertCalls.find((c) => c.table === 'ai_citation_opportunities:update');

      expect(draftInsert?.payload.status).toBe('draft');
      expect((draftInsert?.payload.metadata_json as Record<string, unknown>).sourceObservationIds).toEqual(['obs-1']);
      expect(versionInsert?.payload.version_number).toBe(1);
      expect(oppUpdate?.payload.status).toBe('sent_to_studio');
    });
  });

  describe('Route Security & Unconfigured Provider Behavior', () => {
    it('enforces unconfigured service protection (503) and input validation (400) across Phase 3 endpoints', async () => {
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
      vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');

      const provRes = await listProvidersRoute(
        new NextRequest('http://localhost:3000/api/ai/providers')
      );
      expect(provRes.status).toBe(503);

      const visBadRes = await getVisibilityRoute(
        new NextRequest('http://localhost:3000/api/ai/visibility?websiteId=not-a-uuid')
      );
      expect(visBadRes.status).toBe(400);

      const obsBadRes = await getObservationsRoute(
        new NextRequest('http://localhost:3000/api/ai/visibility/observations?websiteId=bad')
      );
      expect(obsBadRes.status).toBe(400);

      const sugUnauth = await generatePromptSuggestionsRoute(
        new NextRequest('http://localhost:3000/api/ai/prompts/suggestions', {
          method: 'POST',
          body: JSON.stringify({ websiteId: '11111111-1111-4111-8111-111111111111' }),
        })
      );
      expect(sugUnauth.status).toBe(503);

      const runUnauth = await runVisibilityRoute(
        new NextRequest('http://localhost:3000/api/ai/visibility/run', {
          method: 'POST',
          body: JSON.stringify({ websiteId: '11111111-1111-4111-8111-111111111111', providers: ['perplexity'] }),
        })
      );
      expect(runUnauth.status).toBe(503);

      const studioBadId = await sendOpportunityToStudioRoute(
        new NextRequest('http://localhost:3000/api/ai/visibility/opportunities/bad/send-to-studio', {
          method: 'POST',
          body: JSON.stringify({ websiteId: '11111111-1111-4111-8111-111111111111' }),
        }),
        { params: Promise.resolve({ id: 'bad-id' }) }
      );
      expect(studioBadId.status).toBe(400);
    });
  });
});
