import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { approveAutoPilotActionSchema } from '@/src/lib/validation/schemas';
import { requireAutoPilotActionAccess } from '@/src/server/autopilot/actionAccess';
import { transitionAutoPilotApproval } from '@/src/server/autopilot/executionService';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid AutoPilot action id.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = approveAutoPilotActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid approval payload.' },
      { status: 400 }
    );
  }

  const access = await requireAutoPilotActionAccess({
    actionId: id,
    allowedRoles: ['owner', 'admin', 'editor'],
  });
  if (!access.ok) return access.response;

  const res = await transitionAutoPilotApproval({
    supabase: access.ctx.supabase,
    actionId: id,
    actorUserId: access.ctx.user.id,
    actorRole: access.ctx.role,
    decision: parsed.data.decision,
    reason: parsed.data.reason,
    expectedChangeHash: parsed.data.expectedChangeHash,
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.statusCode });
  }
  return NextResponse.json({ action: res.action }, { status: 200 });
}
