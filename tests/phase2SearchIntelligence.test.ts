import { afterEach, describe, expect, it } from 'vitest';
import { executeWebsiteCrawl } from '@/src/server/crawler/crawlerEngine';
import { compareCompetitorAgainstOwnSite } from '@/src/server/competitors/competitorService';
import {
  addTrackedKeywordSchema,
  overrideKeywordIntentSchema,
  runKeywordDiscoverySchema,
} from '@/src/lib/validation/schemas';
import { buildKeywordClusters } from '@/src/server/keywords/clusteringEngine';
import { synthesizeContentGapsAndOpportunities } from '@/src/server/keywords/gapAndOpportunityEngine';
import {
  classifyKeywordIntentHeuristic,
  classifyKeywordIntents,
} from '@/src/server/keywords/intentClassifier';
import { overrideKeywordIntent } from '@/src/server/keywords/keywordResearchService';
import { checkSerpRankingWithProviders } from '@/src/server/keywords/providers';
import {
  DataForSEOProvider,
  GoogleAutocompleteProvider,
  SerperProvider,
} from '@/src/server/keywords/providers/providerAdapters';
import { runRankCheckForKeywords } from '@/src/server/keywords/rankTrackingService';

const ORIGINAL_ENV = {
  DATAFORSEO_LOGIN: process.env.DATAFORSEO_LOGIN,
  DATAFORSEO_PASSWORD: process.env.DATAFORSEO_PASSWORD,
  SERPER_API_KEY: process.env.SERPER_API_KEY,
  SERPAPI_API_KEY: process.env.SERPAPI_API_KEY,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
};

afterEach(() => {
  process.env.DATAFORSEO_LOGIN = ORIGINAL_ENV.DATAFORSEO_LOGIN;
  process.env.DATAFORSEO_PASSWORD = ORIGINAL_ENV.DATAFORSEO_PASSWORD;
  process.env.SERPER_API_KEY = ORIGINAL_ENV.SERPER_API_KEY;
  process.env.SERPAPI_API_KEY = ORIGINAL_ENV.SERPAPI_API_KEY;
  process.env.GEMINI_API_KEY = ORIGINAL_ENV.GEMINI_API_KEY;
});

