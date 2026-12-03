'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AiPromptRow, WebsiteProfile } from '../../types/rankpilot';
import { EmptyStateCard, ErrorBanner, LoadingCard } from '../ui/AsyncStates';
import { EngineHeaderBanner, FigmaIcon, MiniBarsChart } from '../ui/FigmaPrimitives';

interface ProviderInfo {
  id: 'gemini' | 'openai' | 'anthropic';
  displayName: string;
  available: boolean;
  configured: boolean;
  defaultModel: string;
  note: string;
}

interface LivePromptRecord {
  id: string;
  prompt_text: string;
  topic: string;
  intent: string;
  country: string;
  language: string;
  is_active: boolean;
  group_id: string | null;
}

interface LiveVisibilityRun {
  id: string;
  provider: string;
  model_id: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  country: string;
  language: string;
  grounding_enabled: boolean;
  total_prompts: number;
  completed_prompts: number;
  failed_prompts: number;
  brand_mention_rate: number | null;
  methodology_version: string;
  error_message: string | null;
  run_at: string;
  completed_at: string | null;
}

interface LiveVisibilityResponse {
  id: string;
  run_id: string;
  prompt_id: string;
  prompt_text: string;
  topic: string;
  country: string;
  language: string;
  provider: string;
  model_id: string;
  grounding_used: boolean;
  raw_response: string;
  analysis_status: 'completed' | 'failed' | 'partial';
  brand_mentioned: boolean;
  brand_position_rank: number | null;
  brand_context: string | null;
  sentiment: 'Positive' | 'Neutral' | 'Absent' | 'Negative';
  competitor_mentions_json: Array<{ domain: string; mentionCount: number; sentiment: string; snippet?: string }>;
  urls_extracted: string[];
  grounded_sources_json: Array<{ url: string; title: string }>;
  evidence_snippets: string[];
  error_message: string | null;
  methodology_version: string;
  sampled_at: string;
}

interface GeoDiagnostics {
  brandPositioningSummary: string;
  missingBusinessInfo: string[];
  contentGaps: string[];
  actionableNextSteps: string[];
}

interface GeoEngineViewProps {
  site: WebsiteProfile;
  prompts: AiPromptRow[];
  isReadOnlySample: boolean;
  onAddPrompt: (promptText: string, intent: AiPromptRow['intent']) => void;
  onOpenContentStudio: (topic: string) => void;
  onVisibilityUpdated?: (mentionRate: number, completedPrompts: number) => void;
  onNotify: (msg: string) => void;
}

