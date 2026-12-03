import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { knowledgeReviewSchema } from '@/src/lib/validation/schemas';
import { requireAuthenticatedSession } from '@/src/server/authContext';
import { reviewKnowledgeRecord } from '@/src/server/knowledge/knowledgeExtractor';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid knowledge record id.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = knowledgeReviewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid review payload.' },
      { status: 400 }
    );
  }

  const sessionRes = await requireAuthenticatedSession();
  if (!sessionRes.ok) return sessionRes.response;

  const { supabase, user } = sessionRes.ctx;
  const table = parsed.data.targetType === 'fact' ? 'knowledge_facts' : 'knowledge_entities';
  const { data: existing } = await supabase
    .from(table)
    .select('id, organization_id')
    .eq('id', id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: 'Knowledge record not found or access denied.' }, { status: 404 });
  }

  const { data: member } = await supabase
    .from('organization_members')
    .select('role')
    .eq('organization_id', existing.organization_id)
    .eq('user_id', user.id)
    .eq('status', 'active')
    .maybeSingle();

  if (!member || !['owner', 'admin', 'editor'].includes(String(member.role))) {
    return NextResponse.json({ error: 'Insufficient role permissions.' }, { status: 403 });
  }

  try {
    const updated = await reviewKnowledgeRecord({
      supabase,
      organizationId: String(existing.organization_id),
      userId: user.id,
      targetType: parsed.data.targetType,
      recordId: id,
      verificationStatus: parsed.data.verificationStatus,
      correctedValue: parsed.data.correctedValue,
    });
    return NextResponse.json({ record: updated }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed reviewing knowledge record.' },
      { status: 500 }
    );
  }
}
