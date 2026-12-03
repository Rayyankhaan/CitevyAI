import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as billingGet, POST as billingPost } from '@/app/api/billing/route';
import { POST as razorpayWebhookPost } from '@/app/api/billing/webhooks/razorpay/route';
import { POST as stripeWebhookPost } from '@/app/api/billing/webhooks/stripe/route';
import { handlePaymentWebhook } from '@/src/server/billing/billingService';
import {
  verifyRazorpayCheckoutSignature,
  verifyRazorpayWebhookSignature,
  verifyStripeWebhookSignature,
} from '@/src/server/billing/paymentProviders';
import {
  DEFAULT_PLAN_CATALOG,
  USAGE_METRIC_DEFINITIONS,
  checkPlanEntitlement,
  getPlanChargeMinorUnits,
  normalizeDbPlanId,
} from '@/src/server/billing/plansAndEntitlements';
import { InMemoryAtomicQuotaStore } from '@/src/server/usage/quotaService';

function createMockWebhookAdminClient(opts?: { duplicateEvent?: boolean }) {
  const updatedTables: Array<{ table: string; payload: Record<string, unknown> }> = [];
  const insertedNotifications: Array<Record<string, unknown>> = [];
  const seenEvents = new Set<string>(opts?.duplicateEvent ? ['razorpay:evt_dupe_1'] : []);

  const mock = {
    from(table: string) {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        order() {
          return this;
        },
        limit() {
          return this;
        },
        async maybeSingle() {
          if (table === 'subscriptions') {
            return { data: { id: 'sub-1', plan_id: 'growth' }, error: null };
          }
          return { data: null, error: null };
        },
        async insert(row: Record<string, unknown>) {
          if (table === 'payment_webhook_events') {
            const key = `${row.provider}:${row.provider_event_id}`;
            if (seenEvents.has(key)) {
              return { error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
            }
            seenEvents.add(key);
          }
          if (table === 'notifications') {
            insertedNotifications.push(row);
          }
          return { error: null };
        },
        update(payload: Record<string, unknown>) {
          updatedTables.push({ table, payload });
          return {
            eq() {
              return {
                eq: async () => ({ error: null }),
                then: (resolve: (v: { error: null }) => void) => resolve({ error: null }),
              };
            },
          };
        },
        async upsert() {
          return { error: null };
        },
      };
    },
  };

  return {
    client: mock as unknown as SupabaseClient,
    updatedTables,
    insertedNotifications,
  };
}

