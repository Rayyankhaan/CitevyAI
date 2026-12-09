import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { approvalActionDecisionSchema } from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { requireAutoPilotActionAccess } from '@/src/server/autopilot/actionAccess';
import { transitionAutoPilotApproval } from '@/src/server/autopilot/executionService';

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  const [{ data: pendingActions }, { data: approvalHistory }] = await Promise.all([
    access.ctx.supabase
      .from('autopilot_actions')
      .select('*')
      .eq('website_id', access.ctx.website.id)
      .in('lifecycle_state', ['AWAITING_APPROVAL', 'DISCOVERED', 'PLANNED'])
      .order('created_at', { ascending: false })
      .limit(80),
    access.ctx.supabase
      .from('automation_approvals')
      .select('*')
      .eq('website_id', access.ctx.website.id)
      .order('created_at', { ascending: false })
      .limit(80),
  ]);

  return NextResponse.json(
    {
      pendingActions: pendingActions ?? [],
      approvalHistory: approvalHistory ?? [],
    },
    { status: 200 }
  );
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = approvalActionDecisionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid approval decision payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const access = await requireAutoPilotActionAccess({
    actionId: d.actionId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  const res = await transitionAutoPilotApproval({
    supabase: access.ctx.supabase,
    actionId: d.actionId,
    actorUserId: access.ctx.user.id,
    actorRole: access.ctx.role,
    decision: d.decision,
    reason: d.reason,
    expectedChangeHash: d.expectedChangeHash,
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.statusCode });
  }

  return NextResponse.json({ action: res.action }, { status: 200 });
}
