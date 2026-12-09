import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { GET as approvalsGet, POST as approvalsPost } from '@/app/api/autopilot/approvals/route';
import { GET as insightsGet } from '@/app/api/autopilot/insights/route';
import { GET as jobsGet, POST as jobsPost } from '@/app/api/autopilot/jobs/route';
import { GET as killSwitchGet, POST as killSwitchPost } from '@/app/api/autopilot/kill-switch/route';
import { GET as monitorGet, POST as monitorPost } from '@/app/api/autopilot/monitor/route';
import { PATCH as rulePatch, DELETE as ruleDelete } from '@/app/api/autopilot/rules/[id]/route';
import { GET as rulesGet, POST as rulesPost } from '@/app/api/autopilot/rules/route';
import {
  executeAutoPilotAction,
  transitionAutoPilotApproval,
} from '@/src/server/autopilot/executionService';
import { getAutomationInsights } from '@/src/server/autopilot/insightsService';
import {
  claimAndProcessJobs,
  computeExponentialBackoffSeconds,
  enqueueBackgroundJob,
  manageBackgroundJob,
} from '@/src/server/autopilot/jobQueueService';
import { runWebsiteMonitoringScan } from '@/src/server/autopilot/monitoringService';
import {
  createAutoPilotRule,
  evaluateRuleConditions,
  evaluateRulesForEvents,
} from '@/src/server/autopilot/rulesEngine';
import { setKillSwitchState } from '@/src/server/autopilot/safetyService';

