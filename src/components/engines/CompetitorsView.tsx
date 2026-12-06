'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CompetitorRow, WebsiteProfile } from '../../types/rankpilot';
import { EmptyStateCard, ErrorBanner, LoadingCard } from '../ui/AsyncStates';
import { EngineHeaderBanner, FigmaIcon } from '../ui/FigmaPrimitives';

interface CompetitorsViewProps {
  site: WebsiteProfile;
  isReadOnlySample?: boolean;
  onAddCompetitor?: (domain: string) => void;
  onCompetitorsUpdated?: (competitors: CompetitorRow[]) => void;
  onOpenContentStudio: (topic: string) => void;
  onNotify?: (msg: string) => void;
}

const SAMPLE_GAPS = [
  {
    id: 'sample-gap-1',
    severity: 'High' as const,
    competitorDomain: 'clovedental.in',
    title: 'Sample Preview: FAQPage JSON-LD comparison',
    evidence: 'Sample comparison preview illustrating structured FAQ coverage vs competitor pages.',
    recommendedAction: 'Sign in to crawl real competitor pages and compare live schema coverage.',
    suggestedTopic: 'Clear aligners pricing and recovery FAQ',
    competitorUrls: [],
  },
  {
    id: 'sample-gap-2',
    severity: 'Medium' as const,
    competitorDomain: 'sabkadentist.in',
    title: 'Sample Preview: Treatment timeline depth',
    evidence: 'Sample comparison preview showing word count and H1 structure differences.',
    recommendedAction: 'Sign in to inspect crawled competitor URLs and topics.',
    suggestedTopic: 'Dental implant recovery timeline guide',
    competitorUrls: [],
  },
];

