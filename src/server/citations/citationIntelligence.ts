import type { SupabaseClient } from '@supabase/supabase-js';
import { mapDbProviderToAdapterProvider } from '@/src/server/ai/providerRegistry';
import type { CitationProvenanceType, SourceCategoryType } from '@/src/server/geo/mentionAnalyzer';

export interface CitationDomainSummary {
  domain: string;
  sourceType: SourceCategoryType;
  provenanceTypes: CitationProvenanceType[];
  totalCitations: number;
  uniquePagesCount: number;
  citedForBrandCount: number;
  citedCompetitors: string[];
  sampleUrls: Array<{
    url: string;
    pagePath: string;
    title: string | null;
    provenanceType: CitationProvenanceType;
    responseId: string | null;
    promptId: string | null;
  }>;
  lastDiscoveredAt: string;
}

export interface CitedPageSummary {
  url: string;
  domain: string;
  pagePath: string;
  title: string | null;
  isUserSite: boolean;
  citationCount: number;
  providers: string[];
  promptLinks: Array<{ promptId: string | null; promptText: string; observationId: string | null }>;
  lastSeenAt: string;
}

export interface CompetitorOnlyPromptGap {
  promptId: string | null;
  promptText: string;
  topic: string;
  observationId: string;
  provider: string;
  competitorsMentioned: string[];
  citedUrls: string[];
  sampledAt: string;
}

export interface CitationHistoryBucket {
  date: string;
  groundedCount: number;
  modelUrlCount: number;
  crawlerDomainCount: number;
}

