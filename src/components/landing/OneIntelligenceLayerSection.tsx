'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { NavSectionId } from '../../types/rankpilot';
import { FigmaIcon } from '../ui/FigmaPrimitives';
import { PlatformLogo } from '../ui/PlatformLogo';
import { EarthCommandCanvas } from './EarthCommandCanvas';

interface OneIntelligenceLayerSectionProps {
  onOpenDashboard: (section: NavSectionId) => void;
}

const SEARCH_SURFACES: {
  name: string;
  label: string;
  share: number;
  delta: string;
  accent: string;
}[] = [
  { name: 'Google', label: 'Google Search', share: 78, delta: '+6.2%', accent: '#60a5fa' },
  { name: 'ChatGPT', label: 'ChatGPT', share: 72, delta: '+14.0%', accent: '#19c37d' },
  { name: 'Gemini', label: 'Gemini', share: 69, delta: '+11.4%', accent: '#a78bfa' },
  { name: 'Perplexity', label: 'Perplexity', share: 66, delta: '+9.0%', accent: '#22d3ee' },
];

const AI_RECOMMENDATIONS: {
  idx: string;
  title: string;
  confidence: number;
  scope: string;
  section: NavSectionId;
}[] = [
  {
    idx: '01',
    title: 'Strengthen entity signals',
    confidence: 94,
    scope: '8 pages',
    section: 'seo-strategy',
  },
  {
    idx: '02',
    title: 'Expand answer coverage',
    confidence: 87,
    scope: '14 queries',
    section: 'aeo-engine',
  },
];

