'use client';

import React from 'react';
import type { NavSectionId } from '../../types/rankpilot';
import { FigmaIcon } from '../ui/FigmaPrimitives';

interface SpecializedEnginesSectionProps {
  onExploreEngine: (section: NavSectionId) => void;
}

interface EngineCardSpec {
  id: NavSectionId;
  index: string;
  title: string;
  focus: string;
  description: string;
  accentHex: string;
  glowBg: string;
  renderIcon: () => React.ReactNode;
}

const SPECIALIZED_ENGINES: EngineCardSpec[] = [
  {
    id: 'seo-engine',
    index: '01',
    title: 'SEO Engine',
    focus: 'Crawl & Vitals',
    description:
      'Technical health, indexing, metadata, Core Web Vitals and crawl diagnostics.',
    accentHex: '#60a5fa',
    glowBg: 'rgba(82, 120, 255, 0.14)',
    renderIcon: () => (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 3v18h18" />
        <path d="m7 14 4-4 3 3 6-7" />
        <circle cx="20" cy="6" r="1.5" fill="currentColor" stroke="none" />
      </svg>
    ),
  },
  {
    id: 'aeo-engine',
    index: '02',
    title: 'AEO Engine',
    focus: 'Answer Intent',
    description:
      'Question intent, featured snippets and structured answer opportunities.',
    accentHex: '#38bdf8',
    glowBg: 'rgba(56, 189, 248, 0.14)',
    renderIcon: () => (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="12" r="4.5" />
        <path d="M12 3v2M12 19v2M3 12h2M19 12h2" />
      </svg>
    ),
  },
  {
    id: 'geo-engine',
    index: '03',
    title: 'GEO Engine',
    focus: 'AI Citations',
    description:
      'Brand mentions, citations and recommendations across AI platforms.',
    accentHex: '#22d3ee',
    glowBg: 'rgba(34, 211, 238, 0.14)',
    renderIcon: () => (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="8.5" />
        <ellipse cx="12" cy="12" rx="3.8" ry="8.5" />
        <path d="M3.8 9.5h16.4M3.8 14.5h16.4" />
      </svg>
    ),
  },
  {
    id: 'aio-engine',
    index: '04',
    title: 'AIO Engine',
    focus: 'Unified Orchestration',
    description:
      'Coordinated optimization across search, answer and generative engines.',
    accentHex: '#818cf8',
    glowBg: 'rgba(129, 140, 248, 0.14)',
    renderIcon: () => (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polygon points="12 2 20 7 20 17 12 22 4 17 4 7 12 2" />
        <path d="M12 22V12M20 7l-8 5-8-5" />
      </svg>
    ),
  },
  {
    id: 'local-seo',
    index: '05',
    title: 'Local SEO',
    focus: 'Maps & NAP',
    description:
      'Profiles, rankings, reviews, NAP consistency and location performance.',
    accentHex: '#34d399',
    glowBg: 'rgba(52, 211, 153, 0.14)',
    renderIcon: () => (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 21s-6-5.2-6-10.2a6 6 0 1 1 12 0C18 15.8 12 21 12 21Z" />
        <circle cx="12" cy="10.5" r="2.2" />
      </svg>
    ),
  },
  {
    id: 'competitors',
    index: '06',
    title: 'Competitor Intelligence',
    focus: 'Share & Gaps',
    description:
      'Keyword, content, citation and visibility gaps.',
    accentHex: '#a78bfa',
    glowBg: 'rgba(167, 139, 250, 0.14)',
    renderIcon: () => (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 12 17.5 6.5" />
        <circle cx="12" cy="12" r="2" />
        <path d="M7.5 16.5a6.5 6.5 0 0 1 0-9" />
      </svg>
    ),
  },
  {
    id: 'content-studio',
    index: '07',
    title: 'Content Studio',
    focus: 'Briefs & Schema',
    description:
      'Evidence-led briefs, articles, FAQs and structured data.',
    accentHex: '#c084fc',
    glowBg: 'rgba(192, 132, 252, 0.14)',
    renderIcon: () => (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" />
        <path d="M14 3v5h5" />
        <path d="M9 13h6M9 17h4" />
      </svg>
    ),
  },
  {
    id: 'autopilot',
    index: '08',
    title: 'AutoPilot',
    focus: 'Approve & Rollback',
    description:
      'Review, approve, publish, verify and roll back optimization changes.',
    accentHex: '#38bdf8',
    glowBg: 'rgba(56, 189, 248, 0.16)',
    renderIcon: () => (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M13 2 4.5 13.5H11l-1 8.5 8.5-11.5H12Z" />
      </svg>
    ),
  },
];

