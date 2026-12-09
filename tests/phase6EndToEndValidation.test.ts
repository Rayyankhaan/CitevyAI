import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as healthGet } from '@/app/api/health/route';
import { POST as aiWorkerPost } from '@/app/api/jobs/ai-worker/route';
import { POST as autopilotWorkerPost } from '@/app/api/jobs/autopilot-worker/route';
import { POST as crawlWorkerPost } from '@/app/api/jobs/crawl-worker/route';
import { GET as playgroundStatusGet } from '@/app/api/playground/status/route';
import { POST as razorpayWebhookPost } from '@/app/api/billing/webhooks/razorpay/route';
import { POST as stripeWebhookPost } from '@/app/api/billing/webhooks/stripe/route';
import { executeWebsiteCrawl } from '@/src/server/crawler/crawlerEngine';
import { analyzeCrawlResult } from '@/src/server/seo/seoAnalyzer';
import {
  executeAutoPilotAction,
  stageAutoPilotAction,
  transitionAutoPilotApproval,
} from '@/src/server/autopilot/executionService';
import {
  decryptConnectorSecrets,
  encryptConnectorSecrets,
} from '@/src/server/autopilot/cryptoAndHash';
import { claimAndProcessJobs, enqueueBackgroundJob } from '@/src/server/autopilot/jobQueueService';
import { runWebsiteMonitoringScan } from '@/src/server/autopilot/monitoringService';
import { createAutoPilotRule, evaluateRulesForEvents } from '@/src/server/autopilot/rulesEngine';
import { setKillSwitchState } from '@/src/server/autopilot/safetyService';
import {
  rollbackAutoPilotAction,
  verifyAutoPilotAction,
} from '@/src/server/autopilot/verificationAndRollbackService';
import {
  DEFAULT_PLAN_CATALOG,
  checkPlanEntitlement,
  resolvePlanFromCatalog,
} from '@/src/server/billing/plansAndEntitlements';
import { buildDeterministicContentBrief } from '@/src/server/content/contentBriefService';
import { generateAndSaveContentDraft } from '@/src/server/content/contentService';
import { executeVisibilitySamplingRun } from '@/src/server/geo/visibilityRunner';
import { InMemoryAtomicQuotaStore } from '@/src/server/usage/quotaService';

