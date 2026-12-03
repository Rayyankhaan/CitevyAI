import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getServerEnv } from '@/src/lib/env';
import { createSupabaseAdminClient } from '@/src/lib/supabase/server';
import { DEFAULT_CRAWL_CONFIG } from '@/src/server/crawler/crawlerEngine';
import { serverLog } from '@/src/server/logger';
import { runCrawlJobInBackground } from '@/src/server/seo/crawlRunner';

function isValidCronBearer(authHeader: string | null, expectedSecret: string): boolean {
  if (!authHeader || !expectedSecret) return false;
  const prefix = 'Bearer ';
  if (!authHeader.startsWith(prefix)) return false;
  const provided = authHeader.slice(prefix.length).trim();
  if (!provided || provided.length !== expectedSecret.length) return false;
  return crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expectedSecret));
}

export async function POST(request: NextRequest) {
  const srv = getServerEnv();
  if (!srv.CRON_SECRET) {
    return NextResponse.json(
      { error: 'CRON_SECRET is not configured on the server.' },
      { status: 503 }
    );
  }

  const authHeader = request.headers.get('authorization');
  if (!isValidCronBearer(authHeader, srv.CRON_SECRET)) {
    return NextResponse.json({ error: 'Unauthorized worker trigger.' }, { status: 401 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: 'SUPABASE_SERVICE_ROLE_KEY is required for background cron worker.' },
      { status: 503 }
    );
  }

  const { data: queuedJobs, error } = await admin
    .from('background_jobs')
    .select('id, organization_id, website_id, job_type, payload, attempts')
    .in('job_type', ['manual_crawl', 'scheduled_crawl'])
    .eq('status', 'queued')
    .lte('run_after', new Date().toISOString())
    .order('created_at', { ascending: true })
    .limit(3);

  if (error) {
    return NextResponse.json({ error: 'Failed to poll background_jobs queue.' }, { status: 500 });
  }

  let processed = 0;
  for (const job of queuedJobs ?? []) {
    if (!job.organization_id || !job.website_id) continue;

    const payload = (job.payload ?? {}) as Record<string, unknown>;
    const crawlJobId = typeof payload.crawl_job_id === 'string' ? payload.crawl_job_id : '';
    const { data: website } = await admin
      .from('websites')
      .select('domain')
      .eq('id', job.website_id)
      .maybeSingle();

    if (!website?.domain || !crawlJobId) {
      await admin
        .from('background_jobs')
        .update({ status: 'failed', last_error: 'Missing website domain or crawl_job_id in payload' })
        .eq('id', job.id);
      continue;
    }

    const rawConfig = (payload.config ?? {}) as Record<string, unknown>;
    const config = {
      maxPages: typeof rawConfig.maxPages === 'number' ? rawConfig.maxPages : DEFAULT_CRAWL_CONFIG.maxPages,
      maxDepth: typeof rawConfig.maxDepth === 'number' ? rawConfig.maxDepth : DEFAULT_CRAWL_CONFIG.maxDepth,
      concurrency:
        typeof rawConfig.concurrency === 'number' ? rawConfig.concurrency : DEFAULT_CRAWL_CONFIG.concurrency,
      timeoutMs: typeof rawConfig.timeoutMs === 'number' ? rawConfig.timeoutMs : DEFAULT_CRAWL_CONFIG.timeoutMs,
      userAgent: typeof rawConfig.userAgent === 'string' ? rawConfig.userAgent : DEFAULT_CRAWL_CONFIG.userAgent,
      respectRobotsTxt:
        typeof rawConfig.respectRobotsTxt === 'boolean' ? rawConfig.respectRobotsTxt : true,
      checkExternalLinks:
        typeof rawConfig.checkExternalLinks === 'boolean' ? rawConfig.checkExternalLinks : true,
    };

    await runCrawlJobInBackground({
      supabase: admin,
      organizationId: String(job.organization_id),
      websiteId: String(job.website_id),
      domain: String(website.domain),
      crawlJobId,
      backgroundJobId: String(job.id),
      config,
    });
    processed += 1;
  }

  serverLog('info', 'worker.crawl_sweep_completed', { processed });
  return NextResponse.json({ ok: true, processed }, { status: 200 });
}
