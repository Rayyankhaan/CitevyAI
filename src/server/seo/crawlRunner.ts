import type { SupabaseClient } from '@supabase/supabase-js';
import { CrawlConfig, executeWebsiteCrawl } from '../crawler/crawlerEngine';
import { crawlRateLimiter } from '../crawler/rateLimiter';
import { serverLog } from '../logger';
import { persistCrawlResults, updateCrawlJobProgress } from './crawlPersistence';
import { generateDeterministicRecommendations } from './recommendationsEngine';
import { analyzeCrawlResult } from './seoAnalyzer';

export async function runCrawlJobInBackground(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  domain: string;
  crawlJobId: string;
  backgroundJobId?: string;
  actorUserId?: string;
  config: CrawlConfig;
}): Promise<void> {
  const {
    supabase,
    organizationId,
    websiteId,
    domain,
    crawlJobId,
    backgroundJobId,
    actorUserId,
    config,
  } = params;

  crawlRateLimiter.markCrawlStarted(organizationId, crawlJobId);

  try {
    const startedIso = new Date().toISOString();
    await supabase
      .from('crawl_jobs')
      .update({
        status: 'running',
        started_at: startedIso,
        error_message: null,
      })
      .eq('id', crawlJobId);

    if (backgroundJobId) {
      await supabase
        .from('background_jobs')
        .update({ status: 'running', attempts: 1 })
        .eq('id', backgroundJobId);
    }

    const crawlResult = await executeWebsiteCrawl({
      domain,
      config,
      onProgress: async (progress) => {
        await updateCrawlJobProgress({ supabase, crawlJobId, progress });
      },
      shouldCancel: async () => {
        const { data } = await supabase
          .from('crawl_jobs')
          .select('status')
          .eq('id', crawlJobId)
          .maybeSingle();
        return data?.status === 'cancelled';
      },
    });

    const analysis = analyzeCrawlResult(crawlResult);
    const recommendations = generateDeterministicRecommendations(analysis.findings);

    await persistCrawlResults({
      supabase,
      organizationId,
      websiteId,
      crawlJobId,
      actorUserId,
      config,
      crawlResult,
      analysis,
      recommendations,
    });

    if (backgroundJobId) {
      await supabase
        .from('background_jobs')
        .update({
          status: crawlResult.cancelled ? 'cancelled' : 'completed',
          last_error: crawlResult.cancelled ? 'Cancelled by user.' : null,
        })
        .eq('id', backgroundJobId);
    }

    serverLog('info', 'crawl.job_completed', {
      organizationId,
      websiteId,
      crawlJobId,
      domain,
      pagesCrawled: crawlResult.pagesCrawled,
      technicalScore: analysis.technicalScore,
      findingsCount: analysis.findings.length,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected crawl execution failure';
    serverLog('error', 'crawl.job_failed', {
      organizationId,
      websiteId,
      crawlJobId,
      domain,
      message,
    });

    await supabase
      .from('crawl_jobs')
      .update({
        status: 'failed',
        completed_at: new Date().toISOString(),
        error_message: message,
      })
      .eq('id', crawlJobId);

    if (backgroundJobId) {
      await supabase
        .from('background_jobs')
        .update({ status: 'failed', last_error: message })
        .eq('id', backgroundJobId);
    }
  } finally {
    crawlRateLimiter.markCrawlFinished(organizationId, crawlJobId);
  }
}
