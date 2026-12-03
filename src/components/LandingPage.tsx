'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { PLAN_TIERS } from '../data/mockData';
import { BRAND } from '../config/brand';
import { NavSectionId, PlanTierId } from '../types/rankpilot';
import {
  BrandLogo,
  FigmaIcon,
  FigmaIconName,
  MiniLineChart,
  ScoreRing,
} from './ui/FigmaPrimitives';

interface LandingPageProps {
  onOpenAuth?: (mode: 'signin' | 'signup', planId?: PlanTierId) => void;
  onOpenDashboard?: (section?: NavSectionId) => void;
  onRunAuditDomain?: (domain: string) => void;
}

const ENGINES: {
  id: NavSectionId;
  icon: FigmaIconName;
  title: string;
  description: string;
}[] = [
  {
    id: 'seo-engine',
    icon: 'chart',
    title: 'SEO Engine',
    description:
      'Technical health, indexing, metadata, Core Web Vitals, and crawl diagnostics in one autonomous workspace.',
  },
  {
    id: 'aeo-engine',
    icon: 'target',
    title: 'AEO Engine',
    description:
      'Discover question intent, featured snippet paths, and structured answer opportunities.',
  },
  {
    id: 'geo-engine',
    icon: 'globe',
    title: 'GEO Engine',
    description:
      'Track where your brand is mentioned, cited, and recommended across AI discovery platforms.',
  },
  {
    id: 'aio-engine',
    icon: 'spark',
    title: 'AIO Engine',
    description:
      'Coordinate optimization signals across search, answer, and generative engines.',
  },
  {
    id: 'local-seo',
    icon: 'location',
    title: 'Local SEO',
    description:
      'Manage profiles, rankings, reviews, NAP consistency, and location performance.',
  },
  {
    id: 'competitors',
    icon: 'users',
    title: 'Competitor Intelligence',
    description:
      'Expose keyword, content, citation, and visibility gaps before competitors capitalize.',
  },
  {
    id: 'content-studio',
    icon: 'content',
    title: 'Content Studio',
    description:
      'Create evidence-led briefs, articles, FAQs, and schema optimized for human and AI discovery.',
  },
  {
    id: 'autopilot',
    icon: 'bolt',
    title: 'AutoPilot',
    description:
      'Review, approve, publish, verify, and roll back optimization changes with complete control.',
  },
];

const PLATFORM_STRIP = [
  { name: 'Google', dot: '#7c8cb5' },
  { name: 'Bing', dot: '#7c8cb5' },
  { name: 'ChatGPT', dot: '#19c37d' },
  { name: 'Claude', dot: '#d4a35b' },
  { name: 'Perplexity', dot: '#4f8cff' },
  { name: 'Gemini', dot: '#b17bfa' },
  { name: 'Copilot', dot: '#41a2ee' },
  { name: 'You.com', dot: '#e8e8e8' },
];

