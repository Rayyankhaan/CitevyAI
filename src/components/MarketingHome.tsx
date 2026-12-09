'use client';

import React, { useState } from 'react';
import type { FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Bot,
  Check,
  ChevronDown,
  CircleHelp,
  FileText,
  Globe2,
  Layers3,
  MapPin,
  Menu,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
  X,
  Zap,
} from 'lucide-react';
import { BRAND } from '@/src/config/brand';
import { PLAN_TIERS } from '@/src/data/mockData';

const platformItems = [
  { icon: Search, title: 'SEO Intelligence', description: 'Technical audits, keywords and search performance.' },
  { icon: Bot, title: 'AI Search Visibility', description: 'See where your brand appears in AI answers.' },
  { icon: MapPin, title: 'Local SEO', description: 'Improve visibility across locations and local results.' },
  { icon: Target, title: 'Competitor Intelligence', description: 'Find keyword, content and citation opportunities.' },
];

const proofPoints = [
  { icon: Globe2, title: 'One search workspace', detail: 'Google + AI discovery + local search' },
  { icon: ShieldCheck, title: 'Human-approved automation', detail: 'Review every change before it ships' },
  { icon: Activity, title: 'Evidence-led insights', detail: 'Clear findings, priorities and next steps' },
];

const demoMetrics = [
  { label: 'SEO health', value: '91', suffix: '/100', change: '+6 pts', color: 'bg-emerald-500' },
  { label: 'AI mentions', value: '42.8', suffix: '%', change: '+9.1%', color: 'bg-violet-500' },
  { label: 'Tracked prompts', value: '100', suffix: '', change: 'Sample set', color: 'bg-blue-500' },
];

const faqs = [
  {
    question: 'What is Citevy AI?',
    answer: 'Citevy AI brings technical SEO, AI search visibility, local search, competitor research and guided optimization into one workspace.',
  },
  {
    question: 'Can I explore before creating an account?',
    answer: 'Yes. Open the interactive sample workspace to explore the product experience. Sample metrics are clearly labelled and are not presented as live results.',
  },
  {
    question: 'Does AutoPilot make changes without permission?',
    answer: 'No. Citevy AI is designed around review and approval. Proposed changes can be inspected before authorized execution, with verification and rollback safeguards where supported.',
  },
  {
    question: 'Which AI search platforms can I monitor?',
    answer: 'The platform is designed for AI discovery research across ChatGPT, Gemini, Perplexity and other supported answer experiences. Actual coverage depends on available integrations and data sources.',
  },
];

function cleanDomain(value: string) {
  return value.trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0].toLowerCase();
}

