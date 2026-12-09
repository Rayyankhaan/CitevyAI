import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { contentApprovalSchema } from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { recordContentApprovalDecision } from '@/src/server/content/contentCalendarService';

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  const draftId = request.nextUrl.searchParams.get('draftId') ?? undefined;
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  let q = access.ctx.supabase
    .from('content_approvals')
    .select('*')
    .eq('website_id', websiteId)
    .order('created_at', { ascending: false })
    .limit(50);

  if (draftId && z.string().uuid().safeParse(draftId).success) {
    q = q.eq('draft_id', draftId);
  }

  const { data, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ approvals: data ?? [] }, { status: 200 });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = contentApprovalSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid approval payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const requiredRoles =
    d.decision === 'approved' || d.decision === 'rejected'
      ? (['owner', 'admin', 'manager'] as const)
      : (['owner', 'admin', 'manager', 'editor'] as const);

  const access = await requireWebsiteAccess({
    websiteId: d.websiteId,
    allowedRoles: [...requiredRoles],
  });
  if (!access.ok) return access.response;

  try {
    const result = await recordContentApprovalDecision({
      supabase: access.ctx.supabase,
      organizationId: access.ctx.organization.id,
      websiteId: access.ctx.website.id,
      draftId: d.draftId,
      actorUserId: access.ctx.user.id,
      actorEmail: access.ctx.user.email ?? null,
      decision: d.decision,
      comment: d.comment,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed recording approval decision.' },
      { status: 400 }
    );
  }
}