function createE2eStatefulDb() {
  const tables: Record<string, Record<string, unknown>[]> = {
    organizations: [
      {
        id: 'org-e2e-1',
        name: 'CleanData Studio Org',
        plan_id: 'growth',
        autopilot_require_approval: true,
        autopilot_min_confidence: 70,
        autopilot_global_enabled: true,
        autopilot_kill_switch_active: false,
        autopilot_kill_switch_reason: null,
        autopilot_kill_switch_at: null,
      },
    ],
    websites: [
      {
        id: 'site-e2e-1',
        organization_id: 'org-e2e-1',
        domain: 'cleandata-studio.vercel.app',
        business_name: 'CleanData Studio',
        industry: 'Data Analytics SaaS',
      },
    ],
    autopilot_safety_policies: [
      {
        id: 'pol-e2e-1',
        organization_id: 'org-e2e-1',
        website_id: 'site-e2e-1',
        emergency_stop_active: false,
        emergency_stop_reason: null,
        automation_enabled: true,
        monitored_engines: ['seo', 'keywords', 'ai_visibility', 'content', 'system'],
        monitoring_frequency: 'daily',
        auto_create_recommendations: true,
        auto_create_briefs: false,
        auto_schedule_approved_content: false,
        require_approval: true,
        min_approver_role: 'editor',
        min_confidence: 70,
        max_daily_executions: 25,
        allowed_action_types: [
          'seo_metadata',
          'title_description',
          'canonical_change',
          'robots_directive',
          'json_ld_schema',
          'faq_content_update',
          'internal_linking',
          'cms_content_update',
          'landing_page_copy',
          'create_recommendation',
          'create_content_brief',
          'generate_content_draft',
          'create_citation_opportunity',
          'create_notification',
          'schedule_content',
          'publish_cms_content',
          'trigger_recrawl',
          'generate_report',
        ],
        blocked_action_types: [],
        allowed_url_prefixes: [],
        block_overlapping_changes: false,
        require_safe_snapshot_for_rollback: true,
      },
    ],
    integrations: [],
    autopilot_rules: [],
    autopilot_rule_conditions: [],
    automation_event_log: [],
    automation_approvals: [],
    autopilot_actions: [],
    autopilot_executions: [],
    autopilot_verifications: [],
    autopilot_rollbacks: [],
    autopilot_audit_events: [],
    background_jobs: [],
    background_job_attempts: [],
    crawl_jobs: [],
    crawled_pages: [],
    seo_findings: [],
    seo_change_checkpoints: [],
    robots_analyses: [],
    sitemap_analyses: [],
    content_opportunities: [],
    rank_tracking: [],
    ai_citation_opportunities: [],
    ai_visibility_runs: [],
    content_drafts: [],
    content_briefs: [],
    content_calendar_items: [],
    content_publishing_jobs: [],
    recommendations: [],
    notifications: [],
    audit_logs: [],
  };

  let idSeq = 1;
  const nextId = (prefix: string) => `${prefix}-${idSeq++}`;

  function cloneRow(row: Record<string, unknown>) {
    return JSON.parse(JSON.stringify(row)) as Record<string, unknown>;
  }

  function makeQuery(table: string) {
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let orderCol: string | null = null;
    let orderAsc = true;
    let maxRows: number | null = null;
    let countHead = false;
    let pendingOp: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select';
    let writePayload: unknown = null;

    const execute = async () => {
      const store = (tables[table] ??= []);

      if (pendingOp === 'insert') {
        const rowsToInsert = (Array.isArray(writePayload) ? writePayload : [writePayload]).map((r) => {
          const item = { ...(r as Record<string, unknown>) };
          if (!item.id) item.id = nextId(table.slice(0, 4));
          if (!item.created_at) item.created_at = new Date().toISOString();
          if (!item.updated_at) item.updated_at = item.created_at;
          // Enforce real DB schema expectations for crawl_jobs & notifications & ai_citation_opportunities
          if (table === 'crawl_jobs' && ('max_pages' in item || 'max_depth' in item)) {
            throw new Error('Schema violation: crawl_jobs uses config_json, not max_pages/max_depth');
          }
          if (table === 'notifications' && ('body' in item || 'website_id' in item || item.severity === 'critical')) {
            throw new Error('Schema violation: notifications expects subtitle/target_section and info|warning|error|success');
          }
          if (table === 'ai_citation_opportunities' && 'recommended_action' in item) {
            throw new Error('Schema violation: ai_citation_opportunities expects suggested_improvement');
          }
          store.push(item);
          return cloneRow(item);
        });
        return {
          data: Array.isArray(writePayload) ? rowsToInsert : rowsToInsert[0],
          error: null,
        };
      }

      if (pendingOp === 'upsert') {
        const item = { ...(writePayload as Record<string, unknown>) };
        if (!item.id) item.id = nextId(table.slice(0, 4));
        const idx = store.findIndex(
          (r) => r.website_id === item.website_id && r.provider === item.provider
        );
        if (idx >= 0) store[idx] = { ...store[idx], ...item };
        else store.push(item);
        return { data: cloneRow(item), error: null };
      }

      const matched = store.filter((r) => filters.every((fn) => fn(r)));

      if (pendingOp === 'update') {
        const patch = writePayload as Record<string, unknown>;
        const updated: Record<string, unknown>[] = [];
        for (const row of matched) {
          Object.assign(row, patch, { updated_at: new Date().toISOString() });
          updated.push(cloneRow(row));
        }
        return { data: updated, error: null };
      }

      if (pendingOp === 'delete') {
        const toDelete = new Set(matched);
        tables[table] = store.filter((r) => !toDelete.has(r));
        return { data: matched.map(cloneRow), error: null };
      }

      let result = matched.map(cloneRow);
      if (orderCol) {
        const col = orderCol;
        result.sort((a, b) => {
          const av = String(a[col] ?? '');
          const bv = String(b[col] ?? '');
          return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
        });
      }
      if (maxRows !== null) {
        result = result.slice(0, maxRows);
      }
      if (countHead) {
        return { data: null, count: matched.length, error: null };
      }
      return { data: result, count: matched.length, error: null };
    };

    const builder: Record<string, unknown> = {
      select(_cols?: string, opts?: { count?: string; head?: boolean }) {
        if (opts?.head) countHead = true;
        return builder;
      },
      insert(payload: unknown) {
        pendingOp = 'insert';
        writePayload = payload;
        return builder;
      },
      upsert(payload: unknown) {
        pendingOp = 'upsert';
        writePayload = payload;
        return builder;
      },
      update(payload: unknown) {
        pendingOp = 'update';
        writePayload = payload;
        return builder;
      },
      delete() {
        pendingOp = 'delete';
        return builder;
      },
      eq(col: string, val: unknown) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      neq(col: string, val: unknown) {
        filters.push((r) => r[col] !== val);
        return builder;
      },
      in(col: string, vals: unknown[]) {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      gte(col: string, val: unknown) {
        filters.push((r) => String(r[col] ?? '') >= String(val));
        return builder;
      },
      lte(col: string, val: unknown) {
        filters.push((r) => String(r[col] ?? '') <= String(val));
        return builder;
      },
      lt(col: string, val: unknown) {
        filters.push((r) => String(r[col] ?? '') < String(val));
        return builder;
      },
      or() {
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orderCol = col;
        orderAsc = opts?.ascending !== false;
        return builder;
      },
      limit(n: number) {
        maxRows = n;
        return builder;
      },
      async maybeSingle() {
        const res = await execute();
        const rows = Array.isArray(res.data) ? res.data : res.data ? [res.data] : [];
        return { data: rows[0] ?? null, error: res.error };
      },
      async single() {
        const res = await execute();
        const rows = Array.isArray(res.data) ? res.data : res.data ? [res.data] : [];
        if (rows.length === 0) {
          return { data: null, error: { message: `No row returned for ${table}` } };
        }
        return { data: rows[0], error: null };
      },
      then(resolve: (value: unknown) => void, reject?: (err: unknown) => void) {
        return execute().then(resolve, reject);
      },
    };

    return builder;
  }

  return {
    tables,
    client: {
      from(table: string) {
        return makeQuery(table);
      },
      async rpc(fnName: string, args: Record<string, unknown>) {
        if (fnName === 'claim_next_background_jobs') {
          const types = (args.p_job_types as string[]) ?? [];
          const limit = Number(args.p_limit ?? 5);
          const workerId = String(args.p_worker_id ?? 'worker');
          const nowIso = new Date().toISOString();
          const claimed: Record<string, unknown>[] = [];
          for (const job of tables.background_jobs) {
            if (claimed.length >= limit) break;
            if (job.status !== 'queued') continue;
            if (!types.includes(String(job.job_type))) continue;
            if (String(job.run_after ?? '') > nowIso) continue;
            const org = tables.organizations.find((o) => o.id === job.organization_id);
            const pol = tables.autopilot_safety_policies.find((p) => p.website_id === job.website_id);
            if (org?.autopilot_kill_switch_active || pol?.emergency_stop_active) continue;
            job.status = 'running';
            job.locked_by = workerId;
            job.locked_at = nowIso;
            job.attempts = Number(job.attempts ?? 0) + 1;
            claimed.push(cloneRow(job));
          }
          return { data: claimed, error: null };
        }
        return { data: null, error: { message: `Unknown RPC ${fnName}` } };
      },
    } as unknown as SupabaseClient,
  };
}

describe('Phase 6 — Production Activation, Security & End-to-End Platform Validation', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('1. Enforces secret boundaries, CRON_SECRET fail-closed worker auth, and webhook fail-closed behavior', async () => {
    vi.stubEnv('CRON_SECRET', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');

    // Health and Playground status report non-secret truth
    const healthRes = await healthGet();
    expect(healthRes.status).toBe(200);
    const healthJson = await healthRes.json();
    expect(healthJson.environment.supabaseConfigured).toBe(false);
    expect(healthJson.environment.cronSecretConfigured).toBe(false);

    const statusRes = await playgroundStatusGet(
      new NextRequest('https://citevy.ai/api/playground/status')
    );
    expect(statusRes.status).toBe(200);
    const statusJson = await statusRes.json();
    expect(statusJson.nodeStatuses.website.status).toBe('not_configured');
    expect(statusJson.nodeStatuses.ai_visibility.status).toBe('not_configured');

    // Workers fail closed when CRON_SECRET is missing (503) or mismatched (401)
    for (const handler of [aiWorkerPost, autopilotWorkerPost, crawlWorkerPost]) {
      const noSecret = await handler(
        new NextRequest('https://citevy.ai/api/jobs/worker', { method: 'POST' })
      );
      expect(noSecret.status).toBe(503);
    }

    vi.stubEnv('CRON_SECRET', 'super-secure-cron-secret-value-123');
    for (const handler of [aiWorkerPost, autopilotWorkerPost, crawlWorkerPost]) {
      const badBearer = await handler(
        new NextRequest('https://citevy.ai/api/jobs/worker', {
          method: 'POST',
          headers: { authorization: 'Bearer wrong-token' },
        })
      );
      expect(badBearer.status).toBe(401);
    }

    // Payment webhooks fail closed when signing secrets are absent
    vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', '');
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', '');
    const rzRes = await razorpayWebhookPost(
      new NextRequest('https://citevy.ai/api/billing/webhooks/razorpay', {
        method: 'POST',
        body: '{}',
      })
    );
    expect([400, 401, 503]).toContain(rzRes.status);

    const stRes = await stripeWebhookPost(
      new NextRequest('https://citevy.ai/api/billing/webhooks/stripe', {
        method: 'POST',
        body: '{}',
      })
    );
    expect([400, 401, 503]).toContain(stRes.status);
  });

  it('2. Crawls real HTML via SSRF-hardened crawler, parses metadata/schema, and generates real SEO findings', async () => {
    const htmlHome = `<!doctype html>
      <html lang="en">
        <head>
          <title>CleanData</title>
          <script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"CleanData Studio"}</script>
        </head>
        <body>
          <h1>CleanData Studio</h1>
          <a href="/pricing">Pricing</a>
          <a href="/broken">Broken</a>
        </body>
      </html>`;

    const crawlResult = await executeWebsiteCrawl({
      domain: 'cleandata-studio.vercel.app',
      config: {
        maxPages: 5,
        maxDepth: 2,
        concurrency: 2,
        timeoutMs: 8000,
        userAgent: 'CitevyBot/1.0',
        respectRobotsTxt: true,
        checkExternalLinks: false,
      },
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      delayFn: async () => {},
      mockTransport: async ({ url }: { url: string }) => {
        if (url.endsWith('/robots.txt')) {
          return {
            status: 200,
            headers: { 'content-type': 'text/plain' },
            body: 'User-agent: *\nAllow: /\nSitemap: https://cleandata-studio.vercel.app/sitemap.xml\n',
          };
        }
        if (url.endsWith('/sitemap.xml')) {
          return {
            status: 200,
            headers: { 'content-type': 'application/xml' },
            body: '<urlset><url><loc>https://cleandata-studio.vercel.app/</loc></url></urlset>',
          };
        }
        if (url.endsWith('/pricing')) {
          return {
            status: 200,
            headers: { 'content-type': 'text/html' },
            body: '<html><head><title>Pricing | CleanData Studio SaaS</title><meta name="description" content="Transparent pricing for CleanData Studio teams." /></head><body><h1>Pricing</h1></body></html>',
          };
        }
        if (url.endsWith('/broken')) {
          return {
            status: 404,
            headers: { 'content-type': 'text/html' },
            body: '<html><body>Not found</body></html>',
          };
        }
        return {
          status: 200,
          headers: { 'content-type': 'text/html' },
          body: htmlHome,
        };
      },
    });

    expect(crawlResult.pagesCrawled).toBeGreaterThanOrEqual(2);
    expect(crawlResult.robots.found).toBe(true);
    expect(crawlResult.sitemaps.length).toBeGreaterThanOrEqual(1);

    const seoAnalysis = analyzeCrawlResult(crawlResult);
    expect(seoAnalysis.overallScoreOrNull).not.toBeNull();
    expect(seoAnalysis.overallScoreOrNull!).toBeGreaterThanOrEqual(0);
    expect(seoAnalysis.overallScoreOrNull!).toBeLessThanOrEqual(100);
    expect(seoAnalysis.findings.length).toBeGreaterThan(0);
    // Missing meta description on homepage + 404 /broken must be captured honestly
    expect(
      seoAnalysis.findings.some(
        (f) => f.title.toLowerCase().includes('description') || (f.affectedUrl ?? '').includes('/broken')
      )
    ).toBe(true);
  });

  it('3. Fails gracefully when AI provider credentials are absent without fabricating visibility or content', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('OPENAI_API_KEY', '');
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    vi.stubEnv('PERPLEXITY_API_KEY', '');

    const db = createE2eStatefulDb();
    await expect(
      generateAndSaveContentDraft({
        supabase: db.client,
        organizationId: 'org-e2e-1',
        websiteId: 'site-e2e-1',
        userId: 'user-e2e-1',
        planId: 'growth',
        promptsLimit: 100,
        domain: 'cleandata-studio.vercel.app',
        businessName: 'CleanData Studio',
        industry: 'Data Analytics SaaS',
        topic: 'Automated SQL Data Quality Guide',
        format: 'SEO Article',
        targetUrl: '/guides/sql-quality',
      })
    ).rejects.toThrow(/not connected|API key/i);

    // Deterministic brief builder still works cleanly without external LLM keys
    const brief = buildDeterministicContentBrief({
      domain: 'cleandata-studio.vercel.app',
      businessName: 'CleanData Studio',
      industry: 'Data Analytics SaaS',
      primaryKeyword: 'sql data quality monitoring',
      secondaryKeywords: ['schema drift alerts'],
      searchIntent: 'Commercial',
      targetUrl: '/guides/sql-quality',
      crawledPages: [],
      competitorPages: [],
      citationOpportunities: [],
      aeoQuestions: [],
    });
    expect(brief.seoTitle).toContain('sql data quality monitoring');
    expect(brief.outlineJson.length).toBeGreaterThan(0);

    // AI visibility run fails gracefully & updates run row rather than fabricating citations
    const { data: runRow } = await db.client
      .from('ai_visibility_runs')
      .insert({
        organization_id: 'org-e2e-1',
        website_id: 'site-e2e-1',
        status: 'queued',
      })
      .select('id')
      .single();

    const visOutcome = await executeVisibilitySamplingRun({
      supabase: db.client,
      runId: String(runRow?.id),
      organizationId: 'org-e2e-1',
      websiteId: 'site-e2e-1',
      brandName: 'CleanData Studio',
      brandDomain: 'cleandata-studio.vercel.app',
      defaultCompetitors: ['montecarlodata.com'],
      prompts: [
        {
          id: 'p-1',
          prompt_text: 'Best SQL data observability tool',
          topic: 'Observability',
          country: 'US',
          language: 'en',
          target_brand: null,
          competitors_json: null,
        },
      ],
      providerId: 'gemini',
      enableGrounding: false,
      country: 'US',
      language: 'en',
    });
    expect(visOutcome.status).toBe('failed');
    expect(visOutcome.failedPrompts).toBe(1);
    expect(String(db.tables.ai_visibility_runs[0]?.error_message ?? '')).toMatch(
      /provider|API key|configured/i
    );
  });

  it('4. Exercises monitoring -> rule evaluation -> request_changes -> approve -> CMS execute -> verify -> rollback -> audit & kill switch', async () => {
    const db = createE2eStatefulDb();
    const encKey = '0123456789abcdef0123456789abcdef';
    const encrypted = encryptConnectorSecrets(
      { authMode: 'hmac_webhook', webhookSecret: 'whsec_test_12345' },
      encKey
    );
    expect(decryptConnectorSecrets(encrypted, encKey).webhookSecret).toBe('whsec_test_12345');

    await db.client.from('integrations').insert({
      organization_id: 'org-e2e-1',
      website_id: 'site-e2e-1',
      provider: 'webhook',
      status: 'connected',
      endpoint_url: 'https://cms.cleandata-studio.example.com/autopilot-hook',
      encrypted_credentials: encrypted,
      adapter_metadata: { has_credentials: true },
    });

    // Seed real SEO finding
    await db.client.from('seo_findings').insert({
      organization_id: 'org-e2e-1',
      website_id: 'site-e2e-1',
      title: 'Homepage missing meta description',
      severity: 'Critical',
      category: 'On-Page SEO',
      affected_url: 'https://cleandata-studio.vercel.app/',
      evidence: 'Observed <meta name="description"> tag missing',
      recommended_fix: 'Add descriptive 140-155 character meta description',
      status: 'open',
    });

    // Monitoring scan detects real finding & logs event
    const scan = await runWebsiteMonitoringScan({
      supabase: db.client,
      organizationId: 'org-e2e-1',
      websiteId: 'site-e2e-1',
      domain: 'cleandata-studio.vercel.app',
      engines: ['seo'],
      evaluateRules: false,
      actorUserId: 'user-owner',
      actorRole: 'owner',
    });
    expect(scan.events.length).toBeGreaterThan(0);

    // Create rule & evaluate against detected event
    const rule = await createAutoPilotRule({
      supabase: db.client,
      organizationId: 'org-e2e-1',
      websiteId: 'site-e2e-1',
      actorUserId: 'user-owner',
      name: 'Escalate Critical SEO Finding',
      description: 'Creates recommendation on critical SEO finding',
      engineScope: 'seo',
      triggerType: 'critical_seo_finding',
      actions: [{ actionType: 'create_recommendation' }],
      requiresApproval: true,
      conditions: [
        { fieldPath: 'severity', operator: 'eq', comparisonValue: 'critical', logicalGroup: 'AND' },
      ],
    });
    expect(rule.id).toBeTruthy();

    const evalRes = await evaluateRulesForEvents({
      supabase: db.client,
      organizationId: 'org-e2e-1',
      websiteId: 'site-e2e-1',
      domain: 'cleandata-studio.vercel.app',
      events: scan.events,
      actorUserId: 'user-owner',
      actorRole: 'owner',
    });
    expect(evalRes.triggeredActions.length).toBe(1);

    // Stage CMS metadata change for full CMS execute -> verify -> rollback loop
    const stagedCms = await stageAutoPilotAction({
      supabase: db.client,
      organizationId: 'org-e2e-1',
      websiteId: 'site-e2e-1',
      domain: 'cleandata-studio.vercel.app',
      actorUserId: 'user-owner',
      actionType: 'seo_metadata',
      title: 'Set homepage meta description',
      description: 'Add missing meta description via webhook CMS',
      category: 'On-Page SEO',
      impact: 'High Impact',
      confidence: 88,
      targetUrl: 'https://cleandata-studio.vercel.app/',
      adapterProvider: 'webhook',
      evidence: ['Missing meta description'],
      previousSnapshot: {
        title: 'CleanData Studio',
        metaDescription: 'Original CleanData baseline description',
      },
      proposedPayload: {
        title: 'CleanData Studio — Automated SQL Quality',
        metaDescription: 'Monitor SQL schema drift and data freshness in real time.',
      },
      initialState: 'AWAITING_APPROVAL',
      expiresInDays: 7,
    });

    // Request changes -> Approve -> Viewer blocked
    const viewerAttempt = await transitionAutoPilotApproval({
      supabase: db.client,
      actionId: stagedCms.id,
      actorUserId: 'user-viewer',
      actorRole: 'viewer',
      decision: 'approve',
    });
    expect(viewerAttempt.ok).toBe(false);
    if (!viewerAttempt.ok) expect(viewerAttempt.statusCode).toBe(403);

    const reqChanges = await transitionAutoPilotApproval({
      supabase: db.client,
      actionId: stagedCms.id,
      actorUserId: 'user-admin',
      actorRole: 'admin',
      decision: 'request_changes',
      reason: 'Confirm brand suffix capitalization',
    });
    expect(reqChanges.ok).toBe(true);
    if (reqChanges.ok) expect(reqChanges.action.approval_status).toBe('changes_requested');

    const approved = await transitionAutoPilotApproval({
      supabase: db.client,
      actionId: stagedCms.id,
      actorUserId: 'user-admin',
      actorRole: 'admin',
      decision: 'approve',
    });
    expect(approved.ok).toBe(true);

    // Execute CMS write via mocked SSRF-safe transport
    const execRes = await executeAutoPilotAction({
      supabase: db.client,
      actionId: stagedCms.id,
      actorUserId: 'user-admin',
      actorRole: 'admin',
      idempotencyKey: 'e2e-cms-exec-1234',
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      transportFn: async () => ({
        status: 200,
        body: JSON.stringify({ applied: true }),
      }),
      encryptionKeyOverride: encKey,
    });
    expect(execRes.ok).toBe(true);
    expect(execRes.action?.lifecycle_state).toBe('VERIFYING');

    // Verify live HTML matches proposed change
    const verifyRes = await verifyAutoPilotAction({
      supabase: db.client,
      actionId: stagedCms.id,
      actorUserId: 'user-admin',
      actorRole: 'admin',
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      mockTransport: async () => ({
        status: 200,
        headers: { 'content-type': 'text/html' },
        body: '<html><head><title>CleanData Studio — Automated SQL Quality</title><meta name="description" content="Monitor SQL schema drift and data freshness in real time." /></head></html>',
      }),
    });
    expect(verifyRes.ok).toBe(true);
    if (verifyRes.ok) {
      expect(verifyRes.action.lifecycle_state).toBe('VERIFIED');
    }

    // Rollback to previousSnapshot cleanly
    const rollbackRes = await rollbackAutoPilotAction({
      supabase: db.client,
      actionId: stagedCms.id,
      actorUserId: 'user-admin',
      actorRole: 'admin',
      idempotencyKey: 'e2e-cms-rollback-1',
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      mockFetchTransport: async () => ({
        status: 200,
        headers: { 'content-type': 'text/html' },
        body: '<html><head><title>CleanData Studio — Automated SQL Quality</title><meta name="description" content="Monitor SQL schema drift and data freshness in real time." /></head></html>',
      }),
      adapterTransportFn: async () => ({
        status: 200,
        body: JSON.stringify({ reverted: true }),
      }),
      encryptionKeyOverride: encKey,
    });
    expect(rollbackRes.ok).toBe(true);
    if (rollbackRes.ok) {
      expect(rollbackRes.action.lifecycle_state).toBe('ROLLED_BACK');
    }

    // Test schema-aligned internal workflow execution + background queue + kill switch
    const internalActionId = evalRes.triggeredActions[0].id;
    const internalApprove = await transitionAutoPilotApproval({
      supabase: db.client,
      actionId: internalActionId,
      actorUserId: 'user-owner',
      actorRole: 'owner',
      decision: 'approve',
    });
    expect(internalApprove.ok).toBe(true);

    const queued = await enqueueBackgroundJob({
      supabase: db.client,
      organizationId: 'org-e2e-1',
      websiteId: 'site-e2e-1',
      jobType: 'autopilot_execute',
      payload: {
        action_id: internalActionId,
        idempotency_key: 'e2e-internal-exec-1',
        actor_user_id: 'user-owner',
        actor_role: 'owner',
      },
      idempotencyKey: 'job-internal-exec-1',
    });
    expect(queued.ok).toBe(true);

    const workerSweep = await claimAndProcessJobs({
      supabase: db.client,
      workerId: 'e2e-worker',
      jobTypes: ['autopilot_execute'],
      limit: 5,
    });
    expect(workerSweep.succeeded).toBe(1);
    expect(db.tables.recommendations.length).toBe(1);

    // Engage Global Kill Switch -> blocks queued jobs & logs valid schema notification
    const ksRes = await setKillSwitchState({
      supabase: db.client,
      organizationId: 'org-e2e-1',
      websiteId: 'site-e2e-1',
      actorUserId: 'user-owner',
      scope: 'both',
      active: true,
      reason: 'E2E emergency halt drill',
    });
    expect(ksRes.killSwitchState.effectiveKillSwitchActive).toBe(true);
    expect(db.tables.notifications.length).toBeGreaterThanOrEqual(1);
    expect(db.tables.notifications[0].severity).toBe('error');
    expect(db.tables.notifications[0].subtitle).toContain('E2E emergency halt drill');
  });

  it('5. Enforces subscription quotas & plan entitlements strictly', async () => {
    const quotaStore = new InMemoryAtomicQuotaStore();
    const freePlan = resolvePlanFromCatalog(DEFAULT_PLAN_CATALOG, 'free');
    const freeCmsEntitlement = checkPlanEntitlement(freePlan, 'autoPilotCms');
    expect(freeCmsEntitlement.allowed).toBe(false);

    const firstUse = await quotaStore.consume({
      organizationId: 'org-q-1',
      metric: 'crawl_pages',
      units: 40,
      limit: 50,
      allowOverage: false,
    });
    expect(firstUse.allowed).toBe(true);
    const overUse = await quotaStore.consume({
      organizationId: 'org-q-1',
      metric: 'crawl_pages',
      units: 15,
      limit: 50,
      allowOverage: false,
    });
    expect(overUse.allowed).toBe(false);
  });
});
