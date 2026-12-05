import { after, NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { startCrawlSchema } from '@/src/lib/validation/schemas';
import { createUserScopedTokenClient, requireWebsiteAccess } from '@/src/server/authContext';
import { enforceCrawlStartLimits } from '@/src/server/crawler/rateLimiter';
import { serverLog } from '@/src/server/logger';
import { runCrawlJobInBackground } from '@/src/server/seo/crawlRunner';

const websiteIdQuerySchema = z.object({
  websiteId: z.string().uuid('Valid websiteId query parameter is required.'),
});

export async function GET(request: NextRequest) {
  const rawWebsiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  const parsed = websiteIdQuerySchema.safeParse({ websiteId: rawWebsiteId });
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid websiteId.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({ websiteId: parsed.data.websiteId });
  if (!access.ok) return access.response;

  const { supabase } = access.ctx;
  const { data: jobs, error } = await supabase
    .from('crawl_jobs')
    .select(
      'id, website_id, status, pages_discovered, pages_crawled, pages_failed, pages_queued, errors_count, duration_ms, status_distribution_json, category_scores_json, previous_score, technical_score, critical_count, high_count, medium_count, low_count, robots_summary, sitemap_summary, error_message, started_at, completed_at, created_at'
    )
    .eq('website_id', parsed.data.websiteId)
    .order('created_at', { ascending: false })
    .limit(20);

  if (error) {
    return NextResponse.json({ error: 'Failed to load crawl jobs.' }, { status: 500 });
  }

  return NextResponse.json({ jobs: jobs ?? [] }, { status: 200 });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = startCrawlSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid crawl configuration.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'editor'],
  });
  if (!access.ok) return access.response;

  const { supabase, user, accessToken, website, organization } = access.ctx;

  if (!accessToken) {
    return NextResponse.json(
      { error: 'Session access token unavailable. Please sign in again.' },
      { status: 401 }
    );
  }

  // Enforce plan monthly pages_limit
  const currentPeriod = new Date().toISOString().slice(0, 7);
  const { data: usageRows } = await supabase
    .from('usage_records')
    .select('quantity')
    .eq('organization_id', organization.id)
    .eq('metric', 'pages_crawled')
    .eq('period_month', currentPeriod);

  const usedThisMonth = (usageRows ?? []).reduce((sum, r) => sum + Number(r.quantity ?? 0), 0);
  const remainingQuota = Math.max(0, organization.pages_limit - usedThisMonth);

  if (remainingQuota <= 0) {
    return NextResponse.json(
      {
        error: `Monthly crawl quota reached (${usedThisMonth}/${organization.pages_limit} pages on ${organization.plan_id} plan).`,
      },
      { status: 429 }
    );
  }

  const rateCheck = enforceCrawlStartLimits({
    orgId: organization.id,
    domain: website.domain,
  });
  if (!rateCheck.ok) {
    return NextResponse.json(
      { error: rateCheck.error, retryAfterSeconds: rateCheck.retryAfterSeconds },
      {
        status: 429,
        headers: { 'Retry-After': String(rateCheck.retryAfterSeconds) },
      }
    );
  }

  const effectiveMaxPages = Math.min(parsed.data.maxPages, remainingQuota, 100);
  const config = {
    maxPages: effectiveMaxPages,
    maxDepth: parsed.data.maxDepth,
    concurrency: parsed.data.concurrency,
    timeoutMs: parsed.data.timeoutMs,
    userAgent: parsed.data.userAgent,
    respectRobotsTxt: parsed.data.respectRobotsTxt,
    checkExternalLinks: parsed.data.checkExternalLinks,
  };

  // Enforce DB-backed single active crawl per website (and recover stale jobs > 15m)
  const { data: activeJobs } = await supabase
    .from('crawl_jobs')
    .select('id, status, started_at, created_at')
    .eq('website_id', website.id)
    .in('status', ['queued', 'running']);

  const staleCutoffMs = Date.now() - 15 * 60_000;
  for (const activeJob of activeJobs ?? []) {
    const ts = Date.parse(String(activeJob.started_at ?? activeJob.created_at));
    if (Number.isFinite(ts) && ts < staleCutoffMs) {
      await supabase
        .from('crawl_jobs')
        .update({
          status: 'failed',
          completed_at: new Date().toISOString(),
          error_message: 'Previous crawl job timed out after 15 minutes.',
        })
        .eq('id', activeJob.id);
    } else {
      return NextResponse.json(
        {
          error: 'A live crawl is already queued or running for this website.',
          activeJobId: activeJob.id,
        },
        { status: 409 }
      );
    }
  }

  const { data: crawlJob, error: jobInsertErr } = await supabase
    .from('crawl_jobs')
    .insert({
      organization_id: organization.id,
      website_id: website.id,
      triggered_by: user.id,
      status: 'queued',
      config_json: config,
      pages_discovered: 1,
      pages_crawled: 0,
      pages_queued: 1,
    })
    .select('id, status, config_json, created_at')
    .single();

  if (jobInsertErr?.code === '23505') {
    return NextResponse.json(
      { error: 'A live crawl is already active for this website.' },
      { status: 409 }
    );
  }

  if (jobInsertErr || !crawlJob) {
    serverLog('error', 'crawl.create_job_failed', {
      userId: user.id,
      websiteId: website.id,
      message: jobInsertErr?.message ?? 'unknown',
    });
    return NextResponse.json({ error: 'Failed to create crawl job.' }, { status: 500 });
  }

  const { data: bgJob } = await supabase
    .from('background_jobs')
    .insert({
      organization_id: organization.id,
      website_id: website.id,
      job_type: 'manual_crawl',
      status: 'queued',
      payload: {
        crawl_job_id: crawlJob.id,
        domain: website.domain,
        config,
      },
    })
    .select('id')
    .single();

  const backgroundClient = createUserScopedTokenClient(accessToken);
  if (!backgroundClient) {
    return NextResponse.json({ error: 'Failed to initialize scoped background client.' }, { status: 500 });
  }

  after(async () => {
    await runCrawlJobInBackground({
      supabase: backgroundClient,
      organizationId: organization.id,
      websiteId: website.id,
      domain: website.domain,
      crawlJobId: crawlJob.id,
      backgroundJobId: bgJob?.id,
      actorUserId: user.id,
      config,
    });
  });

  serverLog('info', 'crawl.queued', {
    userId: user.id,
    organizationId: organization.id,
    websiteId: website.id,
    crawlJobId: crawlJob.id,
    maxPages: effectiveMaxPages,
  });

  return NextResponse.json(
    {
      ok: true,
      jobId: crawlJob.id,
      status: 'queued',
      effectiveMaxPages,
      remainingQuota,
    },
    { status: 202 }
  );
}

