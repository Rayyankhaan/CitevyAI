import type { SupabaseClient } from '@supabase/supabase-js';
import { BRAND } from '@/src/config/brand';
import {
  executeWebsiteCrawl,
  type CrawlExecutionResult,
  type CrawledPageRecord,
} from '@/src/server/crawler/crawlerEngine';
import { serverLog } from '@/src/server/logger';
import type {
  CompetitorComparisonSnapshot,
  CompetitorGapItem,
  CompetitorRow,
} from '@/src/types/rankpilot';

export interface OwnCrawledPageSummary {
  url: string;
  http_status: number;
  title: string | null;
  meta_description: string | null;
  h1_texts: string[] | null;
  word_count: number | null;
  schema_types: string[] | null;
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'your', 'our', 'are', 'was',
  'were', 'will', 'have', 'has', 'had', 'not', 'but', 'all', 'can', 'how', 'why',
  'what', 'when', 'where', 'who', 'which', 'into', 'more', 'most', 'best', 'top',
  'home', 'page', 'pages', 'site', 'website', 'about', 'contact', 'blog', 'privacy',
  'terms', 'policy', 'login', 'sign', 'signup', 'free', 'new', 'get', 'use', 'using',
  'services', 'service', 'solutions', 'solution', 'company', 'inc', 'com', 'org', 'net',
  'http', 'https', 'www', 'index', 'html', 'welcome', 'official',
]);

function roundPct(part: number, total: number): number {
  if (total <= 0) return 0;
  return Number(((part / total) * 100).toFixed(1));
}

function tokenizePhrase(raw: string): string[] {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^-+|-+$/g, ''))
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w) && !/^\d+$/.test(w));
}

export function extractTopicsFromCrawledPages(
  pages: Array<{ title: string | null; h1Texts: string[]; headings?: Array<{ text: string }>; url: string }>,
  excludeDomain: string
): Array<{ topic: string; occurrences: number; urls: string[] }> {
  const brandToken = excludeDomain.replace(/^www\./i, '').split('.')[0]?.toLowerCase() ?? '';
  const map = new Map<string, { count: number; urls: Set<string> }>();

  for (const page of pages) {
    const snippets = [
      page.title ?? '',
      ...(page.h1Texts ?? []),
      ...(page.headings ?? []).slice(0, 12).map((h) => h.text),
    ];

    for (const snip of snippets) {
      const words = tokenizePhrase(snip).filter((w) => w !== brandToken);
      if (words.length === 0) continue;

      // Capture 2-word and 3-word meaningful phrases + standalone strong terms when title/H1 is short
      if (words.length >= 2) {
        for (let i = 0; i < words.length - 1; i++) {
          const bigram = `${words[i]} ${words[i + 1]}`;
          const cur = map.get(bigram) ?? { count: 0, urls: new Set<string>() };
          cur.count += 1;
          cur.urls.add(page.url);
          map.set(bigram, cur);
        }
      } else if (words.length === 1) {
        const cur = map.get(words[0]) ?? { count: 0, urls: new Set<string>() };
        cur.count += 1;
        cur.urls.add(page.url);
        map.set(words[0], cur);
      }
    }
  }

  return Array.from(map.entries())
    .sort((a, b) => b[1].count - a[1].count || b[1].urls.size - a[1].urls.size)
    .slice(0, 18)
    .map(([topic, info]) => ({
      topic,
      occurrences: info.count,
      urls: Array.from(info.urls).slice(0, 5),
    }));
}

