import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthenticatedSession } from '@/src/server/authContext';
import { getContentDraftWithVersions, updateContentDraft } from '@/src/server/content/contentService';

const restoreSchema = z.object({
  versionNumber: z.coerce.number().int().min(1),
});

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
    return NextResponse.json({ versions: result.versions }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed loading version history.' },
      { status: 500 }
    );
  }
}

export async function POST(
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

  const parsed = restoreSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Valid versionNumber is required.' }, { status: 400 });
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

  const { data: versionRow } = await supabase
    .from('content_versions')
    .select('title, body, metadata_json, version_number')
    .eq('draft_id', id)
    .eq('version_number', parsed.data.versionNumber)
    .maybeSingle();

  if (!versionRow) {
    return NextResponse.json({ error: 'Requested version not found.' }, { status: 404 });
  }

  try {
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
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed restoring version.' },
      { status: 500 }
    );
  }
}
