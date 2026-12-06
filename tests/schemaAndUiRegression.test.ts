import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { loadNotificationsAndPreferences } from '@/src/server/notifications/notificationService';
import { activateVerifiedSubscription, getBillingOverview } from '@/src/server/billing/billingService';
import { listWebsiteLocations, createOrUpdateLocation } from '@/src/server/locations/locationService';
import { listTeamAndInvitations } from '@/src/server/agency/teamService';
import { generateWhiteLabelReport } from '@/src/server/reports/reportService';

type QueryRecord = {
  table: string;
  op: 'select' | 'insert' | 'update' | 'rpc';
  columns?: string;
  payload?: Record<string, unknown>;
};

function createRecordingSupabase(handlers: {
  tables?: Record<string, { data?: unknown; count?: number; single?: unknown }>;
  rpc?: Record<string, unknown>;
}) {
  const queries: QueryRecord[] = [];

  const makeBuilder = (table: string) => {
    const resData = handlers.tables?.[table]?.data ?? [];
    const resSingle =
      handlers.tables?.[table]?.single ??
      (Array.isArray(resData) ? resData[0] ?? null : resData);
    const resCount = handlers.tables?.[table]?.count ?? (Array.isArray(resData) ? resData.length : 0);

    const builder: Record<string, unknown> = {
      select(columns = '*') {
        queries.push({ table, op: 'select', columns });
        return builder;
      },
      insert(payload: Record<string, unknown>) {
        queries.push({ table, op: 'insert', payload });
        return builder;
      },
      update(payload: Record<string, unknown>) {
        queries.push({ table, op: 'update', payload });
        return builder;
      },
      upsert(payload: Record<string, unknown>) {
        queries.push({ table, op: 'update', payload });
        return builder;
      },
      eq() {
        return builder;
      },
      neq() {
        return builder;
      },
      in() {
        return builder;
      },
      is() {
        return builder;
      },
      order() {
        return builder;
      },
      limit() {
        return builder;
      },
      maybeSingle: async () => ({ data: resSingle, error: null }),
      single: async () => ({ data: resSingle ?? { id: 'generated-id' }, error: null }),
      then(resolve: (val: { data: unknown; count: number; error: null }) => void) {
        resolve({ data: resData, count: resCount, error: null });
      },
    };
    return builder;
  };

  const client = {
    from(table: string) {
      return makeBuilder(table);
    },
    async rpc(fn: string, args: Record<string, unknown>) {
      queries.push({ table: fn, op: 'rpc', payload: args });
      return { data: handlers.rpc?.[fn] ?? { allowed: true, used: 1, limit: 100, remaining: 99, overage: 0 }, error: null };
    },
  } as unknown as SupabaseClient;

  return { client, queries };
}