describe('Phase 5: Subscriptions, Payment Webhooks & Atomic Quotas', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('defines configurable commercial tiers, 13 quota metrics, and feature entitlements', () => {
    expect(DEFAULT_PLAN_CATALOG.map((p) => p.id)).toEqual([
      'free',
      'starter',
      'growth',
      'agency',
      'business_pro',
    ]);
    expect(normalizeDbPlanId('business-pro')).toBe('business_pro');
    expect(USAGE_METRIC_DEFINITIONS).toHaveLength(13);

    for (const plan of DEFAULT_PLAN_CATALOG) {
      for (const def of USAGE_METRIC_DEFINITIONS) {
        expect(typeof plan.quotas[def.metric]).toBe('number');
      }
    }

    const free = DEFAULT_PLAN_CATALOG[0];
    const starter = DEFAULT_PLAN_CATALOG[1];
    const growth = DEFAULT_PLAN_CATALOG[2];
    const agency = DEFAULT_PLAN_CATALOG[3];

    expect(getPlanChargeMinorUnits({ plan: starter, billingCycle: 'monthly', currency: 'INR' })).toBe(49900);
    expect(checkPlanEntitlement(free, 'autoPilotCms').allowed).toBe(false);
    expect(checkPlanEntitlement(starter, 'developerApi').allowed).toBe(false);
    expect(checkPlanEntitlement(growth, 'autoPilotCms').allowed).toBe(true);
    expect(checkPlanEntitlement(growth, 'developerApi').allowed).toBe(true);
    expect(checkPlanEntitlement(growth, 'whiteLabelReports').allowed).toBe(false);
    expect(checkPlanEntitlement(agency, 'whiteLabelReports').allowed).toBe(true);
    expect(checkPlanEntitlement(agency, 'agencyMode').allowed).toBe(true);
    expect(checkPlanEntitlement(agency, 'agencyMode', 'canceled').allowed).toBe(false);
  });

  it('verifies Razorpay checkout and webhook HMAC signatures strictly', () => {
    const keySecret = 'rzp_test_secret_987654321';
    const orderId = 'order_ABC123';
    const paymentId = 'pay_XYZ999';
    const validCheckoutSig = crypto
      .createHmac('sha256', keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    expect(
      verifyRazorpayCheckoutSignature({
        orderId,
        paymentId,
        signature: validCheckoutSig,
        keySecret,
      })
    ).toBe(true);

    expect(
      verifyRazorpayCheckoutSignature({
        orderId,
        paymentId,
        signature: '0'.repeat(64),
        keySecret,
      })
    ).toBe(false);

    const whSecret = 'rzp_wh_secret_123456';
    const rawBody = JSON.stringify({ id: 'evt_1', event: 'payment.captured' });
    const whSig = crypto.createHmac('sha256', whSecret).update(rawBody).digest('hex');

    expect(verifyRazorpayWebhookSignature({ rawBody, signature: whSig, webhookSecret: whSecret })).toBe(true);
    expect(verifyRazorpayWebhookSignature({ rawBody, signature: 'tampered', webhookSecret: whSecret })).toBe(false);
  });

  it('verifies Stripe timestamped HMAC signatures and rejects replay attacks', () => {
    const whSecret = 'whsec_test_secret_stripe_123';
    const rawBody = JSON.stringify({ id: 'evt_stripe_1', type: 'invoice.paid' });
    const now = 1760000000;
    const v1 = crypto.createHmac('sha256', whSecret).update(`${now}.${rawBody}`).digest('hex');

    expect(
      verifyStripeWebhookSignature({
        rawBody,
        signatureHeader: `t=${now},v1=${v1}`,
        webhookSecret: whSecret,
        nowSeconds: now + 30,
      }).valid
    ).toBe(true);

    // Expired replay outside 300s window
    const expired = verifyStripeWebhookSignature({
      rawBody,
      signatureHeader: `t=${now - 600},v1=${v1}`,
      webhookSecret: whSecret,
      nowSeconds: now,
    });
    expect(expired.valid).toBe(false);

    // Tampered v1 digest
    const tampered = verifyStripeWebhookSignature({
      rawBody,
      signatureHeader: `t=${now},v1=${'f'.repeat(64)}`,
      webhookSecret: whSecret,
      nowSeconds: now,
    });
    expect(tampered.valid).toBe(false);
  });

  it('handles webhook deduplication and non-destructive payment failure grace periods', async () => {
    const whSecret = 'rzp_wh_secret_dedupe';
    const failBody = JSON.stringify({
      id: 'evt_fail_1',
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: 'pay_fail_1',
            error_description: 'Card declined',
            notes: { organizationId: '11111111-1111-4111-8111-111111111111' },
          },
        },
      },
    });
    const sig = crypto.createHmac('sha256', whSecret).update(failBody).digest('hex');

    const { client, updatedTables, insertedNotifications } = createMockWebhookAdminClient();

    // First call processes failed payment -> past_due + grace period + notification, NEVER modifies websites/autopilot
    const res1 = await handlePaymentWebhook({
      adminClient: client,
      provider: 'razorpay',
      rawBody: failBody,
      signatureHeader: sig,
      webhookSecretOverride: whSecret,
    });
    expect(res1.ok).toBe(true);
    expect(res1.duplicate).toBeFalsy();
    const subUpdate = updatedTables.find((u) => u.table === 'subscriptions');
    expect(subUpdate?.payload.status).toBe('past_due');
    expect(typeof subUpdate?.payload.grace_period_ends_at).toBe('string');
    expect(updatedTables.some((u) => u.table === 'websites' || u.table === 'autopilot_actions')).toBe(false);
    expect(insertedNotifications[0]?.category).toBe('payment_failure');

    // Second identical webhook event is idempotently ignored
    const res2 = await handlePaymentWebhook({
      adminClient: client,
      provider: 'razorpay',
      rawBody: failBody,
      signatureHeader: sig,
      webhookSecretOverride: whSecret,
    });
    expect(res2.ok).toBe(true);
    expect(res2.duplicate).toBe(true);

    // Invalid signature is rejected 401
    const bad = await handlePaymentWebhook({
      adminClient: client,
      provider: 'razorpay',
      rawBody: failBody,
      signatureHeader: 'invalid',
      webhookSecretOverride: whSecret,
    });
    expect(bad.ok).toBe(false);
    expect(bad.statusCode).toBe(401);
  });

  it('enforces serialized atomic quota limits without race-condition over-allocation', async () => {
    const store = new InMemoryAtomicQuotaStore();
    const orgId = 'org-race-test';

    // Fire 15 parallel requests against limit 5
    const results = await Promise.all(
      Array.from({ length: 15 }, () =>
        store.consume({
          organizationId: orgId,
          metric: 'ai_prompts',
          units: 1,
          limit: 5,
          allowOverage: false,
          periodMonth: '2026-12',
        })
      )
    );

    const allowed = results.filter((r) => r.allowed);
    const denied = results.filter((r) => !r.allowed);
    expect(allowed).toHaveLength(5);
    expect(denied).toHaveLength(10);
    expect(allowed[3]?.warningThresholdReached).toBe(80);
    expect(allowed[4]?.warningThresholdReached).toBe(100);

    // Overage policy allows overflow and tracks overage units
    const overageRes = await store.consume({
      organizationId: orgId,
      metric: 'crawl_pages',
      units: 120,
      limit: 100,
      allowOverage: true,
      periodMonth: '2026-12',
    });
    expect(overageRes.allowed).toBe(true);
    expect(overageRes.overage).toBe(20);
  });

  it('rejects unauthenticated or forged billing and webhook route calls', async () => {
    const badQuery = await billingGet(new NextRequest('http://localhost:3000/api/billing'));
    expect(badQuery.status).toBe(400);

    // Forged arbitrary upgrade action does not exist in billingActionSchema
    const forgedUpgrade = await billingPost(
      new NextRequest('http://localhost:3000/api/billing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upgrade_plan_directly',
          organizationId: '11111111-1111-4111-8111-111111111111',
          planId: 'business_pro',
        }),
      })
    );
    expect(forgedUpgrade.status).toBe(400);

    // Unauthenticated start_checkout fails closed (401/503)
    const unauthCheckout = await billingPost(
      new NextRequest('http://localhost:3000/api/billing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'start_checkout',
          organizationId: '11111111-1111-4111-8111-111111111111',
          planId: 'growth',
        }),
      })
    );
    expect([401, 503]).toContain(unauthCheckout.status);

    // Unsigned webhooks fail closed (401/503)
    const rzpRes = await razorpayWebhookPost(
      new NextRequest('http://localhost:3000/api/billing/webhooks/razorpay', {
        method: 'POST',
        body: '{}',
      })
    );
    expect([401, 503]).toContain(rzpRes.status);

    const stripeRes = await stripeWebhookPost(
      new NextRequest('http://localhost:3000/api/billing/webhooks/stripe', {
        method: 'POST',
        body: '{}',
      })
    );
    expect([401, 503]).toContain(stripeRes.status);
  });
});
