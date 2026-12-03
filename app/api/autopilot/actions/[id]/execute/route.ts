import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { executeAutoPilotActionSchema } from '@/src/lib/validation/schemas';
import { requireAutoPilotActionAccess } from '@/src/server/autopilot/actionAccess';
import { executeAutoPilotAction } from '@/src/server/autopilot/executionService';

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

  const parsed = executeAutoPilotActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid execution request payload.' },
      { status: 400 }
    );
  }

  const access = await requireAutoPilotActionAccess({
    actionId: id,
    allowedRoles: ['owner', 'admin', 'editor'],
  });
  if (!access.ok) return access.response;

  const res = await executeAutoPilotAction({
    supabase: access.ctx.supabase,
    actionId: id,
    actorUserId: access.ctx.user.id,
    actorRole: access.ctx.role,
    idempotencyKey: parsed.data.idempotencyKey,
    expectedChangeHash: parsed.data.expectedChangeHash,
    queueOnly: parsed.data.queueOnly,
    allowOverlap: parsed.data.allowOverlap,
  });

  if (!res.ok) {
    return NextResponse.json(
      { error: res.error, code: res.code, action: 'action' in res ? res.action : undefined },
      { status: res.statusCode }
    );
  }

  return NextResponse.json(res, { status: res.statusCode });
}
