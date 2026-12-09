'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { NavSectionId, WebsiteProfile } from '../types/rankpilot';
import { FigmaIcon, FigmaIconName, ScoreRing } from './ui/FigmaPrimitives';

interface OverviewViewProps {
  site: WebsiteProfile;
  userName: string;
  isReadOnlySample?: boolean;
  awaitingApprovalCount: number;
  searchQuery: string;
  onNavigate: (section: NavSectionId, actionId?: string) => void;
  onNotify: (msg: string) => void;
}

const PLATFORM_DOT_COLORS = [
  'bg-[#19c37d]',
  'bg-[#4f8cff]',
  'bg-[#b17bfa]',
  'bg-[#d4a35b]',
];

function formatGoogleBadge(status?: string) {
  switch (status) {
    case 'connected':
      return { label: 'Connected', cls: 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]' };
    case 'pending_property':
      return { label: 'Pending Property', cls: 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]' };
    case 'token_expired':
      return { label: 'Token Expired', cls: 'bg-[rgba(239,68,68,0.14)] text-[#fca5a5]' };
    case 'insufficient_permissions':
      return { label: 'Insufficient Scope', cls: 'bg-[rgba(239,68,68,0.14)] text-[#fca5a5]' };
    case 'error':
      return { label: 'Error', cls: 'bg-[rgba(239,68,68,0.14)] text-[#fca5a5]' };
    default:
      return {
        label: 'Not Connected',
        cls: 'bg-[var(--glass)] border border-[var(--line)] text-[var(--muted)]',
      };
  }
}

