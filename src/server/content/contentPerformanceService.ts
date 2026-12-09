import type { SupabaseClient } from '@supabase/supabase-js';
import type { ContentPerformanceRow } from '@/src/types/rankpilot';

function normalizeUrlPath(rawUrl: string | null | undefined): string {
  if (!rawUrl) return '/';
  try {
    const parsed = new URL(rawUrl, 'https://example.com');
    const clean = parsed.pathname.replace(/\/+$/, '') || '/';
    return clean.toLowerCase();
  } catch {
    return rawUrl.trim().toLowerCase() || '/';
  }
}

export interface RealPerformanceInput {
  drafts: Array<{
    id: string;
    title: string;
    target_url: string;
    published_url?: string | null;
    status: string;
    optimization_score?: number | null;
    updated_at: string;
  }>;
  gscSnapshot: {
    status: string;
    rows_json?: unknown[];
    retrieved_at?: string;
  } | null;
  ga4Snapshot: {
    status: string;
    rows_json?: unknown[];
    retrieved_at?: string;
  } | null;
  crawledPages: Array<{
    url: string;
    http_status: number;
    is_indexable: boolean;
    blocked_by_robots: boolean;
    crawled_at: string;
  }>;
  citationSources: Array<{
    source_url: string;
    cited_page_path?: string;
    is_user_site?: boolean;
    citation_count?: number;
  }>;
  optimizationRuns: Array<{
    draft_id: string | null;
    overall_score: number;
    created_at: string;
  }>;
}

export function buildHonestContentPerformanceRows(
  input: RealPerformanceInput
): {
  rows: ContentPerformanceRow[];
  telemetryStatus: {
    gscConnected: boolean;
    ga4Connected: boolean;
    crawlAvailable: boolean;
    aiCitationsAvailable: boolean;
  };
} {
  const gscConnected = Boolean(input.gscSnapshot && input.gscSnapshot.status === 'connected');
  const ga4Connected = Boolean(input.ga4Snapshot && input.ga4Snapshot.status === 'connected');
  const crawlAvailable = input.crawledPages.length > 0;
  const aiCitationsAvailable = input.citationSources.some((c) => c.is_user_site);

  const gscRows = Array.isArray(input.gscSnapshot?.rows_json)
    ? (input.gscSnapshot!.rows_json as Array<Record<string, unknown>>)
    : [];
  const ga4Rows = Array.isArray(input.ga4Snapshot?.rows_json)
    ? (input.ga4Snapshot!.rows_json as Array<Record<string, unknown>>)
    : [];

  const rows: ContentPerformanceRow[] = input.drafts.map((draft) => {
    const targetPath = normalizeUrlPath(draft.published_url || draft.target_url);
    const provenanceNotes: string[] = [];

    // 1. Real GSC match by page URL/path when available
    let impressions: number | null = null;
    let clicks: number | null = null;
    let ctr: number | null = null;
    let avgPosition: number | null = null;
    let gscMatched = false;

    if (gscConnected && gscRows.length > 0) {
      const matchedGsc = gscRows.filter((row) => {
        const keys = Array.isArray(row.keys) ? row.keys : [];
        const pageKey = typeof row.page === 'string' ? row.page : typeof keys[0] === 'string' ? keys[0] : '';
        return pageKey && normalizeUrlPath(pageKey) === targetPath;
      });
      if (matchedGsc.length > 0) {
        gscMatched = true;
        impressions = matchedGsc.reduce((acc, r) => acc + Number(r.impressions ?? 0), 0);
        clicks = matchedGsc.reduce((acc, r) => acc + Number(r.clicks ?? 0), 0);
        ctr = impressions > 0 ? Number((clicks / impressions).toFixed(4)) : 0;
        const posVals = matchedGsc.map((r) => Number(r.position)).filter((n) => Number.isFinite(n) && n > 0);
        avgPosition = posVals.length > 0 ? Number((posVals.reduce((a, b) => a + b, 0) / posVals.length).toFixed(2)) : null;
        provenanceNotes.push(`GSC snapshot (${matchedGsc.length} matching row(s))`);
      } else {
        provenanceNotes.push('GSC connected: no URL-level impressions recorded yet for this path');
      }
    } else {
      provenanceNotes.push('Google Search Console: Not connected');
    }

    // 2. Real GA4 match by landingPage / pagePath when available
    let organicSessions: number | null = null;
    let ga4Matched = false;
    if (ga4Connected && ga4Rows.length > 0) {
      const matchedGa4 = ga4Rows.filter((row) => {
        const pathVal = String(row.pagePath ?? row.landingPage ?? row.page ?? '');
        return pathVal && normalizeUrlPath(pathVal) === targetPath;
      });
      if (matchedGa4.length > 0) {
        ga4Matched = true;
        organicSessions = matchedGa4.reduce(
          (acc, r) => acc + Number(r.organicSessions ?? r.sessions ?? 0),
          0
        );
        provenanceNotes.push('GA4 snapshot matched');
      }
    }

    // 3. Real Crawl Indexability match
    const crawledMatch = input.crawledPages.find((p) => normalizeUrlPath(p.url) === targetPath);
    let indexedStatus = 'Unavailable';
    let indexAvailable = false;
    if (crawledMatch) {
      indexAvailable = true;
      if (crawledMatch.blocked_by_robots) indexedStatus = 'Blocked by robots.txt';
      else if (crawledMatch.http_status >= 400) indexedStatus = `HTTP ${crawledMatch.http_status} Error`;
      else if (!crawledMatch.is_indexable) indexedStatus = 'Noindex';
      else indexedStatus = 'Indexable (200 OK)';
      provenanceNotes.push(`Site crawl (${crawledMatch.http_status})`);
    }

    // 4. Real AI Citation Count from Phase 3 observations
    const matchingCitations = input.citationSources.filter(
      (c) => c.is_user_site && normalizeUrlPath(c.cited_page_path || c.source_url) === targetPath
    );
    const aiCitationCount = matchingCitations.reduce((acc, c) => acc + Number(c.citation_count ?? 1), 0);
    if (matchingCitations.length > 0) {
      provenanceNotes.push(`${aiCitationCount} observed AI citation(s)`);
    }

    // 5. Latest measured SEO optimization score
    const latestOpt = input.optimizationRuns.find((r) => r.draft_id === draft.id);
    const optimizationScore = latestOpt?.overall_score ?? draft.optimization_score ?? null;

    return {
      draftId: draft.id,
      title: draft.title,
      targetUrl: draft.published_url || draft.target_url,
      status: draft.status,
      gscAvailable: gscMatched,
      ga4Available: ga4Matched,
      indexAvailable,
      aiCitationsAvailable: matchingCitations.length > 0,
      impressions,
      clicks,
      ctr,
      avgPosition,
      organicSessions,
      indexedStatus,
      aiCitationCount,
      optimizationScore,
      provenanceNotes,
      measuredAt: crawledMatch?.crawled_at ?? input.gscSnapshot?.retrieved_at ?? null,
    };
  });

  return {
    rows,
    telemetryStatus: {
      gscConnected,
      ga4Connected,
      crawlAvailable,
      aiCitationsAvailable,
    },
  };
}

