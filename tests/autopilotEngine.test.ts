import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';
import { POST as approvePost } from '@/app/api/autopilot/actions/[id]/approve/route';
import { POST as executePost } from '@/app/api/autopilot/actions/[id]/execute/route';
import { POST as rollbackPost } from '@/app/api/autopilot/actions/[id]/rollback/route';
import { POST as verifyPost } from '@/app/api/autopilot/actions/[id]/verify/route';
import { GET as actionsGet, POST as actionsPost } from '@/app/api/autopilot/actions/route';
import { POST as planPost } from '@/app/api/autopilot/plan/route';
import { PATCH as safetyPatch } from '@/app/api/autopilot/safety/route';
import { GET as integrationsGet, POST as integrationsPost } from '@/app/api/integrations/route';
import { POST as autopilotWorkerPost } from '@/app/api/jobs/autopilot-worker/route';
import { createAutoPilotActionSchema } from '@/src/lib/validation/schemas';
import {
  executeAdapterWrite,
  resolveAdapterReadiness,
} from '@/src/server/autopilot/adapters';
import {
  computeChangeHash,
  decryptConnectorSecrets,
  encryptConnectorSecrets,
} from '@/src/server/autopilot/cryptoAndHash';
import {
  executeAutoPilotAction,
  transitionAutoPilotApproval,
} from '@/src/server/autopilot/executionService';
import { updateSafetyPolicy } from '@/src/server/autopilot/safetyService';
import { assertValidTransition } from '@/src/server/autopilot/stateMachine';
import {
  rollbackAutoPilotAction,
  verifyAutoPilotAction,
} from '@/src/server/autopilot/verificationAndRollbackService';
import type { LookupFn } from '@/src/server/crawler/ssrfGuard';

const PUBLIC_LOOKUP: LookupFn = async () => [{ address: '93.184.216.34', family: 4 }];
const PRIVATE_LOOKUP: LookupFn = async () => [{ address: '127.0.0.1', family: 4 }];
const TEST_ENC_KEY = 'rankpilot-unit-test-encryption-key-32bytes-minimum';

/**
 * Minimal stateful Supabase test double supporting the exact query chains used by
 * executionService, verificationAndRollbackService, and safetyService.
 */
