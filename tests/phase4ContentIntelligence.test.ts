import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as getApprovalsRoute, POST as postApprovalRoute } from '@/app/api/content/approvals/route';
import { GET as getBriefsRoute, POST as postBriefRoute } from '@/app/api/content/briefs/route';
import { GET as getCalendarRoute, POST as postCalendarRoute } from '@/app/api/content/calendar/route';
import { POST as postOptimizeRoute } from '@/app/api/content/optimize/route';
import { GET as getPerformanceRoute } from '@/app/api/content/performance/route';
import { GET as getPublishingRoute, POST as postPublishingRoute } from '@/app/api/content/publishing/route';
import { GET as getStrategyRoute, POST as postStrategyRoute } from '@/app/api/content/strategy/route';
import {
  contentApprovalSchema,
  contentGenerateSchema,
  createContentBriefSchema,
  optimizeContentSchema,
  publishContentSchema,
} from '@/src/lib/validation/schemas';
import { encryptConnectorSecrets } from '@/src/server/autopilot/cryptoAndHash';
import { buildDeterministicContentBrief } from '@/src/server/content/contentBriefService';
import { evaluateSeoContentOptimization } from '@/src/server/content/contentOptimizerService';
import { buildHonestContentPerformanceRows } from '@/src/server/content/contentPerformanceService';
import {
  publishDraftToCms,
  retryContentPublishingJob,
} from '@/src/server/content/contentPublishingService';
import { generateAndSaveContentDraft } from '@/src/server/content/contentService';
import { buildDeterministicContentStrategy } from '@/src/server/content/contentStrategyService';
import type { LookupFn } from '@/src/server/crawler/ssrfGuard';

const PUBLIC_LOOKUP: LookupFn = async () => [{ address: '93.184.216.34', family: 4 }];
const PRIVATE_LOOKUP: LookupFn = async () => [{ address: '127.0.0.1', family: 4 }];
const TEST_ENC_KEY = 'rankpilot-phase4-test-encryption-key-32bytes!';
const VALID_UUID = '11111111-1111-4111-8111-111111111111';

function createContentStatefulSupabaseDouble(seed?: {
  drafts?: Record<string, unknown>[];
  integrations?: Record<string, unknown>[];
  publishingJobs?: Record<string, unknown>[];
  versions?: Record<string, unknown>[];
  facts?: Record<string, unknown>[];
}) {
  const tables: Record<string, Record<string, unknown>[]> = {
    content_drafts: seed?.drafts ?? [],
    content_versions: seed?.versions ?? [],
    content_briefs: [],
    content_optimization_runs: [],
    content_publishing_jobs: seed?.publishingJobs ?? [],
    content_approvals: [],
    integrations: seed?.integrations ?? [],
    business_facts: seed?.facts ?? [],
    business_entities: [],
    crawled_pages: [{ id: 'cp-1', website_id: 'site-1', url: 'https://example.com/pricing', title: 'Pricing' }],
    audit_logs: [],
    organizations: [{ id: 'org-1', ai_monthly_spend_cents: 0, overage_policy: 'block' }],
    ai_provider_usage: [],
    usage_events: [],
    monthly_usage_rollups: [],
  };

  let seq = 1;

  function makeQuery(table: string) {
    const filters: Array<(r: Record<string, unknown>) => boolean> = [];
    let pendingOp: 'select' | 'insert' | 'update' = 'select';
    let payloadData: unknown = null;
    let isSingle = false;
    let isMaybeSingle = false;
    let maxRows: number | null = null;

    const api = {
      select() {
        return api;
      },
      insert(data: unknown) {
        pendingOp = 'insert';
        payloadData = data;
        return api;
      },
      update(data: unknown) {
        pendingOp = 'update';
        payloadData = data;
        return api;
      },
      eq(col: string, val: unknown) {
        filters.push((r) => r[col] === val);
        return api;
      },
      in(col: string, vals: unknown[]) {
        filters.push((r) => vals.includes(r[col]));
        return api;
      },
      order() {
        return api;
      },
      limit(n: number) {
        maxRows = n;
        return api;
      },
      single() {
        isSingle = true;
        return execute();
      },
      maybeSingle() {
        isMaybeSingle = true;
        return execute();
      },
      then<TResult1 = unknown, TResult2 = never>(
        onfulfilled?: ((value: { data: unknown; error: null }) => TResult1 | PromiseLike<TResult1>) | null,
        onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
      ) {
        return execute().then(onfulfilled ?? undefined, onrejected ?? undefined);
      },
    };

    async function execute(): Promise<{ data: unknown; error: null }> {
      const store = (tables[table] ??= []);

      if (pendingOp === 'insert') {
        const items = (Array.isArray(payloadData) ? payloadData : [payloadData]).map((raw) => ({
          id: `${table}-${seq++}`,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          ...(raw as Record<string, unknown>),
        }));
        store.push(...items);
        return { data: isSingle || isMaybeSingle ? items[0] ?? null : items, error: null };
      }

      if (pendingOp === 'update') {
        const matched = store.filter((r) => filters.every((f) => f(r)));
        for (const row of matched) {
          Object.assign(row, payloadData as Record<string, unknown>, { updated_at: new Date().toISOString() });
        }
        return { data: isSingle || isMaybeSingle ? matched[0] ?? null : matched, error: null };
      }

      let matched = store.filter((r) => filters.every((f) => f(r)));
      if (maxRows !== null) matched = matched.slice(0, maxRows);
      if (isSingle || isMaybeSingle) {
        return { data: matched[0] ?? null, error: null };
      }
      return { data: matched, error: null };
    }

    return api;
  }

  return {
    tables,
    from(table: string) {
      return makeQuery(table);
    },
  };
}

