'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CITATION_DIRECTORIES } from '../../data/mockData';
import { AutoPilotAction, CitationDirectory, WebsiteProfile } from '../../types/rankpilot';
import { EmptyStateCard, ErrorBanner, LoadingCard } from '../ui/AsyncStates';
import { EngineHeaderBanner, FigmaIcon, MiniBarsChart } from '../ui/FigmaPrimitives';

type ProvenanceTab =
  | 'all'
  | 'grounded_provider_source'
  | 'model_response_url'
  | 'crawler_discovered_domain'
  | 'ai_inferred_suggestion';

interface DomainSummary {
  domain: string;
  sourceType: string;
  provenanceTypes: string[];
  totalCitations: number;
  uniquePagesCount?: number;
  citedForBrandCount: number;
  citedCompetitors: string[];
  sampleUrls: Array<{ url: string; title: string | null; provenanceType: string }>;
  lastDiscoveredAt: string;
}

interface CitationOverviewResponse {
  provenanceCounts: {
    grounded_provider_source: number;
    model_response_url: number;
    crawler_discovered_domain: number;
    ai_inferred_suggestion: number;
  };
  totalCitations: number;
  uniqueDomainsCount: number;
  uniquePagesCount?: number;
  domains: DomainSummary[];
  competitorOnlyGapDomains: DomainSummary[];
  sharedCompetitorDomains?: Array<{
    domain: string;
    totalCitations: number;
    citedCompetitors: string[];
    citedForBrandCount: number;
  }>;
  topCitedPages?: Array<{
    url: string;
    domain: string;
    pagePath: string;
    title: string | null;
    isUserSite: boolean;
    citationCount: number;
    providers: string[];
  }>;
  promptsWhereCompetitorsCitedUserOmitted?: Array<{
    promptId: string | null;
    promptText: string;
    topic: string;
    observationId: string;
    provider: string;
    competitorsMentioned: string[];
    citedUrls: string[];
    sampledAt: string;
  }>;
  trackedCompetitors?: string[];
  availableTopics?: string[];
  history: Array<{
    date: string;
    groundedCount: number;
    modelUrlCount: number;
    crawlerDomainCount: number;
  }>;
}

interface CitationsViewProps {
  site: WebsiteProfile;
  isReadOnlySample: boolean;
  onQueueFix: (action: AutoPilotAction) => void;
  onOpenGeoEngine?: () => void;
}

const PROVENANCE_LABEL: Record<string, string> = {
  grounded_provider_source: 'Grounded Web Source',
  model_response_url: 'Model Response URL',
  crawler_discovered_domain: 'Crawler Domain',
  ai_inferred_suggestion: 'Inferred Suggestion (Uncited)',
};