describe('Phase 2: Real Keyword Intelligence, Clustering, Competitor Gaps & Rank Tracking', () => {
  it('1. DataForSEO adapter parses real metrics & Google Autocomplete keeps unavailable metrics strictly null', async () => {
    process.env.DATAFORSEO_LOGIN = 'user@example.com';
    process.env.DATAFORSEO_PASSWORD = 'secret-password';

    const dfs = new DataForSEOProvider();
    expect(dfs.isConfigured()).toBe(true);

    const dfsRes = await dfs.discoverKeywords(
      {
        seedKeyword: 'data cleaning tool',
        domain: 'cleandata-studio.vercel.app',
        country: 'US',
        language: 'en',
      },
      {
        fetchFn: (async () =>
          new Response(
            JSON.stringify({
              status_code: 20000,
              tasks: [
                {
                  status_code: 20000,
                  result: [
                    {
                      items: [
                        {
                          keyword: 'data cleaning tool',
                          keyword_info: {
                            search_volume: 1900,
                            cpc: 4.35,
                            monthly_searches: [
                              { year: 2026, month: 1, search_volume: 1700 },
                              { year: 2026, month: 2, search_volume: 1900 },
                            ],
                          },
                          keyword_properties: { keyword_difficulty: 34 },
                          search_intent_info: { main_intent: 'commercial' },
                        },
                        {
                          keyword: 'free csv data cleaner',
                          keyword_info: { search_volume: null, cpc: null },
                          keyword_properties: { keyword_difficulty: null },
                          search_intent_info: { main_intent: 'transactional' },
                        },
                      ],
                    },
                  ],
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )) as typeof fetch,
      }
    );

    expect(dfsRes.ok).toBe(true);
    expect(dfsRes.metricsSupplied).toBe(true);
    expect(dfsRes.keywords).toHaveLength(2);
    expect(dfsRes.keywords[0]).toMatchObject({
      keyword: 'data cleaning tool',
      monthlyVolume: 1900,
      keywordDifficulty: 34,
      cpcUsd: 4.35,
      providerIntent: 'Commercial',
    });
    expect(dfsRes.keywords[0].trend).toHaveLength(2);
    // Missing metrics on second keyword remain strictly null, never invented
    expect(dfsRes.keywords[1].monthlyVolume).toBeNull();
    expect(dfsRes.keywords[1].keywordDifficulty).toBeNull();
    expect(dfsRes.keywords[1].cpcUsd).toBeNull();

    // Google Autocomplete returns live suggestions with strictly null volume/KD/CPC
    const autoProvider = new GoogleAutocompleteProvider();
    const autoRes = await autoProvider.discoverKeywords(
      {
        seedKeyword: 'subscription tracker',
        domain: 'subscription-x-ray.vercel.app',
        country: 'US',
        language: 'en',
      },
      {
        lookupFn: async () => [{ address: '142.250.190.46', family: 4 }],
        mockTransport: async () => ({
          status: 200,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify([
            'subscription tracker',
            ['subscription tracker app', 'best subscription tracker', 'subscription tracker pricing'],
          ]),
        }),
      }
    );

    expect(autoRes.ok).toBe(true);
    expect(autoRes.metricsSupplied).toBe(false);
    expect(autoRes.keywords.length).toBeGreaterThanOrEqual(3);
    for (const kw of autoRes.keywords) {
      expect(kw.monthlyVolume).toBeNull();
      expect(kw.keywordDifficulty).toBeNull();
      expect(kw.cpcUsd).toBeNull();
      expect(kw.trend).toBeNull();
    }
  });

  it('2. Intent classification distinguishes provider, heuristic, and user_override sources cleanly', async () => {
    delete process.env.GEMINI_API_KEY;

    expect(classifyKeywordIntentHeuristic('how to clean csv data')).toBe('Informational');
    expect(classifyKeywordIntentHeuristic('best subscription analytics software')).toBe('Commercial');
    expect(classifyKeywordIntentHeuristic('cleandata studio pricing plans')).toBe('Transactional');
    expect(classifyKeywordIntentHeuristic('cleandata studio login')).toBe('Navigational');

    const classified = await classifyKeywordIntents({
      keywords: [
        { keyword: 'csv deduplication tool', providerIntent: 'Commercial' },
        { keyword: 'how to normalize messy spreadsheet columns' },
      ],
      domain: 'cleandata-studio.vercel.app',
      businessName: 'CleanData Studio',
      useAi: false,
    });

    expect(classified.get('csv deduplication tool')?.intentSource).toBe('provider');
    expect(classified.get('csv deduplication tool')?.intent).toBe('Commercial');
    expect(classified.get('how to normalize messy spreadsheet columns')?.intentSource).toBe('heuristic');
    expect(classified.get('how to normalize messy spreadsheet columns')?.intent).toBe('Informational');

    // User override persists user_override & recalculates priority
    let updatedPayload: Record<string, unknown> | null = null;
    const mockSupabase = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: 'kw-1',
                  monthly_volume: 500,
                  keyword_difficulty: 20,
                  cpc_usd: 3.0,
                  is_stale: false,
                },
                error: null,
              }),
            }),
          }),
        }),
        update: (payload: Record<string, unknown>) => {
          updatedPayload = payload;
          return {
            eq: () => ({
              eq: () => ({
                select: () => ({
                  single: async () => ({ data: { id: 'kw-1', ...payload }, error: null }),
                }),
              }),
            }),
          };
        },
      }),
    };

    const overrideRes = await overrideKeywordIntent({
      supabase: mockSupabase as never,
      websiteId: '11111111-1111-4111-8111-111111111111',
      keywordId: '22222222-2222-4222-8222-222222222222',
      intent: 'Transactional',
    });

    expect(overrideRes.ok).toBe(true);
    expect(updatedPayload).toMatchObject({
      search_intent: 'Transactional',
      user_corrected_intent: 'Transactional',
      intent_source: 'user_override',
    });
  });

  it('3. Builds strictly non-overlapping semantic clusters matched against own crawled pages', () => {
    const clusters = buildKeywordClusters({
      keywords: [
        {
          keyword: 'csv data cleaning',
          searchIntent: 'Commercial',
          monthlyVolume: 1200,
          keywordDifficulty: 28,
          cpcUsd: 3.5,
          researchSource: 'Test',
          providerId: 'dataforseo',
        },
        {
          keyword: 'csv data cleaning pricing',
          searchIntent: 'Transactional',
          monthlyVolume: 300,
          keywordDifficulty: 18,
          cpcUsd: 4.1,
          researchSource: 'Test',
          providerId: 'dataforseo',
        },
        {
          keyword: 'how to automate csv data cleaning',
          searchIntent: 'Informational',
          monthlyVolume: 400,
          keywordDifficulty: 22,
          cpcUsd: null,
          researchSource: 'Test',
          providerId: 'dataforseo',
        },
        {
          keyword: 'recurring subscription audit',
          searchIntent: 'Commercial',
          monthlyVolume: 900,
          keywordDifficulty: 30,
          cpcUsd: 5.2,
          researchSource: 'Test',
          providerId: 'dataforseo',
        },
      ],
      ownPages: [
        {
          url: 'https://cleandata-studio.vercel.app/',
          title: 'CleanData Studio — CSV Data Cleaning & Normalization',
          metaDescription: 'Automated CSV data cleaning for analytics teams.',
          h1Texts: ['Clean messy CSV data in seconds'],
          wordCount: 420,
        },
      ],
    });

    expect(clusters.length).toBe(2);

    // Verify strict non-overlap across ALL clusters
    const seenTerms = new Set<string>();
    for (const c of clusters) {
      expect(seenTerms.has(c.primaryKeyword.toLowerCase())).toBe(false);
      seenTerms.add(c.primaryKeyword.toLowerCase());
      for (const s of c.supportingKeywords) {
        expect(seenTerms.has(s.toLowerCase())).toBe(false);
        seenTerms.add(s.toLowerCase());
      }
    }

    const csvCluster = clusters.find((c) => c.primaryKeyword.includes('csv'));
    const subCluster = clusters.find((c) => c.primaryKeyword.includes('subscription'));
    expect(csvCluster?.matchingPages.length).toBeGreaterThanOrEqual(1);
    expect(subCluster?.matchingPages.length).toBe(0);
    expect(subCluster?.missingContentOpportunities.length).toBeGreaterThan(0);
  });

  it('4. SSRF-hardened competitor crawl extracts page structure and blocks private IPs', async () => {
    // Private IP & restricted hostname SSRF protection checks
    const blockedLocal = await executeWebsiteCrawl({
      domain: 'internal.local',
      config: {
        maxPages: 2,
        maxDepth: 1,
        concurrency: 1,
        timeoutMs: 3000,
        userAgent: 'CitevyBot/1.0',
        respectRobotsTxt: false,
        checkExternalLinks: false,
      },
      lookupFn: async () => [{ address: '127.0.0.1', family: 4 }],
    });
    expect(blockedLocal.pages[0]?.httpStatus).toBe(0);
    expect(blockedLocal.pages[0]?.errorMessage).toMatch(/restricted|private|reserved|prohibited/i);

    const blockedPrivateIp = await executeWebsiteCrawl({
      domain: 'private-dns.example.com',
      config: {
        maxPages: 2,
        maxDepth: 1,
        concurrency: 1,
        timeoutMs: 3000,
        userAgent: 'CitevyBot/1.0',
        respectRobotsTxt: false,
        checkExternalLinks: false,
      },
      lookupFn: async () => [{ address: '127.0.0.1', family: 4 }],
    });
    expect(blockedPrivateIp.pages[0]?.httpStatus).toBe(0);
    expect(blockedPrivateIp.pages[0]?.errorMessage).toMatch(/restricted|private|reserved|prohibited|ssrf/i);

    // Public competitor crawl extraction
    const publicCrawl = await executeWebsiteCrawl({
      domain: 'subscription-x-ray.vercel.app',
      config: {
        maxPages: 2,
        maxDepth: 1,
        concurrency: 1,
        timeoutMs: 4000,
        userAgent: 'CitevyBot/1.0',
        respectRobotsTxt: false,
        checkExternalLinks: false,
      },
      lookupFn: async () => [{ address: '76.76.21.21', family: 4 }],
      mockTransport: async () => ({
        status: 200,
        headers: { 'content-type': 'text/html' },
        body: `<!doctype html><html><head>
          <title>Subscription X-Ray — Recurring Spend Audit & SaaS Tracking</title>
          <meta name="description" content="Uncover hidden SaaS subscriptions and track recurring billing anomalies." />
          <script type="application/ld+json">{"@context":"https://schema.org","@type":"SoftwareApplication","name":"Subscription X-Ray"}</script>
        </head><body>
          <h1>Track Every Recurring Subscription Automatically</h1>
          <h2>SaaS Spend Visibility & Renewal Alerts</h2>
          <p>${'subscription spend audit analytics recurring billing '.repeat(35)}</p>
        </body></html>`,
      }),
    });

    expect(publicCrawl.pagesCrawled).toBeGreaterThanOrEqual(1);
    expect(publicCrawl.pages[0].schemaTypes).toContain('SoftwareApplication');

    const comparison = compareCompetitorAgainstOwnSite({
      competitorId: 'comp-1',
      competitorDomain: 'subscription-x-ray.vercel.app',
      ownDomain: 'cleandata-studio.vercel.app',
      crawlResult: publicCrawl,
      ownPages: [
        {
          url: 'https://cleandata-studio.vercel.app/',
          http_status: 200,
          title: 'CleanData Studio',
          meta_description: null,
          h1_texts: ['Clean Data'],
          word_count: 90,
          schema_types: [],
        },
      ],
    });

    expect(comparison.extractedTopics.length).toBeGreaterThan(0);
    expect(comparison.gaps.some((g) => g.category === 'schema')).toBe(true);
  });

  it('5. Content Gap & Opportunity engine produces evidence-backed gaps & internal links', async () => {
    const synthesis = await synthesizeContentGapsAndOpportunities({
      ownDomain: 'cleandata-studio.vercel.app',
      businessName: 'CleanData Studio',
      industry: 'Data Analytics SaaS',
      ownPages: [
        {
          url: 'https://cleandata-studio.vercel.app/',
          httpStatus: 200,
          title: 'CleanData Studio',
          metaDescription: null,
          h1Texts: [],
          wordCount: 140,
          schemaTypes: [],
          internalLinksCount: 1,
        },
      ],
      competitorPages: [
        {
          competitorDomain: 'subscription-x-ray.vercel.app',
          url: 'https://subscription-x-ray.vercel.app/pricing',
          httpStatus: 200,
          title: 'Subscription Spend Audit Pricing & Enterprise Plans',
          metaDescription: 'Compare automated recurring audit tiers.',
          h1Texts: ['Recurring Spend Audit Pricing'],
          headings: [{ level: 2, text: 'Automated Invoice Parsing' }],
          wordCount: 680,
          schemaTypes: ['SoftwareApplication'],
          extractedTopics: ['recurring spend', 'invoice parsing'],
        },
      ],
      clusters: [
        {
          clusterName: 'Automated Csv Validation',
          mainTopic: 'Csv Validation',
          primaryKeyword: 'automated csv validation',
          normalizedPrimaryKeyword: 'automated csv validation',
          primaryIntent: 'Commercial',
          supportingKeywords: ['csv schema validation', 'bulk csv validator'],
          intentDistribution: { Commercial: 2, Informational: 1 },
          matchingPages: [],
          missingContentOpportunities: ['No matching page'],
          keywordCount: 3,
          priorityScore: 820,
        },
      ],
      useAi: false,
    });

    expect(synthesis.gaps.some((g) => g.gapType === 'weak_existing_page')).toBe(true);
    expect(
      synthesis.gaps.some(
        (g) =>
          (g.gapType === 'missing_topic' || g.gapType === 'missing_landing_page') &&
          g.sourcePages.some((sp) => sp.url.includes('subscription-x-ray.vercel.app'))
      )
    ).toBe(true);

    const clusterOpp = synthesis.opportunities.find(
      (o) => o.normalizedPrimaryKeyword === 'automated csv validation'
    );
    expect(clusterOpp).toBeDefined();
    expect(clusterOpp?.internalLinkSuggestions.some((l) => l.targetUrl === 'https://cleandata-studio.vercel.app/')).toBe(true);
  });

  it('6. Rank tracking returns Not connected when unconfigured and measures deltas when provider is active', async () => {
    delete process.env.DATAFORSEO_LOGIN;
    delete process.env.DATAFORSEO_PASSWORD;
    delete process.env.SERPER_API_KEY;
    delete process.env.SERPAPI_API_KEY;

    const unconfigured = await checkSerpRankingWithProviders({
      request: {
        keyword: 'data cleaning tool',
        domain: 'cleandata-studio.vercel.app',
        country: 'US',
        language: 'en',
        device: 'desktop',
      },
    });

    expect(unconfigured.ok).toBe(false);
    expect(unconfigured.measured).toBe(false);
    expect(unconfigured.providerLabel).toBe('Not connected');
    expect(unconfigured.organicPosition).toBeNull();

    // Now configure Serper and verify real delta calculation & history persistence
    process.env.SERPER_API_KEY = 'serper-test-key-123';
    const serper = new SerperProvider();
    expect(serper.isConfigured()).toBe(true);

    const insertedHistory: Array<Record<string, unknown>> = [];
    let updatedKeywordRow: Record<string, unknown> | null = null;

    const mockSupabase = {
      from: (table: string) => {
        if (table === 'tracked_keywords') {
          return {
            select: () => ({
              eq: () => ({
                order: () => ({
                  limit: async () => ({
                    data: [
                      {
                        id: 'tk-1',
                        keyword: 'csv cleaning platform',
                        country: 'US',
                        language: 'en',
                        device: 'desktop',
                        current_position: 9,
                        previous_position: null,
                        serp_features_json: [],
                      },
                    ],
                    error: null,
                  }),
                }),
              }),
            }),
            update: (payload: Record<string, unknown>) => {
              updatedKeywordRow = payload;
              return {
                eq: async () => ({ error: null }),
              };
            },
          };
        }
        if (table === 'rank_tracking_history') {
          return {
            insert: async (payload: Record<string, unknown>) => {
              insertedHistory.push(payload);
              return { error: null };
            },
          };
        }
        return {};
      },
    };

    const rankRes = await runRankCheckForKeywords({
      supabase: mockSupabase as never,
      organizationId: 'org-1',
      websiteId: 'site-1',
      domain: 'cleandata-studio.vercel.app',
      deps: {
        fetchFn: (async () =>
          new Response(
            JSON.stringify({
              organic: [
                { position: 1, link: 'https://other.com/' },
                { position: 4, link: 'https://cleandata-studio.vercel.app/features' },
              ],
              peopleAlsoAsk: [{ question: 'How to clean CSV files?' }],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )) as typeof fetch,
      },
    });

    expect(rankRes.ok).toBe(true);
    expect(rankRes.measuredCount).toBe(1);
    expect(insertedHistory[0]).toMatchObject({
      organic_position: 4,
      previous_position: 9,
      position_delta: 5, // moved from #9 to #4 -> +5 improvement
      ranking_url: 'https://cleandata-studio.vercel.app/features',
      is_measured: true,
    });
    expect(updatedKeywordRow).toMatchObject({
      previous_position: 9,
      current_position: 4,
      position_change: 5,
      is_measured: true,
    });
  });

  it('7. Enforces strict Zod validation for keyword research, intent overrides, and rank tracking inputs', () => {
    expect(
      runKeywordDiscoverySchema.safeParse({
        websiteId: 'not-a-uuid',
        seedKeyword: 'seo tool',
      }).success
    ).toBe(false);

    expect(
      runKeywordDiscoverySchema.safeParse({
        websiteId: '11111111-1111-4111-8111-111111111111',
        seedKeyword: 'a',
      }).success
    ).toBe(false);

    expect(
      overrideKeywordIntentSchema.safeParse({
        websiteId: '11111111-1111-4111-8111-111111111111',
        keywordId: '22222222-2222-4222-8222-222222222222',
        intent: 'InvalidIntent',
      }).success
    ).toBe(false);

    expect(
      addTrackedKeywordSchema.safeParse({
        websiteId: '11111111-1111-4111-8111-111111111111',
        keyword: 'ai visibility audit',
        country: 'US',
        device: 'mobile',
      }).success
    ).toBe(true);
  });
});
