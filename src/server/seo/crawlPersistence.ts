import type { SupabaseClient } from '@supabase/supabase-js';
import { CrawlConfig, CrawlExecutionResult, CrawlProgressSnapshot } from '../crawler/crawlerEngine';
import { serverLog } from '../logger';
import { GeneratedRecommendation } from './recommendationsEngine';
import { SeoAnalysisSummary } from './seoAnalyzer';

export async function updateCrawlJobProgress(params: {
  supabase: SupabaseClient;
  crawlJobId: string;
  progress: CrawlProgressSnapshot;
}): Promise<void> {
  const { error } = await params.supabase
    .from('crawl_jobs')
    .update({
      pages_discovered: params.progress.pagesDiscovered,
      pages_crawled: params.progress.pagesCrawled,
      pages_queued: params.progress.pagesQueued,
      errors_count: params.progress.errorsCount,
    })
    .eq('id', params.crawlJobId);

  if (error) {
    serverLog('warn', 'crawl.progress_update_failed', {
      crawlJobId: params.crawlJobId,
      message: error.message,
    });
  }
}

export async function persistCrawlResults(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  crawlJobId: string;
  actorUserId?: string;
  config: CrawlConfig;
  crawlResult: CrawlExecutionResult;
  analysis: SeoAnalysisSummary;
  recommendations: GeneratedRecommendation[];
}): Promise<void> {
  const {
    supabase,
    organizationId,
    websiteId,
    crawlJobId,
    actorUserId,
    crawlResult,
    analysis,
    recommendations,
  } = params;

  // 1. Upsert crawled_pages and map URL -> crawled_page_id
  const pageIdByUrl = new Map<string, string>();
  if (crawlResult.pages.length > 0) {
    const pageRows = crawlResult.pages.map((p) => ({
      organization_id: organizationId,
      website_id: websiteId,
      crawl_job_id: crawlJobId,
      url: p.url,
      final_url: p.finalUrl,
      depth: p.depth,
      http_status: p.httpStatus,
      response_time_ms: p.responseTimeMs,
      html_size_bytes: p.htmlSizeBytes,
      content_type: p.contentType,
      title: p.title,
      meta_description: p.metaDescription,
      canonical_url: p.canonicalUrl,
      robots_meta: p.robotsMeta,
      x_robots_tag: p.xRobotsTag,
      is_indexable: p.isIndexable,
      blocked_by_robots: p.blockedByRobots,
      redirect_chain: p.redirectChain,
      h1_texts: p.h1Texts,
      headings_json: p.headings.slice(0, 60),
      internal_links_count: p.internalLinksCount,
      external_links_count: p.externalLinksCount,
      incoming_internal_links: p.incomingInternalLinks,
      broken_links_json: p.brokenLinks.slice(0, 20),
      images_total: p.imagesTotal,
      images_missing_alt: p.imagesMissingAlt,
      images_empty_alt: p.imagesEmptyAlt,
      images_missing_dimensions: p.imagesMissingDimensions,
      html_lang: p.htmlLang,
      has_viewport: p.hasViewport,
      has_mixed_content: p.hasMixedContent,
      schema_types: p.schemaTypes,
      json_ld_valid: p.jsonLdValid,
      script_count: p.scriptCount,
      stylesheet_count: p.stylesheetCount,
      word_count: p.wordCount,
      error_message: p.errorMessage,
      lcp_ms: null,
      cls: null,
      inp_ms: null,
    }));

    const { data: insertedPages, error: pagesErr } = await supabase
      .from('crawled_pages')
      .upsert(pageRows, { onConflict: 'crawl_job_id,url' })
      .select('id, url');

    if (pagesErr) {
      throw new Error(`Failed to persist crawled pages: ${pagesErr.message}`);
    }

    for (const row of insertedPages ?? []) {
      pageIdByUrl.set(String(row.url), String(row.id));
    }
  }

  // 2. Persist robots_analyses
  const blockedSample = crawlResult.robots.allRules
    .filter((r) => r.directive === 'disallow' && r.pattern)
    .slice(0, 25)
    .map((r) => `${r.userAgent}: ${r.pattern}`);

  const { error: robotsErr } = await supabase.from('robots_analyses').insert({
    organization_id: organizationId,
    website_id: websiteId,
    crawl_job_id: crawlJobId,
    robots_url: crawlResult.robots.robotsUrl,
    fetch_status: crawlResult.robots.fetchStatus,
    found: crawlResult.robots.found,
    raw_content: crawlResult.robots.rawContent,
    parse_errors: crawlResult.robots.parseErrors,
    sitemaps_declared: crawlResult.robots.sitemaps,
    rules_json: crawlResult.robots.allRules.slice(0, 200),
    blocked_paths_sample: blockedSample,
  });

  if (robotsErr) {
    serverLog('warn', 'crawl.robots_insert_failed', { crawlJobId, message: robotsErr.message });
  }

  // 3. Persist sitemap_analyses
  if (crawlResult.sitemaps.length > 0) {
    const crawledSet = new Set(crawlResult.pages.map((p) => p.url));
    const sitemapRows = crawlResult.sitemaps.map((sm) => {
      const missingCount = sm.urls.filter((u) => !crawledSet.has(u)).length;
      const non200Sample = sm.urls
        .filter((u) => {
          const st = crawlResult.internalLinkStatuses.get(u);
          return st !== undefined && (st === 0 || st >= 400);
        })
        .slice(0, 15)
        .map((u) => ({ url: u, status: crawlResult.internalLinkStatuses.get(u) ?? 0 }));

      return {
        organization_id: organizationId,
        website_id: websiteId,
        crawl_job_id: crawlJobId,
        sitemap_url: sm.sitemapUrl,
        sitemap_type: sm.sitemapType,
        fetch_status: sm.fetchStatus,
        valid: sm.valid,
        total_urls: sm.totalUrls,
        sample_urls: sm.urls.slice(0, 25),
        child_sitemaps: sm.childSitemaps,
        errors: sm.errors,
        missing_from_crawl_count: missingCount,
        non_200_sample: non200Sample,
      };
    });

    const { error: smErr } = await supabase.from('sitemap_analyses').insert(sitemapRows);
    if (smErr) {
      serverLog('warn', 'crawl.sitemap_insert_failed', { crawlJobId, message: smErr.message });
    }
  }

  // 4. Upsert AI Crawler Policies (9 bots)
  if (crawlResult.aiCrawlerAudit.length > 0) {
    const nowIso = new Date().toISOString();
    const policyRows = crawlResult.aiCrawlerAudit.map((item) => ({
      organization_id: organizationId,
      website_id: websiteId,
      crawl_job_id: crawlJobId,
      bot_name: item.botName,
      vendor: item.vendor,
      purpose: item.purpose,
      allowed: item.allowed,
      explicit_policy: item.explicitPolicy,
      policy_status: item.policyStatus,
      bot_category: item.category,
      matched_rules: item.matchedRules,
      source_evidence: item.sourceEvidence,
      explanation: item.explanation,
      analyzed_at: nowIso,
      last_crawled_at: nowIso,
    }));

    const { error: cpErr } = await supabase
      .from('crawler_policies')
      .upsert(policyRows, { onConflict: 'website_id,bot_name' });

    if (cpErr) {
      serverLog('warn', 'crawl.crawler_policies_upsert_failed', { crawlJobId, message: cpErr.message });
    }
  }

  // 5. Persist SEO Findings safely across sequential crawls
  const newFindingKeys = new Set(
    analysis.findings.map((f) => `${f.ruleId}::${f.affectedUrl ?? '__site__'}`)
  );

  // Load prior open findings for this website (from earlier crawls) to mark recurring vs verified_fixed vs uninspected
  const { data: priorOpenFindings } = await supabase
    .from('seo_findings')
    .select('id, rule_id, affected_url, crawl_job_id')
    .eq('website_id', websiteId)
    .neq('crawl_job_id', crawlJobId)
    .eq('status', 'open');

  const priorOpenKeys = new Set(
    (priorOpenFindings ?? []).map((f) => `${f.rule_id}::${f.affected_url ?? '__site__'}`)
  );

  await supabase.from('seo_findings').delete().eq('crawl_job_id', crawlJobId);

  if (analysis.findings.length > 0) {
    const findingRows = analysis.findings.map((f) => {
      const k = `${f.ruleId}::${f.affectedUrl ?? '__site__'}`;
      return {
        organization_id: organizationId,
        website_id: websiteId,
        crawl_job_id: crawlJobId,
        crawled_page_id: f.affectedUrl ? pageIdByUrl.get(f.affectedUrl) ?? null : null,
        rule_id: f.ruleId,
        engine: f.engine,
        category: f.category,
        severity: f.severity,
        title: f.title,
        description: f.description,
        affected_url: f.affectedUrl,
        evidence: f.evidence,
        recommended_fix: f.recommendedFix,
        confidence: f.confidence,
        status: 'open',
        verification_status: priorOpenKeys.has(k) ? 'verified_open' : 'unverified',
      };
    });

    const { error: findErr } = await supabase.from('seo_findings').insert(findingRows);
    if (findErr) {
      throw new Error(`Failed to persist SEO findings: ${findErr.message}`);
    }
  }

  // Update prior open findings safely: only resolve if their URL WAS cleanly inspected in this crawl
  if ((priorOpenFindings ?? []).length > 0) {
    const { isPageCleanlyInspectedForRule } = await import('./crawlComparison');
    const inspectedByUrl = new Map(
      crawlResult.pages.map((p) => [
        p.url,
        { url: p.url, http_status: p.httpStatus, blocked_by_robots: p.blockedByRobots },
      ])
    );

    const verifiedFixedIds: string[] = [];
    const uninspectedIds: string[] = [];

    for (const oldF of priorOpenFindings ?? []) {
      const k = `${oldF.rule_id}::${oldF.affected_url ?? '__site__'}`;
      if (newFindingKeys.has(k)) continue;
      const check = isPageCleanlyInspectedForRule(
        oldF.affected_url ? String(oldF.affected_url) : null,
        inspectedByUrl,
        String(oldF.rule_id)
      );
      if (check.inspected) {
        verifiedFixedIds.push(String(oldF.id));
      } else {
        uninspectedIds.push(String(oldF.id));
      }
    }

    if (verifiedFixedIds.length > 0) {
      await supabase
        .from('seo_findings')
        .update({
          status: 'resolved',
          verification_status: 'verified_fixed',
          resolved_in_crawl_job_id: crawlJobId,
        })
        .in('id', verifiedFixedIds);
    }

    if (uninspectedIds.length > 0) {
      await supabase
        .from('seo_findings')
        .update({
          verification_status: 'uninspected_in_latest_crawl',
        })
        .in('id', uninspectedIds);
    }
  }

  // 6. Persist Recommendations (replace pending/new recommendations for this job)
  await supabase.from('recommendations').delete().eq('crawl_job_id', crawlJobId);

  if (recommendations.length > 0) {
    const recRows = recommendations.map((r) => ({
      organization_id: organizationId,
      website_id: websiteId,
      crawl_job_id: crawlJobId,
      rule_id: r.ruleId,
      engine: r.engine,
      title: r.title,
      problem: r.problem,
      summary: r.summary,
      affected_pages: r.affectedPages,
      evidence: r.evidence,
      severity: r.severity,
      estimated_impact: r.estimatedImpact,
      estimated_uplift: r.severity === 'Critical' ? 'High Technical Priority' : `${r.severity} Priority`,
      confidence: r.confidence,
      effort: r.effort,
      suggested_action: r.suggestedAction,
      implementation_guidance: r.implementationGuidance,
      status: r.status,
    }));

    const { error: recErr } = await supabase.from('recommendations').insert(recRows);
    if (recErr) {
      serverLog('warn', 'crawl.recommendations_insert_failed', { crawlJobId, message: recErr.message });
    }
  }

  // 7. Record usage & audit log & update website + crawl_job completion
  const currentPeriod = new Date().toISOString().slice(0, 7);
  await supabase.from('usage_records').insert({
    organization_id: organizationId,
    metric: 'pages_crawled',
    quantity: crawlResult.pagesCrawled,
    period_month: currentPeriod,
  });

  await supabase
    .from('websites')
    .update({
      data_mode: 'live',
      last_crawled_at: crawlResult.completedAt,
    })
    .eq('id', websiteId);

  const { data: prevJob } = await supabase
    .from('crawl_jobs')
    .select('technical_score')
    .eq('website_id', websiteId)
    .eq('status', 'completed')
    .neq('id', crawlJobId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  const robotsSummary = {
    found: crawlResult.robots.found,
    fetchStatus: crawlResult.robots.fetchStatus,
    sitemapsDeclared: crawlResult.robots.sitemaps.length,
    parseWarnings: crawlResult.robots.parseErrors.length,
  };

  const sitemapSummary = {
    totalSitemaps: crawlResult.sitemaps.length,
    validSitemaps: crawlResult.sitemaps.filter((s) => s.valid).length,
    totalUrlsDiscovered: crawlResult.sitemapUrls.length,
  };

  const finalStatus = crawlResult.cancelled ? 'cancelled' : 'completed';

  const { error: jobUpdateErr } = await supabase
    .from('crawl_jobs')
    .update({
      status: finalStatus,
      pages_discovered: crawlResult.pagesDiscovered,
      pages_crawled: crawlResult.pagesCrawled,
      pages_failed: crawlResult.pagesFailed,
      pages_queued: 0,
      errors_count: crawlResult.errorsCount,
      duration_ms: crawlResult.durationMs,
      status_distribution_json: analysis.statusDistribution,
      category_scores_json: analysis.categoryScores,
      previous_score: prevJob?.technical_score ?? null,
      technical_score: analysis.overallScoreOrNull,
      critical_count: analysis.criticalCount,
      high_count: analysis.highCount,
      medium_count: analysis.mediumCount,
      low_count: analysis.lowCount,
      robots_summary: robotsSummary,
      sitemap_summary: sitemapSummary,
      completed_at: crawlResult.completedAt,
      error_message: crawlResult.cancelled ? 'Cancelled by user.' : null,
    })
    .eq('id', crawlJobId);

  if (jobUpdateErr) {
    throw new Error(`Failed to finalize crawl_jobs status: ${jobUpdateErr.message}`);
  }

  await supabase.from('audit_logs').insert({
    organization_id: organizationId,
    actor_user_id: actorUserId ?? null,
    event_type: crawlResult.cancelled ? 'crawl.cancelled' : 'crawl.completed',
    resource_type: 'crawl_job',
    resource_id: crawlJobId,
    metadata: {
      website_id: websiteId,
      domain: crawlResult.domain,
      pages_crawled: crawlResult.pagesCrawled,
      pages_failed: crawlResult.pagesFailed,
      duration_ms: crawlResult.durationMs,
      technical_score: analysis.overallScoreOrNull,
      findings_count: analysis.findings.length,
    },
  });
}
