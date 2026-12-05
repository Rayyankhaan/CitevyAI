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

  const { data: jobs } = await supabase
    .from('crawl_jobs')
    .select(
      'id, status, pages_discovered, pages_crawled, pages_failed, pages_queued, errors_count, duration_ms, status_distribution_json, category_scores_json, previous_score, technical_score, critical_count, high_count, medium_count, low_count, robots_summary, sitemap_summary, error_message, started_at, completed_at, created_at'
    )
    .eq('website_id', website.id)
    .order('created_at', { ascending: false })
    .limit(12);

  const latestJob = jobs?.[0] ?? null;
  const latestCompleted = (jobs ?? []).find((j) => j.status === 'completed') ?? latestJob;

  let categoryBreakdown: Record<string, number> = {};
  let recommendations: unknown[] = [];

  if (latestCompleted) {
    const { data: findingsMeta } = await supabase
      .from('seo_findings')
      .select('category')
      .eq('crawl_job_id', latestCompleted.id);

    categoryBreakdown = (findingsMeta ?? []).reduce<Record<string, number>>((acc, row) => {
      const cat = String(row.category ?? 'technical');
      acc[cat] = (acc[cat] ?? 0) + 1;
      return acc;
    }, {});

    const { data: recs } = await supabase
      .from('recommendations')
      .select(
        'id, crawl_job_id, rule_id, engine, title, problem, summary, affected_pages, evidence, severity, estimated_impact, confidence, effort, suggested_action, implementation_guidance, status, assigned_to, rejected_reason, verification_status, verified_by_crawl_id, created_at'
      )
      .eq('crawl_job_id', latestCompleted.id)
      .order('confidence', { ascending: false })
      .limit(30);

    recommendations = recs ?? [];
  }

  return NextResponse.json(
    {
      websiteId: website.id,
      domain: website.domain,
      latestJob,
      latestCompletedJob: latestCompleted,
      history: jobs ?? [],
      categoryBreakdown,
      recommendations,
    },
    { status: 200 }
  );
}
