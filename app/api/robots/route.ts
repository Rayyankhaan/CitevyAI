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
  const { data: analysis, error } = await supabase
    .from('robots_analyses')
    .select(
      'id, crawl_job_id, robots_url, fetch_status, found, raw_content, parse_errors, sitemaps_declared, rules_json, blocked_paths_sample, analyzed_at'
    )
    .eq('website_id', website.id)
    .order('analyzed_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: 'Failed to load robots.txt analysis.' }, { status: 500 });
  }

  return NextResponse.json({ robots: analysis ?? null }, { status: 200 });
}
