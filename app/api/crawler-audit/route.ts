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

  const { data: policies, error } = await supabase
    .from('crawler_policies')
    .select(
      'id, crawl_job_id, bot_name, vendor, purpose, allowed, explicit_policy, policy_status, bot_category, matched_rules, source_evidence, explanation, analyzed_at, last_crawled_at'
    )
    .eq('website_id', website.id)
    .order('bot_name', { ascending: true });

  if (error) {
    return NextResponse.json({ error: 'Failed to load AI crawler policies.' }, { status: 500 });
  }

  const { data: robots } = await supabase
    .from('robots_analyses')
    .select('robots_url, fetch_status, found, raw_content, parse_errors, analyzed_at')
    .eq('website_id', website.id)
    .order('analyzed_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  return NextResponse.json(
    {
      policies: policies ?? [],
      robots: robots ?? null,
    },
    { status: 200 }
  );
}
