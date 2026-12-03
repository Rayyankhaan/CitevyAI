import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { updateRecommendationStatusSchema } from '@/src/lib/validation/schemas';
import { requireAuthenticatedSession } from '@/src/server/authContext';
import { serverLog } from '@/src/server/logger';

const idSchema = z.string().uuid('Invalid recommendation ID.');

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const validId = idSchema.safeParse(id);
  if (!validId.success) {
    return NextResponse.json({ error: validId.error.issues[0]?.message ?? 'Invalid ID.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = updateRecommendationStatusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid recommendation status.' },
      { status: 400 }
    );
  }

  const session = await requireAuthenticatedSession();
  if (!session.ok) return session.response;

  const { supabase, user } = session.ctx;

  // RLS recommendations_update_editor enforces org membership & owner/admin/editor role
  const { data: updated, error } = await supabase
    .from('recommendations')
    .update({ status: parsed.data.status })
    .eq('id', validId.data)
    .select('id, organization_id, website_id, status, title')
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: 'Failed to update recommendation.' }, { status: 500 });
  }

  if (!updated) {
    return NextResponse.json(
      { error: 'Recommendation not found or insufficient permissions.' },
      { status: 404 }
    );
  }

  await supabase.from('audit_logs').insert({
    organization_id: updated.organization_id,
    actor_user_id: user.id,
    event_type: `recommendation.${parsed.data.status}`,
    resource_type: 'recommendation',
    resource_id: updated.id,
    metadata: { title: updated.title },
  });

  serverLog('info', 'recommendation.status_updated', {
    userId: user.id,
    recommendationId: updated.id,
    status: parsed.data.status,
  });

  return NextResponse.json({ ok: true, recommendation: updated }, { status: 200 });
}