export const CitationsView: React.FC<CitationsViewProps> = ({
  site,
  isReadOnlySample,
  onQueueFix,
  onOpenGeoEngine,
}) => {
  const [sampleFilter, setSampleFilter] = useState<'All' | 'Consistent' | 'Mismatch' | 'Missing'>('All');

  // Live workspace state
  const [provenanceTab, setProvenanceTab] = useState<ProvenanceTab>('all');
  const [sourceTypeFilter, setSourceTypeFilter] = useState<string>('all');
  const [providerFilter, setProviderFilter] = useState<string>('all');
  const [competitorFilter, setCompetitorFilter] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [overview, setOverview] = useState<CitationOverviewResponse | null>(null);

  const loadCitations = useCallback(async () => {
    if (isReadOnlySample) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const qs = new URLSearchParams({
        websiteId: site.id,
        provenanceType: provenanceTab,
        sourceType: sourceTypeFilter,
        provider: providerFilter,
        competitor: competitorFilter,
        dateFrom,
        dateTo,
      });
      const res = await fetch(`/api/citations?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json?.error || 'Failed loading citation intelligence.');
      } else {
        setOverview(json);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error loading citations.');
    } finally {
      setLoading(false);
    }
  }, [
    isReadOnlySample,
    site.id,
    provenanceTab,
    sourceTypeFilter,
    providerFilter,
    competitorFilter,
    dateFrom,
    dateTo,
  ]);

  useEffect(() => {
    if (!isReadOnlySample) {
      loadCitations();
    }
  }, [
    isReadOnlySample,
    site.id,
    provenanceTab,
    sourceTypeFilter,
    providerFilter,
    competitorFilter,
    dateFrom,
    dateTo,
    loadCitations,
  ]);

  const handleFixDirectory = (dir: CitationDirectory) => {
    const newId = `ap-cit-${Date.now().toString().slice(-4)}`;
    onQueueFix({
      id: newId,
      code: `#${newId.toUpperCase()}`,
      siteId: site.id,
      status: 'Awaiting Approval',
      category: 'Citations • NAP',
      impact: 'Medium Impact',
      confidence: 89,
      title: `Sync ${dir.directory} listing for ${site.domain}`,
      inspectorTitle: `${dir.directory} NAP Sync`,
      description: dir.detectedIssue || `Standardize Name, Address, and Phone on ${dir.directory}.`,
      target: `Citation Queue • ${dir.directory}`,
      evidence: [
        `Directory Domain Authority: ${dir.authority}/100.`,
        `Current NAP match score: ${dir.napMatch}.`,
      ],
      diff: [
        `- Status: ${dir.listingStatus} (${dir.napMatch} NAP match)`,
        `+ Status: Standardized listing pushed to ${dir.directory}`,
      ],
    });
  };

  if (isReadOnlySample) {
    const filtered = CITATION_DIRECTORIES.filter(
      (d) => sampleFilter === 'All' || d.listingStatus === sampleFilter
    );

    return (
      <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
            <span>Growth Engines</span>
            <FigmaIcon name="chevron" size={11} />
            <span>Citation Intelligence</span>
          </div>
          <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
            Citation Intelligence (Sample Data)
          </h1>
          <p className="mt-1 text-[13px] text-[var(--muted)]">
            Sample directory coverage and NAP grounding for{' '}
            <span className="font-mono text-[var(--text)]">{site.domain}</span>.
          </p>
        </div>

        <EngineHeaderBanner
          icon="link"
          kicker="Authority and Consistency • Sample Preview"
          title={`Sample directory citation health for ${site.domain}`}
          subtitle={`${CITATION_DIRECTORIES.length} sample directories shown`}
          isLiveConnected={false}
        />

        <div className="flex flex-wrap gap-1.5">
          {(['All', 'Consistent', 'Mismatch', 'Missing'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setSampleFilter(status)}
              className={`px-3 py-1.5 rounded-lg text-[11.5px] font-medium border transition-colors ${
                sampleFilter === status
                  ? 'bg-[rgba(82,120,255,0.16)] border-[#5278ff] text-[var(--text)]'
                  : 'bg-[var(--glass)] border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {status}
            </button>
          ))}
        </div>

        <div className="glass-card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                <th className="px-4 py-3 font-medium">Directory</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">NAP Match</th>
                <th className="px-4 py-3 font-medium">Authority</th>
                <th className="px-4 py-3 font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {filtered.map((dir) => (
                <tr key={dir.id} className="hover:bg-[var(--glass-hover)] transition-colors">
                  <td className="px-4 py-3">
                    <p className="text-[13px] font-medium text-[var(--text)]">{dir.directory}</p>
                    {dir.detectedIssue && <p className="text-[11.5px] text-[var(--muted)] mt-0.5">{dir.detectedIssue}</p>}
                  </td>
                  <td className="px-4 py-3 text-[12px] text-[var(--muted)]">{dir.category}</td>
                  <td className="px-4 py-3">
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[var(--glass)] border border-[var(--line)]">
                      {dir.listingStatus}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono text-[12px] text-[var(--text)] tabular-nums">{dir.napMatch}</td>
                  <td className="px-4 py-3 font-mono text-[12px] text-[var(--muted)] tabular-nums">{dir.authority}</td>
                  <td className="px-4 py-3">
                    {dir.listingStatus !== 'Consistent' ? (
                      <button
                        type="button"
                        onClick={() => handleFixDirectory(dir)}
                        className="text-[12px] font-medium text-[#8da6ff] hover:underline whitespace-nowrap"
                      >
                        Queue Fix →
                      </button>
                    ) : (
                      <span className="text-[11.5px] font-medium text-[#4ade80]">Synced</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  const counts = overview?.provenanceCounts ?? {
    grounded_provider_source: 0,
    model_response_url: 0,
    crawler_discovered_domain: 0,
    ai_inferred_suggestion: 0,
  };

  return (
    <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
      <div>
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
          <span>Growth Engines</span>
          <FigmaIcon name="chevron" size={11} />
          <span>Citation Intelligence</span>
        </div>
        <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
          Citation Intelligence — Provenance &amp; Source Authority
        </h1>
        <p className="mt-1 text-[13px] text-[var(--muted)]">
          Inspect domains and exact URLs cited during live AI sampling for{' '}
          <span className="font-mono text-[var(--text)]">{site.domain}</span>. Grounded provider citations, model-returned URLs, and inferred opportunities are strictly separated.
        </p>
      </div>

      {errorMsg && <ErrorBanner message={errorMsg} onRetry={loadCitations} />}

      <section className="grid grid-cols-1 md:grid-cols-4 gap-3">
        {[
          {
            label: 'Grounded Search Sources',
            val: `${counts.grounded_provider_source}`,
            delta: 'Verified provider web chunks',
            bars: [20, 32, 45, 52, 65, 74, 82, 90],
          },
          {
            label: 'Model Response URLs',
            val: `${counts.model_response_url}`,
            delta: 'Extracted from AI answer text',
            bars: [28, 34, 42, 48, 56, 62, 70, 76],
          },
          {
            label: 'Unique Domains Observed',
            val: `${overview?.uniqueDomainsCount ?? 0}`,
            delta: `${overview?.uniquePagesCount ?? 0} unique cited URLs`,
            bars: [22, 30, 38, 46, 54, 62, 68, 74],
          },
          {
            label: 'Competitor-Only Gaps',
            val: `${overview?.promptsWhereCompetitorsCitedUserOmitted?.length ?? overview?.competitorOnlyGapDomains.length ?? 0}`,
            delta: `${overview?.competitorOnlyGapDomains.length ?? 0} gap domains`,
            bars: [15, 25, 35, 42, 48, 56, 62, 68],
            warn: (overview?.competitorOnlyGapDomains.length ?? 0) > 0,
          },
        ].map((stat) => (
          <article key={stat.label} className="glass-card relative overflow-hidden p-4 sm:p-5 h-[126px] flex flex-col justify-between">
            <span className="text-[12px] text-[var(--muted)]">{stat.label}</span>
            <div>
              <b className="block text-[26px] font-semibold tracking-[-0.04em] text-[var(--text)] tabular-nums leading-none">
                {stat.val}
              </b>
              <em className={`mt-1.5 inline-block text-[11px] not-italic font-medium ${stat.warn ? 'text-[#fbbf24]' : 'text-[#39cb70]'}`}>
                {stat.delta}
              </em>
            </div>
            <div className="absolute right-4 bottom-4 w-[34%]">
              <MiniBarsChart heights={stat.bars} className="h-[50px]" />
            </div>
          </article>
        ))}
      </section>

      {/* Provenance, Provider, Competitor & Date Filters */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'all', label: `All Sources (${overview?.totalCitations ?? 0})` },
              { id: 'grounded_provider_source', label: `Grounded Sources (${counts.grounded_provider_source})` },
              { id: 'model_response_url', label: `Model URLs (${counts.model_response_url})` },
              { id: 'crawler_discovered_domain', label: `Crawler Domains (${counts.crawler_discovered_domain})` },
              { id: 'ai_inferred_suggestion', label: `Inferred Opportunities (${counts.ai_inferred_suggestion})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setProvenanceTab(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-[11.5px] font-medium border whitespace-nowrap shrink-0 transition-colors ${
                provenanceTab === tab.id
                  ? 'bg-[rgba(82,120,255,0.16)] border-[#5278ff] text-[var(--text)]'
                  : 'bg-[var(--glass)] border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter provider"
            value={providerFilter}
            onChange={(e) => setProviderFilter(e.target.value)}
            className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[11.5px] text-[var(--text)]"
          >
            <option value="all">All Providers</option>
            <option value="gemini">Google Gemini</option>
            <option value="openai">OpenAI (ChatGPT)</option>
            <option value="anthropic">Anthropic (Claude)</option>
            <option value="perplexity">Perplexity (Sonar)</option>
          </select>

          <select
            aria-label="Filter competitor"
            value={competitorFilter}
            onChange={(e) => setCompetitorFilter(e.target.value)}
            className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[11.5px] text-[var(--text)]"
          >
            <option value="all">All Competitors</option>
            {(overview?.trackedCompetitors ?? []).map((dom) => (
              <option key={dom} value={dom}>
                {dom}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter source type"
            value={sourceTypeFilter}
            onChange={(e) => setSourceTypeFilter(e.target.value)}
            className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[11.5px] text-[var(--text)]"
          >
            <option value="all">All Categories</option>
            <option value="official_site">Official Sites</option>
            <option value="editorial">Editorial</option>
            <option value="directory">Directories</option>
            <option value="social_community">Social / Community</option>
            <option value="news">News</option>
            <option value="docs">Docs / Reference</option>
          </select>

          <input
            type="date"
            aria-label="From date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[11.5px] text-[var(--text)]"
          />
          <input
            type="date"
            aria-label="To date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[11.5px] text-[var(--text)]"
          />
        </div>
      </div>

      {loading ? (
        <LoadingCard title="Loading citation intelligence..." />
      ) : !overview || overview.domains.length === 0 ? (
        <EmptyStateCard
          icon="link"
          title="No AI citation records discovered yet"
          description="Run an AI Visibility check in AI Visibility & GEO (with grounded citations enabled) to populate grounded source domains and cited URLs."
          actionLabel="Open AI Visibility Engine"
          onAction={onOpenGeoEngine}
        />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="glass-card overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                  <th className="px-4 py-3 font-medium">Domain &amp; Sample URLs</th>
                  <th className="px-4 py-3 font-medium">Source Type</th>
                  <th className="px-4 py-3 font-medium">Provenance</th>
                  <th className="px-4 py-3 font-medium">Citations</th>
                  <th className="px-4 py-3 font-medium">Brand / Competitor Overlap</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {overview.domains.map((dom) => (
                  <tr key={dom.domain} className="hover:bg-[var(--glass-hover)] transition-colors">
                    <td className="px-4 py-3">
                      <p className="font-mono text-[13px] font-semibold text-[var(--text)]">{dom.domain}</p>
                      {dom.sampleUrls.slice(0, 2).map((u) => (
                        <a
                          key={u.url}
                          href={u.url}
                          target="_blank"
                          rel="noreferrer"
                          className="block text-[11px] font-mono text-[#8da6ff] hover:underline truncate max-w-[380px]"
                        >
                          {u.title || u.url}
                        </a>
                      ))}
                    </td>
                    <td className="px-4 py-3 text-[12px] text-[var(--muted)] capitalize">
                      {dom.sourceType.replace('_', ' ')}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {dom.provenanceTypes.map((pt) => (
                          <span
                            key={pt}
                            className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium ${
                              pt === 'grounded_provider_source'
                                ? 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]'
                                : pt === 'ai_inferred_suggestion'
                                ? 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]'
                                : 'bg-[rgba(82,120,255,0.14)] text-[#8da6ff]'
                            }`}
                          >
                            {PROVENANCE_LABEL[pt] || pt}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[12.5px] text-[var(--text)] tabular-nums">
                      {dom.totalCitations}
                    </td>
                    <td className="px-4 py-3 text-[12px]">
                      {dom.citedForBrandCount > 0 && (
                        <span className="inline-block mr-1.5 px-2 py-0.5 rounded bg-[rgba(34,197,94,0.14)] text-[#4ade80] text-[10.5px]">
                          Brand Cited ({dom.citedForBrandCount})
                        </span>
                      )}
                      {dom.citedCompetitors.length > 0 ? (
                        <span className="font-mono text-[11px] text-[#fbbf24]">
                          Competitors: {dom.citedCompetitors.join(', ')}
                        </span>
                      ) : dom.citedForBrandCount === 0 ? (
                        <span className="text-[var(--muted-2)]">Third-party reference</span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {overview.topCitedPages && overview.topCitedPages.length > 0 && (
            <section className="glass-card overflow-x-auto">
              <div className="px-4 py-3 border-b border-[var(--line)]">
                <h3 className="text-[13.5px] font-semibold text-[var(--text)]">
                  Top Cited Pages ({overview.topCitedPages.length})
                </h3>
              </div>
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                    <th className="px-4 py-2.5 font-medium">Cited URL</th>
                    <th className="px-4 py-2.5 font-medium">Ownership</th>
                    <th className="px-4 py-2.5 font-medium">Providers</th>
                    <th className="px-4 py-2.5 font-medium">Citations</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {overview.topCitedPages.slice(0, 15).map((pg) => (
                    <tr key={pg.url} className="hover:bg-[var(--glass-hover)]">
                      <td className="px-4 py-2.5 max-w-[440px]">
                        <a
                          href={pg.url}
                          target="_blank"
                          rel="noreferrer"
                          className="block font-mono text-[12px] text-[#8da6ff] hover:underline truncate"
                        >
                          {pg.url}
                        </a>
                      </td>
                      <td className="px-4 py-2.5 text-[12px]">
                        {pg.isUserSite ? (
                          <span className="text-[#4ade80] font-medium">Your Website</span>
                        ) : (
                          <span className="text-[var(--muted)]">External</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11.5px] text-[var(--muted)] capitalize">
                        {pg.providers.join(', ')}
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-[12.5px] text-[var(--text)]">
                        {pg.citationCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {overview.competitorOnlyGapDomains.length > 0 && (
            <section className="glass-card p-5 flex flex-col gap-2">
              <h3 className="text-[14px] font-semibold text-[var(--text)]">
                Competitor Citation Gaps ({overview.competitorOnlyGapDomains.length})
              </h3>
              <p className="text-[12px] text-[var(--muted)]">
                Domains appearing in sampled AI responses where tracked competitors were mentioned and your brand was absent.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {overview.competitorOnlyGapDomains.map((g) => (
                  <span
                    key={g.domain}
                    className="px-3 py-1 rounded-lg border border-[rgba(245,158,11,0.28)] bg-[rgba(245,158,11,0.08)] font-mono text-[11.5px] text-[#fbbf24]"
                  >
                    {g.domain} ({g.citedCompetitors.join(', ')})
                  </span>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