export const SpecializedEnginesSection: React.FC<SpecializedEnginesSectionProps> = ({
  onExploreEngine,
}) => {
  return (
    <section id="solutions" className="relative py-20 lg:py-24">
      {/* Subtle Ambient Section Backlight */}
      <div
        className="pointer-events-none absolute inset-x-0 top-10 mx-auto h-[380px] max-w-[960px] opacity-40 blur-[120px]"
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(82, 120, 255, 0.18), rgba(139, 92, 246, 0.1) 50%, transparent 75%)',
        }}
        aria-hidden="true"
      />

      <div className="shell relative z-10">
        {/* Section Heading */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-12">
          <div className="max-w-[660px]">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#7c97ff] mb-3">
              Specialized Engines
            </p>
            <h2 className="text-[32px] sm:text-[42px] lg:text-[44px] font-semibold leading-[1.08] tracking-[-0.04em] text-[#f8fafc] [text-wrap:balance]">
              One Platform. Eight Specialized Engines.
            </h2>
          </div>
          <p className="max-w-[420px] text-[15px] leading-[1.68] text-[#929cb3]">
            Purpose-built intelligence for every way customers discover, evaluate, and choose your brand.
          </p>
        </div>

        {/* 4-Column Desktop Grid of 8 Interactive Engine Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {SPECIALIZED_ENGINES.map((engine) => (
            <button
              key={engine.id}
              type="button"
              onClick={() => onExploreEngine(engine.id)}
              className="group relative text-left rounded-[16px] border border-[rgba(148,163,184,0.14)] bg-gradient-to-b from-[rgba(17,24,46,0.78)] to-[rgba(10,15,30,0.88)] p-6 min-h-[248px] flex flex-col justify-between overflow-hidden transition-all duration-200 hover:-translate-y-1 hover:border-[rgba(108,142,255,0.42)] hover:shadow-[0_22px_50px_rgba(2,6,23,0.65),0_0_32px_rgba(82,120,255,0.12)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5278ff]"
            >
              {/* Top Specular Edge Highlight */}
              <span
                className="pointer-events-none absolute inset-x-6 top-0 h-px opacity-0 group-hover:opacity-100 transition-opacity duration-200"
                style={{
                  background: `linear-gradient(90deg, transparent, ${engine.accentHex}, transparent)`,
                }}
                aria-hidden="true"
              />

              {/* Subtle Radial Hover Illumination */}
              <span
                className="pointer-events-none absolute -top-16 -right-16 w-40 h-40 rounded-full opacity-0 group-hover:opacity-100 transition-opacity duration-300 blur-2xl"
                style={{ background: engine.glowBg }}
                aria-hidden="true"
              />

              <div className="relative z-10 w-full">
                <div className="flex items-center justify-between gap-3">
                  <span
                    className="w-10 h-10 rounded-[11px] border border-[rgba(148,163,184,0.18)] grid place-items-center transition-transform duration-200 group-hover:scale-105"
                    style={{
                      background: engine.glowBg,
                      color: engine.accentHex,
                      boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.14)',
                    }}
                  >
                    {engine.renderIcon()}
                  </span>

                  <span className="text-[11px] font-mono text-[#64748b] tabular-nums">
                    {engine.index} · {engine.focus}
                  </span>
                </div>

                <h3 className="mt-6 text-[17px] font-semibold tracking-[-0.02em] text-white group-hover:text-[#e0e7ff] transition-colors">
                  {engine.title}
                </h3>
                <p className="mt-2.5 text-[13px] leading-[1.64] text-[#8b98b2]">
                  {engine.description}
                </p>
              </div>

              <div className="relative z-10 mt-6 pt-4 border-t border-[rgba(148,163,184,0.1)] flex items-center justify-between text-[12.5px] font-medium">
                <span
                  className="transition-colors"
                  style={{ color: '#9ab0ff' }}
                >
                  Explore Engine
                </span>
                <span className="w-6 h-6 rounded-full border border-[rgba(148,163,184,0.16)] bg-[rgba(255,255,255,0.03)] grid place-items-center text-[#9ab0ff] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:border-[rgba(82,120,255,0.45)] group-hover:bg-[rgba(82,120,255,0.16)]">
                  <FigmaIcon name="arrow" size={13} />
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
};