export function summarizeOwnSitePages(pages: OwnCrawledPageSummary[]) {
  const html200 = pages.filter((p) => p.http_status >= 200 && p.http_status < 300);
  const total = html200.length;
  const withTitle = html200.filter((p) => Boolean(p.title && p.title.trim().length > 0)).length;
  const withMeta = html200.filter((p) => Boolean(p.meta_description && p.meta_description.trim().length > 0)).length;
  const withH1 = html200.filter((p) => Array.isArray(p.h1_texts) && p.h1_texts.length > 0).length;
  const withSchema = html200.filter((p) => Array.isArray(p.schema_types) && p.schema_types.length > 0).length;
  const avgWordCount =
    total > 0 ? Math.round(html200.reduce((s, p) => s + Number(p.word_count ?? 0), 0) / total) : 0;

  const schemaTypes = Array.from(
    new Set(html200.flatMap((p) => (Array.isArray(p.schema_types) ? p.schema_types : [])))
  ).slice(0, 20);

  return {
    pagesCrawled: pages.length,
    avgWordCount,
    schemaCoveragePct: roundPct(withSchema, total),
    titleCoveragePct: roundPct(withTitle, total),
    metaDescriptionCoveragePct: roundPct(withMeta, total),
    h1CoveragePct: roundPct(withH1, total),
    schemaTypes,
  };
}

export function summarizeCompetitorCrawl(crawlResult: CrawlExecutionResult) {
  const okPages = crawlResult.pages.filter((p) => p.httpStatus >= 200 && p.httpStatus < 300);
  const total = okPages.length;
  const indexablePages = crawlResult.pages.filter((p) => p.isIndexable && p.httpStatus === 200).length;
  const withTitle = okPages.filter((p) => Boolean(p.title && p.title.trim().length > 0)).length;
  const withMeta = okPages.filter((p) => Boolean(p.metaDescription && p.metaDescription.trim().length > 0)).length;
  const withH1 = okPages.filter((p) => p.h1Texts.length > 0).length;
  const withSchema = okPages.filter((p) => p.schemaTypes.length > 0).length;
  const avgWordCount =
    total > 0 ? Math.round(okPages.reduce((s, p) => s + p.wordCount, 0) / total) : 0;
  const timedPages = crawlResult.pages.filter((p) => p.responseTimeMs > 0);
  const avgResponseTimeMs =
    timedPages.length > 0
      ? Math.round(timedPages.reduce((s, p) => s + p.responseTimeMs, 0) / timedPages.length)
      : null;

  const schemaTypes = Array.from(new Set(okPages.flatMap((p) => p.schemaTypes))).slice(0, 20);
  const sitemapFound = crawlResult.sitemaps.some((s) => s.valid);

  return {
    pagesCrawled: crawlResult.pagesCrawled,
    indexablePages,
    avgWordCount,
    avgResponseTimeMs,
    schemaCoveragePct: roundPct(withSchema, total),
    titleCoveragePct: roundPct(withTitle, total),
    metaDescriptionCoveragePct: roundPct(withMeta, total),
    h1CoveragePct: roundPct(withH1, total),
    schemaTypes,
    robotsFound: crawlResult.robots.found,
    sitemapFound,
  };
}