function formatVerificationBadge(status?: string) {
  if (status === 'verified') {
    return { label: 'Domain Verified', cls: 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]' };
  }
  if (status === 'failed') {
    return { label: 'Verification Failed', cls: 'bg-[rgba(239,68,68,0.14)] text-[#fca5a5]' };
  }
  return { label: 'Domain Unverified', cls: 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]' };
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  site,
  userName,
  isReadOnlySample = false,
  awaitingApprovalCount,
  searchQuery,
  onNavigate,
  onNotify,
}) => {
  const router = useRouter();
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [range, setRange] = useState<'90' | '30'>('90');
  const [refreshing, setRefreshing] = useState(false);

  const firstName = (userName || 'there').split(' ')[0] || 'there';

  const q = searchQuery.trim().toLowerCase();
  const filteredFindings = q
    ? site.recentFindings.filter(
        (f) => f.title.toLowerCase().includes(q) || f.subtitle.toLowerCase().includes(q)
      )
    : site.recentFindings;

  const filteredCompetitors = q
    ? site.competitors.filter((c) => c.domain.toLowerCase().includes(q))
    : site.competitors;

  const latestJob = site.latestCrawlJob ?? null;
  const parsedTech = parseInt(site.kpis.technicalHealth.value, 10);
  const parsedAi = parseInt(site.kpis.aiMentionRate.value, 10);
  const scoreValue = !Number.isNaN(parsedTech)
    ? parsedTech
    : !Number.isNaN(parsedAi)
    ? parsedAi
    : 0;

  const displayedTrends =
    range === '30' && site.trends.length > 3 ? site.trends.slice(-3) : site.trends;

  const mapY = (val: number) => Math.round(168 - (Math.max(0, Math.min(100, val)) / 100) * 140);
  const getXCoord = (idx: number, total: number) =>
    total <= 1 ? 300 : Math.round(28 + (idx / (total - 1)) * 544);

  const googlePoints = displayedTrends
    .map((pt, i) => `${getXCoord(i, displayedTrends.length)},${mapY(pt.google)}`)
    .join(' ');
  const aiPoints = displayedTrends
    .map((pt, i) => `${getXCoord(i, displayedTrends.length)},${mapY(pt.ai)}`)
    .join(' ');

  const momentumDelta = (() => {
    if (displayedTrends.length >= 2) {
      const diff = Number(
        (displayedTrends[displayedTrends.length - 1].google - displayedTrends[0].google).toFixed(1)
      );
      return `${diff >= 0 ? '+' : ''}${diff} pts`;
    }
    if (displayedTrends.length === 1) {
      return `${displayedTrends[0].google}/100 baseline`;
    }
    return 'Not measured';
  })();

  const gt = site.googleTelemetry;
  const gscBadge = formatGoogleBadge(gt?.gscStatus);
  const ga4Badge = formatGoogleBadge(gt?.ga4Status);
  const gbpBadge = formatGoogleBadge(gt?.gbpStatus);
  const verifyBadge = formatVerificationBadge(site.verificationStatus);

  const gscSeries = useMemo(() => gt?.gscDailySeries ?? [], [gt?.gscDailySeries]);
  const maxGscClicks = useMemo(
    () => Math.max(1, ...gscSeries.map((d) => d.clicks)),
    [gscSeries]
  );
  const maxGscImpr = useMemo(
    () => Math.max(1, ...gscSeries.map((d) => d.impressions)),
    [gscSeries]
  );

  const crawlHistoryAsc = useMemo(() => {
    const raw = site.crawlHistory ?? [];
    return [...raw]
      .filter((c) => c.status === 'completed')
      .sort((a, b) =>
        String(a.completed_at ?? a.created_at).localeCompare(String(b.completed_at ?? b.created_at))
      )
      .slice(-8);
  }, [site.crawlHistory]);

  const maxCrawledPagesInHistory = useMemo(
    () => Math.max(1, ...crawlHistoryAsc.map((c) => c.pages_crawled)),
    [crawlHistoryAsc]
  );

  const categoryScoreEntries = useMemo(() => {
    const cs = latestJob?.category_scores_json;
    if (!cs || typeof cs !== 'object') return [];
    const safeScore = (v: unknown): number | null =>
      typeof v === 'number' && Number.isFinite(v) ? v : null;
    return [
      { key: 'crawlability', label: 'Crawlability', val: safeScore(cs.crawlability) },
      { key: 'indexability', label: 'Indexability', val: safeScore(cs.indexability) },
      { key: 'metadata', label: 'Metadata', val: safeScore(cs.metadata) },
      { key: 'contentStructure', label: 'Content Structure', val: safeScore(cs.contentStructure) },
      { key: 'internalLinking', label: 'Internal Linking', val: safeScore(cs.internalLinking) },
      { key: 'technicalHealth', label: 'Technical Health', val: safeScore(cs.technicalHealth) },
    ];
  }, [latestJob?.category_scores_json]);

  const topMetricsStrip: {
    label: string;
    value: string;
    detail: string;
    icon: FigmaIconName;
    tone: string;
  }[] = [
    {
      label: 'Organic Clicks',
      value: isReadOnlySample
        ? '14,820'
        : gt?.gscConnected && gt.gscClicks !== null
        ? gt.gscClicks.toLocaleString()
        : 'Not connected',
      detail: isReadOnlySample
        ? 'Sample 28d'
        : gt?.gscConnected
        ? `GSC ${gt.gscProperty ?? site.domain}`
        : 'Connect Search Console',
      icon: 'chart',
      tone: 'text-[#819bff]',
    },
    {
      label: 'Search Impressions',
      value: isReadOnlySample
        ? '312.4K'
        : gt?.gscConnected && gt.gscImpressions !== null
        ? gt.gscImpressions.toLocaleString()
        : 'Not connected',
      detail: isReadOnlySample
        ? 'Sample 28d'
        : gt?.gscLastSyncedAt
        ? `Synced ${gt.gscLastSyncedAt.slice(0, 10)}`
        : 'Awaiting GSC sync',
      icon: 'globe',
      tone: 'text-[#50ddef]',
    },
    {
      label: 'Avg Position & CTR',
      value: isReadOnlySample
        ? '11.4 · 4.7%'
        : gt?.gscConnected && gt.gscAvgPosition !== null
        ? `#${gt.gscAvgPosition} · ${gt.gscCtr ?? 0}%`
        : 'Not measured',
      detail: gt?.gscConnected ? 'Real GSC search telemetry' : 'Requires Search Console',
      icon: 'location',
      tone: 'text-[#ad88ff]',
    },
    {
      label: 'Technical SEO Score',
      value: site.kpis.technicalHealth.value,
      detail: latestJob
        ? `${latestJob.critical_count} Critical · ${latestJob.high_count} High`
        : 'No completed crawl',
      icon: 'shield',
      tone: 'text-[#4bd27d]',
    },
    {
      label: 'Pages Crawled',
      value: isReadOnlySample
        ? '412'
        : latestJob
        ? `${latestJob.pages_crawled}`
        : '0',
      detail: latestJob
        ? `${latestJob.pages_failed ?? 0} failed · ${latestJob.pages_discovered} discovered`
        : 'Run first website crawl',
      icon: 'search',
      tone: 'text-[#8ca6ff]',
    },
    {
      label: 'Critical Issues',
      value: isReadOnlySample
        ? '2'
        : latestJob
        ? `${latestJob.critical_count}`
        : 'Not measured',
      detail: latestJob
        ? `${latestJob.high_count} High · ${latestJob.medium_count} Med`
        : 'Pending site audit',
      icon: 'bolt',
      tone: latestJob && latestJob.critical_count > 0 ? 'text-[#fca5a5]' : 'text-[#4ade80]',
    },
    {
      label: 'AI Visibility Status',
      value: site.kpis.aiMentionRate.value,
      detail: site.kpis.aiMentionRate.subtitle,
      icon: 'spark',
      tone: 'text-[#e0b05f]',
    },
  ];

  const handleRefreshTelemetry = () => {
    setRefreshing(true);
    if (!isReadOnlySample) {
      router.refresh();
    }
    window.setTimeout(() => {
      setRefreshing(false);
      onNotify(
        isReadOnlySample
          ? `Refreshed sample preview for ${site.domain}.`
          : `Reloaded live workspace telemetry for ${site.domain}.`
      );
    }, 350);
  };

  return (
    <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-4 page-enter">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-1">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
            <span>Workspace</span>
            <FigmaIcon name="chevron" size={11} />
            <span>Overview</span>
            {!isReadOnlySample && (
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className={`ml-2 px-2 py-0.5 rounded text-[10px] font-semibold tracking-normal uppercase ${verifyBadge.cls}`}
              >
                {verifyBadge.label}
              </button>
            )}
          </div>
          <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
            SEO Growth Operating System
          </h1>
          <p className="mt-1 text-[13px] text-[var(--muted)]">
            Hello, {firstName}. {isReadOnlySample ? 'Sample preview' : 'Live PostgreSQL workspace'} for{' '}
            <span className="font-mono text-[var(--text)]">{site.domain}</span> ({site.regionLabel})
            {site.lastCrawledAt
              ? ` · Last crawled ${site.lastCrawledAt.slice(0, 16).replace('T', ' ')} UTC`
              : ''}
            .
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={refreshing}
            onClick={handleRefreshTelemetry}
            className="h-9 px-3.5 rounded-[9px] rp-btn-secondary inline-flex items-center gap-2 text-[12px] font-semibold whitespace-nowrap"
          >
            <FigmaIcon name="refresh" size={14} />
            <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('seo-engine')}
            className="h-9 px-3.5 rounded-[9px] rp-btn-secondary inline-flex items-center gap-2 text-[12px] font-semibold whitespace-nowrap"
          >
            <FigmaIcon name="bolt" size={14} />
            <span>Crawl &amp; Audit</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('autopilot')}
            className="h-9 px-4 rounded-[9px] rp-btn-primary inline-flex items-center gap-2 text-[12px] font-semibold whitespace-nowrap"
          >
            <FigmaIcon name="spark" size={14} />
            <span>Review {awaitingApprovalCount} AutoPilot</span>
          </button>
        </div>
      </div>

      {/* Top 7-Metric Real Telemetry Bar */}
      <section
        aria-label="Core SEO & Search Growth Metrics"
        className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5"
      >
        {topMetricsStrip.map((metric) => (
          <article
            key={metric.label}
            className="glass-card p-3.5 flex flex-col justify-between gap-1.5"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10.5px] font-medium text-[var(--muted)] truncate">
                {metric.label}
              </span>
              <FigmaIcon name={metric.icon} size={13} className={`${metric.tone} shrink-0`} />
            </div>
            <b className="text-[17px] font-semibold tracking-[-0.03em] text-[var(--text)] tabular-nums truncate">
              {metric.value}
            </b>
            <span className="text-[10.5px] text-[var(--muted-2)] truncate">{metric.detail}</span>
          </article>
        ))}
      </section>

      {/* Website Health Hero (ScoreRing + 6-Category Sub-Scores + Crawl Momentum) */}
      <section className="glass-card grid grid-cols-1 lg:grid-cols-[1.05fr_0.95fr] overflow-hidden">
        <div className="p-5 sm:p-6 border-b lg:border-b-0 lg:border-r border-[var(--line)] flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
              WEBSITE TECHNICAL HEALTH
            </span>
            {latestJob?.completed_at && (
              <span className="text-[11px] font-mono text-[var(--muted-2)]">
                Audited {latestJob.completed_at.slice(0, 10)}
              </span>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-5">
            <ScoreRing
              value={scoreValue}
              label={
                !Number.isNaN(parsedTech)
                  ? scoreValue >= 80
                    ? 'Healthy'
                    : scoreValue >= 50
                    ? 'Needs Work'
                    : 'Critical'
                  : latestJob
                  ? 'Insufficient'
                  : 'Pending'
              }
            />
            <div className="flex-1 min-w-0">
              <span className="inline-block text-[12px] font-semibold text-[#39cb70] tabular-nums">
                {site.kpis.technicalHealth.delta}
                {typeof latestJob?.previous_score === 'number' && typeof latestJob?.technical_score === 'number'
                  ? ` · ${
                      latestJob.technical_score - latestJob.previous_score >= 0 ? '+' : ''
                    }${latestJob.technical_score - latestJob.previous_score} vs prior crawl`
                  : ''}
              </span>
              <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--muted)]">
                {latestJob
                  ? `Calculated directly from crawled page status codes, indexability, metadata, headings, internal links, and HTTPS signals on ${site.domain} (not a Google ranking signal).`
                  : `No crawl executed yet for ${site.businessName}. Run an SSRF-protected crawl in SEO Engine to compute verifiable technical scores.`}
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('seo-engine')}
                  className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#8ca3f3] hover:underline"
                >
                  <span>{latestJob ? 'Inspect crawl & compare runs' : 'Run first live crawl'}</span>
                  <FigmaIcon name="arrow" size={13} />
                </button>
                {!isReadOnlySample && site.verificationStatus !== 'verified' && (
                  <button
                    type="button"
                    onClick={() => onNavigate('settings')}
                    className="inline-flex items-center gap-1 text-[12px] font-medium text-[#fbbf24] hover:underline"
                  >
                    <span>Verify domain ownership</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* 6-Category Sub-Scores when present */}
          {categoryScoreEntries.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-3 border-t border-[var(--line)]">
              {categoryScoreEntries.map((cat) => (
                <div key={cat.key} className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-2.5">
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span className="text-[var(--muted)]">{cat.label}</span>
                    <b className="font-mono text-[var(--text)] tabular-nums">
                      {cat.val !== null ? `${cat.val}` : 'N/A'}
                    </b>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--line)] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        (cat.val ?? 0) >= 80
                          ? 'bg-[#39cb70]'
                          : (cat.val ?? 0) >= 55
                          ? 'bg-[#fbbf24]'
                          : 'bg-[#f87171]'
                      }`}
                      style={{ width: `${cat.val ?? 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-5 sm:p-6 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="block text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
                TECHNICAL SCORE &amp; CRAWL ACTIVITY HISTORY
              </span>
              <b className="text-[16px] font-semibold text-[var(--text)] tabular-nums">
                {momentumDelta}
              </b>
            </div>
            <select
              aria-label="Visibility momentum range"
              value={range}
              onChange={(e) => setRange(e.target.value as '90' | '30')}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[11.5px] text-[var(--muted)] focus:outline-none"
            >
              <option value="90">Recent 7 runs</option>
              <option value="30">Latest 3 runs</option>
            </select>
          </div>

          {displayedTrends.length >= 2 ? (
            <svg viewBox="0 0 420 110" className="w-full h-[112px] overflow-visible" aria-label="Measured technical score sparkline">
              <polyline
                fill="none"
                stroke="#5278ff"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={displayedTrends
                  .map((pt, i) => {
                    const x = Math.round(16 + (i / (displayedTrends.length - 1)) * 388);
                    const y = Math.round(92 - (Math.max(0, Math.min(100, pt.google)) / 100) * 76);
                    return `${x},${y}`;
                  })
                  .join(' ')}
              />
              {displayedTrends.map((pt, i) => {
                const x = Math.round(16 + (i / (displayedTrends.length - 1)) * 388);
                const y = Math.round(92 - (Math.max(0, Math.min(100, pt.google)) / 100) * 76);
                return (
                  <g key={`${pt.month}-${i}`}>
                    <circle cx={x} cy={y} r={3.5} fill="#5278ff" />
                    <text x={x} y={107} textAnchor="middle" fill="var(--muted-2)" fontSize="9.5">
                      {pt.month}
                    </text>
                  </g>
                );
              })}
            </svg>
          ) : (
            <div className="p-4 rounded-xl border border-dashed border-[var(--line)] bg-[var(--glass)] text-[12px] text-[var(--muted)]">
              {displayedTrends.length === 1
                ? `1 measured run recorded (${displayedTrends[0].month}: Tech ${displayedTrends[0].google}/100, AI ${displayedTrends[0].ai}%). Run a second crawl or AI scan to measure period-over-period delta.`
                : 'No measured crawl or AI visibility history yet. Run SEO Engine or GEO Engine to record timestamped runs.'}
            </div>
          )}

          {/* Crawl Activity & Issue Severity Mini Bar Chart across completed crawls */}
          {crawlHistoryAsc.length > 0 && (
            <div className="pt-3 border-t border-[var(--line)]">
              <div className="flex items-center justify-between text-[11px] text-[var(--muted-2)] mb-2">
                <span>Crawl Activity &amp; Issues by Run</span>
                <span className="font-mono">{crawlHistoryAsc.length} completed crawl(s)</span>
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5 items-end h-[58px]">
                {crawlHistoryAsc.map((run) => {
                  const barPct = Math.max(14, Math.round((run.pages_crawled / maxCrawledPagesInHistory) * 100));
                  const totalIssues =
                    run.critical_count + run.high_count + run.medium_count + run.low_count;
                  return (
                    <div
                      key={run.id}
                      title={`${run.completed_at?.slice(0, 10) ?? run.created_at?.slice(0, 10) ?? 'Recent'}: ${run.pages_crawled} pages, ${totalIssues} issues`}
                      className="flex flex-col items-center justify-end h-full gap-1"
                    >
                      <div className="w-full max-w-[26px] flex-1 flex items-end">
                        <div
                          className={`w-full rounded-t ${
                            run.critical_count > 0 ? 'bg-[#f87171]/80' : 'bg-[#5278ff]/80'
                          }`}
                          style={{ height: `${barPct}%` }}
                        />
                      </div>
                      <span className="text-[9.5px] font-mono text-[var(--muted-2)] tabular-nums">
                        {run.pages_crawled}p
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Google Search Console, GA4 & GBP Telemetry Strip + Real GSC Clicks/Impressions Chart */}
      {!isReadOnlySample && (
        <section aria-label="Google integrations telemetry" className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <article className="glass-card p-4 flex flex-col justify-between gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-[var(--text)]">Google Search Console</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${gscBadge.cls}`}>
                {gscBadge.label}
              </span>
            </div>
            {gt?.gscConnected && gt.gscClicks !== null ? (
              <>
                <div className="grid grid-cols-4 gap-2 text-[11.5px]">
                  <div>
                    <span className="block text-[var(--muted-2)]">Clicks</span>
                    <b className="font-mono text-[var(--text)]">{gt.gscClicks.toLocaleString()}</b>
                  </div>
                  <div>
                    <span className="block text-[var(--muted-2)]">Impr</span>
                    <b className="font-mono text-[var(--text)]">{(gt.gscImpressions ?? 0).toLocaleString()}</b>
                  </div>
                  <div>
                    <span className="block text-[var(--muted-2)]">CTR</span>
                    <b className="font-mono text-[var(--text)]">{gt.gscCtr !== null ? `${gt.gscCtr}%` : '—'}</b>
                  </div>
                  <div>
                    <span className="block text-[var(--muted-2)]">Avg Pos</span>
                    <b className="font-mono text-[var(--text)]">{gt.gscAvgPosition ?? '—'}</b>
                  </div>
                </div>
                {gscSeries.length >= 2 && (
                  <div className="pt-2 border-t border-[var(--line)]">
                    <div className="flex justify-between text-[10px] text-[var(--muted-2)] mb-1">
                      <span>28d Daily Clicks &amp; Impressions</span>
                      <span className="font-mono">{gscSeries.length}d</span>
                    </div>
                    <svg viewBox="0 0 280 56" className="w-full h-[54px] overflow-visible" aria-label="Daily GSC clicks and impressions trend">
                      <polyline
                        fill="none"
                        stroke="#50ddef"
                        strokeWidth="1.6"
                        strokeOpacity="0.55"
                        points={gscSeries
                          .map((pt, idx) => {
                            const x = Math.round((idx / Math.max(1, gscSeries.length - 1)) * 280);
                            const y = Math.round(50 - (pt.impressions / maxGscImpr) * 42);
                            return `${x},${y}`;
                          })
                          .join(' ')}
                      />
                      <polyline
                        fill="none"
                        stroke="#5278ff"
                        strokeWidth="2.1"
                        points={gscSeries
                          .map((pt, idx) => {
                            const x = Math.round((idx / Math.max(1, gscSeries.length - 1)) * 280);
                            const y = Math.round(50 - (pt.clicks / maxGscClicks) * 42);
                            return `${x},${y}`;
                          })
                          .join(' ')}
                      />
                    </svg>
                  </div>
                )}
              </>
            ) : (
              <p className="text-[12px] text-[var(--muted)]">
                {gt?.gscStatus === 'pending_property'
                  ? 'OAuth authorized — select your verified GSC property in Integrations.'
                  : 'Connect Google Search Console to import real clicks, impressions, daily charts, queries, and rankings.'}
              </p>
            )}
            <button
              type="button"
              onClick={() => onNavigate('integrations')}
              className="self-start text-[11.5px] font-medium text-[#8da2f7] hover:underline"
            >
              {gt?.gscConnected ? 'Inspect GSC queries →' : 'Configure GSC in Integrations →'}
            </button>
          </article>

          <article className="glass-card p-4 flex flex-col justify-between gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-[var(--text)]">Google Analytics 4</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${ga4Badge.cls}`}>
                {ga4Badge.label}
              </span>
            </div>
            {gt?.ga4Connected && gt.ga4Sessions !== null ? (
              <div className="grid grid-cols-3 gap-2 text-[11.5px]">
                <div>
                  <span className="block text-[var(--muted-2)]">Sessions</span>
                  <b className="font-mono text-[var(--text)]">{gt.ga4Sessions.toLocaleString()}</b>
                </div>
                <div>
                  <span className="block text-[var(--muted-2)]">Organic</span>
                  <b className="font-mono text-[var(--text)]">{(gt.ga4OrganicSessions ?? 0).toLocaleString()}</b>
                </div>
                <div>
                  <span className="block text-[var(--muted-2)]">Conversions</span>
                  <b className="font-mono text-[var(--text)]">{(gt.ga4Conversions ?? 0).toLocaleString()}</b>
                </div>
              </div>
            ) : (
              <p className="text-[12px] text-[var(--muted)]">
                {gt?.ga4Status === 'pending_property'
                  ? 'OAuth authorized — select your GA4 property ID in Integrations.'
                  : 'Connect GA4 to measure real organic sessions, landing conversions, and traffic channels.'}
              </p>
            )}
            <button
              type="button"
              onClick={() => onNavigate('integrations')}
              className="self-start text-[11.5px] font-medium text-[#8da2f7] hover:underline"
            >
              {gt?.ga4Connected ? 'Inspect GA4 traffic →' : 'Configure GA4 in Integrations →'}
            </button>
          </article>

          <article className="glass-card p-4 flex flex-col justify-between gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-[var(--text)]">Google Business Profile</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${gbpBadge.cls}`}>
                {gbpBadge.label}
              </span>
            </div>
            <p className="text-[12px] text-[var(--muted)]">
              {gt?.gbpEligibility === 'approval_required'
                ? 'GBP API requires Google Cloud quota approval before reading or posting live location data.'
                : gt?.gbpStatus === 'connected'
                ? 'Google Business Profile connected for local telemetry.'
                : 'Connect GBP or add business locations in Multi-Location SEO to audit local page uniqueness.'}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('local-seo')}
              className="self-start text-[11.5px] font-medium text-[#8da2f7] hover:underline"
            >
              Open Multi-Location SEO →
            </button>
          </article>
        </section>
      )}

      {/* Search Performance Interactive Chart + AI Platform Presence */}
      <section className="grid grid-cols-1 lg:grid-cols-[1.5fr_0.9fr] gap-3">
        <article className="glass-card p-5 flex flex-col justify-between gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
                SEARCH PERFORMANCE
              </span>
              <h2 className="mt-1 text-[15px] font-semibold text-[var(--text)]">
                Measured SEO &amp; AI trajectory ({isReadOnlySample ? 'Sample Data' : 'Measured Runs'})
              </h2>
            </div>
            <div className="flex items-center gap-4 text-[11px] text-[var(--muted)]">
              <span className="flex items-center gap-1.5">
                <i className="w-2 h-2 rounded-full bg-[#5278ff]" />
                Technical SEO
              </span>
              <span className="flex items-center gap-1.5">
                <i className="w-2 h-2 rounded-full bg-[#8b5cf6]" />
                AI Mention Rate
              </span>
            </div>
          </div>

          {displayedTrends.length === 0 ? (
            <div className="py-10 px-4 rounded-xl border border-dashed border-[var(--line)] bg-[var(--glass)] text-center flex flex-col items-center gap-2">
              <p className="text-[13px] font-medium text-[var(--text)]">
                No measured crawl or AI visibility trend points yet
              </p>
              <p className="text-[12px] text-[var(--muted)] max-w-md">
                Citevy only charts real completed crawls and executed AI visibility runs. Run a crawl in SEO Engine or sample prompts in GEO Engine.
              </p>
              <div className="flex gap-2 mt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('seo-engine')}
                  className="h-8 px-3 rounded-lg rp-btn-primary text-[11.5px] font-semibold"
                >
                  Open SEO Engine
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('geo-engine')}
                  className="h-8 px-3 rounded-lg rp-btn-secondary text-[11.5px] font-semibold"
                >
                  Open GEO Engine
                </button>
              </div>
            </div>
          ) : (
            <div className="relative pt-1">
              {hoveredIndex !== null && displayedTrends[hoveredIndex] && (
                <div className="mb-2 inline-flex items-center gap-3 px-2.5 py-1 rounded-md border border-[var(--line)] bg-[var(--elevated)] font-mono text-[11px]">
                  <span className="text-[var(--muted)]">{displayedTrends[hoveredIndex].month}:</span>
                  <span className="text-[#7894ff] tabular-nums">
                    Tech {displayedTrends[hoveredIndex].google}/100
                  </span>
                  <span className="text-[#a78bfa] tabular-nums">
                    AI {displayedTrends[hoveredIndex].ai}%
                  </span>
                </div>
              )}

              <svg
                viewBox="0 0 600 190"
                className="w-full h-44 overflow-visible"
                role="img"
                aria-label="Measured technical SEO and AI visibility trend chart"
              >
                <line x1="0" y1="30" x2="600" y2="30" stroke="var(--line)" strokeDasharray="4 4" />
                <line x1="0" y1="80" x2="600" y2="80" stroke="var(--line)" strokeDasharray="4 4" />
                <line x1="0" y1="130" x2="600" y2="130" stroke="var(--line)" strokeDasharray="4 4" />
                <line x1="0" y1="170" x2="600" y2="170" stroke="var(--line-strong)" />

                {displayedTrends.length >= 2 && (
                  <>
                    <polyline
                      fill="none"
                      stroke="#5278ff"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={googlePoints}
                    />
                    <polyline
                      fill="none"
                      stroke="#8b5cf6"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={aiPoints}
                    />
                  </>
                )}

                {displayedTrends.map((pt, i) => {
                  const cx = getXCoord(i, displayedTrends.length);
                  const gy = mapY(pt.google);
                  const ay = mapY(pt.ai);
                  const isLast = i === displayedTrends.length - 1;
                  const isHovered = hoveredIndex === i;
                  return (
                    <g
                      key={`${pt.month}-${i}`}
                      onMouseEnter={() => setHoveredIndex(i)}
                      onMouseLeave={() => setHoveredIndex(null)}
                      className="cursor-pointer"
                    >
                      <rect x={cx - 24} y={10} width={48} height={160} fill="transparent" />
                      {(isHovered || isLast || displayedTrends.length === 1) && (
                        <>
                          <circle cx={cx} cy={gy} r={isHovered ? 5 : 4} fill="#5278ff" />
                          <circle cx={cx} cy={ay} r={isHovered ? 5 : 4} fill="#8b5cf6" />
                        </>
                      )}
                      <text x={cx} y="186" textAnchor="middle" fill="var(--muted-2)" fontSize="10.5">
                        {pt.month}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </article>

        <article className="glass-card p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
                AI VISIBILITY
              </span>
              <h2 className="mt-1 text-[15px] font-semibold text-[var(--text)]">Platform presence</h2>
            </div>
            <span className="text-[12px] font-semibold text-[#39cb70]">
              {site.kpis.aiMentionRate.delta}
            </span>
          </div>

          <div className="flex flex-col gap-3.5">
            {site.platforms.map((platform, idx) => {
              const isMeasured = isReadOnlySample || platform.measured === true;
              const pct = Number.isFinite(Number(platform.percent)) ? Number(platform.percent) : 0;
              return (
                <div key={platform.name} className="grid grid-cols-[118px_1fr_82px] gap-2.5 items-center">
                  <span className="flex items-center gap-2 text-[12px] text-[var(--muted)] truncate">
                    <i
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        PLATFORM_DOT_COLORS[idx % PLATFORM_DOT_COLORS.length]
                      }`}
                    />
                    {platform.name}
                  </span>
                  <div className="h-1.5 rounded-full bg-[var(--line)] overflow-hidden">
                    <div
                      className={`h-full rounded-full grow-bar-anim ${
                        isMeasured ? 'bg-gradient-to-r from-[#5278ff] to-[#8b5cf6]' : 'bg-transparent'
                      }`}
                      style={{ width: `${isMeasured ? Math.round(pct) : 0}%` }}
                    />
                  </div>
                  <b className="text-[11px] font-semibold text-right tabular-nums">
                    {isMeasured ? (
                      <span className="text-[var(--text)]">{pct.toFixed(1)}%</span>
                    ) : (
                      <span className="text-[var(--muted-2)] font-normal">
                        {platform.statusLabel ?? 'Not measured'}
                      </span>
                    )}
                  </b>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => onNavigate('geo-engine')}
            className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#8da2f7] hover:underline self-start"
          >
            <span>Open GEO Engine</span>
            <FigmaIcon name="arrow" size={13} />
          </button>
        </article>
      </section>

      {/* Priority Findings & Recommendations + Recent AutoPilot Actions + Competitor Activity */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
        <article className="lg:col-span-5 glass-card p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
                PRIORITY RECOMMENDATIONS &amp; FINDINGS
              </span>
              <h2 className="mt-1 text-[15px] font-semibold text-[var(--text)]">
                Next highest-impact fixes
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('seo-engine')}
              className="px-2.5 py-1 rounded-full bg-[rgba(82,120,255,0.12)] text-[#8da3f6] text-[11px] font-semibold hover:bg-[rgba(82,120,255,0.2)]"
            >
              Open SEO Engine →
            </button>
          </div>

          <div className="divide-y divide-[var(--line)]">
            {!isReadOnlySample && (site.topRecommendations?.length ?? 0) > 0 ? (
              site.topRecommendations!.map((rec, i) => (
                <button
                  key={rec.id}
                  type="button"
                  onClick={() => onNavigate('seo-engine')}
                  className="w-full py-2.5 flex items-center gap-3 text-left hover:bg-[var(--glass)] px-2 -mx-2 rounded-lg transition-colors"
                >
                  <span className="w-6 h-6 rounded-md bg-[rgba(82,120,255,0.12)] text-[#91a6f8] grid place-items-center text-[10.5px] font-semibold shrink-0">
                    0{i + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <b className="block text-[12.5px] font-medium text-[var(--text)] truncate">
                      {rec.title}
                    </b>
                    <p className="text-[11px] text-[var(--muted)] truncate">
                      {rec.effort} Effort · {rec.status}
                      {rec.estimatedImpact ? ` · ${rec.estimatedImpact}` : ''}
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[rgba(245,158,11,0.14)] text-[#fbbf24] shrink-0">
                    {rec.severity}
                  </span>
                </button>
              ))
            ) : (
              filteredFindings.map((finding, i) => (
                <button
                  key={finding.id}
                  type="button"
                  onClick={() =>
                    finding.linkedActionId
                      ? onNavigate('autopilot', finding.linkedActionId)
                      : onNavigate('seo-engine')
                  }
                  className="w-full py-3 flex items-center gap-3 text-left hover:bg-[var(--glass)] px-2 -mx-2 rounded-lg transition-colors"
                >
                  <span
                    className={`w-7 h-7 rounded-md grid place-items-center text-[11px] font-semibold shrink-0 ${
                      i === 0
                        ? 'bg-[rgba(82,120,255,0.12)] text-[#91a6f8]'
                        : i === 1
                        ? 'bg-[rgba(139,92,246,0.12)] text-[#aa8af2]'
                        : 'bg-[rgba(245,158,11,0.12)] text-[#e3b45b]'
                    }`}
                  >
                    0{i + 1}
                  </span>
                  <div className="flex-1 min-w-0">
                    <b className="block text-[13px] font-medium text-[var(--text)] truncate">
                      {finding.title}
                    </b>
                    <p className="text-[11.5px] text-[var(--muted)] truncate">{finding.subtitle}</p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium shrink-0 ${
                      finding.badgeVariant === 'warning'
                        ? 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]'
                        : finding.badgeVariant === 'success'
                        ? 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]'
                        : 'bg-[rgba(82,120,255,0.14)] text-[#8da6ff]'
                    }`}
                  >
                    {finding.badgeText}
                  </span>
                  <FigmaIcon name="chevron" size={14} className="text-[var(--muted-2)] shrink-0" />
                </button>
              ))
            )}
            {filteredFindings.length === 0 && (site.topRecommendations?.length ?? 0) === 0 && (
              <div className="py-6 text-center text-[13px] text-[var(--muted-2)]">
                No findings match &ldquo;{searchQuery}&rdquo;.
              </div>
            )}
          </div>
        </article>

        <article className="lg:col-span-4 glass-card p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
                COMPETITIVE BENCHMARK
              </span>
              <h2 className="mt-1 text-[15px] font-semibold text-[var(--text)]">
                Competitor activity
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('competitors')}
              className="text-[12px] font-medium text-[#8da2f7] hover:underline"
            >
              Full Matrix →
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                  <th className="py-2 pr-2 font-medium">Domain</th>
                  <th className="py-2 px-2 font-medium">Crawl</th>
                  <th className="py-2 px-2 font-medium">AI Rate</th>
                  <th className="py-2 pl-2 font-medium">Schema</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {filteredCompetitors.map((row) => (
                  <tr
                    key={row.domain}
                    className={row.isSelf ? 'bg-[rgba(82,120,255,0.08)]' : ''}
                  >
                    <td
                      className={`py-2.5 pr-2 font-mono text-[11.5px] truncate max-w-[140px] ${
                        row.isSelf ? 'text-[#8da6ff] font-semibold' : 'text-[var(--text)]'
                      }`}
                    >
                      {row.domain}
                    </td>
                    <td className="py-2.5 px-2 text-[11.5px] text-[var(--muted)] tabular-nums">
                      {row.google}
                    </td>
                    <td className="py-2.5 px-2 text-[11.5px] text-[var(--muted)] tabular-nums">
                      {row.aiRate}
                    </td>
                    <td className="py-2.5 pl-2 text-[11.5px] text-[var(--muted)] tabular-nums">
                      {row.schemaCoverage}
                    </td>
                  </tr>
                ))}
                {filteredCompetitors.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-[13px] text-[var(--muted-2)]">
                      No competitor domains tracked yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </article>

        <article className="lg:col-span-3 glass-card p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
                AUTOPILOT EXECUTION
              </span>
              <h2 className="mt-1 text-[15px] font-semibold text-[var(--text)]">
                Recent actions
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('autopilot')}
              className="text-[12px] font-medium text-[#8da2f7] hover:underline"
            >
              Open →
            </button>
          </div>

          {!isReadOnlySample && (site.recentAutopilotActions?.length ?? 0) > 0 ? (
            <div className="divide-y divide-[var(--line)]">
              {site.recentAutopilotActions!.map((ap) => (
                <button
                  key={ap.id}
                  type="button"
                  onClick={() => onNavigate('autopilot', ap.id)}
                  className="w-full py-2.5 text-left hover:bg-[var(--glass)] px-2 -mx-2 rounded-lg transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10.5px] text-[#8da6ff]">{ap.code}</span>
                    <span className="text-[10px] font-semibold uppercase text-[var(--muted)]">
                      {(ap.lifecycleState ?? 'unknown').replace('_', ' ')}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[12px] font-medium text-[var(--text)] truncate">
                    {ap.title}
                  </p>
                </button>
              ))}
            </div>
          ) : (
            <div className="py-5 px-3 rounded-xl border border-dashed border-[var(--line)] bg-[var(--glass)] text-[12px] text-[var(--muted)]">
              {isReadOnlySample
                ? `${awaitingApprovalCount} sample actions staged in AutoPilot.`
                : 'No AutoPilot changes staged yet. Queue a recommended fix from SEO Engine or AutoPilot Planner.'}
            </div>
          )}

          <div className="pt-2 border-t border-[var(--line)] flex items-center justify-between text-[11px] text-[var(--muted-2)]">
            <span>Schedule: {site.crawlConfig?.crawlFrequency ?? 'manual'}</span>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="text-[#8da2f7] hover:underline"
            >
              Configure →
            </button>
          </div>
        </article>
      </section>
    </div>
  );
};
