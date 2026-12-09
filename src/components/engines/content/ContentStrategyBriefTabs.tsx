'use client';

import React, { useState } from 'react';
import type {
  ContentBriefRecord,
  ContentCalendarItemRecord,
  ContentDraftItem,
  ContentStrategyRecommendation,
} from '../../../types/rankpilot';
import { EmptyStateCard, LoadingCard } from '../../ui/AsyncStates';
import { FigmaIcon } from '../../ui/FigmaPrimitives';

export interface ProviderSummaryItem {
  id: 'gemini' | 'openai' | 'anthropic';
  label: string;
  configured: boolean;
  model: string;
}

export interface PublishingConnectionSummary {
  id?: string;
  provider: 'wordpress' | 'webflow' | 'shopify' | 'custom_cms' | 'webhook';
  name: string;
  status: string;
  endpointUrl: string | null;
}

export const ContentOverviewTab: React.FC<{
  domain: string;
  drafts: ContentDraftItem[];
  briefs: ContentBriefRecord[];
  strategyPlans: ContentStrategyRecommendation[];
  calendarItems: ContentCalendarItemRecord[];
  providers: ProviderSummaryItem[];
  cmsConnections: PublishingConnectionSummary[];
  verifiedFactsCount: number;
  isReadOnlySample: boolean;
  onNavigateTab: (tab: string) => void;
  onOpenKnowledgeGraph: () => void;
}> = ({
  domain,
  drafts,
  briefs,
  strategyPlans,
  calendarItems,
  providers,
  cmsConnections,
  verifiedFactsCount,
  isReadOnlySample,
  onNavigateTab,
  onOpenKnowledgeGraph,
}) => {
  const approvedOrPublished = drafts.filter(
    (d) => d.status === 'approved' || d.status === 'scheduled' || d.status === 'published'
  ).length;
  const scoredDrafts = drafts.filter((d) => typeof d.optimizationScore === 'number');
  const avgOptScore =
    scoredDrafts.length > 0
      ? Math.round(scoredDrafts.reduce((acc, d) => acc + Number(d.optimizationScore ?? 0), 0) / scoredDrafts.length)
      : null;
  const configuredProviders = providers.filter((p) => p.configured);
  const connectedCms = cmsConnections.filter((c) => c.status === 'connected');

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="glass-card p-4">
          <span className="text-[11px] font-medium text-[var(--muted-2)]">Content Drafts</span>
          <p className="mt-1 text-[22px] font-semibold tabular-nums text-[var(--text)]">{drafts.length}</p>
          <span className="text-[11px] text-[var(--muted)] tabular-nums">
            {approvedOrPublished} approved / published
          </span>
        </div>
        <div className="glass-card p-4">
          <span className="text-[11px] font-medium text-[var(--muted-2)]">Strategy Plans</span>
          <p className="mt-1 text-[22px] font-semibold tabular-nums text-[var(--text)]">{strategyPlans.length}</p>
          <span className="text-[11px] text-[var(--muted)]">Evidence-backed opportunities</span>
        </div>
        <div className="glass-card p-4">
          <span className="text-[11px] font-medium text-[var(--muted-2)]">Content Briefs</span>
          <p className="mt-1 text-[22px] font-semibold tabular-nums text-[var(--text)]">{briefs.length}</p>
          <span className="text-[11px] text-[var(--muted)]">Structured SEO outlines</span>
        </div>
        <div className="glass-card p-4">
          <span className="text-[11px] font-medium text-[var(--muted-2)]">Avg SEO Opt Score</span>
          <p className="mt-1 text-[22px] font-semibold tabular-nums text-[#4ade80]">
            {avgOptScore !== null ? `${avgOptScore}/100` : 'Unscored'}
          </p>
          <span className="text-[11px] text-[var(--muted)] tabular-nums">
            {scoredDrafts.length} drafts audited
          </span>
        </div>
        <div className="glass-card p-4">
          <span className="text-[11px] font-medium text-[var(--muted-2)]">Calendar Queue</span>
          <p className="mt-1 text-[22px] font-semibold tabular-nums text-[var(--text)]">{calendarItems.length}</p>
          <span className="text-[11px] text-[var(--muted)] tabular-nums">
            {verifiedFactsCount} verified facts
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 glass-card p-5 flex flex-col gap-3">
          <h2 className="text-[15px] font-semibold text-[var(--text)]">Content Intelligence Pipeline</h2>
          <p className="text-[12.5px] text-[var(--muted)] leading-relaxed">
            Operate end-to-end editorial execution for <span className="font-mono text-[var(--text)]">{domain}</span>:
            prioritize opportunities from real crawl, keyword, and AI citation evidence, build structured briefs,
            draft and optimize against stuffing checks, approve revisions, and publish through verified CMS adapters.
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => onNavigateTab('strategy')}
              className="h-9 px-3 rounded-lg rp-btn-secondary text-[12px] font-medium whitespace-nowrap shrink-0"
            >
              Open Strategy Planner
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('briefs')}
              className="h-9 px-3 rounded-lg rp-btn-secondary text-[12px] font-medium whitespace-nowrap shrink-0"
            >
              Build Content Brief
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('studio')}
              className="h-9 px-3 rounded-lg rp-btn-primary text-[12px] font-semibold whitespace-nowrap shrink-0"
            >
              Open Writing Studio
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('optimizer')}
              className="h-9 px-3 rounded-lg rp-btn-secondary text-[12px] font-medium whitespace-nowrap shrink-0"
            >
              Run SEO Optimizer
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('calendar')}
              className="h-9 px-3 rounded-lg rp-btn-secondary text-[12px] font-medium whitespace-nowrap shrink-0"
            >
              Content Calendar
            </button>
            <button
              type="button"
              onClick={onOpenKnowledgeGraph}
              className="h-9 px-3 rounded-lg rp-btn-secondary text-[12px] font-medium whitespace-nowrap shrink-0"
            >
              Knowledge Graph ({verifiedFactsCount})
            </button>
          </div>
        </div>

        <div className="lg:col-span-5 glass-card p-5 flex flex-col gap-3">
          <h2 className="text-[15px] font-semibold text-[var(--text)]">Provider &amp; Publishing Readiness</h2>
          <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3 flex items-center justify-between gap-2">
            <div>
              <span className="text-[12px] font-medium text-[var(--text)] block">AI Generation Providers</span>
              <span className="text-[11px] text-[var(--muted)]">
                {configuredProviders.length > 0
                  ? configuredProviders.map((p) => p.label).join(', ')
                  : 'AI provider not connected'}
              </span>
            </div>
            <span
              className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium whitespace-nowrap shrink-0 ${
                configuredProviders.length > 0
                  ? 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]'
                  : 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]'
              }`}
            >
              {configuredProviders.length > 0
                ? `${configuredProviders.length} Connected`
                : 'AI provider not connected'}
            </span>
          </div>

          <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3 flex items-center justify-between gap-2">
            <div>
              <span className="text-[12px] font-medium text-[var(--text)] block">CMS Publishing Destinations</span>
              <span className="text-[11px] text-[var(--muted)]">
                {connectedCms.length > 0
                  ? connectedCms.map((c) => c.name).join(', ')
                  : 'Not connected — configure WordPress, Webflow, Shopify, or Webhook'}
              </span>
            </div>
            <span
              className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium whitespace-nowrap shrink-0 ${
                connectedCms.length > 0
                  ? 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]'
                  : 'bg-[var(--elevated)] text-[var(--muted)] border border-[var(--line)]'
              }`}
            >
              {connectedCms.length > 0 ? `${connectedCms.length} Connected` : 'Not connected'}
            </span>
          </div>

          {isReadOnlySample && (
            <p className="text-[11.5px] text-[var(--muted-2)]">
              Sample workspace preview active. Sign in to run persistent briefs, optimization, approvals, and CMS dispatch.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export const StrategyPlannerTab: React.FC<{
  websiteId: string;
  plans: ContentStrategyRecommendation[];
  loading: boolean;
  isReadOnlySample: boolean;
  onRefresh: () => Promise<void>;
  onCreateBriefFromPlan: (plan: ContentStrategyRecommendation) => Promise<void>;
  onSchedulePlan: (plan: ContentStrategyRecommendation) => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({
  websiteId,
  plans,
  loading,
  isReadOnlySample,
  onRefresh,
  onCreateBriefFromPlan,
  onSchedulePlan,
  onNotify,
}) => {
  const [generating, setGenerating] = useState(false);
  const [focusTopic, setFocusTopic] = useState('');
  const [useAiEnrichment, setUseAiEnrichment] = useState(false);
  const [provider, setProvider] = useState<'gemini' | 'openai' | 'anthropic'>('gemini');
  const [err, setErr] = useState('');

  const handleGenerateStrategy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlySample) {
      onNotify('Sign in to generate persistent evidence-backed content strategy plans.');
      return;
    }
    setErr('');
    setGenerating(true);
    try {
      const res = await fetch('/api/content/strategy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId,
          focusTopic: focusTopic.trim() || undefined,
          useAiEnrichment,
          provider,
          maxRecommendations: 10,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(json?.error || 'Failed generating content strategy.');
        return;
      }
      await onRefresh();
      const count = Array.isArray(json?.recommendations)
        ? json.recommendations.length
        : (json?.insertedCount ?? 0);
      const notice = json?.aiNotice ?? json?.aiNote;
      onNotify(
        notice
          ? `Strategy generated (${count} plans). ${notice}`
          : `Generated ${count} evidence-backed strategy recommendations.`
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleUpdateStatus = async (planId: string, status: ContentStrategyRecommendation['status']) => {
    if (isReadOnlySample) return;
    const res = await fetch('/api/content/strategy', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ websiteId, planId, status }),
    });
    if (res.ok) {
      await onRefresh();
      onNotify(`Strategy plan marked ${status.replace('_', ' ')}.`);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={handleGenerateStrategy} className="glass-card p-5 flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[220px]">
          <label htmlFor="cs-strategy-focus" className="block text-[11.5px] font-medium text-[var(--muted)] mb-1">
            Optional Strategy Focus Topic / Cluster
          </label>
          <input
            id="cs-strategy-focus"
            type="text"
            value={focusTopic}
            onChange={(e) => setFocusTopic(e.target.value)}
            placeholder="e.g. data pipeline pricing or automated QA"
            className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
          />
        </div>
        <div className="flex items-center gap-2 h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)]">
          <input
            id="cs-strategy-ai"
            type="checkbox"
            checked={useAiEnrichment}
            onChange={(e) => setUseAiEnrichment(e.target.checked)}
          />
          <label htmlFor="cs-strategy-ai" className="text-[12px] text-[var(--text)] cursor-pointer">
            Enrich with AI
          </label>
          {useAiEnrichment && (
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as 'gemini' | 'openai' | 'anthropic')}
              className="ml-2 h-7 px-2 rounded border border-[var(--line)] bg-[var(--elevated)] text-[11.5px]"
            >
              <option value="gemini">Gemini</option>
              <option value="openai">OpenAI</option>
              <option value="anthropic">Claude</option>
            </select>
          )}
        </div>
        <button
          type="submit"
          disabled={generating || isReadOnlySample}
          className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          {generating ? 'Synthesizing Evidence...' : 'Generate Evidence-Backed Strategy'}
        </button>
      </form>

      {err && <p className="text-[12.5px] text-[#fca5a5] px-1">{err}</p>}

      {loading ? (
        <LoadingCard title="Loading Content Strategy Plans..." />
      ) : plans.length === 0 ? (
        <EmptyStateCard
          icon="target"
          title="No content strategy recommendations yet"
          description="Generate recommendations from real keyword opportunities, competitor content gaps, SEO findings, crawled pages, and AI citation opportunities."
        />
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {plans.map((plan) => (
            <div key={plan.id} className="glass-card p-4 flex flex-col gap-2.5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-[rgba(82,120,255,0.14)] text-[#8da6ff] text-[10.5px] font-semibold uppercase">
                      {plan.recommendation_type.replace(/_/g, ' ')}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-[var(--glass)] border border-[var(--line)] text-[10.5px] text-[var(--text)]">
                      {plan.priority_level} · <span className="tabular-nums">{plan.priority_score}</span>/100
                    </span>
                    <span className="text-[11px] font-mono text-[var(--muted)]">{plan.search_intent}</span>
                    <span className="text-[11px] text-[var(--muted-2)] capitalize">
                      Status: {plan.status.replace('_', ' ')}
                    </span>
                  </div>
                  <h3 className="mt-1.5 text-[14px] font-semibold text-[var(--text)]">{plan.title}</h3>
                  <p className="mt-1 text-[12px] text-[var(--muted)] leading-relaxed">{plan.rationale}</p>
                </div>

                {!isReadOnlySample && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onCreateBriefFromPlan(plan)}
                      className="h-8 px-3 rounded-lg rp-btn-primary text-[11.5px] font-semibold whitespace-nowrap shrink-0"
                    >
                      Generate Brief
                    </button>
                    <button
                      type="button"
                      onClick={() => onSchedulePlan(plan)}
                      className="h-8 px-3 rounded-lg rp-btn-secondary text-[11.5px] font-medium whitespace-nowrap shrink-0"
                    >
                      Schedule
                    </button>
                    {plan.status !== 'dismissed' && (
                      <button
                        type="button"
                        onClick={() => handleUpdateStatus(plan.id, 'dismissed')}
                        className="h-8 px-2.5 rounded-lg border border-[var(--line)] text-[11.5px] text-[var(--muted)] hover:text-[#fca5a5]"
                      >
                        Dismiss
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[11.5px] pt-1 border-t border-[var(--line)]">
                <span className="font-mono text-[#8da6ff]">Keyword: {plan.target_keyword}</span>
                <span className="font-mono text-[var(--muted)]">Target: {plan.target_url}</span>
                <span className="text-[var(--muted)]">Format: {plan.recommended_format}</span>
              </div>

              {plan.evidence_sources_json.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {plan.evidence_sources_json.map((ev, i) => (
                    <span
                      key={`${plan.id}-ev-${i}`}
                      title={ev.detail}
                      className="px-2 py-0.5 rounded bg-[var(--glass)] border border-[var(--line)] text-[10.5px] text-[var(--muted)]"
                    >
                      {ev.label}: {ev.detail}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const ContentBriefsTab: React.FC<{
  websiteId: string;
  briefs: ContentBriefRecord[];
  loading: boolean;
  isReadOnlySample: boolean;
  onRefresh: () => Promise<void>;
  onCreateDraftFromBrief: (brief: ContentBriefRecord) => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({ websiteId, briefs, loading, isReadOnlySample, onRefresh, onCreateDraftFromBrief, onNotify }) => {
  const [selectedId, setSelectedId] = useState<string | null>(briefs[0]?.id ?? null);
  const [primaryKeyword, setPrimaryKeyword] = useState('');
  const [targetUrl, setTargetUrl] = useState('/');
  const [searchIntent, setSearchIntent] = useState<ContentBriefRecord['search_intent']>('Informational');
  const [targetWordCount, setTargetWordCount] = useState(1400);
  const [generating, setGenerating] = useState(false);
  const [savingBrief, setSavingBrief] = useState(false);
  const [err, setErr] = useState('');

  const selectedBrief = briefs.find((b) => b.id === selectedId) ?? briefs[0] ?? null;

  const [editSeoTitle, setEditSeoTitle] = useState('');
  const [editMetaDesc, setEditMetaDesc] = useState('');
  const [editH1, setEditH1] = useState('');
  const [editQuestions, setEditQuestions] = useState('');

  const syncEditForm = (b: ContentBriefRecord | null) => {
    if (!b) return;
    setEditSeoTitle(b.seo_title);
    setEditMetaDesc(b.meta_description);
    setEditH1(b.h1);
    setEditQuestions(b.questions_to_answer.join('\n'));
  };

  React.useEffect(() => {
    if (selectedBrief) {
      setSelectedId(selectedBrief.id);
      syncEditForm(selectedBrief);
    }
  }, [selectedBrief?.id]);

  const handleGenerateBrief = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlySample) return;
    if (!primaryKeyword.trim()) {
      setErr('Enter a primary keyword to generate a content brief.');
      return;
    }
    setErr('');
    setGenerating(true);
    try {
      const res = await fetch('/api/content/briefs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId,
          primaryKeyword: primaryKeyword.trim(),
          targetUrl: targetUrl.trim() || '/',
          searchIntent,
          targetWordCount,
          useAiEnrichment: false,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.brief) {
        setErr(json?.error || 'Failed generating content brief.');
        return;
      }
      await onRefresh();
      setSelectedId(json.brief.id);
      syncEditForm(json.brief as ContentBriefRecord);
      setPrimaryKeyword('');
      onNotify(`Created structured SEO content brief for "${json.brief.primary_keyword}".`);
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveBriefEdits = async () => {
    if (isReadOnlySample || !selectedBrief) return;
    setSavingBrief(true);
    try {
      const res = await fetch(`/api/content/briefs/${encodeURIComponent(selectedBrief.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seoTitle: editSeoTitle,
          metaDescription: editMetaDesc,
          h1: editH1,
          questionsToAnswer: editQuestions
            .split('\n')
            .map((q) => q.trim())
            .filter(Boolean),
        }),
      });
      if (res.ok) {
        await onRefresh();
        onNotify('Saved updates to Content Brief.');
      } else {
        const json = await res.json().catch(() => ({}));
        setErr(json?.error || 'Failed saving brief edits.');
      }
    } finally {
      setSavingBrief(false);
    }
  };

  const handleDeleteBrief = async (id: string) => {
    if (isReadOnlySample) return;
    const res = await fetch(`/api/content/briefs/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.ok) {
      await onRefresh();
      onNotify('Deleted content brief.');
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={handleGenerateBrief} className="glass-card p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
        <div className="md:col-span-4">
          <label htmlFor="cb-kw" className="block text-[11.5px] font-medium text-[var(--muted)] mb-1">
            Primary Target Keyword
          </label>
          <input
            id="cb-kw"
            type="text"
            value={primaryKeyword}
            onChange={(e) => setPrimaryKeyword(e.target.value)}
            placeholder="e.g. b2b revenue attribution guide"
            className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
          />
        </div>
        <div className="md:col-span-3">
          <label htmlFor="cb-url" className="block text-[11.5px] font-medium text-[var(--muted)] mb-1">
            Target URL / Path
          </label>
          <input
            id="cb-url"
            type="text"
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[12px] text-[var(--text)]"
          />
        </div>
        <div className="md:col-span-2">
          <label htmlFor="cb-intent" className="block text-[11.5px] font-medium text-[var(--muted)] mb-1">
            Search Intent
          </label>
          <select
            id="cb-intent"
            value={searchIntent}
            onChange={(e) => setSearchIntent(e.target.value as ContentBriefRecord['search_intent'])}
            className="w-full h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
          >
            <option value="Informational">Informational</option>
            <option value="Commercial">Commercial</option>
            <option value="Transactional">Transactional</option>
            <option value="Local">Local</option>
            <option value="Navigational">Navigational</option>
          </select>
        </div>
        <div className="md:col-span-1">
          <label htmlFor="cb-words" className="block text-[11.5px] font-medium text-[var(--muted)] mb-1">
            Words
          </label>
          <input
            id="cb-words"
            type="number"
            min={200}
            max={10000}
            value={targetWordCount}
            onChange={(e) => setTargetWordCount(Number(e.target.value) || 1200)}
            className="w-full h-9 px-2 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12px] tabular-nums text-[var(--text)]"
          />
        </div>
        <div className="md:col-span-2">
          <button
            type="submit"
            disabled={generating || isReadOnlySample}
            className="w-full h-9 px-3 rounded-lg rp-btn-primary text-[12px] font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {generating ? 'Building Brief...' : 'Generate Brief'}
          </button>
        </div>
      </form>

      {err && <p className="text-[12.5px] text-[#fca5a5] px-1">{err}</p>}

      {loading ? (
        <LoadingCard title="Loading Content Briefs..." />
      ) : briefs.length === 0 ? (
        <EmptyStateCard
          icon="content"
          title="No content briefs saved yet"
          description="Create an SEO & AEO brief with structured H2/H3 outline, internal linking targets from crawled pages, and schema recommendations."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-4 glass-card p-4 flex flex-col gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--muted-2)]">
              Saved Briefs ({briefs.length})
            </span>
            <div className="flex flex-col gap-1.5 max-h-[540px] overflow-y-auto">
              {briefs.map((b) => (
                <div
                  key={b.id}
                  className={`p-2.5 rounded-lg border transition-colors ${
                    selectedBrief?.id === b.id
                      ? 'bg-[rgba(82,120,255,0.12)] border-[#5278ff]'
                      : 'border-[var(--line)] hover:bg-[var(--glass)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(b.id);
                      syncEditForm(b);
                    }}
                    className="w-full text-left"
                  >
                    <p className="text-[12.5px] font-semibold text-[var(--text)] truncate">{b.seo_title}</p>
                    <p className="font-mono text-[10.5px] text-[#8da6ff] truncate">
                      {b.primary_keyword} · {b.target_word_count}w
                    </p>
                  </button>
                </div>
              ))}
            </div>
          </div>

          {selectedBrief && (
            <div className="lg:col-span-8 glass-card p-5 flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[10.5px] font-mono uppercase text-[#8da6ff]">
                    {selectedBrief.search_intent} · Target {selectedBrief.target_word_count} words
                  </span>
                  <h3 className="text-[16px] font-semibold text-[var(--text)]">{selectedBrief.seo_title}</h3>
                </div>
                {!isReadOnlySample && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onCreateDraftFromBrief(selectedBrief)}
                      className="h-9 px-3.5 rounded-lg rp-btn-primary inline-flex items-center gap-1.5 text-[12px] font-semibold whitespace-nowrap shrink-0"
                    >
                      <FigmaIcon name="spark" size={14} />
                      <span>Create Draft from Brief</span>
                    </button>
                    <button
                      type="button"
                      disabled={savingBrief}
                      onClick={handleSaveBriefEdits}
                      className="h-9 px-3 rounded-lg rp-btn-secondary text-[12px] font-medium whitespace-nowrap shrink-0"
                    >
                      {savingBrief ? 'Saving...' : 'Save Brief Edits'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteBrief(selectedBrief.id)}
                      className="h-9 px-2.5 rounded-lg border border-[var(--line)] text-[11.5px] text-[#fca5a5]"
                    >
                      Delete
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[var(--muted-2)] mb-1">SEO Title</label>
                  <input
                    type="text"
                    value={editSeoTitle}
                    onChange={(e) => setEditSeoTitle(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--muted-2)] mb-1">H1 Heading</label>
                  <input
                    type="text"
                    value={editH1}
                    onChange={(e) => setEditH1(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[11px] text-[var(--muted-2)] mb-1">Meta Description</label>
                  <textarea
                    rows={2}
                    value={editMetaDesc}
                    onChange={(e) => setEditMetaDesc(e.target.value)}
                    className="w-full p-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12px] text-[var(--text)]"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-[11px] text-[var(--muted-2)] mb-1">
                    Questions to Answer (One per line)
                  </label>
                  <textarea
                    rows={3}
                    value={editQuestions}
                    onChange={(e) => setEditQuestions(e.target.value)}
                    className="w-full p-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12px] text-[var(--text)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-[var(--line)]">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--muted-2)]">
                    Structured H2 / H3 Outline
                  </span>
                  <div className="mt-2 flex flex-col gap-1.5">
                    {selectedBrief.outline_json.map((node, i) => (
                      <div key={i} className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-2.5">
                        <span className="font-mono text-[10.5px] text-[#8da6ff] mr-1.5">{node.level}</span>
                        <span className="text-[12.5px] font-medium text-[var(--text)]">{node.heading}</span>
                        <p className="mt-0.5 text-[11.5px] text-[var(--muted)]">{node.notes}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col gap-3">
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--muted-2)]">
                      Internal Linking Suggestions
                    </span>
                    <div className="mt-1.5 flex flex-col gap-1.5">
                      {selectedBrief.internal_linking_suggestions.length === 0 ? (
                        <p className="text-[11.5px] text-[var(--muted-2)]">Run site crawl to populate internal link candidates.</p>
                      ) : (
                        selectedBrief.internal_linking_suggestions.map((link, i) => (
                          <div key={i} className="p-2 rounded border border-[var(--line)] bg-[var(--glass)] text-[11.5px]">
                            <span className="font-mono text-[#8da6ff] block">{link.url}</span>
                            <span className="text-[var(--muted)]">Anchor: {link.anchorText}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--muted-2)]">
                      Schema &amp; Quality Checklist
                    </span>
                    <ul className="mt-1.5 space-y-1 text-[11.5px] text-[var(--muted)]">
                      {selectedBrief.schema_recommendations.map((s, i) => (
                        <li key={`s-${i}`}>
                          <span className="font-mono text-[#4ade80]">{s.schemaType}</span>: {s.reason}
                        </li>
                      ))}
                      {selectedBrief.quality_requirements.map((q, i) => (
                        <li key={`q-${i}`}>• {q}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
