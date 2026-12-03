'use client';

import React, { useState } from 'react';
import { CompetitorRow, WebsiteProfile } from '../../types/rankpilot';
import { EngineHeaderBanner, FigmaIcon, MiniBarsChart } from '../ui/FigmaPrimitives';

interface CompetitorsViewProps {
  site: WebsiteProfile;
  onAddCompetitor: (domain: string) => void;
  onOpenContentStudio: (topic: string) => void;
}

export const CompetitorsView: React.FC<CompetitorsViewProps> = ({
  site,
  onAddCompetitor,
  onOpenContentStudio,
}) => {
  const [domainInput, setDomainInput] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = domainInput.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (!cleaned || !cleaned.includes('.')) {
      setErrorMsg('Enter a valid competitor domain (e.g. apolloclinic.com)');
      return;
    }
    setErrorMsg('');
    onAddCompetitor(cleaned);
    setDomainInput('');
  };

  const citationGaps = [
    {
      query: 'Clear aligners EMI & pricing comparison Bengaluru',
      winner: site.competitors[1]?.domain ?? 'clovedental.in',
      gapReason: 'Rival uses FAQPage JSON-LD and upfront cost range table.',
    },
    {
      query: 'Same-day dental implant recovery protocol India',
      winner: site.competitors[2]?.domain ?? 'sabkadentist.in',
      gapReason: 'Missing structured timeline & clinician credential markup.',
    },
  ];

  return (
    <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
      <div>
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
          <span>Growth Engines</span>
          <FigmaIcon name="chevron" size={11} />
          <span>Competitor Intelligence</span>
        </div>
        <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
          Competitor Intelligence
        </h1>
        <p className="mt-1 text-[13px] text-[var(--muted)]">
          Benchmark <span className="font-mono text-[var(--text)]">{site.domain}</span> across Google Search, AI answer citations, schema coverage, and local packs.
        </p>
      </div>

      <EngineHeaderBanner
        icon="users"
        kicker="Market Signal Analysis"
        title={`Competitive matrix for ${site.domain}`}
        subtitle={`Tracking ${site.competitors.length} domains across organic, AI citation, and schema signals`}
        isLiveConnected={site.isLiveConnected}
      />

      <section className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {[
          { label: 'Share of Search', val: '24%', delta: '+2.8% vs last month', bars: [34, 42, 48, 52, 59, 64, 70, 76] },
          { label: 'Content & Citation Gaps', val: '41', delta: '2 high-priority gaps', bars: [82, 74, 68, 60, 54, 48, 44, 41] },
          { label: 'Tracked Domains', val: `${site.competitors.length}`, delta: 'Active benchmarking', bars: [40, 50, 60, 70, 70, 80, 90, 90] },
        ].map((stat) => (
          <article key={stat.label} className="glass-card relative overflow-hidden p-4 sm:p-5 h-[126px] flex flex-col justify-between">
            <span className="text-[12px] text-[var(--muted)]">{stat.label}</span>
            <div>
              <b className="block text-[26px] font-semibold tracking-[-0.04em] text-[var(--text)] tabular-nums leading-none">
                {stat.val}
              </b>
              <em className="mt-1.5 inline-block text-[11px] not-italic font-medium text-[#39cb70]">
                {stat.delta}
              </em>
            </div>
            <div className="absolute right-4 bottom-4 w-[40%]">
              <MiniBarsChart heights={stat.bars} className="h-[52px]" />
            </div>
          </article>
        ))}
      </section>

      <form
        onSubmit={handleAdd}
        className="glass-card p-3.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
      >
        <input
          type="text"
          value={domainInput}
          onChange={(e) => setDomainInput(e.target.value)}
          placeholder="Add rival domain to track (e.g. parthadental.com)"
          className="flex-1 h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[12.5px] text-[var(--text)] placeholder:text-[var(--muted-2)] focus:border-[#5278ff] focus:outline-none"
        />
        <button
          type="submit"
          className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold whitespace-nowrap"
        >
          Add Competitor
        </button>
      </form>
      {errorMsg && <p className="text-[12px] text-[#fca5a5] -mt-2">{errorMsg}</p>}

      <div className="glass-card overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
              <th className="px-4 py-3 font-medium">Domain</th>
              <th className="px-4 py-3 font-medium">Google Visibility</th>
              <th className="px-4 py-3 font-medium">AI Mention Rate</th>
              <th className="px-4 py-3 font-medium">Local Pack</th>
              <th className="px-4 py-3 font-medium">Schema</th>
              <th className="px-4 py-3 font-medium">Authority</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--line)]">
            {site.competitors.map((row: CompetitorRow) => (
              <tr
                key={row.domain}
                className={row.isSelf ? 'bg-[rgba(82,120,255,0.08)]' : 'hover:bg-[var(--glass-hover)]'}
              >
                <td className={`px-4 py-3 font-mono text-[12.5px] ${row.isSelf ? 'text-[#8da6ff] font-semibold' : 'text-[var(--text)]'}`}>
                  {row.domain}
                </td>
                <td className="px-4 py-3 text-[12.5px] text-[var(--muted)] tabular-nums">{row.google}</td>
                <td className="px-4 py-3 text-[12.5px] text-[var(--muted)] tabular-nums">{row.aiRate}</td>
                <td className="px-4 py-3 text-[12.5px] text-[var(--muted)] tabular-nums">{row.local}</td>
                <td className="px-4 py-3 text-[12.5px] text-[var(--muted)] tabular-nums">{row.schemaCoverage}</td>
                <td className="px-4 py-3 font-mono text-[12.5px] text-[var(--text)] tabular-nums">{row.domainAuthority}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Gap Analysis */}
      <div className="flex flex-col gap-3">
        <h2 className="text-[16px] font-semibold text-[var(--text)]">AI Citation &amp; Content Gaps</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {citationGaps.map((gap) => (
            <article
              key={gap.query}
              className="glass-card p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <span className="font-mono text-[11px] font-semibold text-[#a78bfa]">
                  Winner: {gap.winner}
                </span>
                <h3 className="mt-1 text-[15px] font-semibold text-[var(--text)]">{gap.query}</h3>
                <p className="mt-1.5 text-[12.5px] text-[var(--muted)] leading-relaxed">{gap.gapReason}</p>
              </div>
              <button
                type="button"
                onClick={() => onOpenContentStudio(gap.query)}
                className="self-start h-8 px-3.5 rounded-lg border border-[#5278ff] text-[#8da6ff] text-[12px] font-medium hover:bg-[rgba(82,120,255,0.12)]"
              >
                Close Gap in Content Studio →
              </button>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
};
