import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { updateSeoCheckpointSchema } from '@/src/lib/validation/schemas';
import { aiErrorToResponse } from '@/src/server/ai/httpError';
import { requireAuthenticatedSession } from '@/src/server/authContext';
import { transitionCheckpoint } from '@/src/server/checkpoints/checkpointService';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid checkpoint id.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = updateSeoCheckpointSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid checkpoint transition payload.' },
      { status: 400 }
    );
  }

  const sessionRes = await requireAuthenticatedSession();
  if (!sessionRes.ok) return sessionRes.response;

  try {
    const res = await transitionCheckpoint({
      supabase: sessionRes.ctx.supabase,
      userId: sessionRes.ctx.user.id,
      checkpointId: id,
      action: parsed.data.action,
      measuredClicks: parsed.data.measuredClicks,
      measuredImpressions: parsed.data.measuredImpressions,
      measuredAvgPosition: parsed.data.measuredAvgPosition,
      indexed: parsed.data.indexed,
      googleUpdateDetected: parsed.data.googleUpdateDetected,
      note: parsed.data.note,
    });

    if ('notFound' in res) {
      return NextResponse.json({ error: 'Checkpoint not found or access denied.' }, { status: 404 });
    }
    if ('forbidden' in res) {
      return NextResponse.json({ error: 'Insufficient role permissions.' }, { status: 403 });
    }

    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return aiErrorToResponse(err);
  }
}
