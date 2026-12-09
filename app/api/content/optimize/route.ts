import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { optimizeContentSchema } from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import {
  listOptimizationRuns,
  runAndPersistContentOptimization,
} from '@/src/server/content/contentOptimizerService';

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  const draftId = request.nextUrl.searchParams.get('draftId') ?? undefined;
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  try {
    const runs = await listOptimizationRuns(access.ctx.supabase, websiteId, draftId);
    return NextResponse.json({ runs }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed loading optimization runs.' },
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

  const parsed = optimizeContentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid content optimization payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const access = await requireWebsiteAccess({
    websiteId: d.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor', 'analyst'],
  });
  if (!access.ok) return access.response;

  try {
    const run = await runAndPersistContentOptimization({
      supabase: access.ctx.supabase,
      organizationId: access.ctx.organization.id,
      websiteId: access.ctx.website.id,
      userId: access.ctx.user.id,
      draftId: d.draftId,
      briefId: d.briefId,
      title: d.title,
      metaTitle: d.metaTitle,
      metaDescription: d.metaDescription,
      targetUrl: d.targetUrl,
      primaryKeyword: d.primaryKeyword,
      secondaryKeywords: d.secondaryKeywords,
      searchIntent: d.searchIntent,
      bodyMarkdown: d.bodyMarkdown,
    });
    return NextResponse.json({ run }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed running SEO optimization check.' },
      { status: 500 }
    );
  }
}