export async function PATCH(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = z
    .object({
      jobId: z.string().uuid('Valid jobId is required.'),
      action: z.literal('cancel'),
    })
    .safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid cancel crawl payload.' },
      { status: 400 }
    );
  }

  const { createSupabaseServerClient } = await import('@/src/lib/supabase/server');
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: 'Supabase not configured.' }, { status: 503 });
  }

  const { data: job } = await supabase
    .from('crawl_jobs')
    .select('id, website_id, status')
    .eq('id', parsed.data.jobId)
    .maybeSingle();

  if (!job) {
    return NextResponse.json({ error: 'Crawl job not found.' }, { status: 404 });
  }

  const access = await requireWebsiteAccess({
    websiteId: String(job.website_id),
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  if (job.status !== 'queued' && job.status !== 'running') {
    return NextResponse.json(
      { error: `Crawl job is already in terminal state "${job.status}".` },
      { status: 409 }
    );
  }

  const nowIso = new Date().toISOString();
  const { data: updated, error } = await access.ctx.supabase
    .from('crawl_jobs')
    .update({
      status: 'cancelled',
      completed_at: nowIso,
      error_message: 'Cancelled by user.',
    })
    .eq('id', job.id)
    .select('id, status, completed_at')
    .single();

  if (error) {
    return NextResponse.json({ error: 'Failed to cancel crawl job.' }, { status: 500 });
  }

  await access.ctx.supabase
    .from('background_jobs')
    .update({ status: 'cancelled', last_error: 'Cancelled by user.' })
    .eq('payload->>crawl_job_id', String(job.id))
    .in('status', ['queued', 'running']);

  serverLog('info', 'crawl.cancelled', {
    userId: access.ctx.user.id,
    websiteId: access.ctx.website.id,
    crawlJobId: job.id,
  });

  return NextResponse.json({ ok: true, job: updated }, { status: 200 });
}
