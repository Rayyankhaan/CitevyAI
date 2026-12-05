import { NextRequest, NextResponse } from 'next/server';
import { analyzeJobSchema } from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { CrawledPageRecord } from '@/src/server/crawler/crawlerEngine';
import { ParsedRobotsTxt, RobotsRule } from '@/src/server/crawler/robotsParser';
import { AnalyzedSitemap } from '@/src/server/crawler/sitemapAnalyzer';
import { normalizeUrl } from '@/src/server/crawler/urlNormalizer';
import { serverLog } from '@/src/server/logger';
import { generateDeterministicRecommendations } from '@/src/server/seo/recommendationsEngine';
import { analyzeTechnicalSeo } from '@/src/server/seo/seoAnalyzer';

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = analyzeJobSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid jobId.' }, { status: 400 });
  }

  // First check session & locate job via RLS before verifying role
  const { createSupabaseServerClient } = await import('@/src/lib/supabase/server');
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: 'Supabase not configured.' }, { status: 503 });
  }

  const { data: job, error: jobErr } = await supabase
    .from('crawl_jobs')
    .select('id, organization_id, website_id, status')
    .eq('id', parsed.data.jobId)
    .maybeSingle();

  if (jobErr || !job) {
    return NextResponse.json({ error: 'Crawl job not found or access denied.' }, { status: 404 });
  }

  const access = await requireWebsiteAccess({
    websiteId: String(job.website_id),
    allowedRoles: ['owner', 'admin', 'editor'],
  });
  if (!access.ok) return access.response;

  const { website } = access.ctx;

  const { data: pageRows, error: pagesErr } = await supabase
    .from('crawled_pages')
    .select('*')
    .eq('crawl_job_id', job.id);

  if (pagesErr || !pageRows || pageRows.length === 0) {
    return NextResponse.json(
      { error: 'No persisted crawled pages found for this crawl job.' },
      { status: 400 }
    );
  }

  const { data: robotsRow } = await supabase
    .from('robots_analyses')
    .select('*')
    .eq('crawl_job_id', job.id)
    .order('analyzed_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: sitemapRows } = await supabase
    .from('sitemap_analyses')
    .select('*')
    .eq('crawl_job_id', job.id);

  const pages: CrawledPageRecord[] = pageRows.map((r) => ({
    url: String(r.url),
    finalUrl: String(r.final_url ?? r.url),
    depth: Number(r.depth ?? 0),
    httpStatus: Number(r.http_status ?? 0),
    responseTimeMs: Number(r.response_time_ms ?? 0),
    htmlSizeBytes: Number(r.html_size_bytes ?? 0),
    contentType: String(r.content_type ?? ''),
    title: r.title ? String(r.title) : null,
    metaDescription: r.meta_description ? String(r.meta_description) : null,
    canonicalUrl: r.canonical_url ? String(r.canonical_url) : null,
    robotsMeta: r.robots_meta ? String(r.robots_meta) : null,
    xRobotsTag: r.x_robots_tag ? String(r.x_robots_tag) : null,
    isIndexable: Boolean(r.is_indexable),
    blockedByRobots: Boolean(r.blocked_by_robots),
    redirectChain: Array.isArray(r.redirect_chain) ? r.redirect_chain : [],
    h1Texts: Array.isArray(r.h1_texts) ? r.h1_texts : [],
    headings: Array.isArray(r.headings_json) ? r.headings_json : [],
    internalLinksCount: Number(r.internal_links_count ?? 0),
    externalLinksCount: Number(r.external_links_count ?? 0),
    incomingInternalLinks: Number(r.incoming_internal_links ?? 0),
    brokenLinks: Array.isArray(r.broken_links_json) ? r.broken_links_json : [],
    imagesTotal: Number(r.images_total ?? 0),
    imagesMissingAlt: Number(r.images_missing_alt ?? 0),
    imagesEmptyAlt: Number(r.images_empty_alt ?? 0),
    imagesMissingDimensions: Number(r.images_missing_dimensions ?? 0),
    htmlLang: r.html_lang ? String(r.html_lang) : null,
    hasViewport: Boolean(r.has_viewport),
    hasMixedContent: Boolean(r.has_mixed_content),
    mixedContentUrls: [],
    schemaTypes: Array.isArray(r.schema_types) ? r.schema_types : [],
    jsonLdValid: r.json_ld_valid === null || r.json_ld_valid === undefined ? null : Boolean(r.json_ld_valid),
    jsonLdErrors: [],
    scriptCount: Number(r.script_count ?? 0),
    stylesheetCount: Number(r.stylesheet_count ?? 0),
    wordCount: Number(r.word_count ?? 0),
    errorMessage: r.error_message ? String(r.error_message) : null,
    extractedLinks: [],
  }));

  const parsedRobots: ParsedRobotsTxt = robotsRow
    ? {
        found: Boolean(robotsRow.found),
        robotsUrl: String(robotsRow.robots_url),
        fetchStatus: Number(robotsRow.fetch_status ?? 0),
        rawContent: robotsRow.raw_content ? String(robotsRow.raw_content) : null,
        groups: [],
        sitemaps: Array.isArray(robotsRow.sitemaps_declared) ? robotsRow.sitemaps_declared : [],
        parseErrors: Array.isArray(robotsRow.parse_errors) ? robotsRow.parse_errors : [],
        allRules: Array.isArray(robotsRow.rules_json) ? (robotsRow.rules_json as RobotsRule[]) : [],
      }
    : {
        found: false,
        robotsUrl: `https://${website.domain}/robots.txt`,
        fetchStatus: 404,
        rawContent: null,
        groups: [],
        sitemaps: [],
        parseErrors: [],
        allRules: [],
      };

  const sitemaps: AnalyzedSitemap[] = (sitemapRows ?? []).map((sm) => ({
    sitemapUrl: String(sm.sitemap_url),
    sitemapType: (sm.sitemap_type as AnalyzedSitemap['sitemapType']) ?? 'unknown',
    fetchStatus: Number(sm.fetch_status ?? 0),
    valid: Boolean(sm.valid),
    totalUrls: Number(sm.total_urls ?? 0),
    urls: Array.isArray(sm.sample_urls) ? sm.sample_urls : [],
    childSitemaps: Array.isArray(sm.child_sitemaps) ? sm.child_sitemaps : [],
    errors: Array.isArray(sm.errors) ? sm.errors : [],
  }));

  const sitemapUrls = Array.from(new Set(sitemaps.flatMap((s) => s.urls)));
  const startUrl = normalizeUrl(`https://${website.domain}/`)!;

  const analysis = analyzeTechnicalSeo({
    domain: website.domain,
    startUrl,
    pages,
    robots: parsedRobots,
    sitemaps,
    sitemapUrls,
  });

  const recommendations = generateDeterministicRecommendations(analysis.findings);
  const pageIdByUrl = new Map<string, string>(pageRows.map((r) => [String(r.url), String(r.id)]));

  await supabase.from('seo_findings').delete().eq('crawl_job_id', job.id);
  if (analysis.findings.length > 0) {
    await supabase.from('seo_findings').insert(
      analysis.findings.map((f) => ({
        organization_id: access.ctx.organization.id,
        website_id: website.id,
        crawl_job_id: job.id,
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
      }))
    );
  }

  await supabase.from('recommendations').delete().eq('crawl_job_id', job.id);
  if (recommendations.length > 0) {
    await supabase.from('recommendations').insert(
      recommendations.map((r) => ({
        organization_id: access.ctx.organization.id,
        website_id: website.id,
        crawl_job_id: job.id,
        rule_id: r.ruleId,
        engine: r.engine,
        title: r.title,
        problem: r.problem,
        summary: r.summary,
        affected_pages: r.affectedPages,
        evidence: r.evidence,
        severity: r.severity,
        estimated_impact: r.estimatedImpact,
        estimated_uplift: `${r.severity} Priority`,
        confidence: r.confidence,
        effort: r.effort,
        suggested_action: r.suggestedAction,
        implementation_guidance: r.implementationGuidance,
        status: r.status,
      }))
    );
  }

  await supabase
    .from('crawl_jobs')
    .update({
      technical_score: analysis.overallScoreOrNull,
      category_scores_json: analysis.categoryScores,
      status_distribution_json: analysis.statusDistribution,
      critical_count: analysis.criticalCount,
      high_count: analysis.highCount,
      medium_count: analysis.mediumCount,
      low_count: analysis.lowCount,
    })
    .eq('id', job.id);

  serverLog('info', 'seo.reanalyzed', {
    jobId: job.id,
    websiteId: website.id,
    findingsCount: analysis.findings.length,
    technicalScore: analysis.overallScoreOrNull,
  });

  return NextResponse.json(
    {
      ok: true,
      jobId: job.id,
      technicalScore: analysis.overallScoreOrNull,
      categoryScores: analysis.categoryScores,
      statusDistribution: analysis.statusDistribution,
      evidenceSufficiency: analysis.evidenceSufficiency,
      findingsCount: analysis.findings.length,
      recommendationsCount: recommendations.length,
    },
    { status: 200 }
  );
}
