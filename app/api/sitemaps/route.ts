import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireWebsiteAccess } from '@/src/server/authContext';

const querySchema = z.object({
  websiteId: z.string().uuid('Valid websiteId query parameter is required.'),
});

export async function GET(request: NextRequest) {
  const parsed = querySchema.safeParse({
    websiteId: request.nextUrl.searchParams.get('websiteId') ?? '',
  });
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid websiteId.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId: parsed.data.websiteId });
  if (!access.ok) return access.response;

  const { supabase, website } = access.ctx;

  const { data: latestJob } = await supabase
    .from('crawl_jobs')
    .select('id')
    .eq('website_id', website.id)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!latestJob) {
    return NextResponse.json({ sitemaps: [] }, { status: 200 });
  }

  const { data: sitemaps, error } = await supabase
    .from('sitemap_analyses')
    .select(
      'id, crawl_job_id, sitemap_url, sitemap_type, fetch_status, valid, total_urls, sample_urls, child_sitemaps, errors, missing_from_crawl_count, non_200_sample, analyzed_at'
    )
    .eq('website_id', website.id)
    .eq('crawl_job_id', latestJob.id)
    .order('analyzed_at', { ascending: false });

  if (error) {
    return NextResponse.json({ error: 'Failed to load sitemap analyses.' }, { status: 500 });
  }

  return NextResponse.json({ sitemaps: sitemaps ?? [] }, { status: 200 });
}
