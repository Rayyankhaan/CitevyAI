'use client';

import React, { useState } from 'react';
import { NavSectionId, WebsiteProfile } from '../types/rankpilot';
import { FigmaIcon, FigmaIconName, MiniLineChart, ScoreRing } from './ui/FigmaPrimitives';

interface OverviewViewProps {
  site: WebsiteProfile;
  userName: string;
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

export const OverviewView: React.FC<OverviewViewProps> = ({
  site,
  userName,
  awaitingApprovalCount,
  searchQuery,
  onNavigate,
  onNotify,
}) => {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [range, setRange] = useState<'90' | '30'>('90');
  const [refreshing, setRefreshing] = useState(false);

  const firstName = userName.split(' ')[0] || 'there';

  const q = searchQuery.trim().toLowerCase();
  const filteredFindings = q
    ? site.recentFindings.filter(
        (f) => f.title.toLowerCase().includes(q) || f.subtitle.toLowerCase().includes(q)
      )
    : site.recentFindings;

  const filteredCompetitors = q
    ? site.competitors.filter((c) => c.domain.toLowerCase().includes(q))
    : site.competitors;

  const parsedVisibility = parseInt(site.kpis.overallVisibility.value, 10);
  const parsedTech = parseInt(site.kpis.technicalHealth.value, 10);
  const scoreValue = !Number.isNaN(parsedVisibility)
    ? parsedVisibility
    : !Number.isNaN(parsedTech)
    ? parsedTech
    : 0;

  const mapY = (val: number) => Math.round(168 - (val / 100) * 140);
  const xCoords = [20, 115, 210, 305, 400, 495, 580];
  const googlePoints = site.trends.map((pt, i) => `${xCoords[i]},${mapY(pt.google)}`).join(' ');
  const aiPoints = site.trends.map((pt, i) => `${xCoords[i]},${mapY(pt.ai)}`).join(' ');

  const kpiCards: {
    label: string;
    value: string;
    delta: string;
    subtitle: string;
    icon: FigmaIconName;
    pct: number;
    iconStyle: string;
  }[] = [
    {
      label: 'Google Visibility',
      value: site.kpis.overallVisibility.value,
      delta: site.kpis.overallVisibility.delta,
      subtitle: site.kpis.overallVisibility.subtitle,
      icon: 'chart',
      pct: parseInt(site.kpis.overallVisibility.value, 10) || 0,
      iconStyle: 'text-[#819bff] bg-[rgba(82,120,255,0.1)]',
    },
    {
      label: 'AI Visibility',
      value: site.kpis.aiMentionRate.value,
      delta: site.kpis.aiMentionRate.delta,
      subtitle: site.kpis.aiMentionRate.subtitle,
      icon: 'spark',
      pct: parseInt(site.kpis.aiMentionRate.value, 10) || 0,
      iconStyle: 'text-[#ad88ff] bg-[rgba(139,92,246,0.1)]',
    },
    {
      label: 'Citation Coverage',
      value: site.kpis.citationCoverage.value,
      delta: site.kpis.citationCoverage.delta,
      subtitle: site.kpis.citationCoverage.subtitle,
      icon: 'link',
      pct: parseInt(site.kpis.citationCoverage.value, 10) || 0,
      iconStyle: 'text-[#e0b05f] bg-[rgba(245,158,11,0.1)]',
    },
    {
      label: 'Local Visibility',
      value: site.kpis.localVisibility.value,
      delta: site.kpis.localVisibility.delta,
      subtitle: site.kpis.localVisibility.subtitle,
      icon: 'location',
      pct: parseInt(site.kpis.localVisibility.value, 10) || 0,
      iconStyle: 'text-[#50ddef] bg-[rgba(34,211,238,0.1)]',
    },
    {
      label: 'Technical SEO Health',
      value: site.kpis.technicalHealth.value,
      delta: site.kpis.technicalHealth.delta,
      subtitle: site.kpis.technicalHealth.subtitle,
      icon: 'shield',
      pct: parseInt(site.kpis.technicalHealth.value, 10) || 0,
      iconStyle: 'text-[#4bd27d] bg-[rgba(34,197,94,0.1)]',
    },
  ];

  const handleRefreshTelemetry = () => {
    setRefreshing(true);
    window.setTimeout(() => {
      setRefreshing(false);
      onNotify(`Refreshed ${site.isLiveConnected ? 'live' : 'sample'} telemetry for ${site.domain}.`);
    }, 420);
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
          </div>
          <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
            Search Growth Command Center
          </h1>
          <p className="mt-1 text-[13px] text-[var(--muted)]">
            Good morning, {firstName}. {site.isLiveConnected ? 'Live visibility' : 'Sample baseline'} for{' '}
            <span className="font-mono text-[var(--text)]">{site.domain}</span> across Google, AI engines, and {site.regionLabel}.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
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
            onClick={() => onNavigate('reports')}
            className="h-9 px-3.5 rounded-[9px] rp-btn-secondary inline-flex items-center gap-2 text-[12px] font-semibold whitespace-nowrap"
          >
            <FigmaIcon name="chart" size={14} />
            <span>Export report</span>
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

      {/* Score Hero (ScoreRing + Visibility Momentum) */}
      <section className="glass-card grid grid-cols-1 lg:grid-cols-[0.82fr_1.18fr] overflow-hidden">
        <div className="p-5 sm:p-6 border-b lg:border-b-0 lg:border-r border-[var(--line)] flex flex-col justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
            SEARCH GROWTH SCORE
          </span>
          <div className="flex items-center gap-5 mt-3.5">
            <ScoreRing value={scoreValue} label={scoreValue >= 80 ? 'Healthy' : scoreValue > 0 ? 'Growing' : 'Pending'} />
            <div className="max-w-[260px]">
              <span className="inline-block text-[12px] font-semibold text-[#39cb70] tabular-nums">
                ↗ {site.kpis.overallVisibility.delta}
              </span>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--muted)]">
                Strong momentum across search and AI discovery for {site.businessName}. Outperforming category baseline.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('aio-engine')}
                className="mt-2.5 inline-flex items-center gap-1.5 text-[12px] font-medium text-[#8ca3f3] hover:underline"
              >
                <span>View score breakdown</span>
                <FigmaIcon name="arrow" size={13} />
              </button>
            </div>
          </div>
        </div>

        <div className="p-5 sm:p-6 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="block text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
                VISIBILITY MOMENTUM
              </span>
              <b className="text-[16px] font-semibold text-[var(--text)] tabular-nums">
                {range === '90' ? '+24.6 points' : '+9.8 points'}
              </b>
            </div>
            <select
              aria-label="Visibility momentum range"
              value={range}
              onChange={(e) => setRange(e.target.value as '90' | '30')}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[11.5px] text-[var(--muted)] focus:outline-none"
            >
              <option value="90">Last 90 days</option>
              <option value="30">Last 30 days</option>
            </select>
          </div>
          <MiniLineChart className="w-full h-[126px] mt-2" gradientId="overviewMomentumFill" />
        </div>
      </section>

      {/* 5 KPI Cards */}
      <section aria-label="Key visibility metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {kpiCards.map((card, i) => (
          <article
            key={card.label}
            className="glass-card p-4 flex flex-col justify-between page-enter"
            style={{ animationDelay: `${i * 55}ms` }}
          >
            <div className="flex items-center justify-between">
              <span className={`w-7 h-7 rounded-[7px] grid place-items-center ${card.iconStyle}`}>
                <FigmaIcon name={card.icon} size={15} />
              </span>
              <span className="text-[11px] font-semibold text-[#39cb70] tabular-nums">{card.delta}</span>
            </div>
            <small className="mt-3 text-[11.5px] text-[var(--muted)]">{card.label}</small>
            <b className="mt-1 text-[22px] font-semibold tracking-[-0.04em] text-[var(--text)] tabular-nums">
              {card.value}
            </b>
            <div className="mt-2 h-[3px] rounded-full bg-[var(--line)] overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#5278ff] to-[#7c98ff] grow-bar-anim"
                style={{ width: `${Math.min(100, card.pct)}%` }}
              />
            </div>
            <p className="mt-2 text-[11px] text-[var(--muted-2)] truncate">{card.subtitle}</p>
          </article>
        ))}
      </section>

      {/* Search Performance Interactive Chart + AI Platform Breakdown */}
      <section className="grid grid-cols-1 lg:grid-cols-[1.5fr_0.9fr] gap-3">
        <article className="glass-card p-5 flex flex-col justify-between gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
                SEARCH PERFORMANCE
              </span>
              <h2 className="mt-1 text-[15px] font-semibold text-[var(--text)]">
                Visibility across discovery ({site.isLiveConnected ? 'Live' : 'Sample Data'})
              </h2>
            </div>
            <div className="flex items-center gap-4 text-[11px] text-[var(--muted)]">
              <span className="flex items-center gap-1.5">
                <i className="w-2 h-2 rounded-full bg-[#5278ff]" />
                Google Search
              </span>
              <span className="flex items-center gap-1.5">
                <i className="w-2 h-2 rounded-full bg-[#8b5cf6]" />
                AI Engines
              </span>
            </div>
          </div>

          <div className="relative pt-1">
            {hoveredIndex !== null && site.trends[hoveredIndex] && (
              <div className="mb-2 inline-flex items-center gap-3 px-2.5 py-1 rounded-md border border-[var(--line)] bg-[var(--elevated)] font-mono text-[11px]">
                <span className="text-[var(--muted)]">{site.trends[hoveredIndex].month}:</span>
                <span className="text-[#7894ff] tabular-nums">
                  Google {site.trends[hoveredIndex].google}%
                </span>
                <span className="text-[#a78bfa] tabular-nums">
                  AI {site.trends[hoveredIndex].ai}%
                </span>
              </div>
            )}

            <svg
              viewBox="0 0 600 190"
              className="w-full h-44 overflow-visible"
              role="img"
              aria-label="Organic and AI Search visibility trend chart"
            >
              <line x1="0" y1="30" x2="600" y2="30" stroke="var(--line)" strokeDasharray="4 4" />
              <line x1="0" y1="80" x2="600" y2="80" stroke="var(--line)" strokeDasharray="4 4" />
              <line x1="0" y1="130" x2="600" y2="130" stroke="var(--line)" strokeDasharray="4 4" />
              <line x1="0" y1="170" x2="600" y2="170" stroke="var(--line-strong)" />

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

              {site.trends.map((pt, i) => {
                const cx = xCoords[i];
                const gy = mapY(pt.google);
                const ay = mapY(pt.ai);
                const isLast = i === site.trends.length - 1;
                const isHovered = hoveredIndex === i;
                return (
                  <g
                    key={pt.month}
                    onMouseEnter={() => setHoveredIndex(i)}
                    onMouseLeave={() => setHoveredIndex(null)}
                    className="cursor-pointer"
                  >
                    <rect x={cx - 24} y={10} width={48} height={160} fill="transparent" />
                    {(isHovered || isLast) && (
                      <>
                        <circle cx={cx} cy={gy} r={isHovered ? 5 : 4} fill="#5278ff" />
                        <circle cx={cx} cy={ay} r={isHovered ? 5 : 4} fill="#8b5cf6" />
                      </>
                    )}
                    <text x={cx - 10} y="186" fill="var(--muted-2)" fontSize="10.5">
                      {pt.month}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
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
            {site.platforms.map((platform, idx) => (
              <div key={platform.name} className="grid grid-cols-[96px_1fr_44px] gap-2.5 items-center">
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
                    className="h-full rounded-full bg-gradient-to-r from-[#5278ff] to-[#8b5cf6] grow-bar-anim"
                    style={{ width: `${Math.round(platform.percent)}%` }}
                  />
                </div>
                <b className="text-[12px] font-semibold text-[var(--text)] text-right tabular-nums">
                  {platform.percent.toFixed(1)}%
                </b>
              </div>
            ))}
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

      {/* Priority Opportunities / Recent Activity & Competitor Comparison */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
        {/* Recent Findings & Priority Opportunities */}
        <article className="lg:col-span-6 glass-card p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
                PRIORITY OPPORTUNITIES
              </span>
              <h2 className="mt-1 text-[15px] font-semibold text-[var(--text)]">
                Recent findings &amp; actions
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('autopilot')}
              className="px-2.5 py-1 rounded-full bg-[rgba(82,120,255,0.12)] text-[#8da3f6] text-[11px] font-semibold hover:bg-[rgba(82,120,255,0.2)]"
            >
              Open AutoPilot →
            </button>
          </div>

          <div className="divide-y divide-[var(--line)]">
            {filteredFindings.map((finding, i) => (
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
            ))}
            {filteredFindings.length === 0 && (
              <div className="py-6 text-center text-[13px] text-[var(--muted-2)]">
                No findings match &ldquo;{searchQuery}&rdquo;.
              </div>
            )}
          </div>
        </article>

        {/* Competitor Comparison Glass Table */}
        <article className="lg:col-span-6 glass-card p-5">
          <div className="flex items-center justify-between mb-3">
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
                COMPETITIVE BENCHMARK
              </span>
              <h2 className="mt-1 text-[15px] font-semibold text-[var(--text)]">
                Competitor comparison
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
                  <th className="py-2 pr-3 font-medium">Domain</th>
                  <th className="py-2 px-3 font-medium">Google</th>
                  <th className="py-2 px-3 font-medium">AI Rate</th>
                  <th className="py-2 pl-3 font-medium">Local</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {filteredCompetitors.map((row) => (
                  <tr
                    key={row.domain}
                    className={row.isSelf ? 'bg-[rgba(82,120,255,0.08)]' : ''}
                  >
                    <td
                      className={`py-2.5 pr-3 font-mono text-[12px] ${
                        row.isSelf ? 'text-[#8da6ff] font-semibold' : 'text-[var(--text)]'
                      }`}
                    >
                      {row.domain}
                    </td>
                    <td className="py-2.5 px-3 text-[12.5px] text-[var(--muted)] tabular-nums">
                      {row.google}
                    </td>
                    <td className="py-2.5 px-3 text-[12.5px] text-[var(--muted)] tabular-nums">
                      {row.aiRate}
                    </td>
                    <td className="py-2.5 pl-3 text-[12.5px] text-[var(--muted)] tabular-nums">
                      {row.local}
                    </td>
                  </tr>
                ))}
                {filteredCompetitors.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-[13px] text-[var(--muted-2)]">
                      No matching competitor domains found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </article>
      </section>
    </div>
  );
};
