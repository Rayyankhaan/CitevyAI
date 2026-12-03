import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin } from '@/src/server/authContext';
import { loadPlanCatalog, normalizeDbPlanId } from '@/src/server/billing/plansAndEntitlements';

const adminPatchSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('update_plan'),
    planId: z.enum(['free', 'starter', 'growth', 'agency', 'business_pro']),
    monthlyPriceInr: z.number().int().min(0).max(500000),
    annualPriceInr: z.number().int().min(0).max(5000000),
    monthlyPriceUsd: z.number().int().min(0).max(50000),
    gracePeriodDays: z.number().int().min(0).max(60),
    quotas: z.record(z.string(), z.number().int().min(0).max(10000000)),
    entitlements: z.record(z.string(), z.boolean()),
  }),
  z.object({
    action: z.literal('override_org_plan'),
    organizationId: z.string().uuid(),
    planId: z.enum(['free', 'starter', 'growth', 'agency', 'business_pro']),
    status: z.enum(['active', 'trialing', 'past_due', 'canceled']).optional(),
  }),
]);

export async function GET() {
  const adminCheck = await requirePlatformAdmin();
  if (!adminCheck.ok) return adminCheck.response;

  const { adminClient, user } = adminCheck.ctx;

  const [
    plans,
    { data: orgs },
    { data: profiles },
    { data: subs },
    { data: webhooks },
    { data: jobs },
    { data: aiUsage },
    { data: adminLogs },
  ] = await Promise.all([
    loadPlanCatalog(adminClient),
    adminClient.from('organizations').select('id, name, slug, plan_id, pages_limit, prompts_limit, created_at').order('created_at', { ascending: false }).limit(50),
    adminClient.from('profiles').select('id, email, full_name, is_platform_admin, created_at').order('created_at', { ascending: false }).limit(50),
    adminClient.from('subscriptions').select('*').order('updated_at', { ascending: false }).limit(50),
    adminClient.from('payment_webhook_events').select('id, provider, provider_event_id, event_type, processing_status, signature_verified, created_at').order('created_at', { ascending: false }).limit(30),
    adminClient.from('background_jobs').select('id, organization_id, job_type, status, attempts, last_error, created_at').order('created_at', { ascending: false }).limit(30),
    adminClient.from('ai_provider_usage').select('id, organization_id, feature, provider, model_id, total_tokens, estimated_cost_usd, status, created_at').order('created_at', { ascending: false }).limit(30),
    adminClient.from('platform_admin_audit_logs').select('*').order('created_at', { ascending: false }).limit(30),
  ]);

  await adminClient.from('platform_admin_audit_logs').insert({
    admin_user_id: user.id,
    admin_email: user.email ?? 'admin',
    action: 'admin.overview_viewed',
    target_type: 'platform',
  });

  return NextResponse.json(
    {
      plans,
      organizations: orgs ?? [],
      users: profiles ?? [],
      subscriptions: subs ?? [],
      webhookEvents: webhooks ?? [],
      backgroundJobs: jobs ?? [],
      aiUsage: aiUsage ?? [],
      auditLogs: adminLogs ?? [],
    },
    { status: 200 }
  );
}

export async function PATCH(request: NextRequest) {
  const adminCheck = await requirePlatformAdmin();
  if (!adminCheck.ok) return adminCheck.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = adminPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid platform admin update payload.' },
      { status: 400 }
    );
  }

  const { adminClient, user } = adminCheck.ctx;
  const d = parsed.data;

  if (d.action === 'update_plan') {
    const dbPlan = normalizeDbPlanId(d.planId);
    const { error } = await adminClient
      .from('subscription_plans')
      .update({
        monthly_price_inr: d.monthlyPriceInr,
        annual_price_inr: d.annualPriceInr,
        monthly_price_usd: d.monthlyPriceUsd,
        grace_period_days: d.gracePeriodDays,
        quotas_json: d.quotas,
        entitlements_json: d.entitlements,
      })
      .eq('id', dbPlan);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    await adminClient.from('platform_admin_audit_logs').insert({
      admin_user_id: user.id,
      admin_email: user.email ?? 'admin',
      action: 'admin.plan_updated',
      target_type: 'subscription_plan',
      target_id: dbPlan,
      details_json: d,
    });

    return NextResponse.json({ ok: true }, { status: 200 });
  }

  const plans = await loadPlanCatalog(adminClient);
  const targetPlan = plans.find((p) => p.id === d.planId) ?? plans[0];

  await adminClient
    .from('organizations')
    .update({
      plan_id: targetPlan.id,
      pages_limit: targetPlan.quotas.crawl_pages,
      prompts_limit: targetPlan.quotas.ai_prompts,
    })
    .eq('id', d.organizationId);

  await adminClient
    .from('subscriptions')
    .update({
      plan_id: targetPlan.id,
      ...(d.status ? { status: d.status } : {}),
    })
    .eq('organization_id', d.organizationId);

  await adminClient.from('platform_admin_audit_logs').insert({
    admin_user_id: user.id,
    admin_email: user.email ?? 'admin',
    action: 'admin.org_plan_overridden',
    target_type: 'organization',
    target_id: d.organizationId,
    details_json: { planId: targetPlan.id, status: d.status },
  });

  return NextResponse.json({ ok: true }, { status: 200 });
}