export const CompetitorsView: React.FC<CompetitorsViewProps> = ({
  site,
  isReadOnlySample = false,
  onAddCompetitor,
  onCompetitorsUpdated,
  onOpenContentStudio,
  onNotify,
}) => {
  const [domainInput, setDomainInput] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [crawlingCompId, setCrawlingCompId] = useState<string | null>(null);
  const [competitors, setCompetitors] = useState<CompetitorRow[]>(
    isReadOnlySample ? site.competitors : site.competitors.filter((c) => !c.isSelf)
  );
  const [ownPagesCount, setOwnPagesCount] = useState<number>(site.latestCrawlJob?.pages_crawled ?? 0);
  const [selectedDomain, setSelectedDomain] = useState<string | null>(null);
  const onCompetitorsUpdatedRef = useRef(onCompetitorsUpdated);
  useEffect(() => {
    onCompetitorsUpdatedRef.current = onCompetitorsUpdated;
  }, [onCompetitorsUpdated]);

  const loadCompetitors = useCallback(async () => {
    if (isReadOnlySample || !site.id) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/competitors?websiteId=${encodeURIComponent(site.id)}`);
      const data = (await res.json()) as {
        competitors?: CompetitorRow[];
        ownPagesCount?: number;
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(data.error ?? 'Failed loading competitor intelligence.');
      } else {
        const list = data.competitors ?? [];
        setCompetitors(list);
        setOwnPagesCount(data.ownPagesCount ?? 0);
        if (list.length > 0) {
          setSelectedDomain((prev) => prev || list[0].domain);
        }
        onCompetitorsUpdatedRef.current?.(list);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error loading competitors.');
    } finally {
      setLoading(false);
    }
  }, [isReadOnlySample, site.id]);

  useEffect(() => {
    if (isReadOnlySample) {
      setCompetitors(site.competitors);
    }
  }, [isReadOnlySample, site.competitors]);

  useEffect(() => {
    if (!isReadOnlySample) {
      setSelectedDomain(null);
      loadCompetitors();
    }
  }, [isReadOnlySample, site.id, loadCompetitors]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = domainInput
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '');
    if (!cleaned || !cleaned.includes('.')) {
      setErrorMsg('Enter a valid competitor domain (e.g. stripe.com)');
      return;
    }
    setErrorMsg('');

    if (isReadOnlySample) {
      onAddCompetitor?.(cleaned);
      setDomainInput('');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/competitors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: site.id,
          domain: cleaned,
          runCrawlNow: true,
          maxPages: 8,
        }),
      });
      const data = (await res.json()) as {
        competitors?: CompetitorRow[];
        ownPagesCount?: number;
        crawlResultSummary?: { ok: boolean; error?: string; lastError?: string | null };
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(data.error ?? 'Failed adding and crawling competitor domain.');
        return;
      }
      const list = data.competitors ?? [];
      setCompetitors(list);
      setOwnPagesCount(data.ownPagesCount ?? ownPagesCount);
      setSelectedDomain(cleaned);
      setDomainInput('');
      onCompetitorsUpdated?.(list);

      if (data.crawlResultSummary && !data.crawlResultSummary.ok) {
        onNotify?.(`Added ${cleaned}, but crawl reported: ${data.crawlResultSummary.error}`);
      } else if (data.crawlResultSummary?.lastError) {
        onNotify?.(`Added ${cleaned}: ${data.crawlResultSummary.lastError}`);
      } else {
        onNotify?.(`Crawled & compared ${cleaned} against ${site.domain}.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed adding competitor.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecrawl = async (comp: CompetitorRow) => {
    if (isReadOnlySample || !comp.id) return;
    setCrawlingCompId(comp.id);
    setErrorMsg('');
    try {
      const res = await fetch('/api/competitors', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: site.id,
          competitorId: comp.id,
          maxPages: 8,
        }),
      });
      const data = (await res.json()) as {
        competitors?: CompetitorRow[];
        ownPagesCount?: number;
        error?: string;
      };
      if (data.competitors) {
        setCompetitors(data.competitors);
        setSelectedDomain(comp.domain);
        onCompetitorsUpdated?.(data.competitors);
      }
      if (!res.ok) {
        setErrorMsg(data.error ?? `Crawl failed for ${comp.domain}.`);
      } else {
        onNotify?.(`Re-crawled & compared ${comp.domain}.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Competitor crawl error.');
    } finally {
      setCrawlingCompId(null);
    }
  };

  const handleDelete = async (comp: CompetitorRow) => {
    if (isReadOnlySample || !comp.id) return;
    setErrorMsg('');
    const res = await fetch(
      `/api/competitors?websiteId=${encodeURIComponent(site.id)}&competitorId=${encodeURIComponent(comp.id)}`,
      { method: 'DELETE' }
    );
    const data = (await res.json()) as { competitors?: CompetitorRow[]; error?: string };
    if (!res.ok) {
      setErrorMsg(data.error ?? 'Could not remove competitor (Owner/Admin permission required).');
      return;
    }
    const list = data.competitors ?? [];
    setCompetitors(list);
    if (selectedDomain === comp.domain) {
      setSelectedDomain(list[0]?.domain ?? null);
    }
    onCompetitorsUpdated?.(list);
    onNotify?.(`Removed ${comp.domain}.`);
  };

  const trackedRivals = competitors.filter((c) => !c.isSelf);
  const crawledRivals = trackedRivals.filter((c) => c.crawlStatus === 'completed');
  const allGaps = isReadOnlySample
    ? SAMPLE_GAPS
    : trackedRivals.flatMap((c) => c.comparison?.gaps ?? []);

  const inspectedComp =
    trackedRivals.find((c) => c.domain === selectedDomain) ?? trackedRivals[0] ?? null;

  return (
    <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
      <div>
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
          <span>Growth Engines</span>
          <FigmaIcon name="chevron" size={11} />
          <span>Competitor Intelligence</span>
        </div>
        <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
          Competitor Intelligence {isReadOnlySample ? '(Sample Data)' : ''}
        </h1>
        <p className="mt-1 text-[13px] text-[var(--muted)]">
          Crawl publicly accessible rival websites via SSRF-protected HTTP fetches and compare metadata, content depth, schema markup, and topics against{' '}
          <span className="font-mono text-[var(--text)]">{site.domain}</span>.
        </p>
      </div>

      <EngineHeaderBanner
        icon="users"
        kicker="Live Competitor Crawling & Diff"
        title={`Competitive matrix for ${site.domain}`}
        subtitle={
          isReadOnlySample
            ? `Read-Only Sample Preview · Tracking ${competitors.length} sample domains`
            : `${trackedRivals.length} tracked rival(s) · ${crawledRivals.length} crawled · ${ownPagesCount} own site page(s) indexed`
        }
        isLiveConnected={!isReadOnlySample && (ownPagesCount > 0 || crawledRivals.length > 0)}
      />

      {/* Honest Summary Cards */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <article className="glass-card p-4 sm:p-5 flex flex-col justify-between gap-2">
          <span className="text-[12px] text-[var(--muted)]">Tracked Rivals</span>
          <b className="text-[26px] font-semibold tracking-[-0.04em] text-[var(--text)] tabular-nums leading-none">
            {isReadOnlySample ? competitors.filter((c) => !c.isSelf).length : trackedRivals.length}
          </b>
          <span className="text-[11px] text-[var(--muted-2)]">
            Persisted in PostgreSQL per website
          </span>
        </article>
        <article className="glass-card p-4 sm:p-5 flex flex-col justify-between gap-2">
          <span className="text-[12px] text-[var(--muted)]">Live Crawled Benchmarks</span>
          <b className="text-[26px] font-semibold tracking-[-0.04em] text-[var(--text)] tabular-nums leading-none">
            {isReadOnlySample ? 'Sample' : crawledRivals.length}
          </b>
          <span className="text-[11px] text-[#39cb70]">
            {isReadOnlySample
              ? 'Sign in for real SSRF-hardened crawls'
              : `${ownPagesCount} own page(s) in comparison baseline`}
          </span>
        </article>
        <article className="glass-card p-4 sm:p-5 flex flex-col justify-between gap-2">
          <span className="text-[12px] text-[var(--muted)]">Evidence-Backed Gaps</span>
          <b className="text-[26px] font-semibold tracking-[-0.04em] text-[var(--text)] tabular-nums leading-none">
            {allGaps.length}
          </b>
          <span className="text-[11px] text-[var(--muted-2)]">
            Derived strictly from crawled HTML, titles, H1s &amp; JSON-LD
          </span>
        </article>
      </section>

      <form
        onSubmit={handleAdd}
        className="glass-card p-3.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
      >
        <input
          type="text"
          value={domainInput}
          onChange={(e) => setDomainInput(e.target.value)}
          placeholder="Add rival domain to crawl & compare (e.g. ahrefs.com)"
          className="flex-1 h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[12.5px] text-[var(--text)] placeholder:text-[var(--muted-2)] focus:border-[#5278ff] focus:outline-none"
        />
        <button
          type="submit"
          disabled={submitting}
          className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold whitespace-nowrap disabled:opacity-50"
        >
          {submitting ? 'Crawling & Comparing...' : 'Add & Crawl Competitor'}
        </button>
      </form>

      {errorMsg && <ErrorBanner message={errorMsg} onRetry={isReadOnlySample ? undefined : loadCompetitors} />}

      {loading ? (
        <LoadingCard title="Loading persisted competitor intelligence..." />
      ) : (
        <div className="glass-card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                <th className="px-4 py-3 font-medium">Domain</th>
                <th className="px-4 py-3 font-medium">Crawl Status</th>
                <th className="px-4 py-3 font-medium">Pages</th>
                <th className="px-4 py-3 font-medium">Avg Words</th>
                <th className="px-4 py-3 font-medium">Meta / H1</th>
                <th className="px-4 py-3 font-medium">Schema</th>
                <th className="px-4 py-3 font-medium">AI Mention</th>
                {!isReadOnlySample && <th className="px-4 py-3 font-medium text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {competitors.length === 0 ? (
                <tr>
                  <td colSpan={isReadOnlySample ? 7 : 8} className="px-4 py-8 text-center text-[13px] text-[var(--muted)]">
                    No competitors added yet for {site.domain}. Add a public rival domain above to crawl and compare real pages.
                  </td>
                </tr>
              ) : (
                competitors.map((row) => {
                  const statusLabel = isReadOnlySample
                    ? 'Sample'
                    : (row.crawlStatus ?? 'not_crawled').replace('_', ' ');
                  const isBusy = Boolean(row.id && crawlingCompId === row.id);
                  return (
                    <tr
                      key={row.domain}
                      className={
                        row.isSelf
                          ? 'bg-[rgba(82,120,255,0.08)]'
                          : selectedDomain === row.domain
                          ? 'bg-[var(--glass)]'
                          : 'hover:bg-[var(--glass-hover)]'
                      }
                    >
                      <td
                        className={`px-4 py-3 font-mono text-[12.5px] ${
                          row.isSelf ? 'text-[#8da6ff] font-semibold' : 'text-[var(--text)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => !row.isSelf && setSelectedDomain(row.domain)}
                          className="text-left hover:underline"
                        >
                          {row.domain}
                        </button>
                        {row.lastCrawledAt && (
                          <span className="block text-[10px] font-sans text-[var(--muted-2)]">
                            Crawled {row.lastCrawledAt.slice(0, 16).replace('T', ' ')} UTC
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[11.5px]">
                        <span
                          className={`px-2 py-0.5 rounded-full uppercase text-[10px] font-semibold ${
                            row.crawlStatus === 'completed'
                              ? 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]'
                              : row.crawlStatus === 'failed'
                              ? 'bg-[rgba(239,68,68,0.14)] text-[#fca5a5]'
                              : 'bg-[var(--glass)] border border-[var(--line)] text-[var(--muted)]'
                          }`}
                        >
                          {statusLabel}
                        </span>
                        {row.lastError && (
                          <span className="block text-[10.5px] text-[#fca5a5] mt-1 max-w-[180px] truncate" title={row.lastError}>
                            {row.lastError}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[12.5px] text-[var(--muted)] tabular-nums">
                        {isReadOnlySample ? row.google : row.pagesCrawled ?? 0}
                      </td>
                      <td className="px-4 py-3 text-[12.5px] text-[var(--muted)] tabular-nums">
                        {row.avgWordCount !== null && row.avgWordCount !== undefined ? row.avgWordCount : '—'}
                      </td>
                      <td className="px-4 py-3 text-[12px] text-[var(--muted)] tabular-nums">
                        {row.metaDescriptionCoveragePct !== null && row.metaDescriptionCoveragePct !== undefined
                          ? `${row.metaDescriptionCoveragePct}% / ${row.h1CoveragePct ?? 0}%`
                          : '—'}
                      </td>
                      <td className="px-4 py-3 text-[12px] text-[var(--muted)]">
                        {row.schemaCoverage}
                        {row.schemaTypes && row.schemaTypes.length > 0 && (
                          <span className="block text-[10.5px] text-[#8da6ff] truncate max-w-[160px]">
                            {row.schemaTypes.slice(0, 3).join(', ')}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[12.5px] text-[var(--muted)] tabular-nums">
                        {row.aiRate}
                      </td>
                      {!isReadOnlySample && (
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {!row.isSelf && row.id && (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleRecrawl(row)}
                                className="h-7 px-2.5 rounded-md rp-btn-secondary text-[11px] font-medium disabled:opacity-50"
                              >
                                {isBusy ? 'Crawling...' : 'Crawl & Compare'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(row)}
                                className="h-7 px-2 rounded-md rp-btn-secondary text-[11px] text-[#fca5a5]"
                              >
                                Remove
                              </button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Evidence-Backed Gaps */}
      <div className="flex flex-col gap-3">
        <h2 className="text-[16px] font-semibold text-[var(--text)]">
          Evidence-Backed Content, Metadata &amp; Schema Gaps
        </h2>
        {allGaps.length === 0 ? (
          <EmptyStateCard
            icon="users"
            title="No competitor comparison gaps computed yet"
            description={
              trackedRivals.length === 0
                ? 'Add a competitor domain above to run an SSRF-safe crawl and compare its pages against yours.'
                : 'Click "Crawl & Compare" on any tracked competitor row to inspect real metadata, schema, word depth, and topic gaps.'
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {allGaps.map((gap) => (
              <article
                key={`${gap.competitorDomain}-${gap.id}`}
                className="glass-card p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-[#a78bfa]">
                      Competitor: {gap.competitorDomain}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                        gap.severity === 'High'
                          ? 'bg-[rgba(239,68,68,0.14)] text-[#fca5a5]'
                          : gap.severity === 'Medium'
                          ? 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]'
                          : 'bg-[rgba(82,120,255,0.14)] text-[#8da6ff]'
                      }`}
                    >
                      {gap.severity}
                    </span>
                  </div>
                  <h3 className="mt-1.5 text-[15px] font-semibold text-[var(--text)]">{gap.title}</h3>
                  <p className="mt-1.5 text-[12.5px] text-[var(--muted)] leading-relaxed">{gap.evidence}</p>
                  <p className="mt-1.5 text-[12px] text-[var(--text)]">{gap.recommendedAction}</p>
                  {gap.competitorUrls.length > 0 && (
                    <div className="mt-2 flex flex-col gap-0.5">
                      {gap.competitorUrls.slice(0, 2).map((u) => (
                        <span key={u} className="font-mono text-[10.5px] text-[var(--muted-2)] truncate">
                          Evidence URL: {u}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onOpenContentStudio(gap.suggestedTopic ?? gap.title)}
                  className="self-start h-8 px-3.5 rounded-lg border border-[#5278ff] text-[#8da6ff] text-[12px] font-medium hover:bg-[rgba(82,120,255,0.12)]"
                >
                  Close Gap in Content Studio →
                </button>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Inspected Competitor Sampled Pages & Topics */}
      {!isReadOnlySample && inspectedComp?.comparison && (
        <section className="glass-card p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold text-[var(--text)]">
                Sampled Pages &amp; Topics — {inspectedComp.domain}
              </h2>
              <p className="text-[12px] text-[var(--muted)]">
                Snapshot captured {inspectedComp.comparison.comparedAt.slice(0, 16).replace('T', ' ')} UTC ·{' '}
                {inspectedComp.comparison.pagesSampled.length} page(s) sampled
              </p>
            </div>
            {inspectedComp.comparison.extractedTopics.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {inspectedComp.comparison.extractedTopics.slice(0, 8).map((t) => (
                  <button
                    key={t.topic}
                    type="button"
                    onClick={() => onOpenContentStudio(t.topic)}
                    className="px-2.5 py-1 rounded-lg border border-[var(--line)] bg-[var(--glass)] hover:border-[#5278ff] text-[11px] text-[var(--text)]"
                  >
                    {t.topic} ({t.occurrences})
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                  <th className="py-2 pr-3 font-medium">Sampled URL</th>
                  <th className="py-2 px-3 font-medium">HTTP</th>
                  <th className="py-2 px-3 font-medium">Title / H1</th>
                  <th className="py-2 px-3 font-medium">Words</th>
                  <th className="py-2 pl-3 font-medium">Schema Types</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {inspectedComp.comparison.pagesSampled.map((p) => (
                  <tr key={p.url}>
                    <td className="py-2.5 pr-3 font-mono text-[11.5px] text-[#8da6ff] max-w-[260px] truncate">
                      {p.url}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[12px] text-[var(--text)]">{p.httpStatus}</td>
                    <td className="py-2.5 px-3 text-[12px] text-[var(--muted)] max-w-[300px] truncate">
                      {p.title || p.h1 || 'Missing title/H1'}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[12px] text-[var(--muted)] tabular-nums">
                      {p.wordCount}
                    </td>
                    <td className="py-2.5 pl-3 text-[11.5px] text-[var(--muted)]">
                      {p.schemaTypes.length > 0 ? p.schemaTypes.join(', ') : 'None'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
