import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { listContentDrafts } from '@/src/server/content/contentService';

export async function GET(request: NextRequest) {
  const parsed = z
    .object({ websiteId: z.string().uuid('Valid websiteId is required.') })
    .safeParse({ websiteId: request.nextUrl.searchParams.get('websiteId') ?? '' });

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid websiteId.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({ websiteId: parsed.data.websiteId });
  if (!access.ok) return access.response;

  try {
    const drafts = await listContentDrafts(access.ctx.supabase, parsed.data.websiteId);
    return NextResponse.json({ drafts }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed loading content drafts.' },
      { status: 500 }
    );
  }
}
