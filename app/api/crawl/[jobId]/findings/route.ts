import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { findingsFilterSchema } from '@/src/lib/validation/schemas';
import { requireAuthenticatedSession } from '@/src/server/authContext';

const jobIdSchema = z.string().uuid('Invalid crawl job ID.');

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const { jobId } = await context.params;
  const validJob = jobIdSchema.safeParse(jobId);
  if (!validJob.success) {
    return NextResponse.json({ error: validJob.error.issues[0]?.message ?? 'Invalid jobId.' }, { status: 400 });
  }

  const parsed = findingsFilterSchema.safeParse({
    page: request.nextUrl.searchParams.get('page') ?? '1',
    pageSize: request.nextUrl.searchParams.get('pageSize') ?? '25',
    search: request.nextUrl.searchParams.get('search') ?? '',
    severity: request.nextUrl.searchParams.get('severity') ?? 'All',
    category: request.nextUrl.searchParams.get('category') ?? 'All',
    status: request.nextUrl.searchParams.get('status') ?? 'All',
  });
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid filter params.' }, { status: 400 });
  }

  const session = await requireAuthenticatedSession();
  if (!session.ok) return session.response;

  const { supabase } = session.ctx;
  const { page, pageSize, search, severity, category, status } = parsed.data;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = supabase
    .from('seo_findings')
    .select(
      'id, crawl_job_id, crawled_page_id, rule_id, engine, category, severity, title, description, affected_url, evidence, recommended_fix, confidence, status, verification_status, resolved_in_crawl_job_id, detected_at',
      { count: 'exact' }
    )
    .eq('crawl_job_id', validJob.data)
    .order('detected_at', { ascending: false })
    .range(from, to);

  if (severity !== 'All') query = query.eq('severity', severity);
  if (category !== 'All') query = query.eq('category', category);
  if (status !== 'All') query = query.eq('status', status);
  if (search) {
    query = query.or(`title.ilike.%${search}%,affected_url.ilike.%${search}%,description.ilike.%${search}%`);
  }

  const { data: findings, count, error } = await query;

  if (error) {
    return NextResponse.json({ error: 'Failed to load crawl findings.' }, { status: 500 });
  }

  return NextResponse.json(
    {
      findings: findings ?? [],
      total: count ?? 0,
      page,
      pageSize,
    },
    { status: 200 }
  );
}