export async function getContentPerformanceOverview(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  persistSnapshot?: boolean;
}) {
  const [draftsRes, oauthRes, gscSnapRes, ga4SnapRes, crawlRes, citationRes, optRes] =
    await Promise.all([
      params.supabase
        .from('content_drafts')
        .select('id, title, target_url, published_url, status, optimization_score, updated_at')
        .eq('website_id', params.websiteId)
        .order('updated_at', { ascending: false })
        .limit(40),
      params.supabase
        .from('oauth_connections')
        .select('service, status')
        .eq('website_id', params.websiteId),
      params.supabase
        .from('google_telemetry_snapshots')
        .select('rows_json, retrieved_at')
        .eq('website_id', params.websiteId)
        .eq('service', 'gsc')
        .order('retrieved_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      params.supabase
        .from('google_telemetry_snapshots')
        .select('rows_json, retrieved_at')
        .eq('website_id', params.websiteId)
        .eq('service', 'ga4')
        .order('retrieved_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      params.supabase
        .from('crawled_pages')
        .select('url, http_status, is_indexable, blocked_by_robots, crawled_at')
        .eq('website_id', params.websiteId)
        .order('crawled_at', { ascending: false })
        .limit(60),
      params.supabase
        .from('ai_citation_sources')
        .select('source_url, cited_page_path, is_user_site, citation_count')
        .eq('website_id', params.websiteId)
        .limit(80),
      params.supabase
        .from('content_optimization_runs')
        .select('draft_id, overall_score, created_at')
        .eq('website_id', params.websiteId)
        .order('created_at', { ascending: false })
        .limit(60),
    ]);

  const connMap = new Map<string, string>();
  for (const c of oauthRes.data ?? []) {
    connMap.set(String(c.service), String(c.status));
  }

  const gscStatus = connMap.get('gsc') ?? 'not_connected';
  const ga4Status = connMap.get('ga4') ?? 'not_connected';

  const result = buildHonestContentPerformanceRows({
    drafts: draftsRes.data ?? [],
    gscSnapshot: gscSnapRes.data
      ? {
          status: gscStatus,
          rows_json: (gscSnapRes.data.rows_json as unknown[]) ?? [],
          retrieved_at: gscSnapRes.data.retrieved_at,
        }
      : gscStatus === 'connected'
      ? { status: 'connected', rows_json: [] }
      : null,
    ga4Snapshot: ga4SnapRes.data
      ? {
          status: ga4Status,
          rows_json: (ga4SnapRes.data.rows_json as unknown[]) ?? [],
          retrieved_at: ga4SnapRes.data.retrieved_at,
        }
      : ga4Status === 'connected'
      ? { status: 'connected', rows_json: [] }
      : null,
    crawledPages: crawlRes.data ?? [],
    citationSources: citationRes.data ?? [],
    optimizationRuns: optRes.data ?? [],
  });

  if (params.persistSnapshot && result.rows.length > 0) {
    await params.supabase.from('content_performance_snapshots').insert(
      result.rows.slice(0, 20).map((r) => ({
        organization_id: params.organizationId,
        website_id: params.websiteId,
        draft_id: r.draftId,
        page_url: r.targetUrl,
        gsc_available: r.gscAvailable,
        ga4_available: r.ga4Available,
        index_available: r.indexAvailable,
        ai_citations_available: r.aiCitationsAvailable,
        impressions: r.impressions,
        clicks: r.clicks,
        ctr: r.ctr,
        avg_position: r.avgPosition,
        organic_sessions: r.organicSessions,
        indexed_status: r.indexedStatus,
        ai_citation_count: r.aiCitationCount,
        optimization_score: r.optimizationScore,
        provenance_notes: r.provenanceNotes,
      }))
    );
  }

  return result;
}
