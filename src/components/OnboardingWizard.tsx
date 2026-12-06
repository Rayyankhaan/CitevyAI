'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { normalizeAndValidateDomain } from '../lib/validation/schemas';
import { BrandLogo, FigmaIcon, FigmaIconName } from './ui/FigmaPrimitives';

interface OnboardingWizardProps {
  initialDomain?: string;
  isSamplePreview?: boolean;
  userEmail?: string;
}

const INDUSTRIES = [
  'Healthcare & Clinics',
  'SaaS & Technology',
  'D2C & E-Commerce',
  'Local Services & Retail',
  'Financial Services',
  'Other',
];

export const OnboardingWizard: React.FC<OnboardingWizardProps> = ({
  initialDomain = '',
  isSamplePreview = false,
  userEmail,
}) => {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [organizationName, setOrganizationName] = useState('');
  const [domain, setDomain] = useState(initialDomain);
  const [businessName, setBusinessName] = useState('');
  const [industry, setIndustry] = useState(INDUSTRIES[0]);
  const [regionLabel, setRegionLabel] = useState('Bengaluru local packs');
  const [connectGsc, setConnectGsc] = useState(false);
  const [connectGa4, setConnectGa4] = useState(false);
  const [cmsType, setCmsType] = useState<'WordPress' | 'Shopify' | 'Webflow' | 'None'>('WordPress');
  const [competitorInput, setCompetitorInput] = useState('');
  const [trackedPrompt, setTrackedPrompt] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [scanStage, setScanStage] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  const handleNextFromStep1 = (e: React.FormEvent) => {
    e.preventDefault();
    if (organizationName.trim().length < 2) {
      setErrorMsg('Enter your organization or agency name (at least 2 characters).');
      return;
    }
    const domainCheck = normalizeAndValidateDomain(domain);
    if (!domainCheck.ok) {
      setErrorMsg(domainCheck.error);
      return;
    }
    if (businessName.trim().length < 2) {
      setErrorMsg('Enter your business or brand name.');
      return;
    }
    setErrorMsg('');
    setDomain(domainCheck.domain);
    setStep(2);
  };

  const handleStartScan = async () => {
    setErrorMsg('');
    const rawCompetitors = competitorInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 5);

    const validatedCompetitors: string[] = [];
    for (const raw of rawCompetitors) {
      const check = normalizeAndValidateDomain(raw);
      if (!check.ok) {
        setErrorMsg(`Invalid competitor "${raw}": ${check.error}`);
        return;
      }
      validatedCompetitors.push(check.domain);
    }

    if (isSamplePreview) {
      router.push('/dashboard?preview=sample');
      return;
    }

    setStep(4);
    setSubmitting(true);
    setScanStage(1);

    try {
      const response = await fetch('/api/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationName: organizationName.trim(),
          domain,
          businessName: businessName.trim(),
          industry,
          regionLabel: regionLabel.trim() || 'Primary search market',
          competitors: validatedCompetitors,
          initialPrompt: trackedPrompt.trim() || undefined,
        }),
      });

      setScanStage(2);
      let data: {
        ok?: boolean;
        websiteId?: string;
        error?: string;
        correlationId?: string;
      } = {};
      try {
        data = (await response.json()) as typeof data;
      } catch {
        data = {};
      }

      if (!response.ok || !data.ok) {
        const baseMsg = data.error ?? 'Failed to save organization and website.';
        setErrorMsg(data.correlationId ? `${baseMsg} (Ref: ${data.correlationId})` : baseMsg);
        setSubmitting(false);
        return;
      }

      setScanStage(3);
      window.setTimeout(() => {
        router.replace(`/dashboard?site=${encodeURIComponent(data.websiteId ?? '')}`);
        router.refresh();
      }, 500);
    } catch {
      setErrorMsg('Network error while creating workspace. Please try again.');
      setSubmitting(false);
    }
  };

  const stepMeta = [
    {
      icon: 'globe' as FigmaIconName,
      title: 'Let’s start with your website',
      desc: 'We’ll create your organization workspace in PostgreSQL and configure your initial visibility baseline.',
    },
    {
      icon: 'content' as FigmaIconName,
      title: 'Tell us about your business',
      desc: 'Select your industry and target search market so Citevy AI benchmarks against relevant rivals.',
    },
    {
      icon: 'link' as FigmaIconName,
      title: 'Connectors, rivals & AI prompts',
      desc: 'Choose search properties (Phase 4 OAuth), competitor domains, and a commercial AI prompt to monitor.',
    },
    {
      icon: 'spark' as FigmaIconName,
      title: 'Building your growth baseline',
      desc: `Saving ${domain || 'your website'} in PostgreSQL for live SEO, crawler, and AI visibility diagnostics.`,
    },
  ][step - 1];

  const progressPct = step * 25;

  return (
    <div className="min-h-screen bg-[#080b16] text-[#f8fafc] flex flex-col">
      <header className="h-[68px] px-6 sm:px-8 border-b border-[rgba(148,163,184,0.12)] flex items-center gap-5">
        <BrandLogo />
        <span className="hidden sm:inline pl-5 border-l border-[rgba(148,163,184,0.18)] text-[12px] text-[#64748b]">
          Setup guide {userEmail ? `· ${userEmail}` : ''}
        </span>
        <button
          type="button"
          onClick={() => router.push('/dashboard?preview=sample')}
          className="ml-auto text-[12px] text-[#94a3b8] hover:text-white transition-colors"
        >
          Open Sample Preview
        </button>
      </header>

      <main className="flex-1 w-full max-w-[660px] mx-auto px-5 py-12 flex flex-col">
        {/* Progress Header */}
        <div className="flex items-center justify-between text-[11px] uppercase tracking-[0.09em] text-[#64748b]">
          <span>STEP {step} OF 4</span>
          <b className="text-[#8da2f7] font-medium">{progressPct}% complete</b>
        </div>
        <div className="h-[3px] mt-2.5 bg-[rgba(148,163,184,0.14)] rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-[#5278ff] to-[#8b5cf6] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Step Content */}
        <div className="mt-10 text-center page-enter" key={step}>
          <span className="w-12 h-12 mx-auto rounded-xl border border-[rgba(82,120,255,0.24)] bg-[rgba(82,120,255,0.1)] text-[#8fa7ff] grid place-items-center">
            <FigmaIcon name={stepMeta.icon} size={22} />
          </span>
          <h1 className="mt-5 text-[28px] font-semibold tracking-[-0.04em] text-white">
            {stepMeta.title}
          </h1>
          <p className="mt-2 text-[13px] leading-[1.65] text-[#94a3b8] max-w-[490px] mx-auto">
            {stepMeta.desc}
          </p>

          {/* Step 1 */}
          {step === 1 && (
            <form onSubmit={handleNextFromStep1} className="mt-8 text-left flex flex-col gap-4 max-w-[520px] mx-auto">
              <label className="flex flex-col gap-1.5 text-[12px] text-[#cbd5e1]">
                <span>Organization / Agency Name</span>
                <input
                  id="ob-org"
                  type="text"
                  required
                  value={organizationName}
                  onChange={(e) => setOrganizationName(e.target.value)}
                  placeholder="Apex Growth Agency"
                  className="h-11 px-3 rounded-lg border border-[rgba(148,163,184,0.18)] bg-[rgba(255,255,255,0.035)] text-[13px] text-white placeholder:text-[#64748b] focus:border-[#5278ff] focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <label className="flex flex-col gap-1.5 text-[12px] text-[#cbd5e1]">
                  <span>Primary Website Domain</span>
                  <div className="h-11 px-3 rounded-lg border border-[rgba(148,163,184,0.18)] bg-[rgba(255,255,255,0.035)] flex items-center gap-2 focus-within:border-[#5278ff]">
                    <FigmaIcon name="globe" size={16} className="text-[#64748b]" />
                    <input
                      id="ob-domain"
                      type="text"
                      required
                      value={domain}
                      onChange={(e) => setDomain(e.target.value)}
                      placeholder="koradental.in"
                      className="flex-1 bg-transparent font-mono text-[13px] text-white placeholder:text-[#64748b] focus:outline-none min-w-0"
                    />
                  </div>
                </label>

                <label className="flex flex-col gap-1.5 text-[12px] text-[#cbd5e1]">
                  <span>Business / Brand Name</span>
                  <input
                    id="ob-name"
                    type="text"
                    required
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="Kora Dental Clinics"
                    className="h-11 px-3 rounded-lg border border-[rgba(148,163,184,0.18)] bg-[rgba(255,255,255,0.035)] text-[13px] text-white placeholder:text-[#64748b] focus:border-[#5278ff] focus:outline-none"
                  />
                </label>
              </div>

              <div className="p-3.5 rounded-lg border border-[rgba(34,197,94,0.16)] bg-[rgba(34,197,94,0.04)] flex items-center gap-3 text-left">
                <FigmaIcon name="shield" size={18} className="text-[#4bd27e]" />
                <div>
                  <b className="block text-[12px] text-[#cbd5e1]">Public domain validation</b>
                  <small className="text-[11px] text-[#647a6d]">
                    Server-side validation blocks internal hostnames and private IP ranges automatically.
                  </small>
                </div>
              </div>

              {errorMsg && (
                <div className="px-3 py-2 rounded-lg border border-[rgba(239,68,68,0.35)] bg-[rgba(239,68,68,0.1)] text-[#fca5a5] text-[12px]">
                  {errorMsg}
                </div>
              )}

              <div className="mt-2 flex justify-end">
                <button
                  type="submit"
                  className="rp-btn-primary h-10 px-5 rounded-lg inline-flex items-center gap-2 text-[13px] font-semibold"
                >
                  <span>Continue</span>
                  <FigmaIcon name="arrow" size={15} />
                </button>
              </div>
            </form>
          )}

          {/* Step 2 */}
          {step === 2 && (
            <div className="mt-8 text-left max-w-[520px] mx-auto flex flex-col gap-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {INDUSTRIES.map((x) => {
                  const selected = industry === x;
                  return (
                    <button
                      key={x}
                      type="button"
                      onClick={() => setIndustry(x)}
                      className={`h-14 px-3.5 rounded-lg border flex items-center gap-3 text-[13px] text-left transition-colors ${
                        selected
                          ? 'border-[rgba(82,120,255,0.5)] bg-[rgba(82,120,255,0.09)] text-white'
                          : 'border-[rgba(148,163,184,0.15)] bg-[rgba(255,255,255,0.025)] text-[#cbd5e1] hover:bg-[rgba(255,255,255,0.05)]'
                      }`}
                    >
                      <span className="w-7 h-7 rounded-md bg-[rgba(255,255,255,0.05)] text-[10px] font-semibold grid place-items-center shrink-0">
                        {x.slice(0, 2).toUpperCase()}
                      </span>
                      <span className="flex-1 truncate">{x}</span>
                      {selected && (
                        <span className="w-4 h-4 rounded-full bg-[#5278ff] text-white grid place-items-center shrink-0">
                          <FigmaIcon name="check" size={11} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <label className="flex flex-col gap-1.5 text-[12px] text-[#cbd5e1]">
                <span>Target Region / Market</span>
                <input
                  id="ob-region"
                  type="text"
                  value={regionLabel}
                  onChange={(e) => setRegionLabel(e.target.value)}
                  className="h-11 px-3 rounded-lg border border-[rgba(148,163,184,0.18)] bg-[rgba(255,255,255,0.035)] text-[13px] text-white focus:border-[#5278ff] focus:outline-none"
                />
              </label>

              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="h-10 px-4 rounded-lg text-[13px] text-[#94a3b8] hover:text-white"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="rp-btn-primary h-10 px-5 rounded-lg inline-flex items-center gap-2 text-[13px] font-semibold"
                >
                  <span>Continue</span>
                  <FigmaIcon name="arrow" size={15} />
                </button>
              </div>
            </div>
          )}

          {/* Step 3 */}
          {step === 3 && (
            <div className="mt-8 text-left max-w-[520px] mx-auto flex flex-col gap-4">
              <div className="flex flex-col gap-2.5">
                {[
                  {
                    badge: 'G',
                    title: 'Google Search Console',
                    desc: 'Search telemetry preference (OAuth activates in Phase 4)',
                    checked: connectGsc,
                    toggle: () => setConnectGsc((p) => !p),
                  },
                  {
                    badge: 'A',
                    title: 'Google Analytics 4 & Business Profile',
                    desc: 'Conversions & local map pack preference (OAuth activates in Phase 4)',
                    checked: connectGa4,
                    toggle: () => setConnectGa4((p) => !p),
                  },
                ].map((item) => (
                  <div
                    key={item.title}
                    className="p-3.5 rounded-lg border border-[rgba(148,163,184,0.15)] bg-[rgba(255,255,255,0.025)] flex items-center gap-3"
                  >
                    <i className="w-8 h-8 rounded-md bg-[#141d33] text-[#8fa5f4] grid place-items-center not-italic text-[12px] font-semibold shrink-0">
                      {item.badge}
                    </i>
                    <div className="flex-1 min-w-0">
                      <b className="block text-[13px] text-white">{item.title}</b>
                      <small className="text-[11px] text-[#7c89a0]">{item.desc}</small>
                    </div>
                    <button
                      type="button"
                      onClick={item.toggle}
                      className={`px-3 py-1.5 rounded-md text-[11px] font-medium border transition-colors ${
                        item.checked
                          ? 'border-[rgba(82,120,255,0.45)] bg-[rgba(82,120,255,0.18)] text-white'
                          : 'border-[rgba(82,120,255,0.22)] bg-[rgba(82,120,255,0.08)] text-[#8fa5f4]'
                      }`}
                    >
                      {item.checked ? 'Selected' : 'Select'}
                    </button>
                  </div>
                ))}
              </div>

              <div className="p-3.5 rounded-lg border border-[rgba(148,163,184,0.15)] bg-[rgba(255,255,255,0.025)]">
                <span className="block text-[12px] font-medium text-[#cbd5e1] mb-2">
                  AutoPilot CMS Target
                </span>
                <div className="flex flex-wrap gap-2">
                  {(['WordPress', 'Shopify', 'Webflow', 'None'] as const).map((cms) => (
                    <button
                      key={cms}
                      type="button"
                      onClick={() => setCmsType(cms)}
                      className={`px-3 py-1.5 rounded-md text-[12px] font-medium border transition-colors ${
                        cmsType === cms
                          ? 'bg-[#5278ff] text-white border-[#5278ff]'
                          : 'border-[rgba(148,163,184,0.2)] text-[#94a3b8] hover:text-white'
                      }`}
                    >
                      {cms}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex flex-col gap-1.5 text-[12px] text-[#cbd5e1]">
                <span>Competitor Domains (comma-separated, optional)</span>
                <input
                  id="ob-comp"
                  type="text"
                  value={competitorInput}
                  onChange={(e) => setCompetitorInput(e.target.value)}
                  placeholder="clovedental.in, sabkadentist.in"
                  className="h-11 px-3 rounded-lg border border-[rgba(148,163,184,0.18)] bg-[rgba(255,255,255,0.035)] font-mono text-[13px] text-white placeholder:text-[#64748b] focus:border-[#5278ff] focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-[12px] text-[#cbd5e1]">
                <span>Primary Commercial AI Prompt (optional)</span>
                <input
                  id="ob-prompt"
                  type="text"
                  value={trackedPrompt}
                  onChange={(e) => setTrackedPrompt(e.target.value)}
                  placeholder="Best dental clinic in Bengaluru with transparent pricing"
                  className="h-11 px-3 rounded-lg border border-[rgba(148,163,184,0.18)] bg-[rgba(255,255,255,0.035)] text-[13px] text-white placeholder:text-[#64748b] focus:border-[#5278ff] focus:outline-none"
                />
              </label>

              {errorMsg && (
                <div className="px-3 py-2 rounded-lg border border-[rgba(239,68,68,0.35)] bg-[rgba(239,68,68,0.1)] text-[#fca5a5] text-[12px]">
                  {errorMsg}
                </div>
              )}

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="h-10 px-4 rounded-lg text-[13px] text-[#94a3b8] hover:text-white"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleStartScan}
                  className="rp-btn-primary h-10 px-5 rounded-lg inline-flex items-center gap-2 text-[13px] font-semibold disabled:opacity-60"
                >
                  <span>Create Workspace &amp; Save Domain</span>
                  <FigmaIcon name="arrow" size={15} />
                </button>
              </div>
            </div>
          )}

          {/* Step 4 */}
          {step === 4 && (
            <div className="mt-10 max-w-[520px] mx-auto flex flex-col gap-6">
              <div className="flex flex-col sm:flex-row items-center justify-center gap-8 text-left">
                <div
                  className="audit-ring"
                  style={{ '--pct': `${scanStage >= 3 ? 100 : scanStage * 34}%` } as React.CSSProperties}
                >
                  <span className="relative z-10 text-[22px] font-semibold text-white tabular-nums">
                    {scanStage >= 3 ? '100%' : `${Math.max(25, scanStage * 34)}%`}
                  </span>
                </div>

                <div className="flex flex-col gap-3">
                  {[
                    { s: 1, label: 'Validating public domain & creating owner membership' },
                    { s: 2, label: 'Persisting website baseline, rivals & AI prompt' },
                    { s: 3, label: 'Opening Citevy AI Command Center' },
                  ].map((row) => {
                    const done = scanStage >= row.s;
                    return (
                      <p
                        key={row.s}
                        className={`flex items-center gap-2.5 text-[13px] ${
                          done ? 'text-[#e2e8f0]' : 'text-[#738096]'
                        }`}
                      >
                        <span
                          className={`w-5 h-5 rounded-full grid place-items-center shrink-0 ${
                            done
                              ? 'bg-[rgba(34,197,94,0.14)] text-[#4bd27e]'
                              : 'bg-[rgba(82,120,255,0.12)] text-[#8da5ff]'
                          }`}
                        >
                          {done ? <FigmaIcon name="check" size={12} /> : <span className="text-[10px]">•</span>}
                        </span>
                        <span>{row.label}</span>
                      </p>
                    );
                  })}
                </div>
              </div>

              {errorMsg && (
                <div className="flex flex-col gap-3 text-left">
                  <div className="px-3.5 py-2.5 rounded-lg border border-[rgba(239,68,68,0.35)] bg-[rgba(239,68,68,0.1)] text-[#fca5a5] text-[12px]">
                    {errorMsg}
                  </div>
                  <div>
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg('');
                        setStep(3);
                      }}
                      className="rp-btn-secondary h-9 px-4 rounded-lg text-[12px] font-medium"
                    >
                      ← Back &amp; Edit
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