export const GeoEngineView: React.FC<GeoEngineViewProps> = ({
  site,
  prompts,
  isReadOnlySample,
  onAddPrompt,
  onOpenContentStudio,
  onVisibilityUpdated,
  onNotify,
}) => {
  // Shared form state
  const [newPrompt, setNewPrompt] = useState('');
  const [newTopic, setNewTopic] = useState('Core Services');
  const [newIntent, setNewIntent] = useState<AiPromptRow['intent']>('Commercial');
  const [country, setCountry] = useState('IN');
  const [language, setLanguage] = useState('en');
  const [enableGrounding, setEnableGrounding] = useState(true);
  const [selectedSampleId, setSelectedSampleId] = useState<string>(prompts[0]?.id ?? '');

  // Live workspace state
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [livePrompts, setLivePrompts] = useState<LivePromptRecord[]>([]);
  const [runs, setRuns] = useState<LiveVisibilityRun[]>([]);
  const [responses, setResponses] = useState<LiveVisibilityResponse[]>([]);
  const [topicVisibility, setTopicVisibility] = useState<
    Array<{ topic: string; sampledResponses: number; brandMentions: number; mentionRate: number }>
  >([]);
  const [competitorComparison, setCompetitorComparison] = useState<
    Array<{ domain: string; responsesWithMention: number; totalSampled: number; mentionRate: number }>
  >([]);
  const [absentBrandPrompts, setAbsentBrandPrompts] = useState<
    Array<{ promptText: string; topic: string; absentCount: number }>
  >([]);
  const [brandMentionRate, setBrandMentionRate] = useState<number>(0);
  const [diagnostics, setDiagnostics] = useState<GeoDiagnostics | null>(null);
  const [selectedResponseId, setSelectedResponseId] = useState<string>('');
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [runningBatch, setRunningBatch] = useState(false);
  const [runningDiagnostics, setRunningDiagnostics] = useState(false);

  const loadLiveGeoData = useCallback(async () => {
    if (isReadOnlySample) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/ai/visibility?websiteId=${encodeURIComponent(site.id)}`);
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json?.error || 'Failed loading live GEO visibility data.');
        setLoading(false);
        return;
      }

      setProviders(json.providers ?? []);
      setLivePrompts(json.prompts ?? []);
      setRuns(json.runs ?? []);
      setResponses(json.responses ?? []);
      setTopicVisibility(json.topicVisibility ?? []);
      setCompetitorComparison(json.competitorComparison ?? []);
      setAbsentBrandPrompts(json.absentBrandPrompts ?? []);
      setBrandMentionRate(Number(json.brandMentionRate ?? 0));
      setDiagnostics(json.latestDiagnostics ?? null);

      if ((json.responses ?? []).length > 0 && !selectedResponseId) {
        setSelectedResponseId(String(json.responses[0].id));
      }

      const latest = json.latestRun as LiveVisibilityRun | null;
      if (latest && (latest.status === 'queued' || latest.status === 'running')) {
        setActiveRunId(latest.id);
        setRunningBatch(true);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error loading GEO Engine.');
    } finally {
      setLoading(false);
    }
  }, [isReadOnlySample, site.id, selectedResponseId]);

  useEffect(() => {
    setSelectedResponseId('');
    setActiveRunId(null);
    setRunningBatch(false);
    if (!isReadOnlySample) {
      loadLiveGeoData();
    }
  }, [isReadOnlySample, site.id, loadLiveGeoData]);

  // Poll active visibility run until completed or failed
  useEffect(() => {
    if (!activeRunId || isReadOnlySample) return;
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/ai/visibility/${encodeURIComponent(activeRunId)}`);
        const json = await res.json();
        if (!res.ok || !json.run) return;

        const run = json.run as LiveVisibilityRun;
        setRuns((prev) => {
          const others = prev.filter((r) => r.id !== run.id);
          return [run, ...others];
        });
        if (Array.isArray(json.responses)) {
          setResponses(json.responses);
        }

        if (run.status === 'completed' || run.status === 'failed') {
          window.clearInterval(timer);
          setActiveRunId(null);
          setRunningBatch(false);
          await loadLiveGeoData();
          if (run.status === 'completed') {
            const rate = Number(run.brand_mention_rate ?? 0);
            onVisibilityUpdated?.(rate, run.completed_prompts);
            onNotify(`AI visibility sampling finished (${run.completed_prompts}/${run.total_prompts} prompts, ${rate}% mention rate).`);
          } else {
            setErrorMsg(run.error_message || 'Visibility sampling batch failed.');
          }
        }
      } catch {
        // transient poll error ignored
      }
    }, 2200);

    return () => window.clearInterval(timer);
  }, [activeRunId, isReadOnlySample, loadLiveGeoData, onNotify, onVisibilityUpdated]);

  const handleSubmitPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPrompt.trim()) return;

    if (isReadOnlySample) {
      onAddPrompt(newPrompt.trim(), newIntent);
      setNewPrompt('');
      return;
    }

    setErrorMsg('');
    const res = await fetch('/api/ai/prompts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        websiteId: site.id,
        promptText: newPrompt.trim(),
        topic: newTopic.trim() || 'General',
        intent: newIntent,
        country,
        language,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setErrorMsg(json?.error || 'Failed creating tracked prompt.');
      return;
    }

    setNewPrompt('');
    await loadLiveGeoData();
    onNotify('Saved tracked prompt to PostgreSQL.');
  };

  const handleDeletePrompt = async (promptId: string) => {
    if (isReadOnlySample) return;
    const res = await fetch(
      `/api/ai/prompts?websiteId=${encodeURIComponent(site.id)}&promptId=${encodeURIComponent(promptId)}`,
      { method: 'DELETE' }
    );
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setErrorMsg(json?.error || 'Could not delete prompt.');
      return;
    }
    await loadLiveGeoData();
    onNotify('Removed tracked prompt.');
  };

  const handleRunVisibilitySampling = async () => {
    if (isReadOnlySample) {
      onNotify('Read-Only Sample Preview: Sign in to run live Gemini visibility sampling.');
      return;
    }
    setErrorMsg('');
    setRunningBatch(true);
    try {
      const res = await fetch('/api/ai/visibility/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: site.id,
          provider: 'gemini',
          enableGrounding,
          country,
          language,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setRunningBatch(false);
        setErrorMsg(json?.error || 'Failed starting visibility sampling.');
        return;
      }
      setActiveRunId(json.runId);
      onNotify(`Queued AI visibility sampling (${json.totalPrompts} prompts via Gemini)...`);
    } catch (err) {
      setRunningBatch(false);
      setErrorMsg(err instanceof Error ? err.message : 'Network error starting visibility sampling.');
    }
  };

  const handleRunDiagnostics = async () => {
    if (isReadOnlySample) return;
    setErrorMsg('');
    setRunningDiagnostics(true);
    try {
      const res = await fetch('/api/geo/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ websiteId: site.id, provider: 'gemini' }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json?.error || 'Failed synthesizing GEO diagnostics.');
      } else {
        setDiagnostics(json.diagnostics);
        onNotify('Updated GEO positioning & content gap diagnostics.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed synthesizing GEO diagnostics.');
    } finally {
      setRunningDiagnostics(false);
    }
  };

  // Sample mode UI preserved faithfully
  if (isReadOnlySample) {
    const selected = prompts.find((p) => p.id === selectedSampleId) ?? prompts[0];
    const badgeClass = (state: 'Cited #1' | 'Mentioned' | 'Not Cited') => {
      if (state === 'Cited #1') return 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]';
      if (state === 'Mentioned') return 'bg-[rgba(82,120,255,0.14)] text-[#8da6ff]';
      return 'bg-[var(--glass)] text-[var(--muted-2)] border border-[var(--line)]';
    };

    return (
      <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
            <span>Growth Engines</span>
            <FigmaIcon name="chevron" size={11} />
            <span>GEO Engine</span>
          </div>
          <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
            GEO Engine — Generative AI Citations (Sample Data)
          </h1>
          <p className="mt-1 text-[13px] text-[var(--muted)]">
            Representative sample view across ChatGPT, Gemini, Perplexity, and Claude for{' '}
            <span className="font-mono text-[var(--text)]">{site.domain}</span>. Sign in to run live sampled AI visibility checks.
          </p>
        </div>

        <EngineHeaderBanner
          icon="globe"
          kicker="Generative Engine Optimization • Sample Preview"
          title={`Sample citation intelligence for ${site.domain}`}
          subtitle={`Tracking ${prompts.length} sample prompts across 4 foundational LLMs`}
          isLiveConnected={false}
        />

        <section className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {[
            { label: 'AI Visibility (Sample)', val: site.kpis.aiMentionRate.value, delta: site.kpis.aiMentionRate.delta, bars: [38, 44, 51, 56, 60, 64, 68, 71] },
            { label: 'Citation Coverage (Sample)', val: site.kpis.citationCoverage.value, delta: site.kpis.citationCoverage.delta, bars: [52, 58, 62, 69, 73, 78, 81, 84] },
            { label: 'Tracked Prompts', val: `${prompts.length}`, delta: 'Sample workspace', bars: [45, 55, 62, 70, 74, 82, 90, 96] },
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

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-8 glass-card overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                  <th className="px-4 py-3 font-medium">Prompt</th>
                  <th className="px-4 py-3 font-medium">ChatGPT</th>
                  <th className="px-4 py-3 font-medium">Gemini</th>
                  <th className="px-4 py-3 font-medium">Perplexity</th>
                  <th className="px-4 py-3 font-medium">Claude</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {prompts.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => setSelectedSampleId(row.id)}
                    className={`cursor-pointer transition-colors hover:bg-[var(--glass-hover)] ${
                      selected?.id === row.id ? 'bg-[rgba(82,120,255,0.08)]' : ''
                    }`}
                  >
                    <td className="px-4 py-3 text-[12.5px] font-medium text-[var(--text)]">{row.prompt}</td>
                    <td className="px-4 py-3"><span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${badgeClass(row.chatgpt)}`}>{row.chatgpt}</span></td>
                    <td className="px-4 py-3"><span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${badgeClass(row.gemini)}`}>{row.gemini}</span></td>
                    <td className="px-4 py-3"><span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${badgeClass(row.perplexity)}`}>{row.perplexity}</span></td>
                    <td className="px-4 py-3"><span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${badgeClass(row.claude)}`}>{row.claude}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {selected && (
            <aside className="lg:col-span-4 glass-card p-5 flex flex-col gap-4">
              <div className="pb-3 border-b border-[var(--line)]">
                <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#a78bfa]">
                  SAMPLE CITATION INSPECTOR
                </span>
                <h2 className="mt-1 text-[14px] font-semibold text-[var(--text)] leading-snug">
                  {selected.prompt}
                </h2>
              </div>
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-[var(--muted)]">
                  Sentiment: <strong className="text-[var(--text)]">{selected.sentiment}</strong>
                </span>
                <span className="font-mono text-[#8da6ff]">{selected.topCompetitor}</span>
              </div>
              <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3.5 text-[12.5px] text-[var(--muted)] leading-relaxed">
                {selected.excerpt}
              </div>
              <button
                type="button"
                onClick={() => onOpenContentStudio(selected.prompt)}
                className="w-full h-10 rounded-[9px] rp-btn-primary text-[12px] font-semibold"
              >
                Preview in Content Studio
              </button>
            </aside>
          )}
        </div>
      </div>
    );
  }

  // Live Authenticated Mode
  const latestRun = runs[0] ?? null;
  const geminiProvider = providers.find((p) => p.id === 'gemini');
  const selectedResponse = responses.find((r) => r.id === selectedResponseId) ?? responses[0] ?? null;

  return (
    <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
            <span>Growth Engines</span>
            <FigmaIcon name="chevron" size={11} />
            <span>GEO Engine</span>
          </div>
          <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
            GEO Engine — Live AI Visibility &amp; Mentions
          </h1>
          <p className="mt-1 text-[13px] text-[var(--muted)]">
            Sample configured AI models on real buyer queries for{' '}
            <span className="font-mono text-[var(--text)]">{site.domain}</span> and audit verbatim mentions, competitor share, and source provenance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={runningDiagnostics || responses.length === 0}
            onClick={handleRunDiagnostics}
            className="h-9 px-3.5 rounded-[9px] rp-btn-secondary text-[12px] font-semibold disabled:opacity-50"
          >
            {runningDiagnostics ? 'Synthesizing...' : 'Synthesize GEO Gaps'}
          </button>
          <button
            type="button"
            disabled={runningBatch || livePrompts.length === 0 || (geminiProvider ? !geminiProvider.configured : false)}
            onClick={handleRunVisibilitySampling}
            className="h-9 px-4 rounded-[9px] rp-btn-primary inline-flex items-center gap-2 text-[12px] font-semibold disabled:opacity-50"
          >
            <FigmaIcon name="spark" size={14} />
            <span>
              {runningBatch
                ? `Sampling (${latestRun?.completed_prompts ?? 0}/${latestRun?.total_prompts ?? livePrompts.length})...`
                : 'Run AI Visibility Sampling'}
            </span>
          </button>
        </div>
      </div>

      {/* Methodology & Provider Availability Disclosure */}
      <div className="rounded-xl border border-[rgba(82,120,255,0.28)] bg-[rgba(82,120,255,0.06)] px-4 py-3 text-[12px] text-[var(--muted)] flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-[var(--text)]">
            Sampling Methodology ({latestRun?.methodology_version ?? 'v1.0-sampled-ai'})
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {providers.map((p) => (
              <span
                key={p.id}
                title={p.note}
                className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium border ${
                  p.available && p.configured
                    ? 'bg-[rgba(34,197,94,0.12)] border-[rgba(34,197,94,0.3)] text-[#4ade80]'
                    : 'bg-[var(--glass)] border-[var(--line)] text-[var(--muted-2)]'
                }`}
              >
                {p.displayName}: {p.available ? (p.configured ? 'Ready' : 'Key Missing') : 'Not Connected'}
              </span>
            ))}
          </div>
        </div>
        <p>
          Results reflect direct sampled responses from configured server AI providers (currently Google Gemini{enableGrounding ? ' with Google Search grounding when available' : ''}), NOT universal search engine rankings. OpenAI &amp; Anthropic adapters are disabled until configured.
        </p>
      </div>

      {geminiProvider && !geminiProvider.configured && (
        <ErrorBanner message="GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY to your environment variables to enable live AI visibility sampling." />
      )}

      {errorMsg && <ErrorBanner message={errorMsg} onRetry={loadLiveGeoData} />}

      {/* KPI Row */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {[
          {
            label: 'Sampled Brand Mention Rate',
            val: runs.length > 0 ? `${brandMentionRate}%` : '—',
            delta: latestRun ? `${latestRun.completed_prompts}/${latestRun.total_prompts} sampled` : 'No runs yet',
            bars: runs.slice(0, 8).reverse().map((r) => Math.max(8, Number(r.brand_mention_rate ?? 0))),
          },
          {
            label: 'Active Tracked Prompts',
            val: `${livePrompts.filter((p) => p.is_active).length}`,
            delta: `${topicVisibility.length} topics tracked`,
            bars: [20, 35, 45, 55, 65, 75, 85, 95],
          },
          {
            label: 'Absent-Brand Opportunities',
            val: `${absentBrandPrompts.length}`,
            delta: absentBrandPrompts.length > 0 ? 'Prompts missing brand' : 'No gaps detected yet',
            bars: [30, 35, 40, 45, 50, 55, 60, 65],
            warn: absentBrandPrompts.length > 0,
          },
        ].map((stat) => (
          <article key={stat.label} className="glass-card relative overflow-hidden p-4 sm:p-5 h-[126px] flex flex-col justify-between">
            <span className="text-[12px] text-[var(--muted)]">{stat.label}</span>
            <div>
              <b className="block text-[26px] font-semibold tracking-[-0.04em] text-[var(--text)] tabular-nums leading-none">
                {stat.val}
              </b>
              <em className={`mt-1.5 inline-block text-[11px] not-italic font-medium ${stat.warn ? 'text-[#fbbf24]' : 'text-[#39cb70]'}`}>
                {stat.delta}
              </em>
            </div>
            <div className="absolute right-4 bottom-4 w-[38%]">
              <MiniBarsChart heights={stat.bars.length > 0 ? stat.bars : [12, 16, 12, 18]} className="h-[50px]" />
            </div>
          </article>
        ))}
      </section>

      {/* Add Tracked Prompt + Sampling Config */}
      <form
        onSubmit={handleSubmitPrompt}
        className="glass-card p-4 flex flex-col gap-3"
      >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center">
          <input
            type="text"
            value={newPrompt}
            onChange={(e) => setNewPrompt(e.target.value)}
            placeholder={`Add buyer question to track for ${site.businessName} (e.g. Best ${site.industry.toLowerCase()} clinics in ${site.regionLabel})...`}
            className="md:col-span-5 h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[13px] text-[var(--text)] placeholder:text-[var(--muted-2)] focus:border-[#5278ff] focus:outline-none"
          />
          <input
            type="text"
            value={newTopic}
            onChange={(e) => setNewTopic(e.target.value)}
            placeholder="Topic group"
            className="md:col-span-2 h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)] focus:border-[#5278ff] focus:outline-none"
          />
          <select
            value={newIntent}
            onChange={(e) => setNewIntent(e.target.value as AiPromptRow['intent'])}
            className="md:col-span-2 h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
          >
            <option value="Commercial">Commercial</option>
            <option value="Transactional">Transactional</option>
            <option value="Local">Local</option>
            <option value="Informational">Informational</option>
          </select>
          <div className="md:col-span-1 flex items-center gap-1">
            <input
              type="text"
              value={country}
              onChange={(e) => setCountry(e.target.value.toUpperCase().slice(0, 6))}
              aria-label="Country code"
              className="w-full h-9 px-2 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[12px] text-center text-[var(--text)]"
            />
          </div>
          <button
            type="submit"
            className="md:col-span-2 h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold whitespace-nowrap"
          >
            Add Prompt
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--muted)] pt-1 border-t border-[var(--line)]">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={enableGrounding}
              onChange={(e) => setEnableGrounding(e.target.checked)}
              className="rounded border-[var(--line)]"
            />
            <span>Enable Google Search grounding when supported (separates grounded citations from model-generated URLs)</span>
          </label>
          <div className="flex items-center gap-2">
            <span>Language:</span>
            <input
              type="text"
              value={language}
              onChange={(e) => setLanguage(e.target.value.toLowerCase().slice(0, 8))}
              className="w-14 h-7 px-2 rounded border border-[var(--line)] bg-[var(--glass)] font-mono text-[11px] text-center text-[var(--text)]"
            />
          </div>
        </div>
      </form>

      {loading ? (
        <LoadingCard title="Loading live AI visibility telemetry..." />
      ) : livePrompts.length === 0 ? (
        <EmptyStateCard
          icon="neurology"
          title="No tracked prompts configured yet"
          description="Add 3 to 5 commercial or local buyer prompts above, then click Run AI Visibility Sampling to measure live Gemini mentions and grounded citations."
        />
      ) : (
        <>
          {/* Sampled Responses & Evidence Inspector */}
          {responses.length === 0 ? (
            <EmptyStateCard
              icon="spark"
              title={`${livePrompts.length} prompts ready to sample`}
              description="Click Run AI Visibility Sampling above to execute your first persisted Gemini sampling run across these tracked prompts."
              actionLabel="Run AI Visibility Sampling"
              onAction={handleRunVisibilitySampling}
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              <div className="lg:col-span-7 glass-card overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                      <th className="px-4 py-3 font-medium">Sampled Prompt</th>
                      <th className="px-4 py-3 font-medium">Topic</th>
                      <th className="px-4 py-3 font-medium">Brand Mention</th>
                      <th className="px-4 py-3 font-medium">Citations</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {responses.map((resp) => (
                      <tr
                        key={resp.id}
                        onClick={() => setSelectedResponseId(resp.id)}
                        className={`cursor-pointer transition-colors hover:bg-[var(--glass-hover)] ${
                          selectedResponse?.id === resp.id ? 'bg-[rgba(82,120,255,0.08)]' : ''
                        }`}
                      >
                        <td className="px-4 py-3">
                          <p className="text-[12.5px] font-medium text-[var(--text)]">{resp.prompt_text}</p>
                          <p className="text-[11px] text-[var(--muted-2)] mt-0.5 font-mono">
                            {resp.provider} · {resp.model_id} · {resp.country}/{resp.language}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-[12px] text-[var(--muted)]">{resp.topic}</td>
                        <td className="px-4 py-3">
                          {resp.analysis_status === 'failed' ? (
                            <span className="px-2 py-0.5 rounded-full text-[11px] bg-[rgba(239,68,68,0.14)] text-[#fca5a5]">
                              Failed
                            </span>
                          ) : resp.brand_mentioned ? (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[rgba(34,197,94,0.14)] text-[#4ade80]">
                              Mentioned {resp.brand_position_rank ? `#${resp.brand_position_rank}` : ''}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[11px] bg-[var(--glass)] border border-[var(--line)] text-[var(--muted-2)]">
                              Not Mentioned
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-[11.5px] text-[#8da6ff]">
                          {resp.grounded_sources_json.length} grounded · {resp.urls_extracted.length} text
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {selectedResponse && (
                <aside className="lg:col-span-5 glass-card p-5 flex flex-col gap-3.5 lg:sticky lg:top-[74px]">
                  <div className="pb-3 border-b border-[var(--line)]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#a78bfa]">
                        SAMPLED RESPONSE EVIDENCE
                      </span>
                      <span className="text-[11px] font-mono text-[var(--muted-2)]">
                        {selectedResponse.grounding_used ? 'Grounded Search' : 'Model Output'}
                      </span>
                    </div>
                    <h2 className="mt-1 text-[14px] font-semibold text-[var(--text)] leading-snug">
                      {selectedResponse.prompt_text}
                    </h2>
                  </div>

                  {selectedResponse.error_message ? (
                    <ErrorBanner message={selectedResponse.error_message} />
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                        <span className="text-[var(--muted)]">
                          Sentiment: <strong className="text-[var(--text)]">{selectedResponse.sentiment}</strong>
                        </span>
                        <span className="text-[var(--muted)]">
                          Competitors:{' '}
                          <strong className="font-mono text-[#8da6ff]">
                            {selectedResponse.competitor_mentions_json.length > 0
                              ? selectedResponse.competitor_mentions_json.map((c) => c.domain).join(', ')
                              : 'None detected'}
                          </strong>
                        </span>
                      </div>

                      {selectedResponse.brand_context && (
                        <div className="rounded-lg border border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.08)] p-3 text-[12px] text-[var(--text)]">
                          <span className="block text-[10px] uppercase font-semibold text-[#4ade80] mb-1">
                            Brand Mention Snippet
                          </span>
                          {selectedResponse.brand_context}
                        </div>
                      )}

                      <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3 text-[12px] text-[var(--muted)] max-h-56 overflow-y-auto whitespace-pre-wrap leading-relaxed">
                        {selectedResponse.raw_response}
                      </div>

                      {selectedResponse.grounded_sources_json.length > 0 && (
                        <div className="flex flex-col gap-1">
                          <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#4ade80]">
                            Grounded Search Sources ({selectedResponse.grounded_sources_json.length})
                          </span>
                          {selectedResponse.grounded_sources_json.slice(0, 5).map((src) => (
                            <a
                              key={src.url}
                              href={src.url}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[11.5px] text-[#8da6ff] hover:underline truncate font-mono"
                            >
                              {src.title || src.url}
                            </a>
                          ))}
                        </div>
                      )}

                      {selectedResponse.urls_extracted.length > 0 && (
                        <div className="flex flex-col gap-1">
                          <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--muted-2)]">
                            URLs Returned in Model Text ({selectedResponse.urls_extracted.length})
                          </span>
                          {selectedResponse.urls_extracted.slice(0, 4).map((url) => (
                            <span key={url} className="text-[11px] font-mono text-[var(--muted)] truncate">
                              {url}
                            </span>
                          ))}
                        </div>
                      )}
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenContentStudio(selectedResponse.prompt_text)}
                    className="w-full h-9 rounded-[9px] rp-btn-primary text-[12px] font-semibold"
                  >
                    Create Answer Content in Studio
                  </button>
                </aside>
              )}
            </div>
          )}

          {/* Topic Visibility & Competitor Mention Matrix */}
          {(topicVisibility.length > 0 || competitorComparison.length > 0) && (
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <article className="glass-card p-5 flex flex-col gap-3">
                <h3 className="text-[14px] font-semibold text-[var(--text)]">Topic-Level Brand Visibility</h3>
                {topicVisibility.length === 0 ? (
                  <p className="text-[12px] text-[var(--muted)]">Run visibility sampling to aggregate by topic.</p>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {topicVisibility.map((t) => (
                      <div key={t.topic} className="flex items-center justify-between gap-3 text-[12.5px]">
                        <span className="text-[var(--text)] font-medium">{t.topic}</span>
                        <div className="flex items-center gap-3 font-mono text-[11.5px]">
                          <span className="text-[var(--muted)]">{t.brandMentions}/{t.sampledResponses}</span>
                          <span className="text-[#4ade80] font-semibold">{t.mentionRate}%</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </article>

              <article className="glass-card p-5 flex flex-col gap-3">
                <h3 className="text-[14px] font-semibold text-[var(--text)]">Competitor Mention Comparison</h3>
                {competitorComparison.length === 0 ? (
                  <p className="text-[12px] text-[var(--muted)]">Add competitor domains in Onboarding or Competitors view to compare.</p>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {competitorComparison.map((c) => (
                      <div key={c.domain} className="flex items-center justify-between gap-3 text-[12.5px]">
                        <span className="font-mono text-[var(--text)]">{c.domain}</span>
                        <div className="flex items-center gap-3 font-mono text-[11.5px]">
                          <span className="text-[var(--muted)]">{c.responsesWithMention}/{c.totalSampled}</span>
                          <span className="text-[#8da6ff] font-semibold">{c.mentionRate}%</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </article>
            </section>
          )}

          {/* Synthesized GEO Diagnostics */}
          {diagnostics && (
            <section className="glass-card p-5 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#a78bfa]">
                  GEMINI GEO DIAGNOSTIC SYNTHESIS
                </span>
                <span className="text-[11px] text-[var(--muted-2)]">Grounded in empirical sampled responses</span>
              </div>
              <p className="text-[13px] text-[var(--text)] leading-relaxed">{diagnostics.brandPositioningSummary}</p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[12px]">
                <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3">
                  <strong className="block text-[var(--text)] mb-1.5">Missing Business Info</strong>
                  <ul className="space-y-1 text-[var(--muted)]">
                    {diagnostics.missingBusinessInfo.map((item, i) => <li key={i}>• {item}</li>)}
                  </ul>
                </div>
                <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3">
                  <strong className="block text-[var(--text)] mb-1.5">Content &amp; Proof Gaps</strong>
                  <ul className="space-y-1 text-[var(--muted)]">
                    {diagnostics.contentGaps.map((item, i) => <li key={i}>• {item}</li>)}
                  </ul>
                </div>
                <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3">
                  <strong className="block text-[var(--text)] mb-1.5">Next Steps</strong>
                  <ul className="space-y-1 text-[var(--muted)]">
                    {diagnostics.actionableNextSteps.map((item, i) => <li key={i}>• {item}</li>)}
                  </ul>
                </div>
              </div>
            </section>
          )}

          {/* Tracked Prompt Inventory */}
          <section className="glass-card p-4 flex flex-col gap-2">
            <h3 className="text-[13px] font-semibold text-[var(--text)]">
              Managed Tracked Prompts ({livePrompts.length})
            </h3>
            <div className="divide-y divide-[var(--line)]">
              {livePrompts.map((p) => (
                <div key={p.id} className="py-2 flex items-center justify-between gap-3 text-[12px]">
                  <div className="min-w-0">
                    <span className="text-[var(--text)] font-medium">{p.prompt_text}</span>
                    <span className="ml-2 font-mono text-[11px] text-[var(--muted-2)]">
                      [{p.topic} · {p.intent} · {p.country}/{p.language}]
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeletePrompt(p.id)}
                    className="text-[11px] text-[#fca5a5] hover:underline shrink-0"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
};