const FAQS = [
  {
    q: 'How does Citevy AI measure AI visibility?',
    a: 'Citevy AI combines verified first-party data with observed search and AI discovery signals across ChatGPT, Perplexity, Gemini, and Claude, presenting confidence and source citations for each insight.',
  },
  {
    q: 'Can I control what AutoPilot publishes?',
    a: 'Yes. Every proposed metadata, schema, robots.txt, or content change enters Awaiting Approval with a before/after diff and confidence score. Nothing publishes without your approval, and every change supports one-click rollback.',
  },
  {
    q: 'Does Citevy AI replace my existing SEO tools?',
    a: 'Citevy AI unifies technical SEO crawling, Answer Engine Optimization (AEO), Generative Engine visibility (GEO), AI Optimization (AIO), Local SEO, and execution into a single operating layer.',
  },
  {
    q: 'Which integrations are supported?',
    a: 'Citevy AI integrates with Google Search Console, Google Analytics 4, Google Business Profile, WordPress, Shopify, and Webflow. Preview workspaces label unlinked telemetry clearly as Sample Data.',
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({
  onOpenAuth,
  onOpenDashboard,
  onRunAuditDomain,
}) => {
  const router = useRouter();
  const [openFaq, setOpenFaq] = useState<number>(0);
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [auditDomain, setAuditDomain] = useState('koradental.in');
  const [auditError, setAuditError] = useState('');

  const handleOpenAuth = (mode: 'signin' | 'signup', planId?: PlanTierId) => {
    if (onOpenAuth) {
      onOpenAuth(mode, planId);
      return;
    }
    const params = new URLSearchParams({ mode });
    if (planId) params.set('plan', planId);
    router.push(`/auth?${params.toString()}`);
  };

  const handleOpenDashboard = (section?: NavSectionId) => {
    if (onOpenDashboard) {
      onOpenDashboard(section);
      return;
    }
    const params = new URLSearchParams({ preview: 'sample' });
    if (section && section !== 'overview') params.set('section', section);
    router.push(`/dashboard?${params.toString()}`);
  };

  const handleRunAuditDomain = (domain: string) => {
    if (onRunAuditDomain) {
      onRunAuditDomain(domain);
      return;
    }
    router.push(`/onboarding?domain=${encodeURIComponent(domain)}`);
  };

  const handleAuditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = auditDomain.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (!cleaned || !cleaned.includes('.')) {
      setAuditError('Enter a valid public domain (e.g. koradental.in)');
      return;
    }
    setAuditError('');
    setAuditModalOpen(false);
    handleRunAuditDomain(cleaned);
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#080b16] text-[#f8fafc] font-sans antialiased">
      {/* Top Marketing Navbar */}
      <header className="sticky top-0 z-30 border-b border-[rgba(148,163,184,0.1)] bg-[rgba(8,11,22,0.82)] backdrop-blur-md">
        <nav className="shell h-[72px] flex items-center justify-between gap-6" aria-label="Primary">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="shrink-0"
          >
            <BrandLogo variant="landing" />
          </a>

          <div className="hidden md:flex items-center gap-8 text-[13px] text-[#94a3b8]">
            <a href="#platform" className="hover:text-[#f8fafc] transition-colors">
              Platform
            </a>
            <a href="#solutions" className="hover:text-[#f8fafc] transition-colors">
              Solutions
            </a>
            <a href="#how" className="hover:text-[#f8fafc] transition-colors">
              How it works
            </a>
            <a href="#pricing" className="hover:text-[#f8fafc] transition-colors">
              Pricing
            </a>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <button
              type="button"
              onClick={() => handleOpenAuth('signin')}
              className="hidden sm:inline-block text-[13px] text-[#94a3b8] hover:text-[#f8fafc] transition-colors"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => setAuditModalOpen(true)}
              className="rp-btn-primary h-[38px] px-4 rounded-[9px] inline-flex items-center gap-2 text-[12px] font-semibold whitespace-nowrap"
            >
              <span>Get started</span>
              <FigmaIcon name="arrow" size={14} />
            </button>
          </div>
        </nav>
      </header>

      <main id="top">
        {/* Hero Section */}
        <section className="shell relative pt-10 lg:pt-14 pb-16 grid grid-cols-1 lg:grid-cols-[0.86fr_1.14fr] gap-10 items-center">
          <div className="ambient-orb ambient-one" />
          <div className="ambient-orb ambient-two" />

          <div className="relative z-10 flex flex-col items-start text-left">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-[rgba(82,120,255,0.26)] bg-[rgba(82,120,255,0.08)] text-[#aebdf7] text-[10px] font-semibold uppercase tracking-[0.12em]">
              <span className="pulse-dot" />
              <span>{BRAND.tagline}</span>
            </div>

            <h1 className="mt-6 text-[42px] sm:text-[56px] lg:text-[64px] font-semibold leading-[0.99] tracking-[-0.055em] text-[#f5f7ff]">
              Be Found. Be Recommended.{' '}
              <span className="block bg-gradient-to-r from-[#22d3ee] via-[#5278ff] to-[#8b5cf6] bg-clip-text text-transparent">
                Grow Everywhere.
              </span>
            </h1>

            <p className="mt-5 max-w-[490px] text-[16px] leading-[1.68] text-[#929cb3]">
              Citevy AI is your autonomous search growth platform across Google Search, AI answer engines, and local discovery—with governed AutoPilot approval and rollback built in.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setAuditModalOpen(true)}
                className="rp-btn-primary h-[44px] px-5 rounded-[10px] inline-flex items-center gap-2 text-[13px] font-semibold"
              >
                <span>Start free audit</span>
                <FigmaIcon name="arrow" size={15} />
              </button>
              <button
                type="button"
                onClick={() => handleOpenDashboard('overview')}
                className="rp-btn-secondary h-[44px] px-5 rounded-[10px] inline-flex items-center gap-2 text-[13px] font-semibold"
              >
                <span>Explore Sample Preview</span>
              </button>
            </div>

            <div className="mt-8 flex items-center gap-3.5 text-[12px] text-[#7f8ba0]">
              <div className="flex items-center">
                {['C', 'I', 'T'].map((ch) => (
                  <span
                    key={ch}
                    className="w-7 h-7 -mr-2 rounded-full border-2 border-[#080b16] bg-gradient-to-br from-[#273451] to-[#12192c] grid place-items-center text-[10px] font-semibold text-[#e2e8f0]"
                  >
                    {ch}
                  </span>
                ))}
              </div>
              <div className="pl-2 leading-snug">
                Monitor your entire search ecosystem
                <br />
                <strong className="text-[#cbd5e1] font-medium">Sample Data preview • No credit card required</strong>
              </div>
            </div>
          </div>

          {/* 3D Tilted Product Preview Card */}
          <div className="product-preview">
            <div className="preview-glow" />
            <div className="preview-window">
              {/* Mini Rail */}
              <div className="w-[50px] py-3.5 px-2.5 border-r border-[rgba(148,163,184,0.12)] flex flex-col items-center gap-2.5 shrink-0">
                <div className="mb-2">
                  <BrandLogo compact size="sm" />
                </div>
                {(['grid', 'chart', 'target', 'globe', 'spark', 'content'] as FigmaIconName[]).map((ic, i) => (
                  <button
                    key={ic}
                    type="button"
                    aria-label={ic}
                    onClick={() => handleOpenDashboard('overview')}
                    className={`w-7 h-7 rounded-[7px] grid place-items-center transition-colors ${
                      i === 0
                        ? 'text-white bg-[rgba(82,120,255,0.2)]'
                        : 'text-[#657086] hover:text-white'
                    }`}
                  >
                    <FigmaIcon name={ic} size={15} />
                  </button>
                ))}
              </div>

              {/* Mini Body */}
              <div className="flex-1 p-5 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[9px] uppercase tracking-[0.12em] text-[#657086]">
                      SAMPLE DATA PREVIEW
                    </p>
                    <p className="text-[14px] font-semibold text-white mt-0.5">
                      koradental.in · Overview
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full border border-[rgba(245,158,11,0.28)] bg-[rgba(245,158,11,0.1)] text-[#fbbf24] text-[10px] font-medium">
                    Sample Data
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4">
                  <button
                    type="button"
                    onClick={() => handleOpenDashboard('overview')}
                    className="col-span-2 sm:col-span-1 text-left p-2.5 rounded-lg border border-[rgba(148,163,184,0.12)] bg-[rgba(255,255,255,0.03)] hover:border-[rgba(82,120,255,0.45)] flex items-center gap-2.5 transition-colors"
                  >
                    <ScoreRing value={86} size="small" />
                    <div className="min-w-0">
                      <span className="block text-[8px] uppercase tracking-[0.1em] text-[#657086]">
                        Growth Score
                      </span>
                      <strong className="block text-[11px] text-white">Excellent</strong>
                      <span className="text-[9px] text-[#45cd7b]">+8.4%</span>
                    </div>
                  </button>
                  {[
                    { label: 'Google', val: '78.4%', delta: '+6.2%', sec: 'seo-engine' as NavSectionId },
                    { label: 'AI Rate', val: '42.8%', delta: '+9.1%', sec: 'geo-engine' as NavSectionId },
                    { label: 'Local Pack', val: '86.2%', delta: 'Top 3', sec: 'local-seo' as NavSectionId },
                  ].map((m) => (
                    <button
                      key={m.label}
                      type="button"
                      onClick={() => handleOpenDashboard(m.sec)}
                      className="text-left p-2.5 rounded-lg border border-[rgba(148,163,184,0.12)] bg-[rgba(255,255,255,0.03)] hover:border-[rgba(82,120,255,0.45)] transition-colors"
                    >
                      <span className="block text-[9px] text-[#7c89a0]">{m.label}</span>
                      <strong className="block text-[16px] font-semibold text-white mt-0.5 tabular-nums">
                        {m.val}
                      </strong>
                      <span className="text-[10px] text-[#45cd7b]">{m.delta}</span>
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-[1.45fr_1fr] gap-2.5 mt-3">
                  <div className="p-3 rounded-lg border border-[rgba(148,163,184,0.12)] bg-[rgba(255,255,255,0.025)]">
                    <div className="flex items-center justify-between mb-2">
                      <div>
                        <span className="block text-[8px] uppercase tracking-[0.1em] text-[#657086]">
                          Search Performance
                        </span>
                        <strong className="text-[11px] text-white">Visibility trend</strong>
                      </div>
                      <span className="text-[10px] text-[#738096]">Last 90 days</span>
                    </div>
                    <MiniLineChart className="w-full h-[135px]" gradientId="heroMiniChart" />
                  </div>

                  <div className="p-3 rounded-lg border border-[rgba(148,163,184,0.12)] bg-[rgba(255,255,255,0.025)] flex flex-col gap-2">
                    <span className="text-[9px] uppercase tracking-[0.1em] text-[#657086]">
                      AutoPilot Queue
                    </span>
                    {[
                      { title: 'Inject FAQPage JSON-LD', sub: '94% confidence', sec: 'autopilot' as NavSectionId },
                      { title: 'Allow OAI-SearchBot', sub: 'High impact', sec: 'crawler-auditor' as NavSectionId },
                      { title: 'Fix clinic title tags', sub: '89% confidence', sec: 'seo-engine' as NavSectionId },
                    ].map((row, i) => (
                      <button
                        key={row.title}
                        type="button"
                        onClick={() => handleOpenDashboard(row.sec)}
                        className="flex items-center gap-2 p-2 rounded-md border border-[rgba(148,163,184,0.09)] hover:bg-[rgba(255,255,255,0.04)] text-left transition-colors"
                      >
                        <span className="w-5 h-5 rounded grid place-items-center bg-[rgba(82,120,255,0.14)] text-[#95aaff] text-[10px] font-semibold shrink-0">
                          {i + 1}
                        </span>
                        <div className="min-w-0">
                          <b className="block text-[11px] text-white font-medium truncate">{row.title}</b>
                          <small className="text-[9px] text-[#738096]">{row.sub}</small>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="float-chip chip-one">
              <span className="w-2 h-2 rounded-full bg-[#19c37d] shadow-[0_0_8px_#19c37d]" />
              <span>ChatGPT</span>
              <b className="text-[#4ade80]">+14%</b>
            </div>
            <div className="float-chip chip-two">
              <span className="w-2 h-2 rounded-full bg-[#4f8cff] shadow-[0_0_8px_#4f8cff]" />
              <span>Perplexity</span>
              <b className="text-[#4ade80]">+9%</b>
            </div>
          </div>
        </section>

        {/* Platform Strip */}
        <section className="shell py-7 border-y border-[rgba(148,163,184,0.1)] flex flex-col md:flex-row items-center gap-6">
          <span className="text-[10px] uppercase tracking-[0.14em] text-[#64748b] whitespace-nowrap">
            Visibility intelligence across
          </span>
          <div className="w-full grid grid-cols-2 sm:grid-cols-4 md:flex md:justify-between gap-4">
            {PLATFORM_STRIP.map((p) => (
              <div key={p.name} className="flex items-center justify-center md:justify-start gap-2 text-[12px] font-medium text-[#94a3b8]">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ background: p.dot, boxShadow: `0 0 8px ${p.dot}` }}
                />
                <span>{p.name}</span>
              </div>
            ))}
          </div>
        </section>

        {/* One Intelligence Layer — Bento Grid */}
        <section id="platform" className="shell py-24">
          <p className="text-[11px] font-bold uppercase tracking-[0.17em] text-[#708cff] mb-3">
            ONE INTELLIGENCE LAYER
          </p>
          <h2 className="text-[32px] sm:text-[42px] font-semibold tracking-[-0.045em] text-[#f8fafc]">
            The operating system for modern search growth
          </h2>
          <p className="mt-4 max-w-[610px] text-[15px] leading-[1.7] text-[#929cb3]">
            Unify traditional SEO and AI discovery signals. Citevy AI turns fragmented telemetry into a precise, prioritized growth plan.
          </p>

          <div className="mt-10 grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-4">
            {/* Large Search Intelligence Card with Animated Globe */}
            <article className="lg:row-span-2 glass-card p-6 sm:p-7 relative overflow-hidden flex flex-col justify-between bg-gradient-to-br from-[rgba(255,255,255,0.045)] to-[rgba(255,255,255,0.015)]">
              <div>
                <div className="flex items-center justify-between">
                  <span className="w-9 h-9 rounded-[9px] border border-[rgba(82,120,255,0.24)] bg-[rgba(82,120,255,0.1)] text-[#8da6ff] grid place-items-center">
                    <FigmaIcon name="globe" size={18} />
                  </span>
                  <span className="px-2.5 py-1 rounded-full border border-[rgba(34,197,94,0.22)] bg-[rgba(34,197,94,0.08)] text-[#7ce7a4] text-[10px] font-medium uppercase tracking-[0.1em]">
                    Sample Signals
                  </span>
                </div>
                <h3 className="mt-5 text-[20px] font-semibold tracking-[-0.025em] text-white">
                  Search Intelligence
                </h3>
                <p className="mt-2 text-[13px] leading-[1.68] text-[#94a3b8] max-w-[440px]">
                  See where your brand appears across Google Search, ChatGPT, Gemini, and Perplexity—and what changes will lift discoverability.
                </p>
              </div>

              <div className="globe-visual">
                <div className="globe-sphere">
                  <i className="globe-orbit o1" />
                  <i className="globe-orbit o2" />
                  <span className="globe-node" style={{ left: '23%', top: '35%' }} />
                  <span className="globe-node" style={{ right: '22%', top: '27%', animationDelay: '-0.4s' }} />
                  <span className="globe-node" style={{ left: '46%', bottom: '22%', animationDelay: '-0.8s' }} />
                  <span className="globe-node" style={{ right: '12%', bottom: '39%', animationDelay: '-1.2s' }} />
                </div>
                <div className="w-[88%] px-4 py-3 rounded-xl border border-[rgba(148,163,184,0.15)] bg-[rgba(15,21,38,0.85)] backdrop-blur-md flex items-center gap-3 relative z-10">
                  <span className="flex items-center gap-2 text-[12px] text-[#94a3b8] flex-1">
                    <span className="w-2 h-2 rounded-full bg-[#5278ff]" />
                    AI visibility (Sample)
                  </span>
                  <strong className="text-[18px] font-semibold text-white tabular-nums">71.4%</strong>
                  <span className="text-[11px] font-medium text-[#4ade80]">+11.6%</span>
                </div>
              </div>
            </article>

            {/* AI Recommendations Card */}
            <article className="glass-card p-6 sm:p-7 flex flex-col justify-between">
              <div>
                <span className="w-9 h-9 rounded-[9px] border border-[rgba(139,92,246,0.24)] bg-[rgba(139,92,246,0.12)] text-[#ae8aff] grid place-items-center">
                  <FigmaIcon name="spark" size={18} />
                </span>
                <h3 className="mt-5 text-[20px] font-semibold tracking-[-0.025em] text-white">
                  AI Recommendations
                </h3>
                <p className="mt-2 text-[13px] leading-[1.68] text-[#94a3b8]">
                  Prioritized actions backed by evidence, confidence scores, and effort estimates.
                </p>
              </div>
              <div className="mt-5 flex flex-col gap-2.5">
                {[
                  { idx: '01', title: 'Strengthen entity signals', meta: 'High impact · 8 pages', conf: '94%' },
                  { idx: '02', title: 'Expand answer coverage', meta: 'Medium effort · 14 queries', conf: '87%' },
                ].map((rec) => (
                  <div
                    key={rec.idx}
                    className="p-3 rounded-lg border border-[rgba(148,163,184,0.12)] bg-[rgba(255,255,255,0.025)] flex items-center gap-3"
                  >
                    <span className="px-2 py-1 rounded bg-[rgba(139,92,246,0.14)] text-[#a78bfa] text-[10px] font-semibold">
                      {rec.idx}
                    </span>
                    <div className="flex-1 min-w-0">
                      <b className="block text-[13px] font-medium text-white truncate">{rec.title}</b>
                      <small className="text-[11px] text-[#7c89a0]">{rec.meta}</small>
                    </div>
                    <span className="text-[12px] font-semibold text-[#a78bfa] tabular-nums">{rec.conf}</span>
                  </div>
                ))}
              </div>
            </article>

            {/* Controlled AutoPilot Card */}
            <article className="glass-card p-6 sm:p-7 flex flex-col justify-between">
              <div>
                <span className="w-9 h-9 rounded-[9px] border border-[rgba(34,211,238,0.24)] bg-[rgba(34,211,238,0.1)] text-[#5de2f5] grid place-items-center">
                  <FigmaIcon name="bolt" size={18} />
                </span>
                <h3 className="mt-5 text-[20px] font-semibold tracking-[-0.025em] text-white">
                  Controlled AutoPilot
                </h3>
                <p className="mt-2 text-[13px] leading-[1.68] text-[#94a3b8]">
                  Move from insight to verified deployment with approvals, diff inspection, and rollback built in.
                </p>
              </div>

              <div className="mt-6">
                <div className="flex items-center justify-between text-[11px] font-medium mb-4">
                  <span className="inline-flex items-center gap-1.5 text-[#55d687]">
                    <FigmaIcon name="check" size={14} /> Analyze
                  </span>
                  <div className="flex-1 h-px mx-3 bg-[rgba(148,163,184,0.18)] relative overflow-hidden pipeline-track" />
                  <span className="inline-flex items-center gap-1.5 text-[#9eb0ff]">
                    <FigmaIcon name="spark" size={14} /> Optimize
                  </span>
                  <div className="flex-1 h-px mx-3 bg-[rgba(148,163,184,0.18)] relative overflow-hidden pipeline-track" />
                  <span className="text-[#94a3b8]">Verify</span>
                </div>

                <button
                  type="button"
                  onClick={() => handleOpenDashboard('autopilot')}
                  className="w-full p-3.5 rounded-lg border border-[rgba(34,197,94,0.18)] bg-[rgba(34,197,94,0.04)] hover:bg-[rgba(34,197,94,0.08)] flex items-center gap-3 text-left transition-colors"
                >
                  <span className="w-7 h-7 rounded-full bg-[rgba(34,197,94,0.14)] text-[#52d987] grid place-items-center shrink-0">
                    <FigmaIcon name="check" size={14} />
                  </span>
                  <div className="flex-1">
                    <b className="block text-[13px] text-white">6 changes awaiting approval</b>
                    <small className="text-[11px] text-[#7c89a0]">Inspect diffs &amp; rollback snapshots</small>
                  </div>
                  <FigmaIcon name="chevron" size={16} className="text-[#94a3b8]" />
                </button>
              </div>
            </article>
          </div>
        </section>

        {/* Specialized Engines 4x2 Grid */}
        <section id="solutions" className="shell py-20">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.17em] text-[#708cff] mb-3">
                SPECIALIZED ENGINES
              </p>
              <h2 className="text-[32px] sm:text-[42px] font-semibold tracking-[-0.045em] text-[#f8fafc]">
                Every surface. One strategy.
              </h2>
            </div>
            <p className="max-w-[430px] text-[14px] leading-[1.68] text-[#94a3b8]">
              Purpose-built intelligence for every way customers discover, evaluate, and choose your brand.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border-t border-l border-[rgba(148,163,184,0.14)]">
            {ENGINES.map((engine, i) => (
              <button
                key={engine.id}
                type="button"
                onClick={() => handleOpenDashboard(engine.id)}
                className="text-left min-h-[240px] p-6 relative border-r border-b border-[rgba(148,163,184,0.14)] hover:bg-[rgba(82,120,255,0.04)] transition-colors flex flex-col justify-between group"
              >
                <div className="flex items-start justify-between w-full">
                  <span className="w-8 h-8 rounded-lg bg-[rgba(82,120,255,0.1)] text-[#839cff] grid place-items-center">
                    <FigmaIcon name={engine.icon} size={17} />
                  </span>
                  <span className="text-[11px] font-mono text-[#475569]">0{i + 1}</span>
                </div>

                <div className="mt-6">
                  <h3 className="text-[16px] font-semibold text-white group-hover:text-[#9eb3ff] transition-colors">
                    {engine.title}
                  </h3>
                  <p className="mt-2 text-[12px] leading-[1.65] text-[#8491a6]">
                    {engine.description}
                  </p>
                </div>

                <span className="mt-5 inline-flex items-center gap-1.5 text-[12px] font-medium text-[#8da2f7]">
                  <span>Explore engine</span>
                  <FigmaIcon name="arrow" size={13} />
                </span>
              </button>
            ))}
          </div>
        </section>

        {/* How It Works */}
        <section id="how" className="shell py-20 text-center">
          <p className="text-[11px] font-bold uppercase tracking-[0.17em] text-[#708cff] mb-3">
            HOW IT WORKS
          </p>
          <h2 className="text-[32px] sm:text-[42px] font-semibold tracking-[-0.045em] text-[#f8fafc]">
            From signal to growth loop
          </h2>

          <div className="mt-14 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 text-left">
            {[
              ['01', 'Connect', 'Add your website and search data sources in minutes.'],
              ['02', 'Understand', 'Build a unified view of Google Search, AI citations, and Local packs.'],
              ['03', 'Prioritize', 'Focus your team on evidence-backed opportunities with clear confidence scores.'],
              ['04', 'Improve', 'Approve AutoPilot diffs, publish to CMS, and verify every optimization.'],
            ].map(([n, t, d]) => (
              <article key={n}>
                <b className="text-[12px] font-mono text-[#7190ff]">{n}</b>
                <span className="block h-px my-4 bg-gradient-to-r from-[#5278ff] to-[rgba(82,120,255,0.06)]" />
                <h3 className="text-[17px] font-semibold text-white">{t}</h3>
                <p className="mt-2 text-[13px] leading-[1.65] text-[#8491a6]">{d}</p>
              </article>
            ))}
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" className="shell py-20 text-center">
          <p className="text-[11px] font-bold uppercase tracking-[0.17em] text-[#708cff] mb-3">
            SIMPLE, SCALABLE PRICING
          </p>
          <h2 className="text-[32px] sm:text-[42px] font-semibold tracking-[-0.045em] text-[#f8fafc]">
            Start growing your visibility
          </h2>
          <p className="mt-3 text-[14px] text-[#94a3b8]">
            Start with a free diagnostic baseline, then scale across websites, tracked AI prompts, and AutoPilot publishing.
          </p>

          <div className="mt-12 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 text-left items-stretch">
            {PLAN_TIERS.map((tier) => (
              <article
                key={tier.id}
                className={`relative p-6 rounded-[14px] border flex flex-col justify-between gap-5 ${
                  tier.highlighted
                    ? 'border-[rgba(82,120,255,0.5)] bg-[rgba(82,120,255,0.06)] shadow-[0_0_45px_rgba(82,120,255,0.1)]'
                    : 'border-[rgba(148,163,184,0.14)] bg-[rgba(255,255,255,0.025)]'
                }`}
              >
                {tier.highlighted && (
                  <span className="absolute right-4 top-4 px-2 py-0.5 rounded-full border border-[rgba(82,120,255,0.28)] bg-[rgba(82,120,255,0.14)] text-[#aab9f9] text-[9px] font-semibold uppercase tracking-[0.1em]">
                    Most Popular
                  </span>
                )}

                <div>
                  <h3 className="text-[16px] font-semibold text-white">{tier.name}</h3>
                  <div className="mt-4 text-[30px] font-semibold tracking-[-0.04em] text-white tabular-nums">
                    {tier.priceMonthly}
                    {tier.priceNumeric > 0 && (
                      <small className="ml-1 text-[12px] font-normal text-[#708096]">/ month</small>
                    )}
                  </div>
                  <p className="mt-2 text-[12px] leading-[1.6] text-[#8491a6] min-h-[38px]">
                    {tier.audience}
                  </p>
                  <ul className="mt-5 pt-4 border-t border-[rgba(148,163,184,0.12)] flex flex-col gap-2.5 text-[12px] text-[#cbd5e1]">
                    {tier.features.map((f) => (
                      <li key={f} className="flex items-start gap-2">
                        <FigmaIcon name="check" size={14} className="text-[#54d789] mt-0.5" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    tier.id === 'free' ? setAuditModalOpen(true) : handleOpenAuth('signup', tier.id)
                  }
                  className={`w-full h-10 rounded-[9px] text-[12px] font-semibold ${
                    tier.highlighted ? 'rp-btn-primary' : 'rp-btn-secondary'
                  }`}
                >
                  {tier.id === 'free' ? 'Run Free Audit' : `Choose ${tier.name}`}
                </button>
              </article>
            ))}
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="shell py-20 grid grid-cols-1 lg:grid-cols-[0.75fr_1.25fr] gap-12">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.17em] text-[#708cff] mb-3">
              FAQ
            </p>
            <h2 className="text-[32px] sm:text-[40px] font-semibold tracking-[-0.045em] text-[#f8fafc]">
              Questions, answered.
            </h2>
            <p className="mt-3 text-[14px] leading-[1.7] text-[#8491a6] max-w-[300px]">
              Everything you need to know about building durable search and AI visibility.
            </p>
          </div>

          <div className="divide-y divide-[rgba(148,163,184,0.14)] border-y border-[rgba(148,163,184,0.14)]">
            {FAQS.map((item, i) => {
              const isOpen = openFaq === i;
              return (
                <article key={item.q} className="py-1">
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? -1 : i)}
                    className="w-full py-4 flex items-center justify-between gap-4 text-left text-[15px] font-medium text-[#e2e8f0] hover:text-white"
                  >
                    <span>{item.q}</span>
                    <span className="text-[18px] text-[#728098] shrink-0">{isOpen ? '−' : '+'}</span>
                  </button>
                  {isOpen && (
                    <p className="pb-4 pr-6 text-[13px] leading-[1.7] text-[#94a3b8]">{item.a}</p>
                  )}
                </article>
              );
            })}
          </div>
        </section>

        {/* CTA Banner */}
        <section className="shell mb-20">
          <div className="relative overflow-hidden py-16 px-6 sm:px-10 text-center rounded-2xl border border-[rgba(148,163,184,0.16)] bg-gradient-to-br from-[rgba(82,120,255,0.09)] to-[rgba(139,92,246,0.04)]">
            <div className="ambient-orb ambient-three" />
            <div className="relative z-10 flex flex-col items-center">
              <div className="mb-5">
                <BrandLogo compact size="lg" />
              </div>
              <h2 className="text-[32px] sm:text-[44px] font-semibold tracking-[-0.045em] text-white max-w-[650px]">
                Make your brand impossible to overlook.
              </h2>
              <p className="mt-3 text-[14px] text-[#94a3b8]">
                Build a durable presence across every search engine and AI discovery surface.
              </p>
              <button
                type="button"
                onClick={() => setAuditModalOpen(true)}
                className="rp-btn-primary mt-7 h-[44px] px-6 rounded-[10px] inline-flex items-center gap-2 text-[13px] font-semibold"
              >
                <span>Start your free audit</span>
                <FigmaIcon name="arrow" size={15} />
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="shell py-8 border-t border-[rgba(148,163,184,0.12)] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <BrandLogo variant="landing" />
          <p className="mt-2 text-[12px] text-[#929cb3]">
            {BRAND.tagline} · {BRAND.category}
          </p>
          <p className="mt-1 text-[11px] text-[#64748b]">{BRAND.legalNotice}</p>
        </div>
        <div className="flex items-center gap-6 text-[12px] text-[#929cb3]">
          <a href="#platform" className="hover:text-white">
            Platform
          </a>
          <a href="#solutions" className="hover:text-white">
            Engines
          </a>
          <a href="#pricing" className="hover:text-white">
            Pricing
          </a>
          <button
            type="button"
            onClick={() => handleOpenAuth('signin')}
            className="hover:text-white"
          >
            Sign in
          </button>
        </div>
      </footer>

      {/* Free Audit Domain Modal */}
      {auditModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(2,4,10,0.72)] backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="audit-modal-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-[rgba(148,163,184,0.22)] bg-[#11192c] p-6 shadow-2xl flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 id="audit-modal-title" className="text-[18px] font-semibold text-white">
                Run Free Diagnostic Audit
              </h2>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setAuditModalOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#94a3b8] hover:bg-[rgba(255,255,255,0.06)] hover:text-white"
              >
                <FigmaIcon name="close" size={16} />
              </button>
            </div>
            <p className="text-[13px] leading-[1.6] text-[#94a3b8]">
              Enter your website domain to configure your workspace, inspect AI crawler access, and review AutoPilot opportunities.
            </p>
            <form onSubmit={handleAuditSubmit} className="flex flex-col gap-4">
              <div>
                <label
                  htmlFor="audit-domain-input"
                  className="block text-[12px] font-medium text-[#cbd5e1] mb-1.5"
                >
                  Website Domain
                </label>
                <input
                  id="audit-domain-input"
                  type="text"
                  value={auditDomain}
                  onChange={(e) => setAuditDomain(e.target.value)}
                  placeholder="example.com"
                  className="w-full h-11 px-3 rounded-lg border border-[rgba(148,163,184,0.2)] bg-[rgba(255,255,255,0.04)] font-mono text-[13px] text-white focus:border-[#5278ff] focus:outline-none"
                />
                {auditError && <p className="mt-1.5 text-[12px] text-[#f87171]">{auditError}</p>}
              </div>
              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setAuditModalOpen(false)}
                  className="rp-btn-secondary h-10 px-4 rounded-lg text-[12px] font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rp-btn-primary h-10 px-4 rounded-lg inline-flex items-center gap-2 text-[12px] font-semibold"
                >
                  <FigmaIcon name="spark" size={15} />
                  <span>Start Onboarding Audit</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