function useAnimatedNumber(
  target: number,
  active: boolean,
  reducedMotion: boolean,
  durationMs = 800
): number {
  const [value, setValue] = useState(target);
  const animatedOnceRef = useRef(false);

  useEffect(() => {
    if (reducedMotion || !active || animatedOnceRef.current) {
      setValue(target);
      return;
    }
    animatedOnceRef.current = true;

    let rafId = 0;
    const startVal = target * 0.65;
    const start = performance.now();
    const step = (now: number) => {
      const progress = Math.min((now - start) / durationMs, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(startVal + (target - startVal) * eased);
      if (progress < 1) {
        rafId = requestAnimationFrame(step);
      }
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [target, active, reducedMotion, durationMs]);

  return value;
}

export const OneIntelligenceLayerSection: React.FC<OneIntelligenceLayerSectionProps> = ({
  onOpenDashboard,
}) => {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [inView, setInView] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { threshold: 0.15 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const visibilityPct = useAnimatedNumber(71.4, inView, reducedMotion, 850);
  const growthPct = useAnimatedNumber(11.6, inView, reducedMotion, 850);
  const confA = useAnimatedNumber(94, inView, reducedMotion, 750);
  const confB = useAnimatedNumber(87, inView, reducedMotion, 850);
  const pendingCount = Math.round(useAnimatedNumber(6, inView, reducedMotion, 600));

  return (
    <section
      ref={sectionRef}
      id="platform"
      className="relative py-20 lg:py-28 overflow-hidden"
    >
      {/* Atmospheric Midnight Navy Lighting */}
      <div
        className="pointer-events-none absolute inset-x-0 top-12 mx-auto h-[520px] max-w-[1120px] rounded-full opacity-60 blur-[110px]"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(82, 120, 255, 0.22), rgba(139, 92, 246, 0.12) 45%, transparent 72%)',
        }}
        aria-hidden="true"
      />

      <div className="shell relative z-10">
        {/* Section Header */}
        <div className="max-w-[740px]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#7c97ff] mb-3">
            One Intelligence Layer
          </p>
          <h2 className="text-[32px] sm:text-[42px] lg:text-[48px] font-semibold leading-[1.08] tracking-[-0.04em] text-[#f8fafc] [text-wrap:balance]">
            One Intelligence Layer.{' '}
            <span className="bg-gradient-to-r from-[#38bdf8] via-[#6b8cff] to-[#a78bfa] bg-clip-text text-transparent">
              Infinite Discoverability.
            </span>
          </h2>
          <p className="mt-4 text-[17px] font-medium text-[#cbd5e1] tracking-[-0.015em]">
            The operating system for modern search growth.
          </p>
          <p className="mt-2.5 max-w-[600px] text-[15px] leading-[1.68] text-[#929cb3]">
            Unify traditional SEO and AI discovery signals. Citevy AI turns fragmented telemetry into a precise, prioritized growth plan.
          </p>
        </div>

        {/* Global Command Center Stage: 3D Earth Centerpiece + 3 Coordinated Floating Glass Panels */}
        <div className="mt-12 relative rounded-[20px] border border-[rgba(148,163,184,0.14)] bg-gradient-to-b from-[rgba(13,19,38,0.88)] via-[rgba(9,14,29,0.94)] to-[rgba(8,11,22,0.98)] p-4 sm:p-6 lg:p-7 shadow-[0_32px_90px_rgba(2,6,23,0.72),inset_0_1px_0_rgba(255,255,255,0.06)] overflow-hidden">
          {/* Subtle Architectural Grid Backdrop */}
          <div
            className="pointer-events-none absolute inset-0 opacity-[0.18]"
            style={{
              backgroundImage:
                'radial-gradient(rgba(148, 163, 184, 0.24) 1px, transparent 1px)',
              backgroundSize: '28px 28px',
              maskImage: 'radial-gradient(circle at 50% 50%, black 35%, transparent 82%)',
              WebkitMaskImage:
                'radial-gradient(circle at 50% 50%, black 35%, transparent 82%)',
            }}
            aria-hidden="true"
          />

          <div className="relative z-10 grid grid-cols-1 lg:grid-cols-[310px_minmax(0,1fr)_320px] xl:grid-cols-[328px_minmax(0,1fr)_336px] gap-5 lg:gap-6 items-center">
            {/* PANEL A: Search Intelligence (Left Floating Glass Panel) */}
            <article className="order-2 lg:order-1 rounded-[16px] border border-[rgba(148,163,184,0.16)] bg-[rgba(14,20,39,0.84)] p-5 shadow-[0_20px_50px_rgba(2,6,23,0.48),inset_0_1px_0_rgba(255,255,255,0.06)] transition-all duration-200 hover:border-[rgba(82,120,255,0.38)]">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-[9px] border border-[rgba(56,189,248,0.28)] bg-[rgba(56,189,248,0.1)] text-[#38bdf8] grid place-items-center">
                    <FigmaIcon name="globe" size={16} />
                  </span>
                  <div>
                    <h3 className="text-[16px] font-semibold tracking-[-0.02em] text-white">
                      Search Intelligence
                    </h3>
                    <p className="text-[11px] text-[#7c89a0]">
                      Illustrative sample signals
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#7dd3fc]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#22d3ee]" />
                  Sample
                </span>
              </div>

              {/* Surface Readouts */}
              <div className="mt-4 space-y-2.5">
                {SEARCH_SURFACES.map((surface) => (
                  <button
                    key={surface.name}
                    type="button"
                    onClick={() => onOpenDashboard('geo-engine')}
                    className="w-full text-left rounded-[10px] border border-[rgba(148,163,184,0.1)] bg-[rgba(255,255,255,0.025)] px-3 py-2.5 hover:border-[rgba(82,120,255,0.34)] hover:bg-[rgba(255,255,255,0.045)] transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2 text-[12.5px]">
                      <span className="inline-flex items-center gap-2.5 font-medium text-[#e2e8f0]">
                        <PlatformLogo name={surface.name} size={15} />
                        <span>{surface.label}</span>
                      </span>
                      <span className="text-[11.5px] font-medium text-[#4ade80] tabular-nums">
                        {surface.delta}
                      </span>
                    </div>
                    <div className="mt-2 h-1 w-full rounded-full bg-[rgba(148,163,184,0.12)] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-transform duration-700 ease-out origin-left"
                        style={{
                          width: `${surface.share}%`,
                          transform: inView || reducedMotion ? 'scaleX(1)' : 'scaleX(0.7)',
                          background: surface.accent,
                          opacity: 0.85,
                        }}
                      />
                    </div>
                  </button>
                ))}
              </div>

              {/* Sample AI Visibility KPI Strip */}
              <div className="mt-4 pt-4 border-t border-[rgba(148,163,184,0.12)] flex items-end justify-between gap-3">
                <div>
                  <span className="block text-[11px] text-[#7c89a0]">
                    Sample AI visibility
                  </span>
                  <strong className="mt-0.5 block text-[26px] leading-none font-semibold tracking-[-0.03em] text-white tabular-nums">
                    {visibilityPct.toFixed(1)}%
                  </strong>
                </div>
                <div className="text-right">
                  <span className="block text-[11px] text-[#7c89a0]">
                    Sample growth
                  </span>
                  <strong className="mt-0.5 block text-[16px] leading-none font-semibold text-[#4ade80] tabular-nums">
                    +{growthPct.toFixed(1)}%
                  </strong>
                </div>
              </div>
            </article>

            {/* MAIN CENTERPIECE: Interactive 3D Earth + Orbiting Satellite */}
            <div className="order-1 lg:order-2 relative flex flex-col items-center justify-center min-h-[360px] sm:min-h-[440px] lg:min-h-[540px]">
              {/* Soft Orbit Floor Halo */}
              <div
                className="pointer-events-none absolute inset-4 rounded-full"
                style={{
                  background:
                    'radial-gradient(circle at 50% 50%, rgba(56, 189, 248, 0.14) 0%, rgba(82, 120, 255, 0.08) 42%, transparent 72%)',
                }}
                aria-hidden="true"
              />

              <div className="w-full h-[360px] sm:h-[440px] lg:h-[540px] relative z-10">
                <EarthCommandCanvas />
              </div>

              {/* Quiet Spatial Caption Below Orbit (non-overlapping) */}
              <div className="relative z-10 mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11.5px] text-[#7c89a0]">
                <span>Global AI Discovery Telemetry</span>
                <span aria-hidden="true">·</span>
                <span>12 Active Signal Nodes</span>
                <span aria-hidden="true">·</span>
                <span>Drag globe to inspect</span>
              </div>
            </div>

            {/* RIGHT STACK: Panel B (AI Recommendations) + Panel C (Controlled AutoPilot) */}
            <div className="order-3 flex flex-col gap-5">
              {/* PANEL B: AI Recommendations */}
              <article className="rounded-[16px] border border-[rgba(148,163,184,0.16)] bg-[rgba(14,20,39,0.84)] p-5 shadow-[0_20px_50px_rgba(2,6,23,0.48),inset_0_1px_0_rgba(255,255,255,0.06)] transition-all duration-200 hover:border-[rgba(139,92,246,0.4)]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-[9px] border border-[rgba(139,92,246,0.28)] bg-[rgba(139,92,246,0.12)] text-[#a78bfa] grid place-items-center">
                      <FigmaIcon name="spark" size={16} />
                    </span>
                    <div>
                      <h3 className="text-[16px] font-semibold tracking-[-0.02em] text-white">
                        AI Recommendations
                      </h3>
                      <p className="text-[11px] text-[#7c89a0]">
                        Evidence-backed priorities
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex flex-col gap-2.5">
                  {AI_RECOMMENDATIONS.map((rec, idx) => {
                    const displayConf = Math.round(idx === 0 ? confA : confB);
                    return (
                      <button
                        key={rec.idx}
                        type="button"
                        onClick={() => onOpenDashboard(rec.section)}
                        className="w-full text-left rounded-[11px] border border-[rgba(148,163,184,0.12)] bg-[rgba(255,255,255,0.025)] p-3.5 hover:border-[rgba(139,92,246,0.4)] hover:bg-[rgba(255,255,255,0.045)] transition-colors group"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] font-mono font-semibold text-[#a78bfa]">
                                {rec.idx}
                              </span>
                              <span className="text-[13.5px] font-medium text-white group-hover:text-[#ddd6fe] transition-colors truncate">
                                {rec.title}
                              </span>
                            </div>
                            <p className="mt-1 text-[11.5px] text-[#7c89a0] tabular-nums">
                              {displayConf}% confidence · {rec.scope}
                            </p>
                          </div>
                          <span className="text-[13px] font-semibold text-[#c4b5fd] tabular-nums shrink-0">
                            {displayConf}%
                          </span>
                        </div>
                        <div className="mt-2.5 h-1 w-full rounded-full bg-[rgba(148,163,184,0.12)] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#5278ff] to-[#a78bfa] transition-transform duration-700 ease-out origin-left"
                            style={{
                              width: `${rec.confidence}%`,
                              transform: inView || reducedMotion ? 'scaleX(1)' : 'scaleX(0.7)',
                            }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </article>

              {/* PANEL C: Controlled AutoPilot */}
              <article className="rounded-[16px] border border-[rgba(148,163,184,0.16)] bg-[rgba(14,20,39,0.84)] p-5 shadow-[0_20px_50px_rgba(2,6,23,0.48),inset_0_1px_0_rgba(255,255,255,0.06)] transition-all duration-200 hover:border-[rgba(34,211,238,0.38)]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-[9px] border border-[rgba(34,211,238,0.28)] bg-[rgba(34,211,238,0.1)] text-[#22d3ee] grid place-items-center">
                      <FigmaIcon name="bolt" size={16} />
                    </span>
                    <div>
                      <h3 className="text-[16px] font-semibold tracking-[-0.02em] text-white">
                        Controlled AutoPilot
                      </h3>
                      <p className="text-[11px] text-[#7c89a0]">
                        Governed deployment loop
                      </p>
                    </div>
                  </div>
                </div>

                {/* Analyze -> Optimize -> Verify Pipeline */}
                <div className="mt-4 rounded-[10px] border border-[rgba(148,163,184,0.12)] bg-[rgba(255,255,255,0.02)] px-3 py-2.5 flex items-center justify-between text-[11.5px] font-medium">
                  <span className="inline-flex items-center gap-1.5 text-[#4ade80] whitespace-nowrap shrink-0">
                    <FigmaIcon name="check" size={13} />
                    Analyze
                  </span>
                  <div
                    className={`flex-1 h-px mx-2.5 bg-[rgba(148,163,184,0.2)] relative overflow-hidden ${
                      reducedMotion ? '' : 'pipeline-track'
                    }`}
                  />
                  <span className="inline-flex items-center gap-1.5 text-[#9eb5ff] whitespace-nowrap shrink-0">
                    <FigmaIcon name="spark" size={13} />
                    Optimize
                  </span>
                  <div
                    className={`flex-1 h-px mx-2.5 bg-[rgba(148,163,184,0.2)] relative overflow-hidden ${
                      reducedMotion ? '' : 'pipeline-track'
                    }`}
                  />
                  <span className="inline-flex items-center gap-1.5 text-[#38bdf8] whitespace-nowrap shrink-0">
                    <FigmaIcon name="shield" size={13} />
                    Verify
                  </span>
                </div>

                {/* Queue Summary */}
                <div className="mt-3.5 rounded-[11px] border border-[rgba(34,197,94,0.2)] bg-[rgba(34,197,94,0.05)] p-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-white tabular-nums">
                      {pendingCount} changes awaiting approval
                    </p>
                    <p className="text-[11.5px] text-[#94a3b8] mt-0.5">
                      Approval hash &amp; pre-publish verification ready
                    </p>
                  </div>
                  <span className="text-[20px] font-semibold text-[#4ade80] tabular-nums shrink-0">
                    {pendingCount}
                  </span>
                </div>

                {/* Connected Action Controls */}
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => onOpenDashboard('autopilot')}
                    className="h-9 px-3 rounded-[9px] border border-[rgba(82,120,255,0.34)] bg-[rgba(82,120,255,0.14)] hover:bg-[rgba(82,120,255,0.24)] text-[12px] font-medium text-[#dbeafe] inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <FigmaIcon name="code" size={13} />
                    <span>Inspect diffs</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenDashboard('autopilot')}
                    className="h-9 px-3 rounded-[9px] border border-[rgba(148,163,184,0.2)] bg-[rgba(255,255,255,0.03)] hover:bg-[rgba(255,255,255,0.07)] text-[12px] font-medium text-[#e2e8f0] inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <FigmaIcon name="refresh" size={13} />
                    <span>Rollback snapshots</span>
                  </button>
                </div>
              </article>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
