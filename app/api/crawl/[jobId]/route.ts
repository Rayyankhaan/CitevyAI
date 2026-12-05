import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthenticatedSession } from '@/src/server/authContext';

const jobIdSchema = z.string().uuid('Invalid crawl job ID.');

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const { jobId } = await context.params;
  const valid = jobIdSchema.safeParse(jobId);
  if (!valid.success) {
    return NextResponse.json({ error: valid.error.issues[0]?.message ?? 'Invalid jobId.' }, { status: 400 });
  }

  const session = await requireAuthenticatedSession();
  if (!session.ok) return session.response;

  const { supabase } = session.ctx;
  const { data: job, error } = await supabase
    .from('crawl_jobs')
    .select(
      'id, organization_id, website_id, status, config_json, pages_discovered, pages_crawled, pages_failed, pages_queued, errors_count, duration_ms, status_distribution_json, category_scores_json, previous_score, technical_score, critical_count, high_count, medium_count, low_count, robots_summary, sitemap_summary, error_message, started_at, completed_at, created_at'
    )
    .eq('id', valid.data)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: 'Failed to load crawl job.' }, { status: 500 });
  }

  if (!job) {
    return NextResponse.json({ error: 'Crawl job not found or access denied.' }, { status: 404 });
  }

  return NextResponse.json({ job }, { status: 200 });
}