export function MarketingHome() {
  const router = useRouter();
  const [domain, setDomain] = useState('');
  const [domainError, setDomainError] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openFaq, setOpenFaq] = useState(0);

  function submitDomain(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = cleanDomain(domain);
    if (!/^(?=.{3,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(cleaned)) {
      setDomainError('Enter a valid domain, such as example.com.');
      return;
    }
    setDomainError('');
    router.push('/onboarding?domain=' + encodeURIComponent(cleaned));
  }

  return (
    <main className="min-h-screen bg-[#f7f8fc] text-[#172033]">
      <div className="bg-[#101a37] px-4 py-2 text-center text-[11px] font-medium tracking-wide text-white/85 sm:text-xs">
        Search is changing. Make sure your business is visible in Google and AI answers.
        <Link href="/playground" className="ml-2 inline-flex items-center gap-1 font-semibold text-[#b9c8ff] hover:text-white">
          Explore the demo <ArrowUpRight size={13} />
        </Link>
      </div>

      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur-xl">
        <div className="mx-auto flex h-[72px] max-w-[1240px] items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link href="/" className="flex items-center gap-2.5" aria-label="Citevy AI home">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-[#516cf6] to-[#7957dc] text-white shadow-lg shadow-indigo-200">
              <Sparkles size={19} strokeWidth={2.3} />
            </span>
            <span className="text-[21px] font-extrabold tracking-[-0.055em] text-[#15203a]">Citevy<span className="text-[#5b67e8]"> AI</span></span>
          </Link>

          <nav className="hidden items-center gap-8 lg:flex" aria-label="Main navigation">
            <a href="#platform" className="text-[13px] font-semibold text-slate-600 transition hover:text-[#4f5fe5]">Platform</a>
            <a href="#solutions" className="text-[13px] font-semibold text-slate-600 transition hover:text-[#4f5fe5]">Solutions</a>
            <Link href="/playground" className="text-[13px] font-semibold text-slate-600 transition hover:text-[#4f5fe5]">Demo</Link>
            <a href="#pricing" className="text-[13px] font-semibold text-slate-600 transition hover:text-[#4f5fe5]">Pricing</a>
            <a href="#resources" className="inline-flex items-center gap-1 text-[13px] font-semibold text-slate-600 transition hover:text-[#4f5fe5]">Resources <ChevronDown size={14} /></a>
          </nav>

          <div className="hidden items-center gap-3 sm:flex">
            <Link href="/auth?mode=signin" className="px-3 py-2 text-[13px] font-semibold text-slate-700 transition hover:text-[#4f5fe5]">Log in</Link>
            <Link href="/playground" className="rounded-lg border border-slate-300 px-4 py-2.5 text-[13px] font-bold text-slate-800 transition hover:border-[#6674ec] hover:text-[#4f5fe5]">View demo</Link>
            <Link href="/auth?mode=signup" className="inline-flex items-center gap-2 rounded-lg bg-[#5b65e8] px-4 py-2.5 text-[13px] font-bold text-white shadow-md shadow-indigo-200 transition hover:bg-[#4853d8]">Get started <ArrowRight size={15} /></Link>
          </div>

          <button type="button" aria-label={mobileOpen ? 'Close menu' : 'Open menu'} onClick={() => setMobileOpen(!mobileOpen)} className="grid h-10 w-10 place-items-center rounded-lg border border-slate-200 text-slate-700 sm:hidden">
            {mobileOpen ? <X size={19} /> : <Menu size={19} />}
          </button>
        </div>
        {mobileOpen && (
          <div className="border-t border-slate-200 bg-white px-5 py-4 sm:hidden">
            <div className="flex flex-col gap-1">
              <a onClick={() => setMobileOpen(false)} href="#platform" className="rounded-lg px-3 py-3 text-sm font-semibold text-slate-700">Platform</a>
              <a onClick={() => setMobileOpen(false)} href="#solutions" className="rounded-lg px-3 py-3 text-sm font-semibold text-slate-700">Solutions</a>
              <Link onClick={() => setMobileOpen(false)} href="/playground" className="rounded-lg px-3 py-3 text-sm font-semibold text-slate-700">Interactive demo</Link>
              <a onClick={() => setMobileOpen(false)} href="#pricing" className="rounded-lg px-3 py-3 text-sm font-semibold text-slate-700">Pricing</a>
              <Link href="/auth?mode=signin" className="mt-2 rounded-lg border border-slate-200 px-3 py-3 text-center text-sm font-bold text-slate-800">Log in</Link>
              <Link href="/auth?mode=signup" className="rounded-lg bg-[#5b65e8] px-3 py-3 text-center text-sm font-bold text-white">Get started</Link>
            </div>
          </div>
        )}
      </header>

      <section className="relative overflow-hidden bg-white">
        <div className="pointer-events-none absolute -right-40 top-10 h-[520px] w-[650px] rounded-full bg-[radial-gradient(circle,rgba(112,111,245,0.12),transparent_68%)]" />
        <div className="pointer-events-none absolute -left-48 bottom-0 h-[420px] w-[560px] rounded-full bg-[radial-gradient(circle,rgba(54,169,235,0.09),transparent_70%)]" />
        <div className="relative mx-auto grid max-w-[1240px] items-center gap-12 px-4 pb-16 pt-16 sm:px-6 sm:pb-20 sm:pt-20 lg:grid-cols-[0.94fr_1.06fr] lg:px-8 lg:pb-24 lg:pt-24">
          <div className="max-w-[590px]">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-indigo-100 bg-indigo-50 px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.12em] text-[#535fd4]">
              <span className="h-2 w-2 rounded-full bg-emerald-500" /> SEO + AI Search Intelligence
            </div>
            <h1 className="text-[43px] font-extrabold leading-[1.04] tracking-[-0.06em] text-[#14203b] sm:text-[56px] lg:text-[62px]">
              Grow your visibility in <span className="text-[#5a63e8]">every search.</span>
            </h1>
            <p className="mt-6 max-w-[530px] text-[16px] leading-8 text-slate-600 sm:text-[17px]">
              Understand how customers find your business across Google, AI answers and local search. Find what is holding you back, see what competitors are doing, and know what to improve next.
            </p>

            <form onSubmit={submitDomain} className="mt-8 max-w-[560px] rounded-xl border border-slate-200 bg-white p-2 shadow-[0_16px_50px_rgba(24,39,75,0.10)]">
              <label htmlFor="citevy-domain" className="sr-only">Enter your website domain</label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="flex min-w-0 flex-1 items-center gap-3 px-3">
                  <Search size={19} className="shrink-0 text-slate-400" />
                  <input id="citevy-domain" value={domain} onChange={(event) => setDomain(event.target.value)} placeholder="Enter your website (e.g. example.com)" className="h-12 w-full min-w-0 bg-transparent text-[14px] font-medium text-slate-800 outline-none placeholder:text-slate-400" />
                </div>
                <button type="submit" className="inline-flex h-12 items-center justify-center gap-2 rounded-lg bg-[#5b65e8] px-6 text-[13px] font-bold text-white shadow-sm transition hover:bg-[#4853d8]">Analyze domain <ArrowRight size={16} /></button>
              </div>
              {domainError && <p className="px-3 pb-1 pt-2 text-xs font-medium text-rose-600">{domainError}</p>}
            </form>
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] font-medium text-slate-500">
              <span className="inline-flex items-center gap-1.5"><Check size={13} className="text-emerald-600" /> Start with a free audit</span>
              <span className="inline-flex items-center gap-1.5"><Check size={13} className="text-emerald-600" /> No card required for demo</span>
              <span className="inline-flex items-center gap-1.5"><Check size={13} className="text-emerald-600" /> Clear, prioritized actions</span>
            </div>

            <div className="mt-9 flex flex-wrap gap-3">
              <Link href="/playground" className="inline-flex h-11 items-center gap-2 rounded-lg bg-[#172344] px-5 text-[13px] font-bold text-white transition hover:bg-[#26365f]">Explore interactive demo <ArrowUpRight size={15} /></Link>
              <a href="#platform" className="inline-flex h-11 items-center gap-2 rounded-lg border border-slate-300 px-5 text-[13px] font-bold text-slate-700 transition hover:border-indigo-300 hover:text-[#535fd4]">Explore platform <ArrowRight size={15} /></a>
            </div>
          </div>

          <div className="relative mx-auto w-full max-w-[650px]">
            <div className="absolute -inset-6 rounded-[32px] bg-gradient-to-br from-indigo-100 via-sky-50 to-violet-100 blur-2xl" />
            <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_30px_90px_rgba(29,42,85,0.16)]">
              <div className="flex items-center justify-between border-b border-slate-100 bg-[#fbfcff] px-5 py-4">
                <div className="flex items-center gap-2.5">
                  <span className="grid h-7 w-7 place-items-center rounded-lg bg-indigo-600 text-white"><Sparkles size={15} /></span>
                  <div><p className="text-[12px] font-extrabold text-slate-800">Citevy AI overview</p><p className="text-[10px] text-slate-400">koradental.in · Demo workspace</p></div>
                </div>
                <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[9px] font-bold uppercase tracking-wide text-amber-700">Sample data</span>
              </div>
              <div className="p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div><p className="text-[11px] font-semibold text-slate-500">Search growth overview</p><p className="mt-1 text-[20px] font-extrabold tracking-tight text-slate-900">Your visibility at a glance</p></div>
                  <span className="rounded-lg bg-slate-100 px-3 py-2 text-[10px] font-semibold text-slate-500">Last 30 days <ChevronDown size={12} className="ml-1 inline" /></span>
                </div>
                <div className="mt-5 grid grid-cols-3 gap-2.5">
                  {demoMetrics.map((metric) => (
                    <div key={metric.label} className="rounded-xl border border-slate-100 bg-[#fbfcff] p-3">
                      <p className="text-[9px] font-bold uppercase leading-4 tracking-wide text-slate-400">{metric.label}</p>
                      <p className="mt-2 text-[22px] font-extrabold tracking-tight text-slate-900">{metric.value}<span className="text-[11px] font-semibold text-slate-400">{metric.suffix}</span></p>
                      <p className="mt-1 text-[9px] font-bold text-emerald-600">{metric.change}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-[1.35fr_0.9fr]">
                  <div className="rounded-xl border border-slate-100 p-4">
                    <div className="flex items-center justify-between"><p className="text-[11px] font-bold text-slate-700">Visibility trend</p><span className="text-[9px] font-semibold text-slate-400">Illustrative</span></div>
                    <div className="mt-5 flex h-[125px] items-end gap-2 border-b border-l border-slate-100 px-2 pb-0">
                      {[34, 42, 39, 52, 57, 55, 69, 73, 68, 83, 88, 96].map((height, index) => <div key={index} className="group relative flex-1 rounded-t-sm bg-gradient-to-t from-[#6673e9] to-[#9a9ef5] opacity-90 transition hover:opacity-100" style={{ height: height + '%' }} />)}
                    </div>
                    <div className="mt-2 flex justify-between text-[9px] font-medium text-slate-400"><span>Week 1</span><span>Week 2</span><span>Week 3</span><span>Week 4</span></div>
                  </div>
                  <div className="rounded-xl border border-slate-100 p-4">
                    <p className="text-[11px] font-bold text-slate-700">Priority opportunities</p>
                    <div className="mt-3 space-y-3">
                      {[
                        ['Technical SEO', 'Fix 8 crawl issues', 'bg-rose-100 text-rose-600'],
                        ['AI visibility', 'Add expert answers', 'bg-violet-100 text-violet-600'],
                        ['Local SEO', 'Complete 3 listings', 'bg-emerald-100 text-emerald-600'],
                      ].map(([title, description, styles]) => <div key={title} className="flex items-start gap-2.5"><span className={'mt-0.5 rounded-md px-1.5 py-1 text-[8px] font-bold ' + styles}>{title === 'Technical SEO' ? 'SEO' : title === 'AI visibility' ? 'AI' : 'LOCAL'}</span><div><p className="text-[10px] font-bold text-slate-700">{title}</p><p className="mt-0.5 text-[9px] text-slate-400">{description}</p></div></div>)}
                    </div>
                  </div>
                </div>
                <div className="mt-4 flex items-center justify-between rounded-xl bg-[#f5f6ff] px-4 py-3">
                  <div className="flex items-center gap-2"><Zap size={15} className="text-indigo-600" /><p className="text-[10px] font-bold text-slate-700">Recommended next action</p></div>
                  <span className="text-[10px] font-bold text-indigo-600">Review audit <ArrowRight size={12} className="ml-1 inline" /></span>
                </div>
              </div>
            </div>
            <div className="absolute -bottom-5 -left-5 hidden items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-xl sm:flex"><span className="grid h-7 w-7 place-items-center rounded-lg bg-emerald-50 text-emerald-600"><Check size={15} /></span><span className="text-[10px] font-bold text-slate-700">Human-approved actions</span></div>
          </div>
        </div>
      </section>

      <section className="border-y border-slate-200 bg-[#fbfcff]">
        <div className="mx-auto grid max-w-[1240px] gap-6 px-4 py-7 sm:grid-cols-3 sm:px-6 lg:px-8">
          {proofPoints.map(({ icon: Icon, title, detail }) => <div key={title} className="flex items-center gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-indigo-50 text-[#5965df]"><Icon size={19} /></span><div><p className="text-[12px] font-extrabold text-slate-800">{title}</p><p className="mt-1 text-[11px] text-slate-500">{detail}</p></div></div>)}
        </div>
      </section>

      <section id="platform" className="mx-auto max-w-[1240px] px-4 py-20 sm:px-6 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-[700px] text-center">
          <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-[#5b65df]">One platform, clear answers</p>
          <h2 className="mt-4 text-[34px] font-extrabold leading-tight tracking-[-0.05em] text-[#17233f] sm:text-[44px]">Everything you need to grow in search</h2>
          <p className="mt-4 text-[14px] leading-7 text-slate-600">Stop switching between disconnected tools. Understand your search presence, spot the gaps and move from insight to action in one place.</p>
        </div>
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {platformItems.map(({ icon: Icon, title, description }) => <article key={title} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_6px_24px_rgba(20,32,66,0.035)] transition hover:-translate-y-1 hover:border-indigo-200 hover:shadow-[0_16px_40px_rgba(50,60,120,0.08)]"><span className="grid h-11 w-11 place-items-center rounded-xl bg-indigo-50 text-[#5b65df]"><Icon size={21} /></span><h3 className="mt-5 text-[15px] font-extrabold text-slate-900">{title}</h3><p className="mt-2 text-[12px] leading-6 text-slate-500">{description}</p><Link href="/playground" className="mt-5 inline-flex items-center gap-1.5 text-[11px] font-bold text-[#5965df] hover:text-indigo-800">Explore in demo <ArrowRight size={13} /></Link></article>)}
        </div>
      </section>

      <section id="solutions" className="bg-[#111a35] py-20 text-white lg:py-24">
        <div className="mx-auto grid max-w-[1240px] items-center gap-12 px-4 sm:px-6 lg:grid-cols-[0.9fr_1.1fr] lg:px-8">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-[#aab4ff]">From visibility to action</p>
            <h2 className="mt-4 text-[34px] font-extrabold leading-tight tracking-[-0.05em] sm:text-[44px]">Know what to fix. Know why it matters.</h2>
            <p className="mt-5 max-w-[470px] text-[14px] leading-7 text-slate-300">Citevy AI turns search signals into a prioritized growth plan. Review technical issues, understand competitor gaps and approve improvements with a clear audit trail.</p>
            <Link href="/playground" className="mt-8 inline-flex h-11 items-center gap-2 rounded-lg bg-white px-5 text-[12px] font-extrabold text-[#172344] transition hover:bg-indigo-50">See how it works <ArrowRight size={15} /></Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              [BarChart3, 'Measure performance', 'Track technical health, organic signals and AI visibility in one view.'],
              [Bot, 'Understand AI answers', 'Research prompts, brand mentions, citations and sentiment.'],
              [FileText, 'Build better content', 'Find missing topics and improve pages for search intent and answers.'],
              [Layers3, 'Improve with control', 'Queue recommended changes and keep people in control of publishing.'],
            ].map(([Icon, title, description]) => {
              const FeatureIcon = Icon as typeof BarChart3;
              return <div key={title as string} className="rounded-xl border border-white/10 bg-white/[0.055] p-5"><FeatureIcon size={20} className="text-[#aeb8ff]" /><h3 className="mt-4 text-[13px] font-extrabold">{title as string}</h3><p className="mt-2 text-[11px] leading-6 text-slate-300">{description as string}</p></div>;
            })}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[1240px] px-4 py-20 sm:px-6 lg:px-8">
        <div className="flex flex-col items-start justify-between gap-6 rounded-2xl border border-indigo-100 bg-gradient-to-br from-white to-[#f0f1ff] p-7 sm:flex-row sm:items-center sm:p-10">
          <div className="max-w-[620px]"><p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#5b65df]">Try before you sign up</p><h2 className="mt-3 text-[28px] font-extrabold tracking-[-0.045em] text-[#17233f] sm:text-[34px]">Take Citevy AI for a test drive.</h2><p className="mt-3 text-[13px] leading-6 text-slate-600">Explore a sample workspace, inspect the dashboard and see how SEO, AI visibility and competitor insights fit together. Sample data is labelled throughout.</p></div>
          <Link href="/dashboard?preview=sample" className="inline-flex h-12 shrink-0 items-center gap-2 rounded-lg bg-[#5b65e8] px-6 text-[12px] font-extrabold text-white shadow-lg shadow-indigo-200 transition hover:bg-[#4853d8]">Open product demo <ArrowUpRight size={16} /></Link>
        </div>
      </section>

      <section id="pricing" className="border-y border-slate-200 bg-white py-20 lg:py-24">
        <div className="mx-auto max-w-[1240px] px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-[680px] text-center"><p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-[#5b65df]">Straightforward plans</p><h2 className="mt-4 text-[34px] font-extrabold tracking-[-0.05em] text-[#17233f] sm:text-[44px]">Choose the right level of insight</h2><p className="mt-4 text-[14px] leading-7 text-slate-600">Start with a free audit. Upgrade as your websites, keywords and AI visibility tracking grow.</p></div>
          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {PLAN_TIERS.map((tier) => <article key={tier.id} className={'relative flex flex-col rounded-2xl border p-5 ' + (tier.highlighted ? 'border-[#6872e9] bg-[#f7f7ff] shadow-[0_18px_48px_rgba(88,97,220,0.12)]' : 'border-slate-200 bg-white')}>
              {tier.highlighted && <span className="absolute -top-3 left-5 rounded-full bg-[#5b65e8] px-3 py-1 text-[9px] font-extrabold uppercase tracking-wide text-white">Most popular</span>}
              <div><h3 className="text-[14px] font-extrabold text-slate-900">{tier.name}</h3><p className="mt-2 min-h-[44px] text-[11px] leading-5 text-slate-500">{tier.audience}</p><p className="mt-5 text-[29px] font-extrabold tracking-[-0.05em] text-slate-900">{tier.priceMonthly}<span className="ml-1 text-[10px] font-semibold tracking-normal text-slate-400">{tier.priceNumeric > 0 ? '/mo' : ''}</span></p><p className="mt-1 text-[9px] text-slate-400">{tier.id === 'free' ? 'No payment required' : 'Billed monthly'}</p></div>
              <div className="my-5 h-px bg-slate-200" />
              <ul className="flex-1 space-y-3">{tier.features.map((feature) => <li key={feature} className="flex items-start gap-2 text-[10px] leading-5 text-slate-600"><Check size={13} className="mt-0.5 shrink-0 text-emerald-600" />{feature}</li>)}</ul>
              <Link href={tier.id === 'free' ? '/playground' : '/auth?mode=signup&plan=' + tier.id} className={'mt-6 inline-flex h-10 items-center justify-center gap-2 rounded-lg px-3 text-[11px] font-extrabold transition ' + (tier.highlighted ? 'bg-[#5b65e8] text-white hover:bg-[#4853d8]' : 'border border-slate-300 text-slate-700 hover:border-indigo-300 hover:text-[#535fd4]')}>{tier.id === 'free' ? 'Explore free demo' : 'Choose ' + tier.name}<ArrowRight size={13} /></Link>
            </article>)}
          </div>
          <p className="mt-6 text-center text-[10px] text-slate-400">Plan limits and feature availability are governed by your active subscription and workspace configuration.</p>
        </div>
      </section>

      <section id="resources" className="mx-auto max-w-[900px] px-4 py-20 sm:px-6 lg:px-8">
        <div className="text-center"><p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-[#5b65df]">Helpful answers</p><h2 className="mt-3 text-[32px] font-extrabold tracking-[-0.05em] text-[#17233f] sm:text-[40px]">Frequently asked questions</h2></div>
        <div className="mt-10 divide-y divide-slate-200 border-y border-slate-200">
          {faqs.map((faq, index) => <div key={faq.question} className="py-1"><button type="button" onClick={() => setOpenFaq(openFaq === index ? -1 : index)} className="flex w-full items-center justify-between gap-4 py-5 text-left text-[13px] font-extrabold text-slate-800"><span>{faq.question}</span><CircleHelp size={17} className="shrink-0 text-[#6670df]" /></button>{openFaq === index && <p className="max-w-[760px] pb-5 pr-8 text-[12px] leading-7 text-slate-500">{faq.answer}</p>}</div>)}
        </div>
      </section>

      <footer className="bg-[#111a35] text-white">
        <div className="mx-auto flex max-w-[1240px] flex-col gap-8 px-4 py-12 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
          <div><Link href="/" className="inline-flex items-center gap-2.5"><span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-[#6476f5] to-[#855de0]"><Sparkles size={16} /></span><span className="text-lg font-extrabold tracking-tight">Citevy AI</span></Link><p className="mt-3 max-w-[380px] text-[11px] leading-6 text-slate-400">{BRAND.promise} SEO and AI search intelligence for the next era of discovery.</p></div>
          <div className="flex flex-wrap gap-x-7 gap-y-3 text-[11px] font-semibold text-slate-300"><a href="#platform" className="hover:text-white">Platform</a><a href="#solutions" className="hover:text-white">Solutions</a><Link href="/playground" className="hover:text-white">Demo</Link><a href="#pricing" className="hover:text-white">Pricing</a><Link href="/auth?mode=signin" className="hover:text-white">Log in</Link></div>
          <p className="text-[10px] text-slate-500">{BRAND.legalNotice}</p>
        </div>
      </footer>
    </main>
  );
}