function createStatefulSupabaseDouble(seed?: {
  integrations?: Record<string, unknown>[];
  checkpoints?: Record<string, unknown>[];
  safetyPolicies?: Record<string, unknown>[];
}) {
  const tables: Record<string, Record<string, unknown>[]> = {
    websites: [
      {
        id: 'site-1',
        organization_id: 'org-1',
        domain: 'example.com',
        business_name: 'Example Co',
      },
    ],
    organizations: [
      {
        id: 'org-1',
        autopilot_require_approval: true,
        autopilot_min_confidence: 75,
      },
    ],
    autopilot_actions: [],
    autopilot_executions: [],
    autopilot_verifications: [],
    autopilot_rollbacks: [],
    autopilot_audit_events: [],
    autopilot_safety_policies: seed?.safetyPolicies ?? [
      {
        id: 'pol-1',
        organization_id: 'org-1',
        website_id: 'site-1',
        emergency_stop_active: false,
        emergency_stop_reason: null,
        emergency_stop_triggered_by: null,
        emergency_stop_at: null,
        require_approval: true,
        min_approver_role: 'editor',
        min_confidence: 75,
        max_daily_executions: 15,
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
        ],
        blocked_action_types: [],
        allowed_url_prefixes: [],
        block_overlapping_changes: true,
        require_safe_snapshot_for_rollback: true,
        updated_at: new Date().toISOString(),
      },
    ],
    integrations: seed?.integrations ?? [],
    seo_change_checkpoints: seed?.checkpoints ?? [],
    background_jobs: [
      {
        id: 'job-q-1',
        organization_id: 'org-1',
        website_id: 'site-1',
        job_type: 'autopilot_execute',
        status: 'queued',
      },
    ],
    audit_logs: [],
  };

  let seq = 1;

  function makeQuery(table: string) {
    const filters: Array<(row: Record<string, unknown>) => boolean> = [];
    let pendingOp: 'select' | 'insert' | 'update' = 'select';
    let payloadData: unknown = null;
    let isCountHead = false;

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
      not(col: string, _op: string, val: unknown) {
        if (val === null) filters.push((r) => r[col] !== null && r[col] !== undefined);
        return builder;
      },
      order() {
        return builder;
      },
      limit() {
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
          error: item ? null : { message: 'Row not found' },
        };
      },
      then(resolve: (val: unknown) => void, reject?: (err: unknown) => void) {
        return execute().then(resolve, reject);
      },
    };

    async function execute() {
      const rows = tables[table] ?? [];
      if (pendingOp === 'insert') {
        const items = Array.isArray(payloadData) ? payloadData : [payloadData];
        const inserted = items.map((item) => {
          const row = {
            id: `${table}-${seq++}`,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            ...(item as Record<string, unknown>),
          };
          rows.push(row);
          return row;
        });
        return { data: inserted, error: null };
      }

      const matched = rows.filter((r) => filters.every((f) => f(r)));
      if (pendingOp === 'update') {
        const patch = payloadData as Record<string, unknown>;
        for (const r of matched) {
          Object.assign(r, patch, { updated_at: new Date().toISOString() });
        }
        return { data: matched, error: null };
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

describe('Phase 4 Autonomous AutoPilot Engine — Security, Lifecycle & Failure Modes', () => {
  it('1. Rejects unauthorized / unauthenticated HTTP requests & viewer-role writes across all AutoPilot routes', async () => {
    const fakeActionId = '11111111-1111-4111-8111-111111111111';
    const fakeSiteId = '22222222-2222-4222-8222-222222222222';

    const unauthResponses = await Promise.all([
      actionsGet(new NextRequest(`http://localhost:3000/api/autopilot/actions?websiteId=${fakeSiteId}`)),
      actionsPost(
        new NextRequest('http://localhost:3000/api/autopilot/actions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            websiteId: fakeSiteId,
            actionType: 'title_description',
            title: 'Update pricing title',
            description: 'Update title for CTR',
            targetUrl: 'https://example.com/pricing',
            evidence: ['Crawl check'],
            proposedPayload: { title: 'Pricing' },
          }),
        })
      ),
      planPost(
        new NextRequest('http://localhost:3000/api/autopilot/plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ websiteId: fakeSiteId }),
        })
      ),
      approvePost(
        new NextRequest(`http://localhost:3000/api/autopilot/actions/${fakeActionId}/approve`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ decision: 'approve' }),
        }),
        { params: Promise.resolve({ id: fakeActionId }) }
      ),
      executePost(
        new NextRequest(`http://localhost:3000/api/autopilot/actions/${fakeActionId}/execute`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idempotencyKey: 'idem-key-123456' }),
        }),
        { params: Promise.resolve({ id: fakeActionId }) }
      ),
      verifyPost(
        new NextRequest(`http://localhost:3000/api/autopilot/actions/${fakeActionId}/verify`, {
          method: 'POST',
        }),
        { params: Promise.resolve({ id: fakeActionId }) }
      ),
      rollbackPost(
        new NextRequest(`http://localhost:3000/api/autopilot/actions/${fakeActionId}/rollback`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idempotencyKey: 'rb-key-123456' }),
        }),
        { params: Promise.resolve({ id: fakeActionId }) }
      ),
      safetyPatch(
        new NextRequest('http://localhost:3000/api/autopilot/safety', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ websiteId: fakeSiteId, emergencyStopActive: true }),
        })
      ),
      integrationsGet(new NextRequest(`http://localhost:3000/api/integrations?websiteId=${fakeSiteId}`)),
      integrationsPost(
        new NextRequest('http://localhost:3000/api/integrations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            websiteId: fakeSiteId,
            provider: 'webhook',
            accountDetail: 'Prod Hook',
            endpointUrl: 'https://example.com/hook',
            secretToken: 'token-123456',
          }),
        })
      ),
    ]);

    for (const res of unauthResponses) {
      expect([401, 503]).toContain(res.status);
    }

    // Worker endpoint rejects invalid CRON_SECRET
    vi.stubEnv('CRON_SECRET', 'cron-secret-value-123456');
    const workerRes = await autopilotWorkerPost(
      new NextRequest('http://localhost:3000/api/jobs/autopilot-worker', {
        method: 'POST',
        headers: { Authorization: 'Bearer invalid-token' },
      })
    );
    expect(workerRes.status).toBe(401);
    vi.unstubAllEnvs();

    // Viewer role rejected at service layer for approve/execute/verify/rollback
    const db = createStatefulSupabaseDouble();
    db.tables.autopilot_actions.push({
      id: 'act-viewer',
      action_code: 'RP-V1',
      organization_id: 'org-1',
      website_id: 'site-1',
      lifecycle_state: 'AWAITING_APPROVAL',
      action_type: 'title_description',
      target_url: 'https://example.com/pricing',
      adapter_provider: 'webhook',
      confidence: 90,
      proposed_payload: { title: 'New' },
    });

    const viewerApprove = await transitionAutoPilotApproval({
      supabase: db.client as never,
      actionId: 'act-viewer',
      actorUserId: 'usr-viewer',
      actorRole: 'viewer',
      decision: 'approve',
    });
    expect(viewerApprove.ok).toBe(false);
    if (!viewerApprove.ok) expect(viewerApprove.statusCode).toBe(403);

    const viewerExec = await executeAutoPilotAction({
      supabase: db.client as never,
      actionId: 'act-viewer',
      actorUserId: 'usr-viewer',
      actorRole: 'viewer',
      idempotencyKey: 'exec-viewer-1',
    });
    expect(viewerExec.ok).toBe(false);
    if (!viewerExec.ok) expect(viewerExec.statusCode).toBe(403);
  });

  it('2. Rejects cross-organization / missing-action lookups cleanly', async () => {
    const db = createStatefulSupabaseDouble();
    const res = await executeAutoPilotAction({
      supabase: db.client as never,
      actionId: 'non-existent-org-action',
      actorUserId: 'usr-1',
      actorRole: 'owner',
      idempotencyKey: 'exec-cross-1',
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.statusCode).toBe(404);
  });

  it('3 & 4. Blocks unapproved execution and invalidates approval if payload changes (hash mismatch)', async () => {
    const encrypted = encryptConnectorSecrets(
      { authMode: 'hmac_webhook', webhookSecret: 'whsec_1234567890' },
      TEST_ENC_KEY
    );
    const db = createStatefulSupabaseDouble({
      integrations: [
        {
          id: 'int-1',
          website_id: 'site-1',
          provider: 'webhook',
          status: 'connected',
          endpoint_url: 'https://hooks.example.com/autopilot',
          encrypted_credentials: encrypted,
        },
      ],
    });

    const initialPayload = { title: 'Approved Title v1' };
    const hash = computeChangeHash({
      websiteId: 'site-1',
      targetUrl: 'https://example.com/pricing',
      actionType: 'title_description',
      adapterProvider: 'webhook',
      proposedPayload: initialPayload,
    });

    db.tables.autopilot_actions.push({
      id: 'act-hash-1',
      action_code: 'RP-H1',
      organization_id: 'org-1',
      website_id: 'site-1',
      lifecycle_state: 'AWAITING_APPROVAL',
      status: 'awaiting_approval',
      action_type: 'title_description',
      readiness: 'supported_by_integration',
      target_url: 'https://example.com/pricing',
      adapter_provider: 'webhook',
      confidence: 92,
      previous_snapshot: { title: 'Old Title' },
      proposed_payload: initialPayload,
      change_hash: hash,
      retry_count: 0,
    });

    // Missing approval blocked
    const unapprovedExec = await executeAutoPilotAction({
      supabase: db.client as never,
      actionId: 'act-hash-1',
      actorUserId: 'usr-admin',
      actorRole: 'admin',
      idempotencyKey: 'exec-unapproved-1',
    });
    expect(unapprovedExec.ok).toBe(false);
    if (!unapprovedExec.ok) expect(unapprovedExec.code).toBe('NOT_APPROVED');

    // Approve explicitly
    const approved = await transitionAutoPilotApproval({
      supabase: db.client as never,
      actionId: 'act-hash-1',
      actorUserId: 'usr-admin',
      actorRole: 'admin',
      decision: 'approve',
    });
    expect(approved.ok).toBe(true);

    // Tamper/modify proposed_payload after approval -> approval must invalidate!
    db.tables.autopilot_actions[0].proposed_payload = { title: 'Tampered Unreviewed Title' };

    const tamperedExec = await executeAutoPilotAction({
      supabase: db.client as never,
      actionId: 'act-hash-1',
      actorUserId: 'usr-admin',
      actorRole: 'admin',
      idempotencyKey: 'exec-tampered-1',
      lookupFn: PUBLIC_LOOKUP,
      encryptionKeyOverride: TEST_ENC_KEY,
    });

    expect(tamperedExec.ok).toBe(false);
    if (!tamperedExec.ok) {
      expect(tamperedExec.code).toBe('APPROVAL_HASH_MISMATCH');
      expect(tamperedExec.statusCode).toBe(409);
    }
    expect(db.tables.autopilot_actions[0].lifecycle_state).toBe('AWAITING_APPROVAL');
    expect(db.tables.autopilot_actions[0].approved_change_hash).toBeNull();
    expect(
      db.tables.autopilot_audit_events.some((e) => e.event_type === 'autopilot.approval_invalidated')
    ).toBe(true);
  });

  it('5. Enforces idempotent execution preventing duplicate external writes', async () => {
    const encrypted = encryptConnectorSecrets(
      { authMode: 'hmac_webhook', webhookSecret: 'whsec_1234567890' },
      TEST_ENC_KEY
    );
    const db = createStatefulSupabaseDouble({
      integrations: [
        {
          id: 'int-1',
          website_id: 'site-1',
          provider: 'webhook',
          status: 'connected',
          endpoint_url: 'https://hooks.example.com/autopilot',
          encrypted_credentials: encrypted,
        },
      ],
    });

    const payload = { title: 'New Pricing Title' };
    const hash = computeChangeHash({
      websiteId: 'site-1',
      targetUrl: 'https://example.com/pricing',
      actionType: 'title_description',
      adapterProvider: 'webhook',
      proposedPayload: payload,
    });

    db.tables.autopilot_actions.push({
      id: 'act-idem-1',
      action_code: 'RP-IDEM',
      organization_id: 'org-1',
      website_id: 'site-1',
      lifecycle_state: 'APPROVED',
      status: 'approved',
      action_type: 'title_description',
      readiness: 'supported_by_integration',
      target_url: 'https://example.com/pricing',
      adapter_provider: 'webhook',
      confidence: 90,
      previous_snapshot: { title: 'Old Pricing' },
      proposed_payload: payload,
      change_hash: hash,
      approved_change_hash: hash,
      approved_by: 'usr-admin',
      approved_at: new Date().toISOString(),
      retry_count: 0,
    });

    let transportCalls = 0;
    const mockTransport = async () => {
      transportCalls += 1;
      return { status: 200, body: JSON.stringify({ applied: true }) };
    };

    const first = await executeAutoPilotAction({
      supabase: db.client as never,
      actionId: 'act-idem-1',
      actorUserId: 'usr-admin',
      actorRole: 'admin',
      idempotencyKey: 'idem-same-key-999',
      lookupFn: PUBLIC_LOOKUP,
      transportFn: mockTransport,
      encryptionKeyOverride: TEST_ENC_KEY,
    });
    expect(first.ok).toBe(true);
    expect(transportCalls).toBe(1);

    const duplicate = await executeAutoPilotAction({
      supabase: db.client as never,
      actionId: 'act-idem-1',
      actorUserId: 'usr-admin',
      actorRole: 'admin',
      idempotencyKey: 'idem-same-key-999',
      lookupFn: PUBLIC_LOOKUP,
      transportFn: mockTransport,
      encryptionKeyOverride: TEST_ENC_KEY,
    });
    expect(duplicate.ok).toBe(true);
    expect('idempotentReplay' in duplicate && duplicate.idempotentReplay).toBe(true);
    expect(transportCalls).toBe(1);
  });

  it('6. Rejects invalid state machine transitions and client-supplied terminal states', () => {
    expect(assertValidTransition('DISCOVERED', 'VERIFIED').ok).toBe(false);
    expect(assertValidTransition('AWAITING_APPROVAL', 'EXECUTING').ok).toBe(false);
    expect(assertValidTransition('ROLLED_BACK', 'APPROVED').ok).toBe(false);
    expect(assertValidTransition('CANCELLED', 'AWAITING_APPROVAL').ok).toBe(false);
    expect(assertValidTransition('APPROVED', 'EXECUTING').ok).toBe(true);

    // Client cannot stage action directly as APPROVED or VERIFIED
    const badCreate = createAutoPilotActionSchema.safeParse({
      websiteId: '11111111-1111-4111-8111-111111111111',
      actionType: 'title_description',
      title: 'Bypass attempt',
      description: 'Attempt to stage directly as APPROVED',
      targetUrl: '/pricing',
      evidence: ['test'],
      proposedPayload: { title: 'Test' },
      initialState: 'APPROVED',
    });
    expect(badCreate.success).toBe(false);
  });

  it('7. Records FAILED state on adapter error and refuses manual_preview execution', async () => {
    const encrypted = encryptConnectorSecrets(
      { authMode: 'bearer_token', secretToken: 'wp_token_123456' },
      TEST_ENC_KEY
    );
    const db = createStatefulSupabaseDouble({
      integrations: [
        {
          id: 'int-wp',
          website_id: 'site-1',
          provider: 'wordpress',
          status: 'connected',
          endpoint_url: 'https://cms.example.com/wp-json/rankpilot/v1/apply',
          encrypted_credentials: encrypted,
        },
      ],
    });

    const payload = { title: 'WP Update' };
    const hash = computeChangeHash({
      websiteId: 'site-1',
      targetUrl: 'https://example.com/blog',
      actionType: 'title_description',
      adapterProvider: 'wordpress',
      proposedPayload: payload,
    });

    db.tables.autopilot_actions.push({
      id: 'act-fail-1',
      action_code: 'RP-FAIL',
      organization_id: 'org-1',
      website_id: 'site-1',
      lifecycle_state: 'APPROVED',
      status: 'approved',
      action_type: 'title_description',
      readiness: 'supported_by_integration',
      target_url: 'https://example.com/blog',
      adapter_provider: 'wordpress',
      confidence: 88,
      previous_snapshot: { title: 'Old' },
      proposed_payload: payload,
      change_hash: hash,
      approved_change_hash: hash,
      approved_by: 'usr-1',
      approved_at: new Date().toISOString(),
      retry_count: 0,
    });

    const failRes = await executeAutoPilotAction({
      supabase: db.client as never,
      actionId: 'act-fail-1',
      actorUserId: 'usr-1',
      actorRole: 'owner',
      idempotencyKey: 'exec-fail-500',
      lookupFn: PUBLIC_LOOKUP,
      transportFn: async () => ({ status: 500, body: 'Internal CMS Error' }),
      encryptionKeyOverride: TEST_ENC_KEY,
    });

    expect(failRes.ok).toBe(false);
    expect(db.tables.autopilot_actions[0].lifecycle_state).toBe('FAILED');
    expect(db.tables.autopilot_actions[0].retry_count).toBe(1);

    // Preview-only adapter never pretends to publish
    const previewWrite = await executeAdapterWrite({
      mode: 'deploy',
      actionId: 'act-prev',
      actionCode: 'RP-P1',
      actionType: 'title_description',
      targetUrl: 'https://example.com/',
      provider: 'manual_preview',
      idempotencyKey: 'idem-prev',
      changeHash: 'hash',
      payload: { title: 'X' },
      integrationRow: null,
    });
    expect(previewWrite.ok).toBe(false);
    expect(previewWrite.errorCode).toBe('MANUAL_PREVIEW_ONLY');
    expect(
      resolveAdapterReadiness({
        actionType: 'title_description',
        provider: 'manual_preview',
      }).readiness
    ).toBe('preview_only');

    // SSRF guard blocks private IP adapter endpoint
    const ssrfWrite = await executeAdapterWrite({
      mode: 'deploy',
      actionId: 'act-ssrf',
      actionCode: 'RP-SSRF',
      actionType: 'title_description',
      targetUrl: 'https://example.com/',
      provider: 'webhook',
      idempotencyKey: 'idem-ssrf',
      changeHash: 'hash',
      payload: { title: 'X' },
      integrationRow: {
        status: 'connected',
        endpoint_url: 'https://internal.example.com/hook',
        encrypted_credentials: encrypted,
      },
      lookupFn: PRIVATE_LOOKUP,
      encryptionKeyOverride: TEST_ENC_KEY,
    });
    expect(ssrfWrite.ok).toBe(false);
    expect(ssrfWrite.errorCode).toBe('SSRF_BLOCKED_ENDPOINT');
  });

  it('8. Handles live HTML verification failures and passes cleanly when HTML matches', async () => {
    const db = createStatefulSupabaseDouble();
    db.tables.autopilot_actions.push({
      id: 'act-ver-1',
      action_code: 'RP-VER',
      organization_id: 'org-1',
      website_id: 'site-1',
      lifecycle_state: 'VERIFYING',
      status: 'published',
      action_type: 'title_description',
      readiness: 'published',
      target_url: 'https://example.com/pricing',
      adapter_provider: 'webhook',
      proposed_payload: {
        title: 'RankPilot Enterprise Pricing',
        metaDescription: 'Transparent AI search visibility pricing.',
      },
      change_hash: 'h1',
    });

    // Mismatching live HTML -> FAILED
    const mismatch = await verifyAutoPilotAction({
      supabase: db.client as never,
      actionId: 'act-ver-1',
      actorUserId: 'usr-1',
      actorRole: 'owner',
      lookupFn: PUBLIC_LOOKUP,
      mockTransport: async () => ({
        status: 200,
        headers: { 'content-type': 'text/html' },
        body: '<html><head><title>Old Page Title</title></head><body>Hi</body></html>',
      }),
    });
    expect(mismatch.ok).toBe(false);
    expect(db.tables.autopilot_actions[0].lifecycle_state).toBe('FAILED');
    expect(db.tables.autopilot_verifications[0].verified_matched).toBe(false);

    // Reset to VERIFYING and return matching HTML -> VERIFIED
    db.tables.autopilot_actions[0].lifecycle_state = 'VERIFYING';
    const matched = await verifyAutoPilotAction({
      supabase: db.client as never,
      actionId: 'act-ver-1',
      actorUserId: 'usr-1',
      actorRole: 'owner',
      lookupFn: PUBLIC_LOOKUP,
      mockTransport: async () => ({
        status: 200,
        headers: { 'content-type': 'text/html' },
        body: '<html><head><title>RankPilot Enterprise Pricing</title><meta name="description" content="Transparent AI search visibility pricing."></head><body>Live</body></html>',
      }),
    });
    expect(matched.ok).toBe(true);
    expect(db.tables.autopilot_actions[0].lifecycle_state).toBe('VERIFIED');
    expect(db.tables.autopilot_verifications[1].verified_matched).toBe(true);
  });

  it('9. Enforces safe rollback: requires previous_snapshot, detects 3P edits, and restores safely when confirmed', async () => {
    const encrypted = encryptConnectorSecrets(
      { authMode: 'hmac_webhook', webhookSecret: 'whsec_1234567890' },
      TEST_ENC_KEY
    );
    const db = createStatefulSupabaseDouble({
      integrations: [
        {
          id: 'int-1',
          website_id: 'site-1',
          provider: 'webhook',
          status: 'connected',
          endpoint_url: 'https://hooks.example.com/autopilot',
          encrypted_credentials: encrypted,
        },
      ],
      checkpoints: [
        {
          id: 'cp-1',
          affected_url: 'https://example.com/pricing',
          approval_status: 'deployed',
        },
      ],
    });

    // Missing previous_snapshot -> refused
    db.tables.autopilot_actions.push({
      id: 'act-rb-nosnap',
      action_code: 'RP-RB0',
      organization_id: 'org-1',
      website_id: 'site-1',
      lifecycle_state: 'VERIFIED',
      action_type: 'title_description',
      target_url: 'https://example.com/pricing',
      adapter_provider: 'webhook',
      previous_snapshot: null,
      proposed_payload: { title: 'Deployed Title' },
      change_hash: 'h-rb0',
    });

    const noSnap = await rollbackAutoPilotAction({
      supabase: db.client as never,
      actionId: 'act-rb-nosnap',
      actorUserId: 'usr-1',
      actorRole: 'owner',
      idempotencyKey: 'rb-nosnap-1',
    });
    expect(noSnap.ok).toBe(false);
    if (!noSnap.ok) expect(noSnap.code).toBe('MISSING_PREVIOUS_SNAPSHOT');

    // Valid snapshot + third-party edit conflict detection
    db.tables.autopilot_actions.push({
      id: 'act-rb-1',
      action_code: 'RP-RB1',
      organization_id: 'org-1',
      website_id: 'site-1',
      checkpoint_id: 'cp-1',
      lifecycle_state: 'VERIFIED',
      action_type: 'title_description',
      target_url: 'https://example.com/pricing',
      adapter_provider: 'webhook',
      previous_snapshot: { title: 'Original Safe Title' },
      proposed_payload: { title: 'AutoPilot Title' },
      change_hash: 'h-rb1',
    });

    const conflictBlocked = await rollbackAutoPilotAction({
      supabase: db.client as never,
      actionId: 'act-rb-1',
      actorUserId: 'usr-1',
      actorRole: 'owner',
      idempotencyKey: 'rb-conflict-1',
      lookupFn: PUBLIC_LOOKUP,
      mockFetchTransport: async () => ({
        status: 200,
        headers: { 'content-type': 'text/html' },
        body: '<html><head><title>Human Editor Changed This Manually</title></head></html>',
      }),
    });
    expect(conflictBlocked.ok).toBe(false);
    if (!conflictBlocked.ok) expect(conflictBlocked.code).toBe('THIRD_PARTY_EDIT_CONFLICT');
    expect(db.tables.autopilot_rollbacks[0].third_party_conflict_detected).toBe(true);

    // Explicit forceOverwriteConflict restores previous_snapshot cleanly
    const forcedOk = await rollbackAutoPilotAction({
      supabase: db.client as never,
      actionId: 'act-rb-1',
      actorUserId: 'usr-1',
      actorRole: 'owner',
      idempotencyKey: 'rb-force-2',
      forceOverwriteConflict: true,
      lookupFn: PUBLIC_LOOKUP,
      mockFetchTransport: async () => ({
        status: 200,
        headers: { 'content-type': 'text/html' },
        body: '<html><head><title>Human Editor Changed This Manually</title></head></html>',
      }),
      adapterTransportFn: async () => ({ status: 200, body: '{"reverted":true}' }),
      encryptionKeyOverride: TEST_ENC_KEY,
    });

    expect(forcedOk.ok).toBe(true);
    expect(db.tables.autopilot_actions[1].lifecycle_state).toBe('ROLLED_BACK');
    expect(db.tables.seo_change_checkpoints[0].approval_status).toBe('rolled_back');
  });

  it('10, 11 & 12. Detects overlapping changes, enforces Emergency Stop, encrypts secrets, and persists immutable audit events', async () => {
    // Encryption roundtrip check
    const cipher = encryptConnectorSecrets(
      { authMode: 'basic_app_password', username: 'rp_bot', secretToken: 'app-pass-xyz' },
      TEST_ENC_KEY
    );
    expect(cipher).not.toContain('app-pass-xyz');
    const plain = decryptConnectorSecrets(cipher, TEST_ENC_KEY);
    expect(plain.secretToken).toBe('app-pass-xyz');

    const db = createStatefulSupabaseDouble();
    const payload = { title: 'Overlap Test' };
    const hash = computeChangeHash({
      websiteId: 'site-1',
      targetUrl: 'https://example.com/pricing',
      actionType: 'title_description',
      adapterProvider: 'webhook',
      proposedPayload: payload,
    });

    // Active verifying action on /pricing
    db.tables.autopilot_actions.push(
      {
        id: 'act-active-1',
        action_code: 'RP-ACT',
        organization_id: 'org-1',
        website_id: 'site-1',
        lifecycle_state: 'VERIFYING',
        target_url: 'https://example.com/pricing/',
      },
      {
        id: 'act-overlap-2',
        action_code: 'RP-OV2',
        organization_id: 'org-1',
        website_id: 'site-1',
        lifecycle_state: 'APPROVED',
        action_type: 'title_description',
        target_url: 'https://example.com/pricing',
        adapter_provider: 'webhook',
        confidence: 90,
        proposed_payload: payload,
        change_hash: hash,
        approved_change_hash: hash,
        approved_by: 'usr-1',
        approved_at: new Date().toISOString(),
      }
    );

    const overlapBlocked = await executeAutoPilotAction({
      supabase: db.client as never,
      actionId: 'act-overlap-2',
      actorUserId: 'usr-1',
      actorRole: 'owner',
      idempotencyKey: 'exec-ov-1',
    });
    expect(overlapBlocked.ok).toBe(false);
    if (!overlapBlocked.ok) expect(overlapBlocked.code).toBe('OVERLAPPING_CONCURRENT_ACTION');

    // Activate Emergency Stop -> cancels queued background jobs & blocks execution
    const updatedPolicy = await updateSafetyPolicy({
      supabase: db.client as never,
      organizationId: 'org-1',
      websiteId: 'site-1',
      actorUserId: 'usr-owner',
      emergencyStopActive: true,
      emergencyStopReason: 'Incident freeze',
    });
    expect(updatedPolicy.emergency_stop_active).toBe(true);
    expect(db.tables.background_jobs[0].status).toBe('failed');

    const emergencyBlocked = await executeAutoPilotAction({
      supabase: db.client as never,
      actionId: 'act-overlap-2',
      actorUserId: 'usr-1',
      actorRole: 'owner',
      idempotencyKey: 'exec-es-1',
    });
    expect(emergencyBlocked.ok).toBe(false);
    if (!emergencyBlocked.ok) {
      expect(emergencyBlocked.code).toBe('EMERGENCY_STOP_ACTIVE');
      expect(emergencyBlocked.statusCode).toBe(423);
    }

    // Audit trail contains emergency stop event
    expect(
      db.tables.autopilot_audit_events.some((e) => e.event_type === 'autopilot.emergency_stop_enabled')
    ).toBe(true);
    expect(
      db.tables.audit_logs.some((e) => e.event_type === 'autopilot.emergency_stop_enabled')
    ).toBe(true);
  });
});
