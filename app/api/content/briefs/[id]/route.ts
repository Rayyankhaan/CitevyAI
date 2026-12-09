import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { updateContentBriefSchema } from '@/src/lib/validation/schemas';
import { requireAuthenticatedSession } from '@/src/server/authContext';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid brief id.' }, { status: 400 });
  }

  const sessionRes = await requireAuthenticatedSession();
  if (!sessionRes.ok) return sessionRes.response;

  const { data: brief, error } = await sessionRes.ctx.supabase
    .from('content_briefs')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (error || !brief) {
    return NextResponse.json({ error: 'Content brief not found or access denied.' }, { status: 404 });
  }
  return NextResponse.json({ brief }, { status: 200 });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid brief id.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = updateContentBriefSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid content brief update payload.' },
      { status: 400 }
    );
  }

  const sessionRes = await requireAuthenticatedSession();
  if (!sessionRes.ok) return sessionRes.response;

  const { supabase, user } = sessionRes.ctx;
  const { data: existing } = await supabase
    .from('content_briefs')
    .select('id, organization_id')
    .eq('id', id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: 'Content brief not found or access denied.' }, { status: 404 });
  }

  const { data: member } = await supabase
    .from('organization_members')
    .select('role')
    .eq('organization_id', existing.organization_id)
    .eq('user_id', user.id)
    .eq('status', 'active')
    .maybeSingle();

  if (!member || !['owner', 'admin', 'manager', 'editor'].includes(String(member.role))) {
    return NextResponse.json({ error: 'Insufficient role permissions.' }, { status: 403 });
  }

  const d = parsed.data;
  const updateFields: Record<string, unknown> = { updated_by: user.id };
  if (d.seoTitle !== undefined) updateFields.seo_title = d.seoTitle;
  if (d.slug !== undefined) updateFields.slug = d.slug;
  if (d.targetUrl !== undefined) updateFields.target_url = d.targetUrl;
  if (d.metaDescription !== undefined) updateFields.meta_description = d.metaDescription;
  if (d.searchIntent !== undefined) updateFields.search_intent = d.searchIntent;
  if (d.primaryKeyword !== undefined) updateFields.primary_keyword = d.primaryKeyword;
  if (d.secondaryKeywords !== undefined) updateFields.secondary_keywords = d.secondaryKeywords;
  if (d.h1 !== undefined) updateFields.h1 = d.h1;
  if (d.outlineJson !== undefined) updateFields.outline_json = d.outlineJson;
  if (d.questionsToAnswer !== undefined) updateFields.questions_to_answer = d.questionsToAnswer;
  if (d.recommendedSections !== undefined) updateFields.recommended_sections = d.recommendedSections;
  if (d.internalLinkingSuggestions !== undefined) updateFields.internal_linking_suggestions = d.internalLinkingSuggestions;
  if (d.schemaRecommendations !== undefined) updateFields.schema_recommendations = d.schemaRecommendations;
  if (d.qualityRequirements !== undefined) updateFields.quality_requirements = d.qualityRequirements;
  if (d.targetWordCount !== undefined) updateFields.target_word_count = d.targetWordCount;
  if (d.status !== undefined) updateFields.status = d.status;

  const { data: updated, error } = await supabase
    .from('content_briefs')
    .update(updateFields)
    .eq('id', id)
    .select('*')
    .single();

  if (error || !updated) {
    return NextResponse.json({ error: error?.message ?? 'Failed updating brief.' }, { status: 500 });
  }
  return NextResponse.json({ brief: updated }, { status: 200 });
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid brief id.' }, { status: 400 });
  }

  const sessionRes = await requireAuthenticatedSession();
  if (!sessionRes.ok) return sessionRes.response;

  const { supabase, user } = sessionRes.ctx;
  const { data: existing } = await supabase
    .from('content_briefs')
    .select('id, organization_id')
    .eq('id', id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: 'Content brief not found or access denied.' }, { status: 404 });
  }

  const { data: member } = await supabase
    .from('organization_members')
    .select('role')
    .eq('organization_id', existing.organization_id)
    .eq('user_id', user.id)
    .eq('status', 'active')
    .maybeSingle();

  if (!member || !['owner', 'admin'].includes(String(member.role))) {
    return NextResponse.json({ error: 'Only Owner or Admin can delete briefs.' }, { status: 403 });
  }

  const { error } = await supabase.from('content_briefs').delete().eq('id', id);
  if (error) return NextResponse.json({ error: 'Failed deleting brief.' }, { status: 500 });
  return NextResponse.json({ ok: true }, { status: 200 });
}
