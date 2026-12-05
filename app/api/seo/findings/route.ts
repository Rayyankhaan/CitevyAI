import { NextRequest, NextResponse } from 'next/server';
import { findingsFilterSchema, updateFindingStatusSchema } from '@/src/lib/validation/schemas';
import { requireAuthenticatedSession, requireWebsiteAccess } from '@/src/server/authContext';

export async function GET(request: NextRequest) {
  const parsed = findingsFilterSchema.safeParse({
    websiteId: request.nextUrl.searchParams.get('websiteId') ?? undefined,
    jobId: request.nextUrl.searchParams.get('jobId') ?? undefined,
    severity: request.nextUrl.searchParams.get('severity') ?? 'All',
    category: request.nextUrl.searchParams.get('category') ?? 'All',
    status: request.nextUrl.searchParams.get('status') ?? 'All',
    search: request.nextUrl.searchParams.get('search') ?? '',
    page: request.nextUrl.searchParams.get('page') ?? '1',
    pageSize: request.nextUrl.searchParams.get('pageSize') ?? '25',
  });

  if (!parsed.success || !parsed.data.websiteId) {
    return NextResponse.json(
      { error: parsed.success ? 'websiteId query parameter is required.' : parsed.error.issues[0]?.message ?? 'Invalid query.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({ websiteId: parsed.data.websiteId });
  if (!access.ok) return access.response;

  const { supabase } = access.ctx;
  const { websiteId, jobId, severity, category, status, search, page, pageSize } = parsed.data;

  // If no explicit jobId, target the latest completed/running crawl_job for this website
  let targetJobId = jobId;
  if (!targetJobId) {
    const { data: latestJob } = await supabase
      .from('crawl_jobs')
      .select('id')
      .eq('website_id', websiteId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    targetJobId = latestJob?.id;
  }

  if (!targetJobId) {
    return NextResponse.json({ findings: [], total: 0, page, pageSize, jobId: null }, { status: 200 });
  }

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = supabase
    .from('seo_findings')
    .select(
      'id, crawl_job_id, crawled_page_id, rule_id, engine, category, severity, title, description, affected_url, evidence, recommended_fix, confidence, status, verification_status, resolved_in_crawl_job_id, detected_at',
      { count: 'exact' }
    )
    .eq('website_id', websiteId)
    .eq('crawl_job_id', targetJobId)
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
    return NextResponse.json({ error: 'Failed to load SEO findings.' }, { status: 500 });
  }

  return NextResponse.json(
    {
      findings: findings ?? [],
      total: count ?? 0,
      page,
      pageSize,
      jobId: targetJobId,
    },
    { status: 200 }
  );
}

export async function PATCH(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = updateFindingStatusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid finding status update.' },
      { status: 400 }
    );
  }

  const session = await requireAuthenticatedSession();
  if (!session.ok) return session.response;

  const { supabase } = session.ctx;
  const { data: updated, error } = await supabase
    .from('seo_findings')
    .update({ status: parsed.data.status })
    .eq('id', parsed.data.findingId)
    .select('id, status')
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: 'Failed to update finding status.' }, { status: 500 });
  }

  if (!updated) {
    return NextResponse.json({ error: 'Finding not found or insufficient role permissions.' }, { status: 404 });
  }

  return NextResponse.json({ ok: true, finding: updated }, { status: 200 });
}