export function compareCompetitorAgainstOwnSite(params: {
  competitorId: string;
  competitorDomain: string;
  ownDomain: string;
  crawlResult: CrawlExecutionResult;
  ownPages: OwnCrawledPageSummary[];
}): Omit<CompetitorComparisonSnapshot, 'id'> {
  const compSummary = summarizeCompetitorCrawl(params.crawlResult);
  const ownSummary = summarizeOwnSitePages(params.ownPages);
  const okCompPages: CrawledPageRecord[] = params.crawlResult.pages.filter(
    (p) => p.httpStatus >= 200 && p.httpStatus < 300
  );

  const extractedTopics = extractTopicsFromCrawledPages(
    okCompPages.map((p) => ({
      url: p.url,
      title: p.title,
      h1Texts: p.h1Texts,
      headings: p.headings,
    })),
    params.competitorDomain
  );

  const gaps: CompetitorGapItem[] = [];
  const comparedAt = new Date().toISOString();

  if (ownSummary.pagesCrawled === 0) {
    gaps.push({
      id: `gap-own-crawl-${params.competitorDomain}`,
      category: 'technical',
      severity: 'Medium',
      title: `Crawl ${params.ownDomain} in SEO Engine to unlock side-by-side comparison`,
      competitorDomain: params.competitorDomain,
      evidence: `${params.competitorDomain} returned ${compSummary.pagesCrawled} page(s) (${compSummary.avgWordCount} avg words), while ${params.ownDomain} has 0 stored crawl pages yet.`,
      recommendedAction: 'Run a live crawl on your own website in SEO Engine, then re-compare.',
      competitorUrls: okCompPages.slice(0, 3).map((p) => p.url),
    });
  } else {
    // 1. Missing Schema Types on Own Site
    const ownSchemasLower = new Set(ownSummary.schemaTypes.map((s) => s.toLowerCase()));
    const missingSchemas = compSummary.schemaTypes.filter(
      (s) => !ownSchemasLower.has(s.toLowerCase())
    );
    if (missingSchemas.length > 0) {
      const schemaUrls = okCompPages
        .filter((p) => p.schemaTypes.some((s) => missingSchemas.includes(s)))
        .slice(0, 4)
        .map((p) => p.url);
      gaps.push({
        id: `gap-schema-types-${params.competitorDomain}`,
        category: 'schema',
        severity: 'High',
        title: `Competitor implements ${missingSchemas.slice(0, 4).join(', ')} JSON-LD markup`,
        competitorDomain: params.competitorDomain,
        evidence: `${params.competitorDomain} embeds [${missingSchemas.join(', ')}] across ${compSummary.schemaCoveragePct}% of crawled pages, whereas ${params.ownDomain} covers [${ownSummary.schemaTypes.join(', ') || 'none'}] (${ownSummary.schemaCoveragePct}%).`,
        recommendedAction: `Add valid ${missingSchemas[0]} JSON-LD structured data to relevant landing and FAQ pages.`,
        suggestedTopic: `${missingSchemas[0]} structured data and direct answers for ${params.ownDomain}`,
        competitorUrls: schemaUrls,
      });
    } else if (compSummary.schemaCoveragePct - ownSummary.schemaCoveragePct >= 15) {
      gaps.push({
        id: `gap-schema-cov-${params.competitorDomain}`,
        category: 'schema',
        severity: 'Medium',
        title: `Higher structured data coverage (${compSummary.schemaCoveragePct}% vs ${ownSummary.schemaCoveragePct}%)`,
        competitorDomain: params.competitorDomain,
        evidence: `${compSummary.schemaCoveragePct}% of crawled pages on ${params.competitorDomain} include JSON-LD compared to ${ownSummary.schemaCoveragePct}% on ${params.ownDomain}.`,
        recommendedAction: 'Expand JSON-LD coverage across secondary service and content pages.',
        competitorUrls: okCompPages.filter((p) => p.schemaTypes.length > 0).slice(0, 3).map((p) => p.url),
      });
    }

    // 2. Content Depth Gap
    if (compSummary.avgWordCount > ownSummary.avgWordCount + 180) {
      gaps.push({
        id: `gap-depth-${params.competitorDomain}`,
        category: 'content_depth',
        severity: compSummary.avgWordCount > ownSummary.avgWordCount * 1.6 ? 'High' : 'Medium',
        title: `Deeper average page content (${compSummary.avgWordCount} vs ${ownSummary.avgWordCount} words)`,
        competitorDomain: params.competitorDomain,
        evidence: `${params.competitorDomain} averages ${compSummary.avgWordCount} words per HTTP 200 page vs ${ownSummary.avgWordCount} words on ${params.ownDomain}.`,
        recommendedAction: 'Expand thin core service/product pages with verified product facts, structured FAQs, and clear explanations.',
        suggestedTopic: `Comprehensive guide and FAQ expansion for ${params.ownDomain}`,
        competitorUrls: [...okCompPages]
          .sort((a, b) => b.wordCount - a.wordCount)
          .slice(0, 3)
          .map((p) => p.url),
      });
    }

    // 3. Metadata / H1 Coverage Gap
    if (
      compSummary.metaDescriptionCoveragePct - ownSummary.metaDescriptionCoveragePct >= 15 ||
      compSummary.h1CoveragePct - ownSummary.h1CoveragePct >= 15
    ) {
      gaps.push({
        id: `gap-meta-${params.competitorDomain}`,
        category: 'metadata',
        severity: 'Medium',
        title: `Stronger on-page metadata / H1 completeness on ${params.competitorDomain}`,
        competitorDomain: params.competitorDomain,
        evidence: `${params.competitorDomain}: Titles ${compSummary.titleCoveragePct}%, Meta Desc ${compSummary.metaDescriptionCoveragePct}%, H1 ${compSummary.h1CoveragePct}% vs ${params.ownDomain}: Titles ${ownSummary.titleCoveragePct}%, Meta Desc ${ownSummary.metaDescriptionCoveragePct}%, H1 ${ownSummary.h1CoveragePct}%.`,
        recommendedAction: 'Audit missing meta descriptions and H1 tags in SEO Engine and stage fixes in AutoPilot.',
        competitorUrls: okCompPages.slice(0, 3).map((p) => p.url),
      });
    }

    // 4. Topic / Keyword Coverage Opportunities
    const ownCorpus = params.ownPages
      .map((p) => `${p.title ?? ''} ${p.meta_description ?? ''} ${(p.h1_texts ?? []).join(' ')}`)
      .join(' ')
      .toLowerCase();

    const uncoveredTopics = extractedTopics
      .filter((t) => !ownCorpus.includes(t.topic.toLowerCase()))
      .slice(0, 4);

    for (const topicItem of uncoveredTopics) {
      gaps.push({
        id: `gap-topic-${topicItem.topic.replace(/\s+/g, '-')}`,
        category: 'topic_opportunity',
        severity: topicItem.occurrences >= 2 ? 'High' : 'Low',
        title: `Topic gap: "${topicItem.topic}"`,
        competitorDomain: params.competitorDomain,
        evidence: `Found ${topicItem.occurrences} time(s) in titles/headings on ${params.competitorDomain}, not detected in ${params.ownDomain}'s crawled page titles, H1s, or meta descriptions.`,
        recommendedAction: `Create a grounded draft or page brief covering "${topicItem.topic}" in Content Studio.`,
        suggestedTopic: topicItem.topic,
        competitorUrls: topicItem.urls,
      });
    }

    // 5. XML Sitemap Gap
    if (compSummary.sitemapFound && !params.ownPages.some(() => true)) {
      // handled elsewhere
    }
  }

  // Always add topic opportunity cards even before own crawl if topics found and no other gaps
  if (ownSummary.pagesCrawled === 0 && extractedTopics.length > 0) {
    for (const t of extractedTopics.slice(0, 2)) {
      gaps.push({
        id: `gap-topic-initial-${t.topic.replace(/\s+/g, '-')}`,
        category: 'topic_opportunity',
        severity: 'Low',
        title: `Competitor covers "${t.topic}"`,
        competitorDomain: params.competitorDomain,
        evidence: `Extracted from crawled titles/headings on ${params.competitorDomain} (${t.occurrences} occurrence(s)).`,
        recommendedAction: `Target "${t.topic}" in Content Studio if relevant to your offering.`,
        suggestedTopic: t.topic,
        competitorUrls: t.urls,
      });
    }
  }

  return {
    competitorId: params.competitorId,
    competitorDomain: params.competitorDomain,
    comparedAt,
    pagesSampled: params.crawlResult.pages.slice(0, 10).map((p) => ({
      url: p.url,
      httpStatus: p.httpStatus,
      title: p.title,
      metaDescription: p.metaDescription,
      h1: p.h1Texts[0] ?? null,
      wordCount: p.wordCount,
      schemaTypes: p.schemaTypes,
      responseTimeMs: p.responseTimeMs,
    })),
    extractedTopics,
    gaps,
    ownSummary,
    competitorSummary: compSummary,
  };
}