export async function getCitationIntelligenceOverview(params: {
  supabase: SupabaseClient;
  websiteId: string;
  provenanceFilter?: CitationProvenanceType | 'all';
  sourceTypeFilter?: SourceCategoryType | 'all';
  providerFilter?: string;
  competitorFilter?: string;
  topicFilter?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
}) {
  const [
    { data: citationRows, error },
    { data: competitorRows },
    { data: directoryRows },
    { data: responseRows },
  ] = await Promise.all([
    params.supabase
      .from('ai_citation_sources')
      .select(
        'id, response_id, run_id, prompt_id, provider, source_url, normalized_url, domain, cited_page_path, is_user_site, title, provenance_type, source_type, citation_count, cited_for_brand, cited_competitors, first_seen_at, last_seen_at, discovered_at'
      )
      .eq('website_id', params.websiteId)
      .order('discovered_at', { ascending: false })
      .limit(500),
    params.supabase.from('competitors').select('domain').eq('website_id', params.websiteId),
    params.supabase
      .from('directory_citations')
      .select('id, directory_name, category, listing_status, nap_match_pct, authority_score, detected_issue, checked_at')
      .eq('website_id', params.websiteId)
      .order('authority_score', { ascending: false }),
    params.supabase
      .from('ai_visibility_responses')
      .select('id, prompt_id, prompt_text, topic, provider, analysis_status, brand_mentioned, competitor_mentions_json, sampled_at')
      .eq('website_id', params.websiteId)
      .neq('analysis_status', 'failed')
      .order('sampled_at', { ascending: false })
      .limit(200),
  ]);

  if (error) {
    throw new Error(`Failed loading citation sources: ${error.message}`);
  }

  const responseById = new Map<
    string,
    {
      id: string;
      promptId: string | null;
      promptText: string;
      topic: string;
      provider: string;
      brandMentioned: boolean;
      competitorsMentioned: string[];
      sampledAt: string;
    }
  >();

  for (const r of responseRows ?? []) {
    const comps = Array.isArray(r.competitor_mentions_json)
      ? (r.competitor_mentions_json as Array<{ domain?: string }>)
          .map((c) => String(c.domain ?? ''))
          .filter(Boolean)
      : [];
    responseById.set(String(r.id), {
      id: String(r.id),
      promptId: r.prompt_id ? String(r.prompt_id) : null,
      promptText: String(r.prompt_text ?? ''),
      topic: String(r.topic ?? 'General'),
      provider: String(r.provider ?? 'gemini'),
      brandMentioned: Boolean(r.brand_mentioned),
      competitorsMentioned: comps,
      sampledAt: String(r.sampled_at),
    });
  }

  const allSources = citationRows ?? [];
  const searchLower = (params.search ?? '').trim().toLowerCase();
  const providerFilterLower = (params.providerFilter ?? 'all').trim().toLowerCase();
  const competitorFilterLower = (params.competitorFilter ?? '').trim().toLowerCase();
  const topicFilterLower = (params.topicFilter ?? '').trim().toLowerCase();

  const filtered = allSources.filter((row) => {
    const resp = row.response_id ? responseById.get(String(row.response_id)) : undefined;
    const rowProvider = row.provider ? String(row.provider) : resp?.provider ?? '';
    const normalizedProvider = rowProvider ? mapDbProviderToAdapterProvider(rowProvider) : '';

    if (
      params.provenanceFilter &&
      params.provenanceFilter !== 'all' &&
      row.provenance_type !== params.provenanceFilter
    ) {
      return false;
    }
    if (
      params.sourceTypeFilter &&
      params.sourceTypeFilter !== 'all' &&
      row.source_type !== params.sourceTypeFilter
    ) {
      return false;
    }
    if (providerFilterLower && providerFilterLower !== 'all') {
      if (normalizedProvider !== providerFilterLower && rowProvider.toLowerCase() !== providerFilterLower) {
        return false;
      }
    }
    if (competitorFilterLower && competitorFilterLower !== 'all') {
      const comps = Array.isArray(row.cited_competitors)
        ? row.cited_competitors.map((c: unknown) => String(c).toLowerCase())
        : [];
      const respComps = resp?.competitorsMentioned.map((c) => c.toLowerCase()) ?? [];
      if (!comps.includes(competitorFilterLower) && !respComps.includes(competitorFilterLower) && String(row.domain).toLowerCase() !== competitorFilterLower) {
        return false;
      }
    }
    if (topicFilterLower && topicFilterLower !== 'all') {
      if ((resp?.topic ?? '').toLowerCase() !== topicFilterLower) {
        return false;
      }
    }
    if (params.dateFrom) {
      if (String(row.discovered_at) < params.dateFrom) return false;
    }
    if (params.dateTo) {
      const endBound = params.dateTo.length === 10 ? `${params.dateTo}T23:59:59.999Z` : params.dateTo;
      if (String(row.discovered_at) > endBound) return false;
    }
    if (searchLower) {
      const hay = `${row.domain} ${row.source_url} ${row.title ?? ''} ${resp?.promptText ?? ''} ${resp?.topic ?? ''}`.toLowerCase();
      if (!hay.includes(searchLower)) return false;
    }
    return true;
  });

  // Provenance breakdown counts
  const provenanceCounts = {
    grounded_provider_source: 0,
    model_response_url: 0,
    crawler_discovered_domain: 0,
    ai_inferred_suggestion: 0,
  };
  for (const row of allSources) {
    const pt = row.provenance_type as CitationProvenanceType;
    if (pt in provenanceCounts) {
      provenanceCounts[pt] += 1;
    }
  }

  // Domain-level + Page-level + Provider-level aggregation over filtered rows
  const domainMap = new Map<string, CitationDomainSummary>();
  const domainUniquePages = new Map<string, Set<string>>();
  const pageMap = new Map<string, CitedPageSummary>();
  const providerCounts = new Map<string, { citations: number; pages: Set<string>; userSiteCitations: number }>();

  for (const row of filtered) {
    const domain = String(row.domain);
    const normUrl = String(row.normalized_url || row.source_url);
    const pagePath = String(row.cited_page_path || '/');
    const resp = row.response_id ? responseById.get(String(row.response_id)) : undefined;
    const providerId = mapDbProviderToAdapterProvider(String(row.provider || resp?.provider || 'gemini'));
    const pt = row.provenance_type as CitationProvenanceType;
    const st = (row.source_type || 'unknown') as SourceCategoryType;
    const rowComps = Array.isArray(row.cited_competitors) ? row.cited_competitors.map(String) : [];

    const pageSet = domainUniquePages.get(domain) ?? new Set<string>();
    pageSet.add(normUrl);
    domainUniquePages.set(domain, pageSet);

    const existing = domainMap.get(domain);
    if (!existing) {
      domainMap.set(domain, {
        domain,
        sourceType: st,
        provenanceTypes: [pt],
        totalCitations: Number(row.citation_count ?? 1),
        uniquePagesCount: 1,
        citedForBrandCount: row.cited_for_brand || row.is_user_site ? 1 : 0,
        citedCompetitors: Array.from(new Set(rowComps)),
        sampleUrls: [
          {
            url: normUrl,
            pagePath,
            title: row.title ? String(row.title) : null,
            provenanceType: pt,
            responseId: row.response_id ? String(row.response_id) : null,
            promptId: row.prompt_id ? String(row.prompt_id) : resp?.promptId ?? null,
          },
        ],
        lastDiscoveredAt: String(row.discovered_at),
      });
    } else {
      existing.totalCitations += Number(row.citation_count ?? 1);
      existing.uniquePagesCount = pageSet.size;
      if (row.cited_for_brand || row.is_user_site) existing.citedForBrandCount += 1;
      if (!existing.provenanceTypes.includes(pt)) existing.provenanceTypes.push(pt);
      for (const comp of rowComps) {
        if (!existing.citedCompetitors.includes(comp)) existing.citedCompetitors.push(comp);
      }
      if (existing.sampleUrls.length < 6 && !existing.sampleUrls.some((u) => u.url === normUrl)) {
        existing.sampleUrls.push({
          url: normUrl,
          pagePath,
          title: row.title ? String(row.title) : null,
          provenanceType: pt,
          responseId: row.response_id ? String(row.response_id) : null,
          promptId: row.prompt_id ? String(row.prompt_id) : resp?.promptId ?? null,
        });
      }
      if (String(row.discovered_at) > existing.lastDiscoveredAt) {
        existing.lastDiscoveredAt = String(row.discovered_at);
      }
    }

    // Page-level aggregation
    const pageItem = pageMap.get(normUrl);
    if (!pageItem) {
      pageMap.set(normUrl, {
        url: normUrl,
        domain,
        pagePath,
        title: row.title ? String(row.title) : null,
        isUserSite: Boolean(row.is_user_site || row.cited_for_brand),
        citationCount: Number(row.citation_count ?? 1),
        providers: [providerId],
        promptLinks: resp
          ? [{ promptId: resp.promptId, promptText: resp.promptText, observationId: resp.id }]
          : [],
        lastSeenAt: String(row.last_seen_at || row.discovered_at),
      });
    } else {
      pageItem.citationCount += Number(row.citation_count ?? 1);
      if (!pageItem.providers.includes(providerId)) pageItem.providers.push(providerId);
      if (
        resp &&
        pageItem.promptLinks.length < 5 &&
        !pageItem.promptLinks.some((pl) => pl.observationId === resp.id)
      ) {
        pageItem.promptLinks.push({
          promptId: resp.promptId,
          promptText: resp.promptText,
          observationId: resp.id,
        });
      }
    }

    // Provider aggregation
    const pBucket = providerCounts.get(providerId) ?? {
      citations: 0,
      pages: new Set<string>(),
      userSiteCitations: 0,
    };
    pBucket.citations += 1;
    pBucket.pages.add(normUrl);
    if (row.is_user_site || row.cited_for_brand) pBucket.userSiteCitations += 1;
    providerCounts.set(providerId, pBucket);
  }

  const domainSummaries = Array.from(domainMap.values()).sort(
    (a, b) => b.totalCitations - a.totalCitations
  );

  const topCitedPages = Array.from(pageMap.values())
    .sort((a, b) => b.citationCount - a.citationCount)
    .slice(0, 30);

  // Competitor citation gap: domains citing competitors where own brand was NOT cited
  const competitorOnlyGapDomains = domainSummaries.filter(
    (d) =>
      d.citedCompetitors.length > 0 &&
      d.citedForBrandCount === 0 &&
      !d.provenanceTypes.every((p) => p === 'ai_inferred_suggestion')
  );

  // Shared domains cited alongside competitors
  const sharedCompetitorDomains = domainSummaries.filter(
    (d) => d.citedCompetitors.length >= 2 || (d.citedCompetitors.length >= 1 && d.citedForBrandCount > 0)
  );

  // Prompts where competitors are cited / mentioned and user website was NOT cited
  const citationsByResp = new Map<string, typeof allSources>();
  for (const s of allSources) {
    if (!s.response_id) continue;
    const arr = citationsByResp.get(String(s.response_id)) ?? [];
    arr.push(s);
    citationsByResp.set(String(s.response_id), arr);
  }

  const promptsWhereCompetitorsCitedUserOmitted: CompetitorOnlyPromptGap[] = [];
  for (const resp of responseById.values()) {
    const respCits = citationsByResp.get(resp.id) ?? [];
    const userSiteCited = respCits.some((c) => Boolean(c.is_user_site || c.cited_for_brand));
    const citedCompetitors = Array.from(
      new Set([
        ...resp.competitorsMentioned,
        ...respCits.flatMap((c) => (Array.isArray(c.cited_competitors) ? c.cited_competitors.map(String) : [])),
      ])
    );

    if (!resp.brandMentioned && !userSiteCited && citedCompetitors.length > 0) {
      promptsWhereCompetitorsCitedUserOmitted.push({
        promptId: resp.promptId,
        promptText: resp.promptText,
        topic: resp.topic,
        observationId: resp.id,
        provider: mapDbProviderToAdapterProvider(resp.provider),
        competitorsMentioned: citedCompetitors,
        citedUrls: respCits.map((c) => String(c.normalized_url || c.source_url)).slice(0, 5),
        sampledAt: resp.sampledAt,
      });
    }
  }

  // History grouped by YYYY-MM-DD
  const historyMap = new Map<string, CitationHistoryBucket>();
  for (const row of allSources) {
    const day = String(row.discovered_at).slice(0, 10);
    const bucket = historyMap.get(day) ?? {
      date: day,
      groundedCount: 0,
      modelUrlCount: 0,
      crawlerDomainCount: 0,
    };
    if (row.provenance_type === 'grounded_provider_source') bucket.groundedCount += 1;
    else if (row.provenance_type === 'model_response_url') bucket.modelUrlCount += 1;
    else if (row.provenance_type === 'crawler_discovered_domain') bucket.crawlerDomainCount += 1;
    historyMap.set(day, bucket);
  }

  const history = Array.from(historyMap.values()).sort((a, b) => a.date.localeCompare(b.date));
  const uniquePagesCount = new Set(
    allSources.map((s) => String(s.normalized_url || s.source_url))
  ).size;

  const enrichedSources = filtered.slice(0, 150).map((s) => {
    const resp = s.response_id ? responseById.get(String(s.response_id)) : undefined;
    return {
      ...s,
      prompt_text: resp?.promptText ?? null,
      topic: resp?.topic ?? null,
      adapter_provider: mapDbProviderToAdapterProvider(String(s.provider || resp?.provider || 'gemini')),
    };
  });

  const providerBreakdown = Array.from(providerCounts.entries()).map(([provider, stats]) => ({
    provider,
    citations: stats.citations,
    uniquePages: stats.pages.size,
    userSiteCitations: stats.userSiteCitations,
  }));

  return {
    provenanceCounts,
    totalCitations: allSources.length,
    uniqueDomainsCount: new Set(allSources.map((s) => s.domain)).size,
    uniquePagesCount,
    domains: domainSummaries,
    topCitedPages,
    sources: enrichedSources,
    competitorOnlyGapDomains,
    sharedCompetitorDomains,
    promptsWhereCompetitorsCitedUserOmitted: promptsWhereCompetitorsCitedUserOmitted.slice(0, 30),
    providerBreakdown,
    trackedCompetitors: (competitorRows ?? []).map((c) => String(c.domain)),
    availableTopics: Array.from(new Set(Array.from(responseById.values()).map((r) => r.topic))),
    directoryCitations: directoryRows ?? [],
    history,
  };
}
