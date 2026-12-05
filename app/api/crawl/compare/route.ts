import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { compareCrawlJobsForWebsite } from '@/src/server/seo/crawlComparison';

const querySchema = z.object({
  websiteId: z.string().uuid('Valid websiteId is required.'),
  baseJobId: z.string().uuid('Valid baseJobId is required.'),
  compareJobId: z.string().uuid('Valid compareJobId is required.'),
});

export async function GET(request: NextRequest) {
  const parsed = querySchema.safeParse({
    websiteId: request.nextUrl.searchParams.get('websiteId') ?? '',
    baseJobId: request.nextUrl.searchParams.get('baseJobId') ?? '',
    compareJobId: request.nextUrl.searchParams.get('compareJobId') ?? '',
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid comparison parameters.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({ websiteId: parsed.data.websiteId });
  if (!access.ok) return access.response;

  const res = await compareCrawlJobsForWebsite({
    supabase: access.ctx.supabase,
    websiteId: parsed.data.websiteId,
    baseJobId: parsed.data.baseJobId,
    compareJobId: parsed.data.compareJobId,
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.status });
  }

  return NextResponse.json({ ok: true, comparison: res.comparison }, { status: 200 });
}
