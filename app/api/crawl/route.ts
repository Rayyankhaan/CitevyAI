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
      'id, website_id, status, pages_discovered, pages_crawled, pages_queued, errors_count, technical_score, critical_count, high_count, medium_count, low_count, robots_summary, sitemap_summary, error_message, started_at, completed_at, created_at'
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