describe('PostgreSQL schema compatibility regressions', () => {
  it('maps notifications schema columns (subtitle, target_section, read_at, error severity) cleanly', async () => {
    const { client, queries } = createRecordingSupabase({
      tables: {
        notifications: {
          data: [
            {
              id: 'n-1',
              organization_id: 'org-1',
              category: 'payment_failure',
              severity: 'error',
              title: 'Payment failed',
              subtitle: 'Update payment method',
              target_section: '/dashboard?section=billing',
              read_at: null,
              email_status: 'sent',
              created_at: '2026-04-01T00:00:00Z',
            },
            {
              id: 'n-2',
              organization_id: 'org-1',
              category: 'seo_alert',
              severity: 'info',
              title: 'Crawl completed',
              subtitle: '24 pages checked',
              target_section: '/dashboard?section=seo-engine',
              read_at: '2026-04-02T00:00:00Z',
              email_status: null,
              created_at: '2026-04-02T00:00:00Z',
            },
          ],
        },
        notification_preferences: { single: null },
      },
    });

    const res = await loadNotificationsAndPreferences({
      supabase: client,
      organizationId: 'org-1',
      userId: 'user-1',
    });

    const selectQ = queries.find((q) => q.table === 'notifications' && q.op === 'select');
    expect(selectQ?.columns).toContain('subtitle');
    expect(selectQ?.columns).toContain('target_section');
    expect(selectQ?.columns).toContain('read_at');
    expect(selectQ?.columns).not.toContain('body');
    expect(selectQ?.columns).not.toContain('is_read');

    expect(res.notifications[0]).toMatchObject({
      severity: 'critical',
      body: 'Update payment method',
      action_url: '/dashboard?section=billing',
      is_read: false,
    });
    expect(res.notifications[1]).toMatchObject({
      severity: 'info',
      body: '24 pages checked',
      is_read: true,
    });
  });

  it('writes and reads invoices using actual amount_inr, plan_name, and metadata_json columns', async () => {
    const { client, queries } = createRecordingSupabase({
      tables: {
        subscription_plans: { data: [] },
        organizations: { single: { id: 'org-1', name: 'Acme', plan_id: 'growth' } },
        subscriptions: { single: { id: 'sub-1', plan_id: 'growth', status: 'active' } },
        payment_transactions: { data: [] },
        invoices: {
          data: [
            {
              id: 'inv-1',
              invoice_number: 'INV-2026-04-1001',
              amount_inr: 4999,
              plan_name: 'Growth',
              currency: 'INR',
              billing_cycle: 'monthly',
              status: 'paid',
              issued_at: '2026-04-01T00:00:00Z',
              metadata_json: { plan_id: 'growth', amount_minor: 499900 },
            },
          ],
        },
      },
    });

    await activateVerifiedSubscription({
      db: client,
      organizationId: 'org-1',
      planId: 'growth',
      billingCycle: 'monthly',
      currency: 'INR',
      provider: 'razorpay',
      amountMinor: 499900,
    });

    const invInsert = queries.find((q) => q.table === 'invoices' && q.op === 'insert');
    expect(invInsert?.payload).toMatchObject({
      amount_inr: 4999,
      plan_name: 'Growth',
      metadata_json: { plan_id: 'growth', amount_minor: 499900 },
    });
    expect(invInsert?.payload).not.toHaveProperty('amount_cents');
    expect(invInsert?.payload).not.toHaveProperty('plan_id');

    const notifInsert = queries.find((q) => q.table === 'notifications' && q.op === 'insert');
    expect(notifInsert?.payload).toHaveProperty('subtitle');
    expect(notifInsert?.payload).toHaveProperty('target_section');
    expect(notifInsert?.payload).not.toHaveProperty('body');

    const overview = await getBillingOverview({ supabase: client, organizationId: 'org-1' });
    expect(overview.invoices[0]).toMatchObject({
      amount_cents: 499900,
      plan_id: 'growth',
    });
  });

  it('reads and writes business_locations using name, hours_json, gbp_health, rating, review_count, pack_rank', async () => {
    const { client, queries } = createRecordingSupabase({
      tables: {
        subscription_plans: { data: [] },
        business_locations: {
          single: { id: 'loc-1' },
          data: [
            {
              id: 'loc-1',
              name: 'Clinic Koramangala',
              address: '80 Feet Road',
              city: 'Bengaluru',
              phone: '+91 80 1234',
              gbp_health: 86,
              rating: '4.9',
              review_count: 142,
              unanswered_reviews: 2,
              nap_status: 'phone_mismatch',
              pack_rank: '#2',
              hours_json: { summary: 'Mon-Sat 9am-7pm' },
              uniqueness_score: 91,
              thin_content_flag: false,
              duplicate_content_flag: false,
              local_recommendations_json: [],
            },
          ],
        },
      },
    });

    const created = await createOrUpdateLocation({
      supabase: client,
      organizationId: 'org-1',
      websiteId: 'site-1',
      planId: 'growth',
      userId: 'user-1',
      input: {
        locationName: 'Clinic Koramangala',
        address: '80 Feet Road',
        city: 'Bengaluru',
        phone: '+91 80 1234',
        hoursSummary: 'Mon-Sat 9am-7pm',
      },
    });
    expect(created.ok).toBe(true);

    const locInsert = queries.find((q) => q.table === 'business_locations' && q.op === 'insert');
    expect(locInsert?.payload).toMatchObject({
      name: 'Clinic Koramangala',
      hours_json: { summary: 'Mon-Sat 9am-7pm' },
    });
    expect(locInsert?.payload).not.toHaveProperty('location_name');
    expect(locInsert?.payload).not.toHaveProperty('hours_summary');

    const listed = await listWebsiteLocations({ supabase: client, websiteId: 'site-1' });
    expect(listed[0]).toMatchObject({
      name: 'Clinic Koramangala',
      gbpHealth: 86,
      rating: '4.9',
      reviews: 142,
      napStatus: 'Phone Mismatch',
      packRank: '#2',
      hoursSummary: 'Mon-Sat 9am-7pm',
    });
  });

  it('queries last_active_at instead of joined_at on organization_members', async () => {
    const { client, queries } = createRecordingSupabase({
      tables: {
        organization_members: {
          data: [
            {
              id: 'm-1',
              user_id: 'u-1',
              role: 'owner',
              status: 'active',
              last_active_at: '2026-04-03T10:00:00Z',
              created_at: '2026-01-01T00:00:00Z',
              profiles: { full_name: 'Rayyan', email: 'rayyan@example.com' },
            },
          ],
        },
        team_invitations: { data: [] },
      },
    });

    const team = await listTeamAndInvitations({ supabase: client, organizationId: 'org-1' });
    const memberSelect = queries.find((q) => q.table === 'organization_members' && q.op === 'select');
    expect(memberSelect?.columns).toContain('last_active_at');
    expect(memberSelect?.columns).not.toContain('joined_at');
    expect(team.members[0]?.lastActive).toBe('Last active 2026-04-03');
  });

  it('queries keyword_research_records, landing_page_audits, and citation_count in reports', async () => {
    const { client, queries } = createRecordingSupabase({
      tables: {
        subscription_plans: { data: [] },
        websites: { single: { id: 'site-1', domain: 'example.com', business_name: 'Example Co' } },
        crawl_jobs: { single: null },
        seo_findings: { data: [] },
        ai_visibility_runs: { data: [] },
        ai_citation_sources: { data: [] },
        keyword_research_records: { data: [] },
        competitors: { data: [] },
        landing_page_audits: { data: [] },
        autopilot_actions: { data: [] },
        seo_change_checkpoints: { data: [] },
        google_telemetry_snapshots: { single: null },
        generated_reports: { single: { id: 'rep-1' } },
      },
    });

    const reportRes = await generateWhiteLabelReport({
      supabase: client,
      organizationId: 'org-1',
      organizationName: 'Example Agency',
      planId: 'agency',
      websiteId: 'site-1',
      userId: 'u-1',
      input: {
        title: 'Monthly Report',
        dateRangeStart: '2026-03-01',
        dateRangeEnd: '2026-03-31',
        sections: ['executive_summary', 'keywords', 'landing_intelligence'],
      },
    });
    expect(reportRes.ok).toBe(true);

    const queriedTables = queries.map((q) => q.table);
    expect(queriedTables).toContain('keyword_research_records');
    expect(queriedTables).toContain('landing_page_audits');
    expect(queriedTables).not.toContain('seo_keyword_research');
    expect(queriedTables).not.toContain('landing_audits');

    const citQuery = queries.find((q) => q.table === 'ai_citation_sources' && q.op === 'select');
    expect(citQuery?.columns).toContain('citation_count');
    expect(citQuery?.columns).not.toContain('mention_count');
  });
});
