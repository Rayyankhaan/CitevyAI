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

  // Recover stale running crawl background jobs (> 15m)
  const staleIso = new Date(Date.now() - 15 * 60_000).toISOString();
  const { data: staleJobs } = await admin
    .from('background_jobs')
    .select('id, attempts')
    .in('job_type', ['manual_crawl', 'scheduled_crawl'])
    .eq('status', 'running')
    .lt('updated_at', staleIso)
    .limit(5);

  for (const stale of staleJobs ?? []) {
    const attempts = Number(stale.attempts ?? 1);
    if (attempts < 3) {
      await admin
        .from('background_jobs')
        .update({
          status: 'queued',
          run_after: new Date(Date.now() + attempts * 60_000).toISOString(),
          last_error: 'Recovered stale running job for retry.',
        })
        .eq('id', stale.id);
    } else {
      await admin
        .from('background_jobs')
        .update({ status: 'failed', last_error: 'Exceeded maximum crawl retry attempts (3).' })
        .eq('id', stale.id);
    }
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

    const nextAttempts = Number(job.attempts ?? 0) + 1;
    try {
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
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Worker crawl execution error';
      if (nextAttempts < 3) {
        await admin
          .from('background_jobs')
          .update({
            status: 'queued',
            attempts: nextAttempts,
            run_after: new Date(Date.now() + nextAttempts * 60_000).toISOString(),
            last_error: msg,
          })
          .eq('id', job.id);
      } else {
        await admin
          .from('background_jobs')
          .update({ status: 'failed', attempts: nextAttempts, last_error: msg })
          .eq('id', job.id);
      }
    }
  }

  // Also enqueue due scheduled crawls (daily / weekly) for websites with no active job
  let scheduledEnqueued = 0;
  const { data: scheduledSites } = await admin
    .from('websites')
    .select('id, organization_id, domain, last_crawled_at, crawl_config_json')
    .limit(50);

  for (const site of scheduledSites ?? []) {
    const cfg = (site.crawl_config_json ?? {}) as Record<string, unknown>;
    const freq = String(cfg.crawlFrequency ?? 'manual');
    if (freq !== 'daily' && freq !== 'weekly') continue;

    const intervalMs = freq === 'daily' ? 24 * 3_600_000 : 7 * 24 * 3_600_000;
    const lastMs = site.last_crawled_at ? Date.parse(String(site.last_crawled_at)) : 0;
    if (lastMs && Date.now() - lastMs < intervalMs) continue;

    const { data: activeExisting } = await admin
      .from('crawl_jobs')
      .select('id')
      .eq('website_id', site.id)
      .in('status', ['queued', 'running'])
      .limit(1);

    if ((activeExisting ?? []).length > 0) continue;

    const scheduleConfig = {
      maxPages: Math.min(100, Math.max(1, Number(cfg.maxPages ?? DEFAULT_CRAWL_CONFIG.maxPages))),
      maxDepth: Math.min(5, Math.max(1, Number(cfg.maxDepth ?? DEFAULT_CRAWL_CONFIG.maxDepth))),
      concurrency: DEFAULT_CRAWL_CONFIG.concurrency,
      timeoutMs: DEFAULT_CRAWL_CONFIG.timeoutMs,
      userAgent: DEFAULT_CRAWL_CONFIG.userAgent,
      respectRobotsTxt: cfg.respectRobotsTxt !== false,
      checkExternalLinks: cfg.checkExternalLinks !== false,
    };

    const { data: newCrawlJob } = await admin
      .from('crawl_jobs')
      .insert({
        organization_id: site.organization_id,
        website_id: site.id,
        status: 'queued',
        config_json: scheduleConfig,
        pages_discovered: 1,
        pages_crawled: 0,
        pages_queued: 1,
      })
      .select('id')
      .maybeSingle();

    if (newCrawlJob?.id) {
      await admin.from('background_jobs').insert({
        organization_id: site.organization_id,
        website_id: site.id,
        job_type: 'scheduled_crawl',
        status: 'queued',
        payload: {
          crawl_job_id: newCrawlJob.id,
          domain: site.domain,
          config: scheduleConfig,
        },
      });
      scheduledEnqueued += 1;
    }
  }

  serverLog('info', 'worker.crawl_sweep_completed', { processed, scheduledEnqueued });
  return NextResponse.json({ ok: true, processed, scheduledEnqueued }, { status: 200 });
}
