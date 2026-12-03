import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { verifyAutoPilotActionSchema } from '@/src/lib/validation/schemas';
import { requireAutoPilotActionAccess } from '@/src/server/autopilot/actionAccess';
import { verifyAutoPilotAction } from '@/src/server/autopilot/verificationAndRollbackService';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid AutoPilot action id.' }, { status: 400 });
  }

  let body: unknown = {};
  const rawText = await request.text();
  if (rawText.trim()) {
    try {
      body = JSON.parse(rawText);
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }
  }

  const parsed = verifyAutoPilotActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid verification request payload.' },
      { status: 400 }
    );
  }

  const access = await requireAutoPilotActionAccess({
    actionId: id,
    allowedRoles: ['owner', 'admin', 'editor'],
  });
  if (!access.ok) return access.response;

  const res = await verifyAutoPilotAction({
    supabase: access.ctx.supabase,
    actionId: id,
    actorUserId: access.ctx.user.id,
    actorRole: access.ctx.role,
    overrideUrl: parsed.data.overrideUrl,
  });

  if (!res.ok) {
    return NextResponse.json(
      {
        error: res.error,
        action: 'action' in res ? res.action : undefined,
        verification: 'verification' in res ? res.verification : undefined,
      },
      { status: res.statusCode }
    );
  }

  return NextResponse.json(res, { status: 200 });
}
