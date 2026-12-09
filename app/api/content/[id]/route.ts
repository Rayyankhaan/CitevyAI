import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { contentUpdateSchema } from '@/src/lib/validation/schemas';
import { requireAuthenticatedSession } from '@/src/server/authContext';
import {
  autosaveContentDraft,
  duplicateContentDraft,
  getContentDraftWithVersions,
  updateContentDraft,
} from '@/src/server/content/contentService';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid draft id.' }, { status: 400 });
  }

  const sessionRes = await requireAuthenticatedSession();
  if (!sessionRes.ok) return sessionRes.response;

  try {
    const result = await getContentDraftWithVersions(sessionRes.ctx.supabase, id);
    if (!result.draft) {
      return NextResponse.json({ error: 'Draft not found or access denied.' }, { status: 404 });
    }
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed loading draft.' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid draft id.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = contentUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid draft update payload.' },
      { status: 400 }
    );
  }

  const sessionRes = await requireAuthenticatedSession();
  if (!sessionRes.ok) return sessionRes.response;

  const { supabase, user } = sessionRes.ctx;

  const { data: existing } = await supabase
    .from('content_drafts')
    .select('id, organization_id')
    .eq('id', id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: 'Draft not found or access denied.' }, { status: 404 });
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

  try {
    if (parsed.data.action === 'autosave') {
      const updated = await autosaveContentDraft({
        supabase,
        draftId: id,
        userId: user.id,
        title: parsed.data.title,
        body: parsed.data.body,
        targetUrl: parsed.data.targetUrl,
        targetKeyword: parsed.data.targetKeyword,
      });
      return NextResponse.json({ draft: updated, autosaved: true }, { status: 200 });
    }

    if (parsed.data.action === 'duplicate') {
      const created = await duplicateContentDraft({ supabase, draftId: id, userId: user.id });
      return NextResponse.json({ draft: created }, { status: 201 });
    }

    if (parsed.data.action === 'restore' && parsed.data.restoreVersionNumber) {
      const { data: versionRow } = await supabase
        .from('content_versions')
        .select('title, body, metadata_json, version_number')
        .eq('draft_id', id)
        .eq('version_number', parsed.data.restoreVersionNumber)
        .maybeSingle();

      if (!versionRow) {
        return NextResponse.json({ error: 'Requested version not found.' }, { status: 404 });
      }

      const restored = await updateContentDraft({
        supabase,
        draftId: id,
        userId: user.id,
        title: String(versionRow.title),
        body: String(versionRow.body),
        metadataJson: (versionRow.metadata_json ?? {}) as Record<string, unknown>,
        changeNote: `Restored from v${versionRow.version_number}`,
        sourceAction: 'restore',
      });
      return NextResponse.json({ draft: restored }, { status: 200 });
    }

    const updated = await updateContentDraft({
      supabase,
      draftId: id,
      userId: user.id,
      title: parsed.data.title,
      body: parsed.data.body,
      targetUrl: parsed.data.targetUrl,
      targetKeyword: parsed.data.targetKeyword,
      status: parsed.data.status,
      briefId: parsed.data.briefId,
      campaignId: parsed.data.campaignId,
      assigneeUserId: parsed.data.assigneeUserId,
      changeNote: parsed.data.changeNote,
    });
    return NextResponse.json({ draft: updated }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed updating draft.' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid draft id.' }, { status: 400 });
  }

  const sessionRes = await requireAuthenticatedSession();
  if (!sessionRes.ok) return sessionRes.response;

  const { supabase, user } = sessionRes.ctx;
  const { data: existing } = await supabase
    .from('content_drafts')
    .select('id, organization_id')
    .eq('id', id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: 'Draft not found or access denied.' }, { status: 404 });
  }

  const { data: member } = await supabase
    .from('organization_members')
    .select('role')
    .eq('organization_id', existing.organization_id)
    .eq('user_id', user.id)
    .eq('status', 'active')
    .maybeSingle();

  if (!member || !['owner', 'admin'].includes(String(member.role))) {
    return NextResponse.json({ error: 'Only Owner or Admin can delete drafts.' }, { status: 403 });
  }

  const { error } = await supabase.from('content_drafts').delete().eq('id', id);
  if (error) {
    return NextResponse.json({ error: 'Failed deleting draft.' }, { status: 500 });
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
