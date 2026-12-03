import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireOrgAccess } from '@/src/server/authContext';
import { currentUtcPeriodMonth, getOrgUsageOverview } from '@/src/server/usage/quotaService';

const policySchema = z.object({
  organizationId: z.string().uuid(),
  overagePolicy: z.enum(['block', 'soft_warn', 'allow_overage']),
});

export async function GET(request: NextRequest) {
  const orgId = request.nextUrl.searchParams.get('organizationId') ?? '';
  if (!z.string().uuid().safeParse(orgId).success) {
    return NextResponse.json({ error: 'Valid organizationId query parameter is required.' }, { status: 400 });
  }

  const access = await requireOrgAccess({ organizationId: orgId });
  if (!access.ok) return access.response;

  const periodMonth = request.nextUrl.searchParams.get('periodMonth') || currentUtcPeriodMonth();
  const usage = await getOrgUsageOverview({
    supabase: access.ctx.supabase,
    organizationId: orgId,
    planId: access.ctx.organization.plan_id,
    periodMonth,
  });

  return NextResponse.json(usage, { status: 200 });
}

export async function PATCH(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = policySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid overage policy update.' },
      { status: 400 }
    );
  }

  const access = await requireOrgAccess({
    organizationId: parsed.data.organizationId,
    allowedRoles: ['owner', 'admin'],
  });
  if (!access.ok) return access.response;

  const periodMonth = currentUtcPeriodMonth();
  const { error } = await access.ctx.supabase.from('usage_periods').upsert(
    {
      organization_id: parsed.data.organizationId,
      period_month: periodMonth,
      overage_policy: parsed.data.overagePolicy,
    },
    { onConflict: 'organization_id,period_month' }
  );

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, overagePolicy: parsed.data.overagePolicy }, { status: 200 });
}
