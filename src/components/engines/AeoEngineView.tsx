'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AiPromptRow, WebsiteProfile } from '../../types/rankpilot';
import { EmptyStateCard, ErrorBanner, LoadingCard } from '../ui/AsyncStates';
import { EngineHeaderBanner, FigmaIcon, MiniBarsChart } from '../ui/FigmaPrimitives';

interface LiveAeoOpportunity {
  id: string;
  question: string;
  topic: string;
  relevant_url: string | null;
  existing_answer_evidence: string | null;
  answer_gap: string;
  suggested_answer: string;
  suggested_headings: string[];
  recommended_schema: string;
  confidence: number;
  priority: 'Critical' | 'High' | 'Medium' | 'Low';
  supporting_source: string;
  status: 'open' | 'drafted' | 'dismissed';
  created_at: string;
}

interface AeoEngineViewProps {
  site: WebsiteProfile;
  prompts: AiPromptRow[];
  isReadOnlySample: boolean;
  searchQuery: string;
  onOpenContentStudio: (topic: string) => void;
  onNotify?: (msg: string) => void;
}

export const AeoEngineView: React.FC<AeoEngineViewProps> = ({
  site,
  prompts,
  isReadOnlySample,
  searchQuery,
  onOpenContentStudio,
  onNotify,
}) => {
  const [intentFilter, setIntentFilter] = useState<
    'All' | 'Commercial' | 'Transactional' | 'Local' | 'Informational'
  >('All');

  // Live workspace state
  const [loading, setLoading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [opportunities, setOpportunities] = useState<LiveAeoOpportunity[]>([]);
  const [schemaDisclaimer, setSchemaDisclaimer] = useState(
    'Structured data clarifies page semantics for crawlers, but does not guarantee Google rich results or AI answer citations.'
  );
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'drafted'>('all');

  const loadOpportunities = useCallback(async () => {
    if (isReadOnlySample) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/aeo/opportunities?websiteId=${encodeURIComponent(site.id)}`);
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json?.error || 'Failed loading AEO opportunities.');
      } else {
        setOpportunities(json.opportunities ?? []);
        if (json.schemaDisclaimer) setSchemaDisclaimer(json.schemaDisclaimer);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error loading AEO opportunities.');
    } finally {
      setLoading(false);
    }
  }, [isReadOnlySample, site.id]);

  useEffect(() => {
    if (!isReadOnlySample) {
      loadOpportunities();
    }
  }, [isReadOnlySample, site.id, loadOpportunities]);

  const handleRunAeoAnalysis = async () => {
    if (isReadOnlySample) {
      onNotify?.('Read-Only Sample Preview: Sign in to analyze live crawled pages with AEO Engine.');
      return;
    }
    setAnalyzing(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/aeo/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ websiteId: site.id, provider: 'gemini' }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json?.error || 'AEO analysis failed.');
      } else {
        setOpportunities(json.opportunities ?? []);
        if (json.schemaDisclaimer) setSchemaDisclaimer(json.schemaDisclaimer);
        onNotify?.(`Generated ${(json.opportunities ?? []).length} AEO question & direct-answer opportunities.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error running AEO analysis.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleUpdateOpportunityStatus = async (
    opportunityId: string,
    status: 'open' | 'drafted' | 'dismissed'
  ) => {
    if (isReadOnlySample) return;
    const res = await fetch('/api/aeo/opportunities', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ websiteId: site.id, opportunityId, status }),
    });
    if (res.ok) {
      setOpportunities((prev) =>
        prev.map((o) => (o.id === opportunityId ? { ...o, status } : o))
      );
    }
  };

  const sampleFiltered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return prompts.filter((p) => {
      if (intentFilter !== 'All' && p.intent !== intentFilter) return false;
      if (!q) return true;
      return p.prompt.toLowerCase().includes(q) || p.topCompetitor.toLowerCase().includes(q);
    });
  }, [prompts, intentFilter, searchQuery]);

  if (isReadOnlySample) {
    return (
      <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
              <span>Growth Engines</span>
              <FigmaIcon name="chevron" size={11} />
              <span>AEO Engine</span>
            </div>
            <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
              AEO Engine — Answer Engine Optimization (Sample Data)
            </h1>
            <p className="mt-1 text-[13px] text-[var(--muted)]">
              Sample question discovery and structured direct-answer opportunities for{' '}
              <span className="font-mono text-[var(--text)]">{site.domain}</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenContentStudio('Direct Answer FAQ Block')}
            className="h-9 px-4 rounded-[9px] rp-btn-primary inline-flex items-center gap-2 text-[12px] font-semibold whitespace-nowrap shrink-0"
          >
            <FigmaIcon name="content" size={14} />
            <span>Preview Content Studio</span>
          </button>
        </div>

        <EngineHeaderBanner
          icon="target"
          kicker="Answer Engine Optimization • Sample Preview"
          title={`Sample direct-answer readiness for ${site.domain}`}
          subtitle="Sample metrics shown · Sign in to analyze live crawled pages"
          isLiveConnected={false}
        />

        <div className="flex flex-wrap gap-1.5">
          {(['All', 'Commercial', 'Transactional', 'Local', 'Informational'] as const).map((intent) => (
            <button
              key={intent}
              type="button"
              onClick={() => setIntentFilter(intent)}
              className={`px-3 py-1.5 rounded-lg text-[11.5px] font-medium border transition-colors ${
                intentFilter === intent
                  ? 'bg-[rgba(82,120,255,0.16)] border-[#5278ff] text-[var(--text)]'
                  : 'bg-[var(--glass)] border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {intent}
            </button>
          ))}
        </div>

        {sampleFiltered.length === 0 ? (
          <EmptyStateCard
            icon="forum"
            title="No question prompts match"
            description="Clear your intent filter or search query to view sample AEO questions."
            actionLabel="Show All Prompts"
            onAction={() => setIntentFilter('All')}
          />
        ) : (
          <div className="glass-card overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                  <th className="px-4 py-3 font-medium">Sample Question Prompt</th>
                  <th className="px-4 py-3 font-medium">Intent</th>
                  <th className="px-4 py-3 font-medium">Leader (Sample)</th>
                  <th className="px-4 py-3 font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {sampleFiltered.map((row) => (
                  <tr key={row.id} className="hover:bg-[var(--glass-hover)] transition-colors">
                    <td className="px-4 py-3">
                      <p className="text-[13px] font-medium text-[var(--text)]">{row.prompt}</p>
                      <p className="text-[11.5px] text-[var(--muted)] mt-0.5">{row.excerpt}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded bg-[var(--glass)] border border-[var(--line)] text-[11px] text-[var(--muted)]">
                        {row.intent}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-[12px] text-[#8da6ff]">{row.topCompetitor}</td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => onOpenContentStudio(row.prompt)}
                        className="text-[12px] font-medium text-[#8da6ff] hover:underline whitespace-nowrap"
                      >
                        Draft in Studio →
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  // Live Authenticated Mode
  const q = searchQuery.trim().toLowerCase();
  const visibleOpportunities = opportunities.filter((o) => {
    if (o.status === 'dismissed') return false;
    if (statusFilter !== 'all' && o.status !== statusFilter) return false;
    if (!q) return true;
    return (
      o.question.toLowerCase().includes(q) ||
      o.topic.toLowerCase().includes(q) ||
      (o.relevant_url ?? '').toLowerCase().includes(q)
    );
  });

  const openCount = opportunities.filter((o) => o.status === 'open').length;
  const draftedCount = opportunities.filter((o) => o.status === 'drafted').length;
  const highPriorityCount = opportunities.filter(
    (o) => o.status !== 'dismissed' && (o.priority === 'Critical' || o.priority === 'High')
  ).length;

  return (
    <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
            <span>Growth Engines</span>
            <FigmaIcon name="chevron" size={11} />
            <span>AEO Engine</span>
          </div>
          <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
            AEO Engine — Answer Readiness &amp; Question Gaps
          </h1>
          <p className="mt-1 text-[13px] text-[var(--muted)]">
            Identify unanswered buyer questions, missing direct answers, heading hierarchy, and schema recommendations grounded in crawled pages of{' '}
            <span className="font-mono text-[var(--text)]">{site.domain}</span>.
          </p>
        </div>

        <button
          type="button"
          disabled={analyzing}
          onClick={handleRunAeoAnalysis}
          className="h-9 px-4 rounded-[9px] rp-btn-primary inline-flex items-center gap-2 text-[12px] font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <FigmaIcon name="spark" size={14} />
          <span>{analyzing ? 'Analyzing Crawled Content...' : 'Run AEO Analysis'}</span>
        </button>
      </div>

      <div className="rounded-xl border border-[rgba(245,158,11,0.22)] bg-[rgba(245,158,11,0.06)] px-4 py-2.5 text-[12px] text-[var(--muted)]">
        <strong className="text-[#fbbf24]">Schema &amp; Rich Results Notice:</strong> {schemaDisclaimer}
      </div>

      {errorMsg && <ErrorBanner message={errorMsg} onRetry={loadOpportunities} />}

      <section className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {[
          { label: 'Open Question Gaps', val: `${openCount}`, delta: 'Grounded in crawled site', bars: [25, 35, 45, 55, 65, 75, 85, 92] },
          { label: 'High / Critical Priority', val: `${highPriorityCount}`, delta: 'Direct answer recommended', bars: [30, 42, 48, 56, 62, 70, 76, 82], warn: highPriorityCount > 0 },
          { label: 'Sent to Content Studio', val: `${draftedCount}`, delta: 'Drafted for review', bars: [15, 25, 35, 45, 55, 65, 75, 85] },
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
              <MiniBarsChart heights={stat.bars} className="h-[50px]" />
            </div>
          </article>
        ))}
      </section>

      <div className="flex flex-wrap gap-1.5">
        {(['all', 'open', 'drafted'] as const).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`px-3 py-1.5 rounded-lg text-[11.5px] font-medium border capitalize transition-colors ${
              statusFilter === st
                ? 'bg-[rgba(82,120,255,0.16)] border-[#5278ff] text-[var(--text)]'
                : 'bg-[var(--glass)] border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {st}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingCard title="Loading AEO question opportunities..." />
      ) : visibleOpportunities.length === 0 ? (
        <EmptyStateCard
          icon="target"
          title="No AEO opportunities generated yet"
          description="Ensure you have crawled pages in SEO Engine or tracked prompts in GEO Engine, then click Run AEO Analysis to discover answer-engine gaps."
          actionLabel="Run AEO Analysis"
          onAction={handleRunAeoAnalysis}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {visibleOpportunities.map((opp) => (
            <article key={opp.id} className="glass-card p-5 flex flex-col justify-between gap-4">
              <div className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-semibold text-[#a78bfa]">
                    {opp.topic} · {opp.recommended_schema}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                      opp.priority === 'Critical' || opp.priority === 'High'
                        ? 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]'
                        : 'bg-[rgba(82,120,255,0.14)] text-[#8da6ff]'
                    }`}
                  >
                    {opp.priority} · {opp.confidence}% confidence
                  </span>
                </div>

                <h2 className="text-[15px] font-semibold text-[var(--text)] leading-snug">{opp.question}</h2>

                {opp.relevant_url && (
                  <p className="font-mono text-[11.5px] text-[#8da6ff] truncate">{opp.relevant_url}</p>
                )}

                <p className="text-[12.5px] text-[var(--muted)] leading-relaxed">
                  <strong className="text-[var(--text)]">Gap:</strong> {opp.answer_gap}
                </p>

                <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3 text-[12px] text-[var(--text)] leading-relaxed">
                  <span className="block text-[10px] uppercase font-semibold tracking-[0.08em] text-[#4ade80] mb-1">
                    Suggested Concise Direct Answer
                  </span>
                  {opp.suggested_answer}
                </div>

                {opp.suggested_headings.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {opp.suggested_headings.map((h, i) => (
                      <span
                        key={i}
                        className="px-2 py-0.5 rounded bg-[var(--glass)] border border-[var(--line)] text-[11px] text-[var(--muted)]"
                      >
                        {h}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--line)]">
                <button
                  type="button"
                  onClick={() => handleUpdateOpportunityStatus(opp.id, 'dismissed')}
                  className="h-8 px-3 rounded-lg rp-btn-secondary text-[12px] font-medium"
                >
                  Dismiss
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await handleUpdateOpportunityStatus(opp.id, 'drafted');
                    onOpenContentStudio(opp.question);
                  }}
                  className="h-8 px-3.5 rounded-lg rp-btn-primary text-[12px] font-semibold"
                >
                  {opp.status === 'drafted' ? 'Open Again in Studio' : 'Draft Answer in Studio →'}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