describe('Phase 4 Advanced Content Intelligence & Content Studio', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  describe('1. Content Strategy Engine (Evidence-Driven, Zero Fabrication)', () => {
    it('builds ranked content recommendations directly from real keywords, gaps, citations, and SEO findings', () => {
      const plans = buildDeterministicContentStrategy({
        website: {
          id: 'site-1',
          domain: 'cleandata-studio.vercel.app',
          business_name: 'CleanData Studio',
          industry: 'Data Engineering SaaS',
        },
        keywords: [
          {
            id: 'kw-1',
            keyword: 'automated csv schema validation',
            search_intent: 'Commercial',
            monthly_volume: null,
            keyword_difficulty: null,
            priority_score: 88,
            matching_page_urls: [],
          },
        ],
        clusters: [
          {
            id: 'cl-1',
            cluster_name: 'Data Sanitization',
            main_topic: 'CSV Cleaning Workflows',
            primary_keyword: 'csv data sanitization',
            primary_intent: 'Informational',
            supporting_keywords_json: ['deduplicate csv', 'schema linter'],
            matching_pages_json: [],
            missing_content_opportunities_json: ['Step-by-step schema linting guide'],
          },
        ],
        gaps: [
          {
            id: 'gap-1',
            gap_type: 'missing_comparison',
            severity: 'High',
            title: 'Missing CleanData vs Manual Excel comparison',
            topic: 'cleandata vs manual spreadsheets',
            target_url: null,
            competitor_domain: 'competitor-etl.io',
            recommended_page_type: 'comparison_page',
          },
        ],
        seoFindings: [
          {
            id: 'f-1',
            rule_id: 'thin-content',
            category: 'Content Quality',
            severity: 'High',
            title: 'Thin product page under 200 words',
            affected_url: '/features',
          },
        ],
        citationOpportunities: [
          {
            id: 'cit-1',
            opportunity_type: 'missing_direct_answer',
            title: 'Unanswered AI prompt on PII redaction',
            description: 'Add explicit PII handling specs for LLM citations',
            priority: 'High',
            target_url: '/security',
            related_prompts_json: ['Does CleanData Studio redact PII before CSV export?'],
          },
        ],
        crawledPages: [
          {
            url: 'https://cleandata-studio.vercel.app/features',
            title: 'Features',
            meta_description: null,
            word_count: 140,
            http_status: 200,
          },
        ],
      });

      expect(plans.length).toBeGreaterThanOrEqual(4);
      const types = new Set(plans.map((p) => p.recommendation_type));
      expect(types.has('comparison_page')).toBe(true);
      expect(types.has('faq_aeo_expansion')).toBe(true);
      expect(types.has('refresh_existing_page')).toBe(true);
      expect(plans.every((p) => p.evidence_sources_json.length > 0)).toBe(true);
    });
  });

  describe('2. Content Brief Generator', () => {
    it('builds structured H2/H3 outlines, internal links, schema suggestions, and competitor/citation context', () => {
      const brief = buildDeterministicContentBrief({
        domain: 'cleandata-studio.vercel.app',
        businessName: 'CleanData Studio',
        industry: 'Data Engineering',
        primaryKeyword: 'csv schema validation',
        secondaryKeywords: ['csv linting', 'null row detection'],
        searchIntent: 'Commercial',
        crawledPages: [
          { url: 'https://cleandata-studio.vercel.app/features', title: 'CSV Features' },
          { url: 'https://cleandata-studio.vercel.app/security', title: 'Security Overview' },
        ],
        competitorPages: [
          {
            url: 'https://competitor.example/csv-guide',
            competitor_domain: 'competitor.example',
            title: 'CSV Validator Guide',
            word_count: 1850,
          },
        ],
        citationOpportunities: [
          {
            title: 'AI Citation Gap on Schema Rules',
            description: 'Provide explicit JSON schema rule examples',
            target_url: '/guides/csv-schema-validation',
          },
        ],
        aeoQuestions: [{ question: 'How fast can CleanData validate 100k CSV rows?' }],
      });

      expect(brief.seoTitle.length).toBeGreaterThan(10);
      expect(brief.outlineJson.length).toBeGreaterThanOrEqual(4);
      expect(brief.internalLinkingSuggestions.length).toBe(2);
      expect(brief.schemaRecommendations.length).toBeGreaterThanOrEqual(1);
      expect(brief.questionsToAnswer).toContain('How fast can CleanData validate 100k CSV rows?');
      expect(brief.competitorObservations[0]).toContain('competitor.example');
      expect(brief.targetWordCount).toBe(1400);
    });
  });

  describe('3. SEO Content Optimizer & Anti-Stuffing Guardrails', () => {
    it('rewards well-structured natural content and detects duplicate URL overlap', () => {
      const strongBody = [
        '# Automated CSV Schema Validation Guide',
        '',
        '## Why Teams Validate Tabular Files Early',
        'Automated csv schema validation checks column types, encoding rules, and required constraints before ingestion into analytics warehouses.',
        'Teams working with customer imports or billing feeds often hit silent failures when stray commas, empty headers, or mismatched timestamps enter production tables.',
        'Using deterministic checks early prevents broken dashboards, failed ETL runs, and manual spreadsheet cleanup later in the reporting week.',
        'When analysts know every uploaded file complies with strict rules, engineering teams spend far less time debugging broken warehouse loads.',
        '',
        '## Key Rules for Production Pipelines',
        '- Enforce strict UTF-8 encoding and header normalization across every incoming file.',
        '- Detect malformed date formats early using deterministic type checks before loading.',
        '- Verify numeric columns reject currency symbols, trailing spaces, and unexpected null strings.',
        '- Review our [security documentation](/security) and [pricing plans](/pricing) for enterprise throughput limits.',
        '',
        '## How Engineering Teams Automate Daily Audits',
        'Connect your upload bucket or staging pipeline so every file runs through repeatable rules without writing brittle custom scripts.',
        'Keep audit logs attached to each dataset release so analysts know which rows passed verification cleanly and which records need remediation.',
        'Standardized lint reports allow product engineers and data operations specialists to resolve formatting drift before downstream syncs begin.',
        '',
        '![CSV Pipeline Diagram](https://cleandata-studio.vercel.app/diagram.png)',
        '',
        '```json',
        '{"@context":"https://schema.org","@type":"Article","headline":"Tabular File Rules"}',
        '```',
      ].join('\n');

      const result = evaluateSeoContentOptimization({
        title: 'Automated CSV Schema Validation Guide',
        metaTitle: 'Automated CSV Schema Validation Guide | CleanData',
        metaDescription:
          'Learn how automated CSV schema validation catches malformed columns, missing values, and encoding bugs before data enters your warehouse.',
        targetUrl: '/guides/csv-schema-validation',
        primaryKeyword: 'csv schema validation',
        secondaryKeywords: ['header normalization', 'encoding'],
        searchIntent: 'Informational',
        bodyMarkdown: strongBody,
        existingPages: [
          { url: 'https://cleandata-studio.vercel.app/blog/csv-schema-validation-tips', title: 'Automated CSV Schema Validation Guide' },
        ],
      });

      expect(result.stuffingWarning).toBe(false);
      expect(result.overallScore).toBeGreaterThanOrEqual(65);
      expect(result.duplicateRisk.hasOverlap).toBe(true);
    });

    it('explicitly penalizes keyword stuffing rather than rewarding repetition', () => {
      const stuffedText = Array.from({ length: 24 })
        .map(() => 'csv schema validation makes csv schema validation fast for csv schema validation teams.')
        .join(' ');

      const stuffedResult = evaluateSeoContentOptimization({
        title: 'csv schema validation',
        metaTitle: 'csv schema validation csv schema validation',
        metaDescription: 'csv schema validation',
        targetUrl: '/stuffed',
        primaryKeyword: 'csv schema validation',
        searchIntent: 'Informational',
        bodyMarkdown: stuffedText,
      });

      expect(stuffedResult.stuffingWarning).toBe(true);
      expect(stuffedResult.keywordDensityPct).toBeGreaterThan(3.5);
      const kwCheck = stuffedResult.checks.find((c) => c.id === 'keyword_coverage');
      expect(kwCheck?.status).toBe('fail');
      expect(stuffedResult.recommendations.some((r) => r.title.toLowerCase().includes('stuffing'))).toBe(true);
    });
  });

  describe('4. Multi-Provider AI Studio, Overwrite Protection & Versioning', () => {
    it('throws PROVIDER_NOT_CONFIGURED (503) when chosen AI provider has no server API key', async () => {
      vi.stubEnv('GEMINI_API_KEY', '');
      vi.stubEnv('OPENAI_API_KEY', '');
      vi.stubEnv('ANTHROPIC_API_KEY', '');

      const db = createContentStatefulSupabaseDouble();
      await expect(
        generateAndSaveContentDraft({
          supabase: db as never,
          organizationId: 'org-1',
          websiteId: 'site-1',
          userId: 'user-1',
          planId: 'growth',
          promptsLimit: 500,
          domain: 'example.com',
          businessName: 'Example Co',
          industry: 'SaaS',
          topic: 'Revenue Attribution Guide',
          format: 'SEO Article',
          targetUrl: '/guides/revenue-attribution',
          providerId: 'openai',
        })
      ).rejects.toMatchObject({
        code: 'PROVIDER_NOT_CONFIGURED',
        statusCode: 503,
      });
    });

    it('requires confirmOverwrite when regenerating over an existing non-empty draft', async () => {
      vi.stubEnv('OPENAI_API_KEY', 'sk-test-phase4-key');
      const db = createContentStatefulSupabaseDouble({
        drafts: [
          {
            id: 'draft-1',
            organization_id: 'org-1',
            website_id: 'site-1',
            topic: 'Revenue Attribution',
            title: 'Revenue Attribution',
            format: 'SEO Article',
            target_url: '/guides/attribution',
            body: 'Existing human-edited draft body that must not be silently overwritten.',
            status: 'draft',
            current_version: 1,
            metadata_json: {},
          },
        ],
      });

      await expect(
        generateAndSaveContentDraft({
          supabase: db as never,
          organizationId: 'org-1',
          websiteId: 'site-1',
          userId: 'user-1',
          planId: 'growth',
          promptsLimit: 500,
          domain: 'example.com',
          businessName: 'Example Co',
          industry: 'SaaS',
          topic: 'Revenue Attribution',
          format: 'SEO Article',
          targetUrl: '/guides/attribution',
          draftId: 'draft-1',
          action: 'generate',
          confirmOverwrite: false,
          providerId: 'openai',
        })
      ).rejects.toMatchObject({
        code: 'BAD_REQUEST',
        statusCode: 409,
      });
    });
  });

  describe('5. Honest Content Performance Module', () => {
    it('reports Unavailable when GSC/GA4 are not connected and shows real crawl + AI citation metrics', () => {
      const output = buildHonestContentPerformanceRows({
        drafts: [
          {
            id: 'd-1',
            title: 'Pricing Overview',
            target_url: '/pricing',
            status: 'published',
            optimization_score: 84,
            updated_at: '2026-12-01T00:00:00Z',
          },
        ],
        gscSnapshot: null,
        ga4Snapshot: null,
        crawledPages: [
          {
            url: 'https://example.com/pricing',
            http_status: 200,
            is_indexable: true,
            blocked_by_robots: false,
            crawled_at: '2026-12-02T00:00:00Z',
          },
        ],
        citationSources: [
          {
            source_url: 'https://example.com/pricing',
            cited_page_path: '/pricing',
            is_user_site: true,
            citation_count: 3,
          },
        ],
        optimizationRuns: [],
      });

      expect(output.telemetryStatus.gscConnected).toBe(false);
      expect(output.telemetryStatus.ga4Connected).toBe(false);
      expect(output.rows[0].gscAvailable).toBe(false);
      expect(output.rows[0].impressions).toBeNull();
      expect(output.rows[0].organicSessions).toBeNull();
      expect(output.rows[0].indexedStatus).toBe('Indexable (200 OK)');
      expect(output.rows[0].aiCitationCount).toBe(3);
      expect(output.rows[0].optimizationScore).toBe(84);
    });
  });

  describe('6. CMS Publishing Authorization, SSRF Blocking & Bounded Retries', () => {
    it('blocks unapproved drafts, missing confirmation, unconfigured CMS, and SSRF private IPs, while executing valid CMS dispatch & retries', async () => {
      vi.stubEnv('RANKPILOT_CREDENTIAL_ENCRYPTION_KEY', TEST_ENC_KEY);

      const encryptedWebhook = encryptConnectorSecrets(
        { authMode: 'bearer_token', webhookSecret: 'whsec_test_123', secretToken: 'cms-tok-123' },
        TEST_ENC_KEY
      );

      const db = createContentStatefulSupabaseDouble({
        drafts: [
          {
            id: 'draft-unapproved',
            organization_id: 'org-1',
            website_id: 'site-1',
            title: 'Draft Article',
            topic: 'Draft Topic',
            target_url: '/guides/draft-topic',
            body: '# Draft Article\n\nBody copy.',
            status: 'draft',
            metadata_json: {},
          },
          {
            id: 'draft-approved',
            organization_id: 'org-1',
            website_id: 'site-1',
            title: 'Approved Article',
            topic: 'Approved Topic',
            target_url: '/guides/approved-topic',
            body: '# Approved Article\n\nVerified editorial body.',
            status: 'approved',
            metadata_json: { metaDescription: 'Verified description.' },
          },
        ],
        integrations: [
          {
            id: 'int-wp-1',
            organization_id: 'org-1',
            website_id: 'site-1',
            provider: 'wordpress',
            status: 'connected',
            endpoint_url: 'https://cms.example.com/wp-json/wp/v2',
            encrypted_credentials: encryptedWebhook,
            adapter_metadata: { has_credentials: true },
          },
          {
            id: 'int-ssrf-1',
            organization_id: 'org-1',
            website_id: 'site-1',
            provider: 'webhook',
            status: 'connected',
            endpoint_url: 'https://internal.example.com/publish',
            encrypted_credentials: encryptedWebhook,
            adapter_metadata: { has_credentials: true },
          },
        ],
      });

      // Unconfirmed publish rejected
      const unconfirmed = await publishDraftToCms({
        supabase: db as never,
        organizationId: 'org-1',
        websiteId: 'site-1',
        userId: 'user-1',
        draftId: 'draft-approved',
        provider: 'wordpress',
        targetStatus: 'publish',
        userConfirmedPublish: false,
      });
      expect(unconfirmed.ok).toBe(false);
      expect(unconfirmed.statusCode).toBe(400);

      // Unapproved draft blocked
      const unapproved = await publishDraftToCms({
        supabase: db as never,
        organizationId: 'org-1',
        websiteId: 'site-1',
        userId: 'user-1',
        draftId: 'draft-unapproved',
        provider: 'wordpress',
        targetStatus: 'publish',
        userConfirmedPublish: true,
      });
      expect(unapproved.ok).toBe(false);
      expect(unapproved.statusCode).toBe(403);

      // Unconfigured CMS returns 422 Not connected
      const notConnected = await publishDraftToCms({
        supabase: db as never,
        organizationId: 'org-1',
        websiteId: 'site-1',
        userId: 'user-1',
        draftId: 'draft-approved',
        provider: 'shopify',
        targetStatus: 'draft',
        userConfirmedPublish: true,
      });
      expect(notConnected.ok).toBe(false);
      expect(notConnected.statusCode).toBe(422);

      // SSRF private lookup blocks webhook dispatch
      const ssrfBlocked = await publishDraftToCms({
        supabase: db as never,
        organizationId: 'org-1',
        websiteId: 'site-1',
        userId: 'user-1',
        draftId: 'draft-approved',
        provider: 'webhook',
        targetStatus: 'publish',
        userConfirmedPublish: true,
        lookupFn: PRIVATE_LOOKUP,
        encryptionKeyOverride: TEST_ENC_KEY,
      });
      expect(ssrfBlocked.ok).toBe(false);
      expect(ssrfBlocked.job?.job_status).toBe('failed');

      // Bounded retry succeeds when endpoint resolves cleanly
      const retrySuccess = await retryContentPublishingJob({
        supabase: db as never,
        userId: 'user-1',
        jobId: String(ssrfBlocked.job?.id),
        lookupFn: PUBLIC_LOOKUP,
        encryptionKeyOverride: TEST_ENC_KEY,
        transportFn: async () => ({
          status: 201,
          body: JSON.stringify({ id: 'remote-999', url: 'https://cms.example.com/approved-topic' }),
          headers: {},
        }),
      });
      expect(retrySuccess.ok).toBe(true);
      expect(retrySuccess.job?.remote_post_id).toBe('remote-999');
      expect(retrySuccess.job?.remote_url).toBe('https://cms.example.com/approved-topic');
      expect(retrySuccess.job?.attempt_count).toBe(2);
    });
  });

  describe('7. Validation Schemas & Protected API Route Boundaries', () => {
    it('validates Phase 4 Zod schemas cleanly', () => {
      expect(
        contentGenerateSchema.safeParse({
          websiteId: VALID_UUID,
          topic: 'Schema Guide',
          format: 'Comparison Article',
          targetUrl: '/guides/comparison',
          provider: 'anthropic',
          action: 'improve_readability',
        }).success
      ).toBe(true);

      expect(
        publishContentSchema.safeParse({
          websiteId: VALID_UUID,
          draftId: VALID_UUID,
          provider: 'webflow',
          targetStatus: 'scheduled',
          scheduledFor: new Date().toISOString(),
          userConfirmedPublish: true,
        }).success
      ).toBe(true);

      expect(
        createContentBriefSchema.safeParse({
          websiteId: VALID_UUID,
          primaryKeyword: 'ai visibility audit',
          searchIntent: 'Commercial',
        }).success
      ).toBe(true);

      expect(
        optimizeContentSchema.safeParse({
          websiteId: VALID_UUID,
          title: 'Test Page Guide',
          bodyMarkdown: 'Sample markdown body with enough editorial text to pass schema minimum length.',
        }).success
      ).toBe(true);

      expect(
        contentApprovalSchema.safeParse({
          websiteId: VALID_UUID,
          draftId: VALID_UUID,
          decision: 'approved',
        }).success
      ).toBe(true);
    });

    it('rejects unauthenticated or malformed requests with 400/401/503 (never 500)', async () => {
      const badQueryReq = new NextRequest('http://localhost/api/content/strategy?websiteId=not-a-uuid');
      const resBadStrat = await getStrategyRoute(badQueryReq);
      expect(resBadStrat.status).toBe(400);

      const unauthPostBrief = await postBriefRoute(
        new NextRequest('http://localhost/api/content/briefs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ websiteId: VALID_UUID, primaryKeyword: 'seo tool' }),
        })
      );
      expect([401, 503]).toContain(unauthPostBrief.status);

      const unauthGetBriefs = await getBriefsRoute(
        new NextRequest(`http://localhost/api/content/briefs?websiteId=${VALID_UUID}`)
      );
      expect([401, 503]).toContain(unauthGetBriefs.status);

      const unauthPostStrategy = await postStrategyRoute(
        new NextRequest('http://localhost/api/content/strategy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ websiteId: VALID_UUID }),
        })
      );
      expect([401, 503]).toContain(unauthPostStrategy.status);

      const unauthOptimize = await postOptimizeRoute(
        new NextRequest('http://localhost/api/content/optimize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            websiteId: VALID_UUID,
            title: 'Test Page Title',
            bodyMarkdown: 'Body content with sufficient length to verify auth boundary behavior cleanly.',
          }),
        })
      );
      expect([401, 503]).toContain(unauthOptimize.status);

      const unauthApprovals = await getApprovalsRoute(
        new NextRequest(`http://localhost/api/content/approvals?websiteId=${VALID_UUID}&draftId=${VALID_UUID}`)
      );
      expect([401, 503]).toContain(unauthApprovals.status);

      const unauthPostApproval = await postApprovalRoute(
        new NextRequest('http://localhost/api/content/approvals', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            websiteId: VALID_UUID,
            draftId: VALID_UUID,
            decision: 'approved',
          }),
        })
      );
      expect([401, 503]).toContain(unauthPostApproval.status);

      const unauthCalendar = await getCalendarRoute(
        new NextRequest(`http://localhost/api/content/calendar?websiteId=${VALID_UUID}`)
      );
      expect([401, 503]).toContain(unauthCalendar.status);

      const unauthPostCalendar = await postCalendarRoute(
        new NextRequest('http://localhost/api/content/calendar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind: 'campaign', websiteId: VALID_UUID, name: 'Q4' }),
        })
      );
      expect([401, 503]).toContain(unauthPostCalendar.status);

      const unauthPub = await getPublishingRoute(
        new NextRequest(`http://localhost/api/content/publishing?websiteId=${VALID_UUID}`)
      );
      expect([401, 503]).toContain(unauthPub.status);

      const unauthPostPub = await postPublishingRoute(
        new NextRequest('http://localhost/api/content/publishing', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            websiteId: VALID_UUID,
            draftId: VALID_UUID,
            provider: 'wordpress',
            targetStatus: 'draft',
            userConfirmedPublish: true,
          }),
        })
      );
      expect([401, 503]).toContain(unauthPostPub.status);

      const unauthPerf = await getPerformanceRoute(
        new NextRequest(`http://localhost/api/content/performance?websiteId=${VALID_UUID}`)
      );
      expect([401, 503]).toContain(unauthPerf.status);
    });
  });
});
