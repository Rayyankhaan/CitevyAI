'use client';

import React, { useState } from 'react';
import { EmptyStateCard, ErrorBanner, LoadingCard } from '../../ui/AsyncStates';
import { FigmaIcon } from '../../ui/FigmaPrimitives';
import type {
  CitationOpportunityRecord,
  CompetitorVisibilityPayload,
  LiveMentionRecord,
  LiveVisibilityResponse,
  LiveVisibilityRun,
  ProviderStatusItem,
} from './types';

function formatShortDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return d.toISOString().slice(0, 16).replace('T', ' ');
}

export const MentionsSubPanel: React.FC<{
  mentions: LiveMentionRecord[];
  loading: boolean;
  onInspectObservation: (observationId: string) => void;
}> = ({ mentions, loading, onInspectObservation }) => {
  const [entityFilter, setEntityFilter] = useState<'all' | 'brand' | 'competitor'>('all');
  const [providerFilter, setProviderFilter] = useState<string>('all');
  const [sentimentFilter, setSentimentFilter] = useState<string>('all');

  const filtered = mentions.filter((m) => {
    if (entityFilter !== 'all' && m.entity_type !== entityFilter) return false;
    if (providerFilter !== 'all' && (m.adapter_provider || m.provider) !== providerFilter) return false;
    if (sentimentFilter !== 'all' && m.sentiment !== sentimentFilter) return false;
    return true;
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'brand', 'competitor'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setEntityFilter(t)}
              className={`px-3 py-1.5 rounded-lg text-[12px] font-medium border whitespace-nowrap shrink-0 transition-colors ${
                entityFilter === t
                  ? 'bg-[rgba(82,120,255,0.16)] border-[#5278ff] text-[var(--text)]'
                  : 'bg-[var(--glass)] border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {t === 'all' ? 'All Entities' : t === 'brand' ? 'Your Brand' : 'Competitors'}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Filter mentions by provider"
            value={providerFilter}
            onChange={(e) => setProviderFilter(e.target.value)}
            className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
          >
            <option value="all">All Providers</option>
            <option value="gemini">Google Gemini</option>
            <option value="openai">OpenAI (ChatGPT)</option>
            <option value="anthropic">Anthropic (Claude)</option>
            <option value="perplexity">Perplexity (Sonar)</option>
          </select>

          <select
            aria-label="Filter mentions by sentiment"
            value={sentimentFilter}
            onChange={(e) => setSentimentFilter(e.target.value)}
            className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
          >
            <option value="all">All Sentiment</option>
            <option value="Positive">Positive</option>
            <option value="Neutral">Neutral</option>
            <option value="Negative">Negative</option>
          </select>
        </div>
      </div>

      {loading ? (
        <LoadingCard title="Loading recorded entity mentions..." />
      ) : filtered.length === 0 ? (
        <EmptyStateCard
          icon="spark"
          title="No recorded entity mentions match these filters"
          description="Execute at least one AI Visibility check on a configured provider to capture direct brand and competitor mentions."
        />
      ) : (
        <div className="glass-card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                <th className="px-4 py-3 font-medium">Entity &amp; Type</th>
                <th className="px-4 py-3 font-medium">Context Snippet</th>
                <th className="px-4 py-3 font-medium">Sentiment</th>
                <th className="px-4 py-3 font-medium">Position</th>
                <th className="px-4 py-3 font-medium">Provenance</th>
                <th className="px-4 py-3 font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {filtered.map((m) => (
                <tr key={m.id} className="hover:bg-[var(--glass-hover)] transition-colors">
                  <td className="px-4 py-3 align-top">
                    <div className="text-[13px] font-semibold text-[var(--text)]">{m.entity_name}</div>
                    <div className="mt-0.5 text-[11px] font-mono text-[var(--muted-2)]">
                      {m.entity_type === 'brand' ? 'Brand' : 'Competitor'} · {m.mention_type || 'direct'} · ×{m.mention_count}
                    </div>
                  </td>
                  <td className="px-4 py-3 align-top max-w-[420px]">
                    <p className="text-[12px] text-[var(--text)] leading-relaxed">{m.evidence_snippet}</p>
                    {m.prompt_text && (
                      <p className="mt-1 text-[11px] text-[var(--muted-2)] truncate">
                        Prompt: {m.prompt_text}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3 align-top text-[12px] whitespace-nowrap">
                    <span
                      className={
                        m.sentiment === 'Positive'
                          ? 'text-[#4ade80] font-medium'
                          : m.sentiment === 'Negative'
                          ? 'text-[#fca5a5] font-medium'
                          : 'text-[var(--muted)]'
                      }
                    >
                      {m.sentiment}
                    </span>
                    <span className="block text-[10.5px] text-[var(--muted-2)]">
                      {m.sentiment_confidence === 'reliable' ? 'Reliable cue' : 'Low-confidence cue'}
                    </span>
                  </td>
                  <td className="px-4 py-3 align-top font-mono text-[12px] tabular-nums text-[var(--text)]">
                    {m.answer_position ? `#${m.answer_position}` : '—'}
                  </td>
                  <td className="px-4 py-3 align-top font-mono text-[11px] text-[var(--muted)] whitespace-nowrap">
                    <div>{m.adapter_provider || m.provider || 'gemini'}</div>
                    <div className="text-[var(--muted-2)] tabular-nums">{formatShortDate(m.sampled_at || m.created_at)}</div>
                  </td>
                  <td className="px-4 py-3 align-top whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onInspectObservation(m.response_id)}
                      className="text-[12px] font-medium text-[#8da6ff] hover:underline"
                    >
                      View Observation
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export interface CitationsIntelligencePayload {
  totalCitations: number;
  uniqueDomainsCount: number;
  uniquePagesCount: number;
  provenanceCounts: {
    grounded_provider_source: number;
    model_response_url: number;
    crawler_discovered_domain: number;
    ai_inferred_suggestion: number;
  };
  domains: Array<{
    domain: string;
    sourceType: string;
    totalCitations: number;
    uniquePagesCount: number;
    citedForBrandCount: number;
    citedCompetitors: string[];
  }>;
  topCitedPages: Array<{
    url: string;
    domain: string;
    pagePath: string;
    title: string | null;
    isUserSite: boolean;
    citationCount: number;
    providers: string[];
    promptLinks: Array<{ promptId: string | null; promptText: string; observationId: string | null }>;
  }>;
  sharedCompetitorDomains: Array<{
    domain: string;
    totalCitations: number;
    citedCompetitors: string[];
    citedForBrandCount: number;
  }>;
  promptsWhereCompetitorsCitedUserOmitted: Array<{
    promptId: string | null;
    promptText: string;
    topic: string;
    observationId: string;
    provider: string;
    competitorsMentioned: string[];
    citedUrls: string[];
    sampledAt: string;
  }>;
  providerBreakdown: Array<{
    provider: string;
    citations: number;
    uniquePages: number;
    userSiteCitations: number;
  }>;
  trackedCompetitors: string[];
  availableTopics: string[];
}

export const CitationsSubPanel: React.FC<{
  citationData: CitationsIntelligencePayload | null;
  loading: boolean;
  filters: {
    provider: string;
    competitor: string;
    topic: string;
    dateFrom: string;
    dateTo: string;
  };
  onFilterChange: (next: {
    provider: string;
    competitor: string;
    topic: string;
    dateFrom: string;
    dateTo: string;
  }) => void;
  onInspectObservation: (observationId: string) => void;
}> = ({ citationData, loading, filters, onFilterChange, onInspectObservation }) => {
  return (
    <div className="flex flex-col gap-4">
      <div className="glass-card p-4 flex flex-wrap items-center gap-2.5">
        <select
          aria-label="Citation provider filter"
          value={filters.provider}
          onChange={(e) => onFilterChange({ ...filters, provider: e.target.value })}
          className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
        >
          <option value="all">All Providers</option>
          <option value="gemini">Google Gemini</option>
          <option value="openai">OpenAI (ChatGPT)</option>
          <option value="anthropic">Anthropic (Claude)</option>
          <option value="perplexity">Perplexity (Sonar)</option>
        </select>

        <select
          aria-label="Citation competitor filter"
          value={filters.competitor}
          onChange={(e) => onFilterChange({ ...filters, competitor: e.target.value })}
          className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
        >
          <option value="all">All Competitors</option>
          {(citationData?.trackedCompetitors ?? []).map((dom) => (
            <option key={dom} value={dom}>
              {dom}
            </option>
          ))}
        </select>

        <select
          aria-label="Citation topic filter"
          value={filters.topic}
          onChange={(e) => onFilterChange({ ...filters, topic: e.target.value })}
          className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
        >
          <option value="all">All Topics</option>
          {(citationData?.availableTopics ?? []).map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>

        <input
          type="date"
          aria-label="Citations from date"
          value={filters.dateFrom}
          onChange={(e) => onFilterChange({ ...filters, dateFrom: e.target.value })}
          className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[11.5px] text-[var(--text)]"
        />
        <input
          type="date"
          aria-label="Citations to date"
          value={filters.dateTo}
          onChange={(e) => onFilterChange({ ...filters, dateTo: e.target.value })}
          className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[11.5px] text-[var(--text)]"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        {[
          { label: 'Total Citations', val: citationData?.totalCitations ?? 0 },
          { label: 'Unique Cited Domains', val: citationData?.uniqueDomainsCount ?? 0 },
          { label: 'Unique Cited Pages', val: citationData?.uniquePagesCount ?? 0 },
          {
            label: 'Competitor-Only Gaps',
            val: citationData?.promptsWhereCompetitorsCitedUserOmitted.length ?? 0,
          },
        ].map((kpi) => (
          <div key={kpi.label} className="glass-card p-4">
            <span className="text-[11.5px] text-[var(--muted)]">{kpi.label}</span>
            <div className="mt-1.5 text-[24px] font-semibold font-mono tabular-nums text-[var(--text)]">
              {kpi.val}
            </div>
          </div>
        ))}
      </div>

      {loading ? (
        <LoadingCard title="Aggregating citation intelligence..." />
      ) : !citationData || (citationData.topCitedPages.length === 0 && citationData.domains.length === 0) ? (
        <EmptyStateCard
          icon="link"
          title="No citations observed under these filters"
          description="Run visibility checks with grounded search enabled (Google Gemini or Perplexity) to inspect real cited URLs and page frequency."
        />
      ) : (
        <div className="flex flex-col gap-4">
          {citationData.providerBreakdown.length > 0 && (
            <section className="glass-card p-4">
              <h3 className="text-[13px] font-semibold text-[var(--text)] mb-3">
                Citation Counts by Provider (Separated by Source)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {citationData.providerBreakdown.map((p) => (
                  <div key={p.provider} className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3">
                    <div className="text-[12px] font-semibold text-[var(--text)] capitalize">{p.provider}</div>
                    <div className="mt-1 text-[11.5px] font-mono tabular-nums text-[var(--muted)]">
                      {p.citations} citations · {p.uniquePages} pages · {p.userSiteCitations} own site
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="glass-card overflow-x-auto">
            <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between">
              <h3 className="text-[13.5px] font-semibold text-[var(--text)]">Top Cited Pages</h3>
              <span className="text-[11px] font-mono text-[var(--muted-2)]">
                Sorted by observed frequency
              </span>
            </div>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                  <th className="px-4 py-2.5 font-medium">Cited URL &amp; Domain</th>
                  <th className="px-4 py-2.5 font-medium">Ownership</th>
                  <th className="px-4 py-2.5 font-medium">Providers</th>
                  <th className="px-4 py-2.5 font-medium">Frequency</th>
                  <th className="px-4 py-2.5 font-medium">Linked Observation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {citationData.topCitedPages.map((pg) => (
                  <tr key={pg.url} className="hover:bg-[var(--glass-hover)]">
                    <td className="px-4 py-3 max-w-[420px]">
                      <a
                        href={pg.url}
                        target="_blank"
                        rel="noreferrer"
                        className="block font-mono text-[12px] text-[#8da6ff] hover:underline truncate"
                      >
                        {pg.url}
                      </a>
                      <span className="text-[11px] text-[var(--muted-2)] font-mono">
                        {pg.domain} · {pg.pagePath}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[12px]">
                      {pg.isUserSite ? (
                        <span className="text-[#4ade80] font-medium">Your Website</span>
                      ) : (
                        <span className="text-[var(--muted)]">External Source</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11.5px] text-[var(--muted)] capitalize">
                      {pg.providers.join(', ')}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-[12.5px] text-[var(--text)]">
                      {pg.citationCount}
                    </td>
                    <td className="px-4 py-3 text-[11.5px]">
                      {pg.promptLinks[0]?.observationId ? (
                        <button
                          type="button"
                          onClick={() => onInspectObservation(pg.promptLinks[0].observationId as string)}
                          className="text-[#8da6ff] hover:underline truncate max-w-[220px] block text-left"
                        >
                          {pg.promptLinks[0].promptText}
                        </button>
                      ) : (
                        <span className="text-[var(--muted-2)]">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {citationData.promptsWhereCompetitorsCitedUserOmitted.length > 0 && (
            <section className="glass-card p-4 flex flex-col gap-3">
              <h3 className="text-[13.5px] font-semibold text-[var(--text)]">
                Prompts Where Competitors Were Cited and Your Site Was Omitted
              </h3>
              <div className="divide-y divide-[var(--line)]">
                {citationData.promptsWhereCompetitorsCitedUserOmitted.map((gap) => (
                  <div key={gap.observationId} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-medium text-[var(--text)]">{gap.promptText}</div>
                      <div className="mt-0.5 text-[11px] font-mono text-[var(--muted-2)]">
                        {gap.provider} · {gap.topic} · Competitors: {gap.competitorsMentioned.join(', ')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onInspectObservation(gap.observationId)}
                      className="text-[12px] font-medium text-[#8da6ff] hover:underline shrink-0"
                    >
                      Inspect Observation
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};

export const CompetitorsSubPanel: React.FC<{
  data: CompetitorVisibilityPayload | null;
  loading: boolean;
  onInspectObservation: (observationId: string) => void;
}> = ({ data, loading, onInspectObservation }) => {
  if (loading) {
    return <LoadingCard title="Loading competitor AI visibility comparison..." />;
  }

  if (!data || data.validObservationsCount === 0) {
    return (
      <EmptyStateCard
        icon="users"
        title="No competitor AI observations yet"
        description="Add competitors in Competitor Intelligence and run AI Visibility sampling to measure mention frequency across shared prompts."
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {data.sampleSizeStatus === 'insufficient_data' && (
        <div className="rounded-xl border border-[rgba(245,158,11,0.3)] bg-[rgba(245,158,11,0.08)] px-4 py-3 text-[12px] text-[#fbbf24]">
          Insufficient sample size ({data.validObservationsCount}/{data.minSampleThreshold} observations). Comparison figures below reflect early samples and should not be treated as benchmark share.
        </div>
      )}

      <div className="glass-card overflow-x-auto">
        <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between">
          <h3 className="text-[13.5px] font-semibold text-[var(--text)]">
            Brand vs. Tracked Competitors (Measured Observations: {data.validObservationsCount})
          </h3>
        </div>
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
              <th className="px-4 py-2.5 font-medium">Entity / Domain</th>
              <th className="px-4 py-2.5 font-medium">Mentions</th>
              <th className="px-4 py-2.5 font-medium">Mention Rate</th>
              <th className="px-4 py-2.5 font-medium">Citations</th>
              <th className="px-4 py-2.5 font-medium">Shared Prompts</th>
              <th className="px-4 py-2.5 font-medium">Competitor-Only Prompts</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--line)]">
            <tr className="bg-[rgba(82,120,255,0.06)]">
              <td className="px-4 py-3 text-[13px] font-semibold text-[var(--text)]">
                {data.brandSummary.businessName}{' '}
                <span className="font-mono text-[11px] text-[#8da6ff]">({data.brandSummary.domain})</span>
              </td>
              <td className="px-4 py-3 font-mono tabular-nums text-[12.5px] text-[var(--text)]">
                {data.brandSummary.mentionsCount}
              </td>
              <td className="px-4 py-3 font-mono tabular-nums text-[12.5px] text-[#4ade80]">
                {data.brandSummary.mentionRate !== null ? `${data.brandSummary.mentionRate}%` : 'Insufficient data'}
              </td>
              <td className="px-4 py-3 font-mono text-[12px] text-[var(--muted)]">—</td>
              <td className="px-4 py-3 font-mono text-[12px] text-[var(--muted)]">—</td>
              <td className="px-4 py-3 font-mono text-[12px] text-[var(--muted)]">—</td>
            </tr>
            {data.competitorLeaderboard.map((c) => (
              <tr key={c.domain} className="hover:bg-[var(--glass-hover)]">
                <td className="px-4 py-3 font-mono text-[12.5px] text-[var(--text)]">{c.domain}</td>
                <td className="px-4 py-3 font-mono tabular-nums text-[12.5px] text-[var(--text)]">
                  {c.mentionsCount}
                </td>
                <td className="px-4 py-3 font-mono tabular-nums text-[12.5px] text-[#8da6ff]">
                  {c.mentionRate}%
                </td>
                <td className="px-4 py-3 font-mono tabular-nums text-[12.5px] text-[var(--text)]">
                  {c.citationsCount}
                </td>
                <td className="px-4 py-3 font-mono tabular-nums text-[12.5px] text-[var(--muted)]">
                  {c.sharedPromptsCount}
                </td>
                <td className="px-4 py-3 font-mono tabular-nums text-[12.5px] text-[#fbbf24]">
                  {c.competitorOnlyPromptsCount}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {data.promptComparisons.length > 0 && (
        <div className="glass-card overflow-x-auto">
          <div className="px-4 py-3 border-b border-[var(--line)]">
            <h3 className="text-[13.5px] font-semibold text-[var(--text)]">Prompt-by-Prompt Matrix</h3>
          </div>
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                <th className="px-4 py-2.5 font-medium">Prompt</th>
                <th className="px-4 py-2.5 font-medium">Provider</th>
                <th className="px-4 py-2.5 font-medium">Your Brand</th>
                <th className="px-4 py-2.5 font-medium">Competitors Surfaced</th>
                <th className="px-4 py-2.5 font-medium">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {data.promptComparisons.slice(0, 25).map((row) => (
                <tr key={row.observationId} className="hover:bg-[var(--glass-hover)]">
                  <td className="px-4 py-2.5 text-[12.5px] text-[var(--text)]">{row.promptText}</td>
                  <td className="px-4 py-2.5 font-mono text-[11.5px] text-[var(--muted)] capitalize">
                    {row.provider}
                  </td>
                  <td className="px-4 py-2.5 text-[12px]">
                    {row.brandMentioned ? (
                      <span className="text-[#4ade80] font-medium">Mentioned</span>
                    ) : (
                      <span className="text-[var(--muted-2)]">Absent</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[11.5px] text-[#fbbf24]">
                    {row.competitorsMentioned.length > 0 ? row.competitorsMentioned.join(', ') : 'None'}
                  </td>
                  <td className="px-4 py-2.5 text-[12px]">
                    <button
                      type="button"
                      onClick={() => onInspectObservation(row.observationId)}
                      className="text-[#8da6ff] hover:underline"
                    >
                      View
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export const OpportunitiesSubPanel: React.FC<{
  opportunities: CitationOpportunityRecord[];
  generating: boolean;
  sendingId: string | null;
  onGenerate: () => void;
  onUpdateStatus: (opportunityId: string, status: CitationOpportunityRecord['status']) => void;
  onSendToStudio: (opportunity: CitationOpportunityRecord) => void;
  onOpenDraft: (draftId: string, topic: string) => void;
}> = ({
  opportunities,
  generating,
  sendingId,
  onGenerate,
  onUpdateStatus,
  onSendToStudio,
  onOpenDraft,
}) => {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-[14px] font-semibold text-[var(--text)]">
            Evidence-Backed Citation &amp; Visibility Opportunities ({opportunities.length})
          </h3>
          <p className="text-[12px] text-[var(--muted)]">
            Generated strictly from stored prompt observations, competitor citations, and crawled website pages. Sends create editable drafts in Content Studio without auto-publishing.
          </p>
        </div>
        <button
          type="button"
          disabled={generating}
          onClick={onGenerate}
          className="h-9 px-4 rounded-[9px] rp-btn-primary text-[12px] font-semibold whitespace-nowrap disabled:opacity-50"
        >
          {generating ? 'Detecting Opportunities...' : 'Detect Citation Opportunities'}
        </button>
      </div>

      {opportunities.length === 0 ? (
        <EmptyStateCard
          icon="target"
          title="No citation opportunities generated yet"
          description="Run at least one AI Visibility check, then click Detect Citation Opportunities to turn missing mentions and competitor gaps into Content Studio briefs."
          actionLabel="Detect Citation Opportunities"
          onAction={onGenerate}
        />
      ) : (
        <div className="flex flex-col gap-3">
          {opportunities.map((opp) => (
            <article key={opp.id} className="glass-card p-4 flex flex-col gap-3">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[var(--muted-2)]">
                    <span
                      className={
                        opp.priority === 'Critical' || opp.priority === 'High'
                          ? 'text-[#fbbf24] font-semibold'
                          : 'text-[#8da6ff]'
                      }
                    >
                      {opp.priority} Priority
                    </span>
                    <span>·</span>
                    <span>Confidence: {opp.confidence_level}</span>
                    <span>·</span>
                    <span>{opp.opportunity_type.replace(/_/g, ' ')}</span>
                    <span>·</span>
                    <span className="text-[var(--text)]">Target: {opp.target_url}</span>
                  </div>
                  <h4 className="mt-1 text-[14px] font-semibold text-[var(--text)]">{opp.title}</h4>
                  <p className="mt-1 text-[12.5px] text-[var(--muted)] leading-relaxed">
                    {opp.description}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {opp.linked_draft_id ? (
                    <button
                      type="button"
                      onClick={() => onOpenDraft(opp.linked_draft_id as string, opp.title)}
                      className="h-8 px-3 rounded-lg rp-btn-secondary text-[12px] font-semibold whitespace-nowrap"
                    >
                      Open Studio Draft →
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={sendingId === opp.id}
                      onClick={() => onSendToStudio(opp)}
                      className="h-8 px-3 rounded-lg rp-btn-primary text-[12px] font-semibold whitespace-nowrap disabled:opacity-50"
                    >
                      {sendingId === opp.id ? 'Creating Draft...' : 'Send to Content Studio'}
                    </button>
                  )}

                  {opp.status !== 'dismissed' && (
                    <button
                      type="button"
                      onClick={() => onUpdateStatus(opp.id, 'dismissed')}
                      className="h-8 px-2.5 rounded-lg border border-[var(--line)] text-[11.5px] text-[var(--muted)] hover:text-[var(--text)]"
                    >
                      Dismiss
                    </button>
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3 text-[12px] text-[var(--muted)]">
                <strong className="text-[var(--text)] font-medium">Suggested action: </strong>
                {opp.suggested_improvement}
              </div>

              {opp.related_prompts_json.length > 0 && (
                <div className="text-[11.5px] font-mono text-[var(--muted-2)]">
                  Evidence prompts ({opp.supporting_observation_ids.length} observation(s)):{' '}
                  {opp.related_prompts_json.map((p) => p.promptText).filter(Boolean).join(' · ')}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
};

export const RunsSubPanel: React.FC<{
  runs: LiveVisibilityRun[];
  responses: LiveVisibilityResponse[];
  onInspectRunResponse: (observationId: string) => void;
}> = ({ runs, responses, onInspectRunResponse }) => {
  if (runs.length === 0) {
    return (
      <EmptyStateCard
        icon="bolt"
        title="No visibility runs recorded yet"
        description="Start a single-prompt check or batch run from the Prompt Explorer to inspect run history, error logs, and response provenance."
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="glass-card overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
              <th className="px-4 py-3 font-medium">Run Timestamp</th>
              <th className="px-4 py-3 font-medium">Providers &amp; Model</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">Progress</th>
              <th className="px-4 py-3 font-medium">Mention Rate</th>
              <th className="px-4 py-3 font-medium">Notes / Errors</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--line)]">
            {runs.map((r) => {
              const firstResp = responses.find((resp) => resp.run_id === r.id);
              return (
                <tr key={r.id} className="hover:bg-[var(--glass-hover)]">
                  <td className="px-4 py-3 font-mono tabular-nums text-[12px] text-[var(--text)] whitespace-nowrap">
                    {formatShortDate(r.run_at)}
                  </td>
                  <td className="px-4 py-3 font-mono text-[11.5px] text-[var(--muted)]">
                    <div className="text-[var(--text)]">
                      {Array.isArray(r.providers_json) && r.providers_json.length > 0
                        ? r.providers_json.join(', ')
                        : r.provider}
                    </div>
                    <div className="text-[var(--muted-2)]">{r.model_id} · {r.country}/{r.language}</div>
                  </td>
                  <td className="px-4 py-3 text-[12px]">
                    <span
                      className={
                        r.status === 'completed'
                          ? 'text-[#4ade80] font-medium'
                          : r.status === 'failed'
                          ? 'text-[#fca5a5] font-medium'
                          : 'text-[#8da6ff] font-medium'
                      }
                    >
                      {r.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums text-[12px] text-[var(--text)]">
                    {r.completed_prompts}/{r.total_prompts}
                    {r.failed_prompts > 0 && (
                      <span className="ml-1.5 text-[#fca5a5]">({r.failed_prompts} failed)</span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums text-[12.5px] text-[var(--text)]">
                    {r.brand_mention_rate !== null ? `${r.brand_mention_rate}%` : 'Insufficient data'}
                  </td>
                  <td className="px-4 py-3 text-[12px] max-w-[340px]">
                    {r.error_message ? (
                      <span className="text-[#fca5a5]">{r.error_message}</span>
                    ) : (
                      <span className="text-[var(--muted)]">{r.response_excerpt || r.methodology_version}</span>
                    )}
                    {firstResp && (
                      <button
                        type="button"
                        onClick={() => onInspectRunResponse(firstResp.id)}
                        className="block mt-1 text-[11.5px] font-medium text-[#8da6ff] hover:underline"
                      >
                        Inspect Response
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const ProvidersSubPanel: React.FC<{
  providers: ProviderStatusItem[];
}> = ({ providers }) => {
  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-xl border border-[rgba(82,120,255,0.28)] bg-[rgba(82,120,255,0.06)] px-4 py-3 text-[12px] text-[var(--muted)]">
        <strong className="text-[var(--text)]">Server-Only Credential Architecture:</strong> All AI provider API keys are configured exclusively in server environment variables (e.g. Vercel Project Settings). API keys are never entered in the browser or transmitted to client bundles.
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {providers.map((p) => (
          <article key={p.id} className="glass-card p-5 flex flex-col gap-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-[15px] font-semibold text-[var(--text)]">{p.displayName}</h3>
                <p className="text-[11.5px] font-mono text-[var(--muted-2)] mt-0.5">
                  Model: {p.defaultModel}
                </p>
              </div>
              <span
                className={`text-[12px] font-semibold whitespace-nowrap ${
                  p.configured ? 'text-[#4ade80]' : 'text-[#fbbf24]'
                }`}
              >
                {p.configured ? 'Connected' : 'Not connected'}
              </span>
            </div>

            <p className="text-[12.5px] text-[var(--muted)] leading-relaxed">{p.note}</p>

            <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3 text-[11.5px] font-mono flex flex-col gap-1.5">
              <div>
                <span className="text-[var(--muted-2)]">Required Env Var: </span>
                <span className="text-[var(--text)]">{p.requiredEnvVars.join(', ')}</span>
              </div>
              <div>
                <span className="text-[var(--muted-2)]">Capabilities: </span>
                <span className="text-[var(--text)]">
                  Text · Structured JSON
                  {p.capabilities.groundedCitations ? ' · Native Web Citations' : ' · Response URL Parsing'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[var(--muted-2)] tabular-nums">
                <span>Last success: {formatShortDate(p.lastSuccessAt)}</span>
                {p.lastErrorCode && (
                  <span className="text-[#fca5a5]">
                    Last error: {p.lastErrorCode} ({formatShortDate(p.lastErrorAt)})
                  </span>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>

      {providers.every((p) => !p.configured) && (
        <ErrorBanner message="No AI providers are connected yet. Prompt management, prompt suggestions from crawled pages/keywords, and historical reporting remain fully operational without API keys." />
      )}
    </div>
  );
};

export { FigmaIcon };