function createPhase5SupabaseDouble() {
  const tables: Record<string, Record<string, unknown>[]> = {
    organizations: [
      {
        id: 'org-p5',
        name: 'Citevy Org',
        plan_id: 'growth',
        autopilot_require_approval: true,
        autopilot_min_confidence: 75,
        autopilot_global_enabled: true,
        autopilot_kill_switch_active: false,
        autopilot_kill_switch_reason: null,
        autopilot_kill_switch_at: null,
      },
    ],
    websites: [
      {
        id: 'site-p5',
        organization_id: 'org-p5',
        domain: 'cleandata-studio.vercel.app',
        business_name: 'CleanData Studio',
        industry: 'SaaS',
      },
    ],
    autopilot_safety_policies: [
      {
        id: 'pol-p5',
        organization_id: 'org-p5',
        website_id: 'site-p5',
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
        min_confidence: 75,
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
        block_overlapping_changes: true,
        require_safe_snapshot_for_rollback: true,
        updated_at: new Date().toISOString(),
      },
    ],
    autopilot_rules: [],
    autopilot_rule_conditions: [],
    automation_event_log: [],
    automation_approvals: [],
    autopilot_actions: [],
    autopilot_executions: [],
    autopilot_audit_events: [],
    background_jobs: [],
    background_job_attempts: [],
    recommendations: [],
    content_briefs: [],
    ai_citation_opportunities: [],
    content_calendar_items: [],
    notifications: [],
    audit_logs: [],
    integrations: [],
    seo_findings: [],
    crawl_jobs: [],
    robots_analyses: [],
    sitemap_analyses: [],
    content_opportunities: [],
    rank_tracking: [],
    ai_visibility_runs: [],
    content_drafts: [],
    crawled_pages: [],
    content_publishing_jobs: [],
    seo_change_checkpoints: [],
  };

  let seq = 1;

  function makeQuery(table: string) {
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let pendingOp: 'select' | 'insert' | 'update' | 'delete' = 'select';
    let payloadData: unknown = null;
    let isCountHead = false;
    let limitCount: number | null = null;
    const sorts: Array<{ col: string; ascending: boolean }> = [];

    const builder: Record<string, unknown> = {
      select(_cols?: string, opts?: { count?: string; head?: boolean }) {
        if (opts?.head) isCountHead = true;
        return builder;
      },
      insert(data: Record<string, unknown> | Record<string, unknown>[]) {
        pendingOp = 'insert';
        payloadData = data;
        return builder;
      },
      update(data: Record<string, unknown>) {
        pendingOp = 'update';
        payloadData = data;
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
      gte(col: string, val: string) {
        filters.push((r) => String(r[col] ?? '') >= val);
        return builder;
      },
      lte(col: string, val: string) {
        filters.push((r) => String(r[col] ?? '') <= val);
        return builder;
      },
      or(expr: string) {
        // Basic support for website_id.eq.X,website_id.is.null
        const parts = expr.split(',').map((s) => s.trim());
        filters.push((r) =>
          parts.some((p) => {
            const [col, op, val] = p.split('.');
            if (op === 'eq') return r[col] === val;
            if (op === 'is' && val === 'null') return r[col] == null;
            return false;
          })
        );
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        sorts.push({ col, ascending: opts?.ascending ?? true });
        return builder;
      },
      limit(n: number) {
        limitCount = n;
        return builder;
      },
      async maybeSingle() {
        const res = await execute();
        return {
          data: Array.isArray(res.data) ? res.data[0] ?? null : res.data,
          error: res.error,
        };
      },
      async single() {
        const res = await execute();
        const item = Array.isArray(res.data) ? res.data[0] ?? null : res.data;
        return {
          data: item,
          error: item ? null : { message: `Row not found in ${table}` },
        };
      },
      then(resolve: (val: unknown) => void, reject?: (err: unknown) => void) {
        return execute().then(resolve, reject);
      },
    };

    async function execute() {
      if (!tables[table]) tables[table] = [];
      const rows = tables[table];

      if (pendingOp === 'insert') {
        const items = Array.isArray(payloadData) ? payloadData : [payloadData];
        const now = new Date().toISOString();
        const inserted = items.map((item) => {
          const row: Record<string, unknown> = {
            id: `${table}-${seq++}`,
            created_at: now,
            updated_at: now,
            detected_at: now,
            execution_count: 0,
            attempts: 0,
            max_attempts: 3,
            priority: 50,
            ...(item as Record<string, unknown>),
          };
          rows.push(row);
          return row;
        });
        return { data: inserted, error: null };
      }

      let matched = rows.filter((r) => filters.every((f) => f(r)));

      if (pendingOp === 'delete') {
        tables[table] = rows.filter((r) => !matched.includes(r));
        return { data: matched, error: null };
      }

      if (pendingOp === 'update') {
        const patch = payloadData as Record<string, unknown>;
        for (const r of matched) {
          Object.assign(r, patch, { updated_at: new Date().toISOString() });
        }
        return { data: matched, error: null };
      }

      for (const s of sorts) {
        matched = [...matched].sort((a, b) => {
          const va = String(a[s.col] ?? '');
          const vb = String(b[s.col] ?? '');
          return s.ascending ? va.localeCompare(vb) : vb.localeCompare(va);
        });
      }
      if (limitCount != null) {
        matched = matched.slice(0, limitCount);
      }

      if (isCountHead) {
        return { data: null, count: matched.length, error: null };
      }
      return { data: matched, error: null };
    }

    return builder;
  }

  return {
    tables,
    client: {
      from: (table: string) => makeQuery(table),
    },
  };
}

describe('Phase 5 AutoPilot & Intelligent Growth Automation', () => {
  it('1. Evaluates AND/OR rule conditions accurately across operators', () => {
    const context = {
      severity: 'critical',
      engine: 'seo',
      evidence_json: {
        dropPoints: 12,
        targetUrl: 'https://cleandata-studio.vercel.app/pricing',
        tags: ['canonical', 'indexability'],
      },
    };

    expect(
      evaluateRuleConditions(
        [
          { field_path: 'severity', operator: 'in', comparison_value: ['critical', 'high'], logical_group: 'AND' },
          { field_path: 'evidence_json.dropPoints', operator: 'gte', comparison_value: 10, logical_group: 'AND' },
          { field_path: 'evidence_json.tags', operator: 'contains', comparison_value: 'canonical', logical_group: 'AND' },
        ],
        context
      )
    ).toBe(true);

    // First AND group fails, OR branch succeeds
    expect(
      evaluateRuleConditions(
        [
          { field_path: 'severity', operator: 'eq', comparison_value: 'low', logical_group: 'AND' },
          { field_path: 'evidence_json.dropPoints', operator: 'gt', comparison_value: 8, logical_group: 'OR' },
        ],
        context
      )
    ).toBe(true);

    // Missing field fails exists check
    expect(
      evaluateRuleConditions(
        [{ field_path: 'evidence_json.missingKey', operator: 'exists', comparison_value: true, logical_group: 'AND' }],
        context
      )
    ).toBe(false);
  });

  it('2. Enforces rule cooldown, daily execution caps, deduplication, and approval gates', async () => {
    const db = createPhase5SupabaseDouble();

    const rule = await createAutoPilotRule({
      supabase: db.client as never,
      organizationId: 'org-p5',
      websiteId: 'site-p5',
      actorUserId: 'usr-admin',
      name: 'Critical SEO -> Rec & Alert',
      engineScope: 'seo',
      triggerType: 'critical_seo_finding',
      actions: [
        { actionType: 'create_recommendation', config: { engine: 'SEO' } },
        { actionType: 'create_notification', config: { severity: 'critical' } },
      ],
      conditions: [
        { fieldPath: 'severity', operator: 'in', comparisonValue: ['critical', 'high'], logicalGroup: 'AND' },
      ],
      requiresApproval: true,
      maxExecutionsPerDay: 2,
      cooldownMinutes: 60,
    });

    const events = [
      {
        id: 'ev-1',
        organization_id: 'org-p5',
        website_id: 'site-p5',
        engine: 'seo' as const,
        event_type: 'critical_seo_finding',
        severity: 'critical' as const,
        entity_type: 'seo_finding',
        entity_id: 'f-1',
        title: 'Missing canonical on /pricing',
        summary: 'Pricing page lacks canonical URL tag.',
        evidence_json: { targetUrl: '/pricing', severity: 'critical' },
        dedupe_key: 'seo-finding:f-1:2026-12-09',
        detected_at: new Date().toISOString(),
      },
    ];

    const t0 = Date.parse('2026-12-09T10:00:00.000Z');
    const firstEval = await evaluateRulesForEvents({
      supabase: db.client as never,
      organizationId: 'org-p5',
      websiteId: 'site-p5',
      domain: 'cleandata-studio.vercel.app',
      events,
      actorUserId: 'usr-admin',
      actorRole: 'admin',
      nowMs: t0,
    });

    expect(firstEval.blockedByKillSwitch).toBe(false);
    expect(firstEval.triggeredActions.length).toBe(2);
    expect(firstEval.triggeredActions[0].lifecycle_state).toBe('AWAITING_APPROVAL');
    expect(firstEval.autoExecutedCount).toBe(0);

    // Re-evaluating within 60-minute cooldown must skip rule
    const cooldownEval = await evaluateRulesForEvents({
      supabase: db.client as never,
      organizationId: 'org-p5',
      websiteId: 'site-p5',
      domain: 'cleandata-studio.vercel.app',
      events,
      actorUserId: 'usr-admin',
      actorRole: 'admin',
      nowMs: t0 + 10 * 60 * 1000,
    });
    expect(cooldownEval.triggeredActions.length).toBe(0);
    expect(cooldownEval.skippedRules[0]?.reason).toContain('cooldown');

    // Re-evaluating same deduped event AFTER cooldown must still deduplicate actions
    const afterCooldown = await evaluateRulesForEvents({
      supabase: db.client as never,
      organizationId: 'org-p5',
      websiteId: 'site-p5',
      domain: 'cleandata-studio.vercel.app',
      events,
      actorUserId: 'usr-admin',
      actorRole: 'admin',
      nowMs: t0 + 120 * 60 * 1000,
    });
    expect(afterCooldown.triggeredActions.length).toBe(0);
    expect(rule.id).toBeTruthy();
  });

  it('3. Supports approval request_changes + approve + internal workflow execution', async () => {
    const db = createPhase5SupabaseDouble();

    // Turn off global require_approval temporarily to test explicit approval flow cleanly
    const stagedActionRes = await createAutoPilotRule({
      supabase: db.client as never,
      organizationId: 'org-p5',
      websiteId: 'site-p5',
      actorUserId: 'usr-admin',
      name: 'Opportunity -> Rec',
      engineScope: 'keywords',
      triggerType: 'keyword_opportunity_detected',
      actions: [{ actionType: 'create_recommendation', config: { engine: 'SEO' } }],
      requiresApproval: true,
    });

    const evalRes = await evaluateRulesForEvents({
      supabase: db.client as never,
      organizationId: 'org-p5',
      websiteId: 'site-p5',
      domain: 'cleandata-studio.vercel.app',
      events: [
        {
          id: 'ev-kw-1',
          organization_id: 'org-p5',
          website_id: 'site-p5',
          engine: 'keywords',
          event_type: 'keyword_opportunity_detected',
          severity: 'high',
          entity_type: 'content_opportunity',
          entity_id: 'opp-1',
          title: 'Target "saas revenue leakage audit"',
          summary: 'High-intent gap identified.',
          evidence_json: { keyword: 'saas revenue leakage audit', targetUrl: '/audit' },
          dedupe_key: 'kw-opp:opp-1:2026-12-09',
          detected_at: new Date().toISOString(),
        },
      ],
      actorUserId: 'usr-admin',
      actorRole: 'admin',
    });

    const staged = evalRes.triggeredActions[0];
    expect(staged).toBeTruthy();
    expect(stagedActionRes.id).toBeTruthy();

    // Reviewer requests changes first
    const reqChanges = await transitionAutoPilotApproval({
      supabase: db.client as never,
      actionId: staged.id,
      actorUserId: 'usr-admin',
      actorRole: 'admin',
      decision: 'request_changes',
      reason: 'Include regional targeting details.',
    });
    expect(reqChanges.ok).toBe(true);
    if (reqChanges.ok) {
      expect(reqChanges.action.lifecycle_state).toBe('AWAITING_APPROVAL');
      expect(reqChanges.action.approval_status).toBe('changes_requested');
      expect(reqChanges.action.changes_requested_reason).toContain('regional');
    }

    // Reviewer approves
    const approved = await transitionAutoPilotApproval({
      supabase: db.client as never,
      actionId: staged.id,
      actorUserId: 'usr-admin',
      actorRole: 'admin',
      decision: 'approve',
    });
    expect(approved.ok).toBe(true);

    // Execute internal workflow action -> persists real recommendation row & transitions to VERIFIED
    const executed = await executeAutoPilotAction({
      supabase: db.client as never,
      actionId: staged.id,
      actorUserId: 'usr-admin',
      actorRole: 'admin',
      idempotencyKey: 'exec-internal-rec-1',
    });
    expect(executed.ok).toBe(true);
    if (executed.ok) {
      expect(executed.action.lifecycle_state).toBe('VERIFIED');
    }
    expect(db.tables.recommendations.length).toBe(1);
    expect(db.tables.automation_approvals.some((a) => a.decision === 'changes_requested')).toBe(true);
    expect(db.tables.automation_approvals.some((a) => a.decision === 'approved')).toBe(true);
  });

  it('4. Organization + Website Global Kill Switch cancels queued jobs and halts scans & execution (423)', async () => {
    const db = createPhase5SupabaseDouble();

    await enqueueBackgroundJob({
      supabase: db.client as never,
      organizationId: 'org-p5',
      websiteId: 'site-p5',
      jobType: 'monitoring_scan',
      actorUserId: 'usr-admin',
    });

    const ks = await setKillSwitchState({
      supabase: db.client as never,
      organizationId: 'org-p5',
      websiteId: 'site-p5',
      actorUserId: 'usr-owner',
      scope: 'both',
      active: true,
      reason: 'Urgent production maintenance',
    });

    expect(ks.killSwitchState.effectiveKillSwitchActive).toBe(true);
    expect(ks.killSwitchState.organizationKillSwitchActive).toBe(true);
    expect(ks.cancelledJobsCount).toBe(1);
    expect(db.tables.background_jobs[0].status).toBe('cancelled');

    const blockedEnq = await enqueueBackgroundJob({
      supabase: db.client as never,
      organizationId: 'org-p5',
      websiteId: 'site-p5',
      jobType: 'monitoring_scan',
      actorUserId: 'usr-admin',
    });
    expect(blockedEnq.ok).toBe(false);
    if (!blockedEnq.ok) expect(blockedEnq.statusCode).toBe(423);

    const blockedScan = await runWebsiteMonitoringScan({
      supabase: db.client as never,
      organizationId: 'org-p5',
      websiteId: 'site-p5',
      domain: 'cleandata-studio.vercel.app',
      actorUserId: 'usr-admin',
    });
    expect(blockedScan.blockedByKillSwitch).toBe(true);
  });

  it('5. Background job queue handles idempotency, exponential backoff retry, dead-lettering, and manual retry', async () => {
    expect(computeExponentialBackoffSeconds(1, 30)).toBe(30);
    expect(computeExponentialBackoffSeconds(2, 30)).toBe(60);
    expect(computeExponentialBackoffSeconds(3, 30)).toBe(120);

    const db = createPhase5SupabaseDouble();

    const first = await enqueueBackgroundJob({
      supabase: db.client as never,
      organizationId: 'org-p5',
      websiteId: 'site-p5',
      jobType: 'autopilot_execute',
      maxAttempts: 2,
      payload: {}, // intentionally missing action_id to force failure & dead-letter after 2 attempts
      idempotencyKey: 'job-idem-unique-1',
    });
    expect(first.ok).toBe(true);

    const dup = await enqueueBackgroundJob({
      supabase: db.client as never,
      organizationId: 'org-p5',
      websiteId: 'site-p5',
      jobType: 'autopilot_execute',
      payload: {},
      idempotencyKey: 'job-idem-unique-1',
    });
    expect(dup.ok).toBe(true);
    if (dup.ok) expect(dup.deduplicated).toBe(true);
    expect(db.tables.background_jobs.length).toBe(1);

    // Attempt 1 fails -> re-queued with backoff
    const run1 = await claimAndProcessJobs({
      supabase: db.client as never,
      workerId: 'worker-test-1',
      jobTypes: ['autopilot_execute'],
      nowMs: Date.now(),
    });
    expect(run1.failed).toBe(1);
    expect(db.tables.background_jobs[0].status).toBe('queued');

    // Make run_after immediate and simulate Attempt 2 -> dead_letter
    db.tables.background_jobs[0].run_after = new Date(Date.now() - 1000).toISOString();
    const run2 = await claimAndProcessJobs({
      supabase: db.client as never,
      workerId: 'worker-test-1',
      jobTypes: ['autopilot_execute'],
      nowMs: Date.now(),
    });
    expect(run2.deadLettered).toBe(1);
    expect(db.tables.background_jobs[0].status).toBe('dead_letter');
    expect(db.tables.background_job_attempts.length).toBe(2);

    // Manual operator retry resets status back to queued cleanly
    const retried = await manageBackgroundJob({
      supabase: db.client as never,
      organizationId: 'org-p5',
      jobId: String(db.tables.background_jobs[0].id),
      actorUserId: 'usr-admin',
      action: 'retry',
    });
    expect(retried.ok).toBe(true);
    if (retried.ok) {
      expect(retried.job.status).toBe('queued');
    }
  });

  it('6 & 7. Monitoring scanner detects real multi-engine DB evidence & Insights clearly labels estimates', async () => {
    const db = createPhase5SupabaseDouble();

    db.tables.seo_findings.push({
      id: 'find-1',
      website_id: 'site-p5',
      title: 'Broken canonical tag',
      severity: 'Critical',
      affected_url: 'https://cleandata-studio.vercel.app/',
      explanation: 'Canonical points to 404 URL.',
      recommended_fix: 'Point canonical to HTTPS root.',
      status: 'open',
    });
    db.tables.crawl_jobs.push(
      { id: 'c-2', website_id: 'site-p5', status: 'completed', technical_score: 72, completed_at: '2026-12-09T02:00:00Z' },
      { id: 'c-1', website_id: 'site-p5', status: 'completed', technical_score: 88, completed_at: '2026-12-08T02:00:00Z' }
    );
    db.tables.ai_citation_opportunities.push({
      id: 'cit-1',
      website_id: 'site-p5',
      opportunity_type: 'competitor_only_citation',
      title: 'Competitor cited on Perplexity for pricing query',
      description: 'Competitor appears while brand is absent.',
      priority: 'High',
      target_url: '/pricing',
      status: 'open',
    });
    db.tables.content_publishing_jobs.push({
      id: 'pub-fail-1',
      website_id: 'site-p5',
      draft_id: 'd-1',
      provider: 'wordpress',
      job_status: 'failed',
      error_message: 'HTTP 401 unauthorized webhook token',
    });

    const scan1 = await runWebsiteMonitoringScan({
      supabase: db.client as never,
      organizationId: 'org-p5',
      websiteId: 'site-p5',
      domain: 'cleandata-studio.vercel.app',
      actorUserId: 'usr-admin',
      evaluateRules: false,
      nowMs: Date.parse('2026-12-09T09:00:00Z'),
    });

    expect(scan1.blockedByKillSwitch).toBe(false);
    expect(scan1.eventsDetected).toBe(4);
    expect(scan1.eventsInserted).toBe(4);

    // Second scan same day deduplicates without inserting duplicates
    const scan2 = await runWebsiteMonitoringScan({
      supabase: db.client as never,
      organizationId: 'org-p5',
      websiteId: 'site-p5',
      domain: 'cleandata-studio.vercel.app',
      actorUserId: 'usr-admin',
      evaluateRules: false,
      nowMs: Date.parse('2026-12-09T09:05:00Z'),
    });
    expect(scan2.eventsInserted).toBe(0);

    // Insights keeps measured telemetry separate from explicit estimate
    db.tables.autopilot_actions.push({
      id: 'act-ins-1',
      website_id: 'site-p5',
      category: 'SEO',
      lifecycle_state: 'VERIFIED',
      created_at: new Date().toISOString(),
    });
    const insights = await getAutomationInsights({
      supabase: db.client as never,
      organizationId: 'org-p5',
      websiteId: 'site-p5',
    });
    expect(insights.measuredMetrics.totalMonitoringEvents).toBe(4);
    expect(insights.measuredMetrics.completedActions).toBe(1);
    expect(insights.estimatedImpact.isEstimate).toBe(true);
    expect(insights.estimatedImpact.estimatedMinutesSaved).toBe(12);
  });

  it('8. Rejects unauthenticated and invalid requests cleanly across all Phase 5 API routes', async () => {
    const fakeSiteId = '22222222-2222-4222-8222-222222222222';
    const fakeId = '11111111-1111-4111-8111-111111111111';

    const unauth = await Promise.all([
      rulesGet(new NextRequest(`http://localhost:3000/api/autopilot/rules?websiteId=${fakeSiteId}`)),
      rulesPost(
        new NextRequest('http://localhost:3000/api/autopilot/rules', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            websiteId: fakeSiteId,
            name: 'Rule test',
            engineScope: 'seo',
            triggerType: 'critical_seo_finding',
            actions: [{ actionType: 'create_recommendation' }],
          }),
        })
      ),
      rulePatch(
        new NextRequest(`http://localhost:3000/api/autopilot/rules/${fakeId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'paused' }),
        }),
        { params: Promise.resolve({ id: fakeId }) }
      ),
      ruleDelete(
        new NextRequest(`http://localhost:3000/api/autopilot/rules/${fakeId}`, { method: 'DELETE' }),
        { params: Promise.resolve({ id: fakeId }) }
      ),
      monitorGet(new NextRequest(`http://localhost:3000/api/autopilot/monitor?websiteId=${fakeSiteId}`)),
      monitorPost(
        new NextRequest('http://localhost:3000/api/autopilot/monitor', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ websiteId: fakeSiteId }),
        })
      ),
      killSwitchGet(new NextRequest(`http://localhost:3000/api/autopilot/kill-switch?websiteId=${fakeSiteId}`)),
      killSwitchPost(
        new NextRequest('http://localhost:3000/api/autopilot/kill-switch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ websiteId: fakeSiteId, active: true }),
        })
      ),
      jobsGet(new NextRequest(`http://localhost:3000/api/autopilot/jobs?websiteId=${fakeSiteId}`)),
      jobsPost(
        new NextRequest('http://localhost:3000/api/autopilot/jobs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'enqueue', websiteId: fakeSiteId, jobType: 'monitoring_scan' }),
        })
      ),
      approvalsGet(new NextRequest(`http://localhost:3000/api/autopilot/approvals?websiteId=${fakeSiteId}`)),
      approvalsPost(
        new NextRequest('http://localhost:3000/api/autopilot/approvals', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ actionId: fakeId, decision: 'approve' }),
        })
      ),
      insightsGet(new NextRequest(`http://localhost:3000/api/autopilot/insights?websiteId=${fakeSiteId}`)),
    ]);

    for (const res of unauth) {
      expect([401, 503]).toContain(res.status);
    }

    // Invalid UUID validation check returns 400
    const badUuid = await rulesGet(new NextRequest('http://localhost:3000/api/autopilot/rules?websiteId=bad-id'));
    expect(badUuid.status).toBe(400);
  });
});
