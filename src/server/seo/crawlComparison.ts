import type { SupabaseClient } from '@supabase/supabase-js';

export interface ComparableCrawlPage {
  url: string;
  http_status: number;
  blocked_by_robots: boolean;
}

export interface ComparableFinding {
  id?: string;
  rule_id: string;
  engine?: string;
  category: string;
  severity: string;
  title: string;
  description?: string;
  affected_url: string | null;
  evidence?: string[];
  recommended_fix?: string;
}

export interface ComparableCrawlJob {
  id: string;
  status: string;
  pages_crawled: number;
  technical_score: number | null;
  critical_count: number;
  high_count: number;
  medium_count: number;
  low_count: number;
  category_scores_json?: Record<string, number | null>;
  completed_at?: string | null;
  created_at: string;
}

export interface CrawlComparisonResult {
  baseJob: ComparableCrawlJob;
  compareJob: ComparableCrawlJob;
  scoreDelta: number | null;
  pagesDelta: number;
  newlyDiscovered: ComparableFinding[];
  resolved: ComparableFinding[];
  persisting: ComparableFinding[];
  uninspected: Array<ComparableFinding & { uninspectedReason: string }>;
  summary: {
    newlyDiscoveredCount: number;
    resolvedCount: number;
    persistingCount: number;
    uninspectedCount: number;
  };
}

function findingKey(f: { rule_id: string; affected_url: string | null }): string {
  return `${f.rule_id}::${f.affected_url ?? '__site__'}`;
}

export function isPageCleanlyInspectedForRule(
  affectedUrl: string | null,
  inspectedPagesByUrl: Map<string, ComparableCrawlPage>,
  ruleId: string
): { inspected: boolean; reason?: string } {
  if (!affectedUrl) {
    return { inspected: true };
  }

  // Site-level robots.txt / sitemap findings may point to /robots.txt or /sitemap.xml
  if (
    ruleId.startsWith('robots_txt_') ||
    ruleId.startsWith('sitemap_')
  ) {
    const anyReachable = Array.from(inspectedPagesByUrl.values()).some(
      (p) => !p.blocked_by_robots && p.http_status > 0
    );
    return anyReachable
      ? { inspected: true }
      : { inspected: false, reason: 'Later crawl failed to reach site endpoints (HTTP 0).' };
  }

  const page = inspectedPagesByUrl.get(affectedUrl);
  if (!page) {
    return {
      inspected: false,
      reason: 'Page was not visited in the later crawl (omitted due to page limit, depth, or link change).',
    };
  }
  if (page.blocked_by_robots) {
    return {
      inspected: false,
      reason: 'Page was blocked by robots.txt in the later crawl, so on-page content could not be verified.',
    };
  }
  if (page.http_status === 0) {
    return {
      inspected: false,
      reason: 'Later crawl failed to fetch this URL (HTTP 0 / network, DNS, or timeout error).',
    };
  }
  if (page.http_status >= 500) {
    return {
      inspected: false,
      reason: `Later crawl received HTTP ${page.http_status} server error, preventing fix verification.`,
    };
  }
  return { inspected: true };
}

export function computeCrawlDiff(params: {
  baseJob: ComparableCrawlJob;
  compareJob: ComparableCrawlJob;
  comparePages: ComparableCrawlPage[];
  baseFindings: ComparableFinding[];
  compareFindings: ComparableFinding[];
}): CrawlComparisonResult {
  const { baseJob, compareJob, comparePages, baseFindings, compareFindings } = params;

  const baseMap = new Map<string, ComparableFinding>();
  for (const f of baseFindings) {
    baseMap.set(findingKey(f), f);
  }

  const compareMap = new Map<string, ComparableFinding>();
  for (const f of compareFindings) {
    compareMap.set(findingKey(f), f);
  }

  const inspectedByUrl = new Map<string, ComparableCrawlPage>();
  for (const p of comparePages) {
    inspectedByUrl.set(p.url, p);
  }

  const newlyDiscovered: ComparableFinding[] = [];
  const persisting: ComparableFinding[] = [];
  const resolved: ComparableFinding[] = [];
  const uninspected: Array<ComparableFinding & { uninspectedReason: string }> = [];

  for (const [k, f] of compareMap.entries()) {
    if (baseMap.has(k)) {
      persisting.push(f);
    } else {
      newlyDiscovered.push(f);
    }
  }

  for (const [k, f] of baseMap.entries()) {
    if (compareMap.has(k)) continue;
    const inspection = isPageCleanlyInspectedForRule(f.affected_url, inspectedByUrl, f.rule_id);
    if (inspection.inspected) {
      resolved.push(f);
    } else {
      uninspected.push({
        ...f,
        uninspectedReason: inspection.reason ?? 'Not inspected in the comparison crawl.',
      });
    }
  }

  const scoreDelta =
    typeof baseJob.technical_score === 'number' && typeof compareJob.technical_score === 'number'
      ? compareJob.technical_score - baseJob.technical_score
      : null;

  return {
    baseJob,
    compareJob,
    scoreDelta,
    pagesDelta: (compareJob.pages_crawled ?? 0) - (baseJob.pages_crawled ?? 0),
    newlyDiscovered,
    resolved,
    persisting,
    uninspected,
    summary: {
      newlyDiscoveredCount: newlyDiscovered.length,
      resolvedCount: resolved.length,
      persistingCount: persisting.length,
      uninspectedCount: uninspected.length,
    },
  };
}

export async function compareCrawlJobsForWebsite(params: {
  supabase: SupabaseClient;
  websiteId: string;
  baseJobId: string;
  compareJobId: string;
}): Promise<{ ok: true; comparison: CrawlComparisonResult } | { ok: false; error: string; status: number }> {
  const { supabase, websiteId, baseJobId, compareJobId } = params;

  const [{ data: jobsData }, { data: pagesData }, { data: findingsData }] = await Promise.all([
    supabase
      .from('crawl_jobs')
      .select(
        'id, status, pages_crawled, technical_score, critical_count, high_count, medium_count, low_count, category_scores_json, completed_at, created_at'
      )
      .eq('website_id', websiteId)
      .in('id', [baseJobId, compareJobId]),
    supabase
      .from('crawled_pages')
      .select('url, http_status, blocked_by_robots')
      .eq('website_id', websiteId)
      .eq('crawl_job_id', compareJobId),
    supabase
      .from('seo_findings')
      .select('id, crawl_job_id, rule_id, engine, category, severity, title, description, affected_url, evidence, recommended_fix')
      .eq('website_id', websiteId)
      .in('crawl_job_id', [baseJobId, compareJobId]),
  ]);

  const baseJob = (jobsData ?? []).find((j) => j.id === baseJobId) as ComparableCrawlJob | undefined;
  const compareJob = (jobsData ?? []).find((j) => j.id === compareJobId) as ComparableCrawlJob | undefined;

  if (!baseJob || !compareJob) {
    return {
      ok: false,
      status: 404,
      error: 'One or both crawl jobs were not found for this website.',
    };
  }

  const baseFindings = ((findingsData ?? []) as Array<ComparableFinding & { crawl_job_id: string }>).filter(
    (f) => f.crawl_job_id === baseJobId
  );
  const compareFindings = ((findingsData ?? []) as Array<ComparableFinding & { crawl_job_id: string }>).filter(
    (f) => f.crawl_job_id === compareJobId
  );

  const comparison = computeCrawlDiff({
    baseJob,
    compareJob,
    comparePages: (pagesData ?? []) as ComparableCrawlPage[],
    baseFindings,
    compareFindings,
  });

  return { ok: true, comparison };
}
