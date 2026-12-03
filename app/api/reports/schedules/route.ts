import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireWebsiteAccess } from '@/src/server/authContext';
import {
  checkPlanEntitlement,
  loadPlanCatalog,
  resolvePlanFromCatalog,
} from '@/src/server/billing/plansAndEntitlements';

const scheduleSchema = z.object({
  websiteId: z.string().uuid(),
  cadence: z.enum(['weekly', 'biweekly', 'monthly']),
  recipientEmails: z.array(z.string().email()).min(1).max(10),
  isActive: z.boolean().default(true),
});

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = scheduleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid report schedule payload.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'manager'],
  });
  if (!access.ok) return access.response;

  const plans = await loadPlanCatalog(access.ctx.supabase);
  const plan = resolvePlanFromCatalog(plans, access.ctx.organization.plan_id);
  const ent = checkPlanEntitlement(plan, 'scheduledReports');
  if (!ent.allowed) {
    return NextResponse.json({ error: ent.reason ?? 'Scheduled reports require a paid plan.' }, { status: 403 });
  }

  const days = parsed.data.cadence === 'weekly' ? 7 : parsed.data.cadence === 'biweekly' ? 14 : 30;
  const nextRunAt = new Date(Date.now() + days * 86_400_000).toISOString();

  const { data: created, error } = await access.ctx.supabase
    .from('scheduled_reports')
    .insert({
      organization_id: access.ctx.organization.id,
      website_id: parsed.data.websiteId,
      cadence: parsed.data.cadence,
      recipient_emails: parsed.data.recipientEmails,
      is_active: parsed.data.isActive,
      next_run_at: nextRunAt,
    })
    .select('*')
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, schedule: created }, { status: 201 });
}

export async function DELETE(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  const scheduleId = request.nextUrl.searchParams.get('scheduleId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success || !z.string().uuid().safeParse(scheduleId).success) {
    return NextResponse.json({ error: 'Valid websiteId and scheduleId query params required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({
    websiteId,
    allowedRoles: ['owner', 'admin', 'manager'],
  });
  if (!access.ok) return access.response;

  await access.ctx.supabase
    .from('scheduled_reports')
    .delete()
    .eq('id', scheduleId)
    .eq('website_id', websiteId);

  return NextResponse.json({ ok: true }, { status: 200 });
}