export async function crawlAndCompareCompetitor(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  ownDomain: string;
  competitorId: string;
  competitorDomain: string;
  maxPages?: number;
}) {
  await params.supabase
    .from('competitors')
    .update({ crawl_status: 'crawling', last_error: null })
    .eq('id', params.competitorId)
    .eq('website_id', params.websiteId);

  try {
    const crawlResult = await executeWebsiteCrawl({
      domain: params.competitorDomain,
      config: {
        maxPages: Math.min(12, Math.max(1, params.maxPages ?? 8)),
        maxDepth: 2,
        concurrency: 2,
        timeoutMs: 8000,
        userAgent: BRAND.crawlerUserAgent,
        respectRobotsTxt: true,
        checkExternalLinks: false,
      },
    });

    const { data: ownPagesRows } = await params.supabase
      .from('crawled_pages')
      .select('url, http_status, title, meta_description, h1_texts, word_count, schema_types')
      .eq('website_id', params.websiteId)
      .order('crawled_at', { ascending: false })
      .limit(50);

    const ownPages = (ownPagesRows ?? []) as OwnCrawledPageSummary[];
    const comparison = compareCompetitorAgainstOwnSite({
      competitorId: params.competitorId,
      competitorDomain: params.competitorDomain,
      ownDomain: params.ownDomain,
      crawlResult,
      ownPages,
    });

    const compSum = comparison.competitorSummary;
    const anyReachable = crawlResult.pages.some((p) => p.httpStatus >= 200 && p.httpStatus < 400);
    const crawlStatus = anyReachable ? 'completed' : 'failed';
    const firstErr = anyReachable
      ? null
      : crawlResult.pages[0]?.errorMessage ?? `Competitor returned HTTP ${crawlResult.pages[0]?.httpStatus ?? 0}`;

    await params.supabase
      .from('competitors')
      .update({
        crawl_status: crawlStatus,
        last_crawled_at: comparison.comparedAt,
        pages_crawled: compSum.pagesCrawled,
        indexable_pages: compSum.indexablePages,
        avg_response_time_ms: compSum.avgResponseTimeMs,
        title_coverage_pct: compSum.titleCoveragePct,
        meta_description_coverage_pct: compSum.metaDescriptionCoveragePct,
        h1_coverage_pct: compSum.h1CoveragePct,
        avg_word_count: compSum.avgWordCount,
        schema_coverage: compSum.schemaCoveragePct,
        schema_types: compSum.schemaTypes,
        robots_found: compSum.robotsFound,
        sitemap_found: compSum.sitemapFound,
        last_error: firstErr,
      })
      .eq('id', params.competitorId);

    const { data: savedComparison } = await params.supabase
      .from('competitor_comparisons')
      .insert({
        organization_id: params.organizationId,
        website_id: params.websiteId,
        competitor_id: params.competitorId,
        competitor_domain: params.competitorDomain,
        pages_sampled_json: comparison.pagesSampled,
        extracted_topics_json: comparison.extractedTopics,
        gaps_json: comparison.gaps,
        own_snapshot_summary: comparison.ownSummary,
        competitor_snapshot_summary: comparison.competitorSummary,
        compared_at: comparison.comparedAt,
      })
      .select('id')
      .single();

    // Persist individual SSRF-crawled competitor pages for deep content & gap inspection
    const pageRows = crawlResult.pages.slice(0, 25).map((p) => {
      const pageTopics = extractTopicsFromCrawledPages(
        [
          {
            url: p.url,
            title: p.title,
            h1Texts: p.h1Texts,
            headings: p.headings,
          },
        ],
        params.competitorDomain
      )
        .slice(0, 10)
        .map((t) => t.topic);

      const internalLinksSample = Array.from(
        new Set(
          (p.extractedLinks ?? [])
            .filter((l) => l.isInternal)
            .map((l) => l.normalizedUrl)
        )
      ).slice(0, 12);

      return {
        organization_id: params.organizationId,
        website_id: params.websiteId,
        competitor_id: params.competitorId,
        competitor_domain: params.competitorDomain,
        url: p.url,
        http_status: p.httpStatus,
        title: p.title,
        meta_description: p.metaDescription,
        h1_texts: p.h1Texts,
        headings_json: p.headings.slice(0, 30),
        internal_links_count: p.internalLinksCount,
        internal_links_sample: internalLinksSample,
        schema_types: p.schemaTypes,
        word_count: p.wordCount,
        extracted_topics: pageTopics,
        response_time_ms: p.responseTimeMs > 0 ? Math.round(p.responseTimeMs) : null,
        crawled_at: comparison.comparedAt,
      };
    });

    if (pageRows.length > 0) {
      const { error: pagesErr } = await params.supabase
        .from('competitor_crawled_pages')
        .upsert(pageRows, { onConflict: 'competitor_id,url' });

      if (pagesErr) {
        serverLog('warn', 'competitor.crawled_pages_upsert_warning', {
          websiteId: params.websiteId,
          competitorId: params.competitorId,
          message: pagesErr.message,
        });
      }
    }

    serverLog('info', 'competitor.crawl_completed', {
      websiteId: params.websiteId,
      competitorDomain: params.competitorDomain,
      pagesCrawled: compSum.pagesCrawled,
      gapsFound: comparison.gaps.length,
    });

    return {
      ok: true as const,
      comparison: {
        ...comparison,
        id: String(savedComparison?.id ?? `cmp-${params.competitorId}`),
      },
      crawlStatus,
      lastError: firstErr,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Competitor crawl failed.';
    await params.supabase
      .from('competitors')
      .update({
        crawl_status: 'failed',
        last_error: message,
      })
      .eq('id', params.competitorId);

    serverLog('warn', 'competitor.crawl_failed', {
      websiteId: params.websiteId,
      competitorDomain: params.competitorDomain,
      message,
    });

    return { ok: false as const, error: message };
  }
}

export async function listCompetitorCrawledPages(params: {
  supabase: SupabaseClient;
  websiteId: string;
  competitorId?: string;
}) {
  let query = params.supabase
    .from('competitor_crawled_pages')
    .select('*')
    .eq('website_id', params.websiteId)
    .order('crawled_at', { ascending: false })
    .limit(120);

  if (params.competitorId) {
    query = query.eq('competitor_id', params.competitorId);
  }

  const { data, error } = await query;
  if (error) {
    return [];
  }
  return data ?? [];
}

export async function listCompetitorIntelligence(params: {
  supabase: SupabaseClient;
  websiteId: string;
}): Promise<{ competitors: CompetitorRow[]; ownPagesCount: number }> {
  const [{ data: compRows }, { data: cmpRows }, { count: ownPagesCount }, { data: aiResponses }] =
    await Promise.all([
      params.supabase
        .from('competitors')
        .select('*')
        .eq('website_id', params.websiteId)
        .order('created_at', { ascending: true }),
      params.supabase
        .from('competitor_comparisons')
        .select('*')
        .eq('website_id', params.websiteId)
        .order('compared_at', { ascending: false })
        .limit(30),
      params.supabase
        .from('crawled_pages')
        .select('id', { count: 'exact', head: true })
        .eq('website_id', params.websiteId),
      params.supabase
        .from('ai_visibility_responses')
        .select('competitor_mentions_json')
        .eq('website_id', params.websiteId)
        .eq('analysis_status', 'completed')
        .order('sampled_at', { ascending: false })
        .limit(100),
    ]);

  // Compute real AI mention rate per competitor domain when AI visibility runs exist
  const totalAiSampled = (aiResponses ?? []).length;
  const aiMentionsByDomain = new Map<string, number>();
  for (const resp of aiResponses ?? []) {
    const list = Array.isArray(resp.competitor_mentions_json) ? resp.competitor_mentions_json : [];
    const seenInResponse = new Set<string>();
    for (const item of list) {
      const dom = String((item as Record<string, unknown>)?.domain ?? '').toLowerCase().replace(/^www\./, '');
      const count = Number((item as Record<string, unknown>)?.mentionCount ?? 0);
      if (dom && count > 0 && !seenInResponse.has(dom)) {
        seenInResponse.add(dom);
        aiMentionsByDomain.set(dom, (aiMentionsByDomain.get(dom) ?? 0) + 1);
      }
    }
  }

  const latestCmpByCompId = new Map<string, CompetitorComparisonSnapshot>();
  for (const row of cmpRows ?? []) {
    const cid = String(row.competitor_id);
    if (latestCmpByCompId.has(cid)) continue;
    latestCmpByCompId.set(cid, {
      id: String(row.id),
      competitorId: cid,
      competitorDomain: String(row.competitor_domain),
      comparedAt: String(row.compared_at),
      pagesSampled: Array.isArray(row.pages_sampled_json) ? row.pages_sampled_json : [],
      extractedTopics: Array.isArray(row.extracted_topics_json) ? row.extracted_topics_json : [],
      gaps: Array.isArray(row.gaps_json) ? row.gaps_json : [],
      ownSummary: (row.own_snapshot_summary ?? {}) as CompetitorComparisonSnapshot['ownSummary'],
      competitorSummary: (row.competitor_snapshot_summary ?? {}) as CompetitorComparisonSnapshot['competitorSummary'],
    });
  }

  const competitors: CompetitorRow[] = (compRows ?? []).map((r) => {
    const domLower = String(r.domain).toLowerCase().replace(/^www\./, '');
    const mentionCount = aiMentionsByDomain.get(domLower) ?? 0;
    const aiRate =
      totalAiSampled > 0 ? `${Math.round((mentionCount / totalAiSampled) * 100)}%` : 'Not measured';
    const crawlStatus = ((r.crawl_status as string) ?? 'not_crawled') as CompetitorRow['crawlStatus'];
    const schemaCov =
      r.schema_coverage !== null && r.schema_coverage !== undefined
        ? `${Number(r.schema_coverage).toFixed(0)}%`
        : crawlStatus === 'completed'
        ? '0%'
        : 'Not crawled';

    return {
      id: String(r.id),
      domain: String(r.domain),
      google: crawlStatus === 'completed' ? `${Number(r.pages_crawled ?? 0)} pages` : 'Not crawled',
      aiRate,
      local: 'Not measured',
      schemaCoverage: schemaCov,
      domainAuthority: 0,
      crawlStatus,
      lastCrawledAt: r.last_crawled_at ? String(r.last_crawled_at) : null,
      pagesCrawled: Number(r.pages_crawled ?? 0),
      indexablePages: Number(r.indexable_pages ?? 0),
      avgWordCount: r.avg_word_count !== null && r.avg_word_count !== undefined ? Number(r.avg_word_count) : null,
      avgResponseTimeMs:
        r.avg_response_time_ms !== null && r.avg_response_time_ms !== undefined
          ? Number(r.avg_response_time_ms)
          : null,
      titleCoveragePct:
        r.title_coverage_pct !== null && r.title_coverage_pct !== undefined
          ? Number(r.title_coverage_pct)
          : null,
      metaDescriptionCoveragePct:
        r.meta_description_coverage_pct !== null && r.meta_description_coverage_pct !== undefined
          ? Number(r.meta_description_coverage_pct)
          : null,
      h1CoveragePct:
        r.h1_coverage_pct !== null && r.h1_coverage_pct !== undefined ? Number(r.h1_coverage_pct) : null,
      schemaTypes: Array.isArray(r.schema_types) ? r.schema_types.map(String) : [],
      robotsFound: typeof r.robots_found === 'boolean' ? r.robots_found : null,
      sitemapFound: typeof r.sitemap_found === 'boolean' ? r.sitemap_found : null,
      lastError: r.last_error ? String(r.last_error) : null,
      comparison: latestCmpByCompId.get(String(r.id)) ?? null,
    };
  });

  return {
    competitors,
    ownPagesCount: ownPagesCount ?? 0,
  };
}
