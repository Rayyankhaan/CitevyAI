import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { publishContentSchema } from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import {
  listPublishingConnectionsAndJobs,
  publishDraftToCms,
} from '@/src/server/content/contentPublishingService';

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  try {
    const data = await listPublishingConnectionsAndJobs(access.ctx.supabase, websiteId);
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed loading publishing integrations.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = publishContentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid CMS publishing payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const access = await requireWebsiteAccess({
    websiteId: d.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  const result = await publishDraftToCms({
    supabase: access.ctx.supabase,
    organizationId: access.ctx.organization.id,
    websiteId: access.ctx.website.id,
    userId: access.ctx.user.id,
    draftId: d.draftId,
    provider: d.provider,
    targetStatus: d.targetStatus,
    scheduledFor: d.scheduledFor,
    userConfirmedPublish: d.userConfirmedPublish,
  });

  return NextResponse.json(
    { ok: result.ok, error: result.error, job: result.job },
    { status: result.statusCode }
  );
}
