import type { SupabaseClient } from '@supabase/supabase-js';
import type { CitationProvenanceType, SourceCategoryType } from '@/src/server/geo/mentionAnalyzer';

export interface CitationDomainSummary {
  domain: string;
  sourceType: SourceCategoryType;
  provenanceTypes: CitationProvenanceType[];
  totalCitations: number;
  citedForBrandCount: number;
  citedCompetitors: string[];
  sampleUrls: Array<{ url: string; title: string | null; provenanceType: CitationProvenanceType }>;
  lastDiscoveredAt: string;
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
  search?: string;
}) {
  const [{ data: citationRows, error }, { data: competitorRows }, { data: directoryRows }] =
    await Promise.all([
      params.supabase
        .from('ai_citation_sources')
        .select(
          'id, response_id, run_id, source_url, normalized_url, domain, title, provenance_type, source_type, citation_count, cited_for_brand, cited_competitors, discovered_at'
        )
        .eq('website_id', params.websiteId)
        .order('discovered_at', { ascending: false })
        .limit(400),
      params.supabase.from('competitors').select('domain').eq('website_id', params.websiteId),
      params.supabase
        .from('directory_citations')
        .select('id, directory_name, category, listing_status, nap_match_pct, authority_score, detected_issue, checked_at')
        .eq('website_id', params.websiteId)
        .order('authority_score', { ascending: false }),
    ]);

  if (error) {
    throw new Error(`Failed loading citation sources: ${error.message}`);
  }

  const allSources = citationRows ?? [];
  const searchLower = (params.search ?? '').trim().toLowerCase();

  const filtered = allSources.filter((row) => {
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
    if (searchLower) {
      const hay = `${row.domain} ${row.source_url} ${row.title ?? ''}`.toLowerCase();
      if (!hay.includes(searchLower)) return false;
    }
    return true;
  });

  // Provenance breakdown counts (always over full site records so KPI badges stay accurate)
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

  // Domain-level aggregation over filtered rows
  const domainMap = new Map<string, CitationDomainSummary>();
  for (const row of filtered) {
    const domain = String(row.domain);
    const existing = domainMap.get(domain);
    const pt = row.provenance_type as CitationProvenanceType;
    const st = (row.source_type || 'unknown') as SourceCategoryType;
    const rowComps = Array.isArray(row.cited_competitors)
      ? (row.cited_competitors as string[])
      : [];

    if (!existing) {
      domainMap.set(domain, {
        domain,
        sourceType: st,
        provenanceTypes: [pt],
        totalCitations: Number(row.citation_count ?? 1),
        citedForBrandCount: row.cited_for_brand ? 1 : 0,
        citedCompetitors: Array.from(new Set(rowComps)),
        sampleUrls: [
          {
            url: String(row.normalized_url || row.source_url),
            title: row.title ? String(row.title) : null,
            provenanceType: pt,
          },
        ],
        lastDiscoveredAt: String(row.discovered_at),
      });
    } else {
      existing.totalCitations += Number(row.citation_count ?? 1);
      if (row.cited_for_brand) existing.citedForBrandCount += 1;
      if (!existing.provenanceTypes.includes(pt)) {
        existing.provenanceTypes.push(pt);
      }
      for (const comp of rowComps) {
        if (!existing.citedCompetitors.includes(comp)) {
          existing.citedCompetitors.push(comp);
        }
      }
      if (
        existing.sampleUrls.length < 4 &&
        !existing.sampleUrls.some((u) => u.url === row.normalized_url)
      ) {
        existing.sampleUrls.push({
          url: String(row.normalized_url || row.source_url),
          title: row.title ? String(row.title) : null,
          provenanceType: pt,
        });
      }
      if (String(row.discovered_at) > existing.lastDiscoveredAt) {
        existing.lastDiscoveredAt = String(row.discovered_at);
      }
    }
  }

  const domainSummaries = Array.from(domainMap.values()).sort(
    (a, b) => b.totalCitations - a.totalCitations
  );

  // Competitor citation gap: domains citing competitors where own brand was NOT cited
  const competitorOnlyGapDomains = domainSummaries.filter(
    (d) =>
      d.citedCompetitors.length > 0 &&
      d.citedForBrandCount === 0 &&
      !d.provenanceTypes.every((p) => p === 'ai_inferred_suggestion')
  );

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

  return {
    provenanceCounts,
    totalCitations: allSources.length,
    uniqueDomainsCount: new Set(allSources.map((s) => s.domain)).size,
    domains: domainSummaries,
    sources: filtered.slice(0, 120),
    competitorOnlyGapDomains,
    trackedCompetitors: (competitorRows ?? []).map((c) => String(c.domain)),
    directoryCitations: directoryRows ?? [],
    history,
  };
}
