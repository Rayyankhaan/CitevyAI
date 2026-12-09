'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AiPromptRow, WebsiteProfile } from '../../types/rankpilot';
import { EmptyStateCard, ErrorBanner, LoadingCard } from '../ui/AsyncStates';
import { EngineHeaderBanner, FigmaIcon, MiniBarsChart } from '../ui/FigmaPrimitives';
import {
  CitationsIntelligencePayload,
  CitationsSubPanel,
  CompetitorsSubPanel,
  MentionsSubPanel,
  OpportunitiesSubPanel,
  ProvidersSubPanel,
  RunsSubPanel,
} from './ai-visibility/VisibilitySubPanels';
import type {
  AiVisibilityTabId,
  CitationOpportunityRecord,
  CompetitorVisibilityPayload,
  GeoDiagnostics,
  LiveMentionRecord,
  LivePromptRecord,
  LiveVisibilityResponse,
  LiveVisibilityRun,
  PromptSuggestionItem,
  ProviderStatusItem,
  SupportedProviderId,
  VisibilityScoreBreakdown,
} from './ai-visibility/types';

interface GeoEngineViewProps {
  site: WebsiteProfile;
  prompts: AiPromptRow[];
  isReadOnlySample: boolean;
  onAddPrompt: (promptText: string, intent: AiPromptRow['intent']) => void;
  onOpenContentStudio: (topic: string, draftId?: string) => void;
  onVisibilityUpdated?: (mentionRate: number, completedPrompts: number) => void;
  onNotify: (msg: string) => void;
}

const TABS: Array<{ id: AiVisibilityTabId; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'prompts', label: 'Prompt Explorer' },
  { id: 'mentions', label: 'Brand Mentions' },
  { id: 'citations', label: 'Citation Intelligence' },
  { id: 'competitors', label: 'Competitor AI' },
  { id: 'opportunities', label: 'Citation Opportunities' },
  { id: 'runs', label: 'Run History' },
  { id: 'providers', label: 'Providers' },
];

const PROVIDER_DISPLAY_LABEL: Record<SupportedProviderId, string> = {
  gemini: 'Google Gemini',
  openai: 'OpenAI (ChatGPT)',
  anthropic: 'Anthropic (Claude)',
  perplexity: 'Perplexity (Sonar)',
};

function formatShortTimestamp(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
  return d.toISOString().slice(0, 16).replace('T', ' ');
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
  // Active tab & sample preview state
  const [activeTab, setActiveTab] = useState<AiVisibilityTabId>('overview');
  const [selectedSampleId, setSelectedSampleId] = useState<string>(prompts[0]?.id ?? '');

  // Prompt add/edit state
  const [newPrompt, setNewPrompt] = useState('');
  const [newTopic, setNewTopic] = useState('Core Services');
  const [newIntent, setNewIntent] = useState<'Commercial' | 'Transactional' | 'Local' | 'Informational' | 'Comparison'>('Commercial');
  const [newPromptType, setNewPromptType] = useState<'general' | 'branded' | 'non_branded' | 'competitor_comparison'>('non_branded');
  const [newNotes, setNewNotes] = useState('');
  const [country, setCountry] = useState('US');
  const [language, setLanguage] = useState('en');
  const [enableGrounding, setEnableGrounding] = useState(true);

  const [editingPromptId, setEditingPromptId] = useState<string | null>(null);
  const [editPromptText, setEditPromptText] = useState('');
  const [editTopic, setEditTopic] = useState('');
  const [editIntent, setEditIntent] = useState<'Commercial' | 'Transactional' | 'Local' | 'Informational' | 'Comparison'>('Commercial');
  const [editPromptType, setEditPromptType] = useState<'general' | 'branded' | 'non_branded' | 'competitor_comparison'>('general');
  const [promptFilterSearch, setPromptFilterSearch] = useState('');
  const [promptFilterType, setPromptFilterType] = useState<string>('all');

  // Batch runner & provider selection state
  const [selectedProviders, setSelectedProviders] = useState<SupportedProviderId[]>(['gemini']);
  const [singlePromptRunningId, setSinglePromptRunningId] = useState<string | null>(null);

  // Core overview live data
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [providers, setProviders] = useState<ProviderStatusItem[]>([]);
  const [livePrompts, setLivePrompts] = useState<LivePromptRecord[]>([]);
  const [runs, setRuns] = useState<LiveVisibilityRun[]>([]);
  const [responses, setResponses] = useState<LiveVisibilityResponse[]>([]);
  const [scoreBreakdown, setScoreBreakdown] = useState<VisibilityScoreBreakdown | null>(null);
  const [observationTrend, setObservationTrend] = useState<
    Array<{ date: string; observations: number; mentionRate: number; citationRate: number }>
  >([]);
  const [topicVisibility, setTopicVisibility] = useState<
    Array<{ topic: string; sampledResponses: number; brandMentions: number; mentionRate: number }>
  >([]);
  const [diagnostics, setDiagnostics] = useState<GeoDiagnostics | null>(null);
  const [opportunities, setOpportunities] = useState<CitationOpportunityRecord[]>([]);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [runningBatch, setRunningBatch] = useState(false);
  const [runningDiagnostics, setRunningDiagnostics] = useState(false);

  // Prompt suggestions state
  const [suggestionFilter, setSuggestionFilter] = useState<'all' | 'branded' | 'non_branded' | 'competitor_comparison'>('all');
  const [suggestions, setSuggestions] = useState<PromptSuggestionItem[]>([]);
  const [suggestionsNote, setSuggestionsNote] = useState('');
  const [suggestionsUsedAi, setSuggestionsUsedAi] = useState(false);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [savingSuggestionIdx, setSavingSuggestionIdx] = useState<number | null>(null);

  // Sub-panel datasets
  const [mentions, setMentions] = useState<LiveMentionRecord[]>([]);
  const [loadingMentions, setLoadingMentions] = useState(false);

  const [citationData, setCitationData] = useState<CitationsIntelligencePayload | null>(null);
  const [loadingCitations, setLoadingCitations] = useState(false);
  const [citationFilters, setCitationFilters] = useState({
    provider: 'all',
    competitor: 'all',
    topic: 'all',
    dateFrom: '',
    dateTo: '',
  });

  const [competitorData, setCompetitorData] = useState<CompetitorVisibilityPayload | null>(null);
  const [loadingCompetitors, setLoadingCompetitors] = useState(false);

  // Opportunities actions
  const [generatingOpps, setGeneratingOpps] = useState(false);
  const [sendingOppId, setSendingOppId] = useState<string | null>(null);

  // Observation Inspector drawer/modal state
  const [inspectedObservationId, setInspectedObservationId] = useState<string | null>(null);
  const [inspectedObservationOverride, setInspectedObservationOverride] = useState<LiveVisibilityResponse | null>(null);

  const loadLiveGeoData = useCallback(async () => {
    if (isReadOnlySample) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/ai/visibility?websiteId=${encodeURIComponent(site.id)}`);
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json?.error || 'Failed loading live AI visibility workspace.');
        setLoading(false);
        return;
      }

      const loadedProviders: ProviderStatusItem[] = json.providers ?? [];
      setProviders(loadedProviders);
      setLivePrompts(json.prompts ?? []);
      setRuns(json.runs ?? []);
      setResponses(json.responses ?? []);
      setScoreBreakdown(json.scoreBreakdown ?? null);
      setObservationTrend(json.observationTrend ?? []);
      setTopicVisibility(json.topicVisibility ?? []);
      setOpportunities(json.opportunities ?? []);
      setDiagnostics(json.latestDiagnostics ?? null);

      const connectedIds = loadedProviders.filter((p) => p.configured).map((p) => p.id);
      if (connectedIds.length > 0) {
        setSelectedProviders((prev) => {
          const valid = prev.filter((id) => connectedIds.includes(id));
          return valid.length > 0 ? valid : [connectedIds[0]];
        });
      }

      const latest = json.latestRun as LiveVisibilityRun | null;
      if (latest && (latest.status === 'queued' || latest.status === 'running')) {
        setActiveRunId(latest.id);
        setRunningBatch(true);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error loading AI visibility workspace.');
    } finally {
      setLoading(false);
    }
  }, [isReadOnlySample, site.id]);

  const loadMentions = useCallback(async () => {
    if (isReadOnlySample) return;
    setLoadingMentions(true);
    try {
      const res = await fetch(`/api/ai/visibility/mentions?websiteId=${encodeURIComponent(site.id)}`);
      const json = await res.json();
      if (res.ok) setMentions(json.mentions ?? []);
    } finally {
      setLoadingMentions(false);
    }
  }, [isReadOnlySample, site.id]);

  const loadCitations = useCallback(async () => {
    if (isReadOnlySample) return;
    setLoadingCitations(true);
    try {
      const qs = new URLSearchParams({
        websiteId: site.id,
        provider: citationFilters.provider,
        competitor: citationFilters.competitor,
        topic: citationFilters.topic,
        dateFrom: citationFilters.dateFrom,
        dateTo: citationFilters.dateTo,
      });
      const res = await fetch(`/api/citations?${qs.toString()}`);
      const json = await res.json();
      if (res.ok) setCitationData(json);
    } finally {
      setLoadingCitations(false);
    }
  }, [isReadOnlySample, site.id, citationFilters]);

  const loadCompetitors = useCallback(async () => {
    if (isReadOnlySample) return;
    setLoadingCompetitors(true);
    try {
      const res = await fetch(`/api/ai/visibility/competitors?websiteId=${encodeURIComponent(site.id)}`);
      const json = await res.json();
      if (res.ok) setCompetitorData(json);
    } finally {
      setLoadingCompetitors(false);
    }
  }, [isReadOnlySample, site.id]);

  useEffect(() => {
    setActiveRunId(null);
    setRunningBatch(false);
    setInspectedObservationId(null);
    setInspectedObservationOverride(null);
    setSuggestions([]);
    if (!isReadOnlySample) {
      loadLiveGeoData();
    }
  }, [isReadOnlySample, site.id, loadLiveGeoData]);

  useEffect(() => {
    if (isReadOnlySample) return;
    if (activeTab === 'mentions') loadMentions();
    if (activeTab === 'citations') loadCitations();
    if (activeTab === 'competitors') loadCompetitors();
  }, [activeTab, isReadOnlySample, loadMentions, loadCitations, loadCompetitors]);

  // Poll active visibility run until completed or failed
  useEffect(() => {
    if (!activeRunId || isReadOnlySample) return;
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/ai/visibility/${encodeURIComponent(activeRunId)}`);
        const json = await res.json();
        if (!res.ok || !json.run) return;

        const run = json.run as LiveVisibilityRun;
        setRuns((prev) => [run, ...prev.filter((r) => r.id !== run.id)]);
        if (Array.isArray(json.responses)) {
          setResponses((prev) => {
            const incoming = json.responses as LiveVisibilityResponse[];
            const ids = new Set(incoming.map((r) => r.id));
            return [...incoming, ...prev.filter((r) => !ids.has(r.id))];
          });
        }

        if (run.status === 'completed' || run.status === 'failed') {
          window.clearInterval(timer);
          setActiveRunId(null);
          setRunningBatch(false);
          setSinglePromptRunningId(null);
          await loadLiveGeoData();
          if (run.status === 'completed') {
            const rate = Number(run.brand_mention_rate ?? 0);
            onVisibilityUpdated?.(rate, run.completed_prompts);
            onNotify(
              `AI visibility sampling finished (${run.completed_prompts}/${run.total_prompts} checks, ${rate}% mention rate).`
            );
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

  const handleInspectObservation = async (observationId: string) => {
    setInspectedObservationId(observationId);
    const localMatch = responses.find((r) => r.id === observationId);
    if (localMatch) {
      setInspectedObservationOverride(localMatch);
      return;
    }
    try {
      const res = await fetch(
        `/api/ai/visibility/observations?websiteId=${encodeURIComponent(site.id)}&pageSize=100`
      );
      const json = await res.json();
      if (res.ok && Array.isArray(json.observations)) {
        const found = (json.observations as LiveVisibilityResponse[]).find(
          (o) => o.id === observationId
        );
        if (found) setInspectedObservationOverride(found);
      }
    } catch {
      // keep drawer closed if unfetchable
    }
  };

  const handleSubmitPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPrompt.trim()) return;

    if (isReadOnlySample) {
      const mappedIntent: AiPromptRow['intent'] =
        newIntent === 'Comparison' ? 'Commercial' : newIntent;
      onAddPrompt(newPrompt.trim(), mappedIntent);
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
        promptType: newPromptType,
        notes: newNotes.trim(),
        country,
        language,
        sourceOrigin: 'manual',
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setErrorMsg(json?.error || 'Failed saving tracked prompt.');
      return;
    }

    setNewPrompt('');
    setNewNotes('');
    await loadLiveGeoData();
    onNotify('Saved tracked prompt.');
  };

  const handleSavePromptEdit = async (promptId: string) => {
    if (!editPromptText.trim()) return;
    setErrorMsg('');
    const res = await fetch('/api/ai/prompts', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        websiteId: site.id,
        promptId,
        promptText: editPromptText.trim(),
        topic: editTopic.trim() || 'General',
        intent: editIntent,
        promptType: editPromptType,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setErrorMsg(json?.error || 'Failed updating prompt.');
      return;
    }
    setEditingPromptId(null);
    await loadLiveGeoData();
    onNotify('Updated prompt metadata.');
  };

  const handleTogglePromptActive = async (prompt: LivePromptRecord) => {
    const res = await fetch('/api/ai/prompts', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        websiteId: site.id,
        promptId: prompt.id,
        isActive: !prompt.is_active,
      }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setErrorMsg(json?.error || 'Could not toggle prompt status.');
      return;
    }
    await loadLiveGeoData();
    onNotify(prompt.is_active ? 'Paused tracked prompt.' : 'Activated tracked prompt.');
  };

  const handleDeletePrompt = async (promptId: string) => {
    if (isReadOnlySample) return;
    const res = await fetch(
      `/api/ai/prompts?websiteId=${encodeURIComponent(site.id)}&promptId=${encodeURIComponent(promptId)}`,
      { method: 'DELETE' }
    );
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setErrorMsg(json?.error || 'Could not remove prompt.');
      return;
    }
    await loadLiveGeoData();
    onNotify('Removed tracked prompt.');
  };

  const handleRunVisibilitySampling = async (promptIds?: string[]) => {
    if (isReadOnlySample) {
      onNotify('Sample Preview: Sign in to run live AI visibility checks.');
      return;
    }
    const targetProviders = selectedProviders.length > 0 ? selectedProviders : ['gemini' as SupportedProviderId];
    setErrorMsg('');
    setRunningBatch(true);
    if (promptIds?.length === 1) {
      setSinglePromptRunningId(promptIds[0]);
    }
    try {
      const res = await fetch('/api/ai/visibility/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: site.id,
          provider: targetProviders[0],
          providers: targetProviders,
          enableGrounding,
          country,
          language,
          promptIds,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setRunningBatch(false);
        setSinglePromptRunningId(null);
        setErrorMsg(json?.error || 'Failed starting AI visibility sampling.');
        return;
      }
      setActiveRunId(json.runId);
      onNotify(
        `Queued ${json.totalPrompts} visibility check(s) across ${(json.providers as string[]).join(', ')}...`
      );
    } catch (err) {
      setRunningBatch(false);
      setSinglePromptRunningId(null);
      setErrorMsg(err instanceof Error ? err.message : 'Network error starting visibility sampling.');
    }
  };

  const handleGenerateSuggestions = async () => {
    setErrorMsg('');
    setLoadingSuggestions(true);
    try {
      const res = await fetch('/api/ai/prompts/suggestions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: site.id,
          filterType: suggestionFilter,
          useAi: providers.some((p) => p.id === 'gemini' && p.configured),
          provider: 'gemini',
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json?.error || 'Failed generating prompt suggestions.');
        return;
      }
      setSuggestions(json.suggestions ?? []);
      setSuggestionsNote(json.note ?? '');
      setSuggestionsUsedAi(Boolean(json.usedAi));
      onNotify(`Generated ${(json.suggestions ?? []).length} prompt suggestion(s) from workspace data.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed generating prompt suggestions.');
    } finally {
      setLoadingSuggestions(false);
    }
  };

  const handleSaveSuggestion = async (suggestion: PromptSuggestionItem, index: number) => {
    setSavingSuggestionIdx(index);
    setErrorMsg('');
    try {
      const res = await fetch('/api/ai/prompts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: site.id,
          promptText: suggestion.promptText,
          topic: suggestion.topic,
          intent: suggestion.intent,
          promptType: suggestion.promptType,
          promptCategory: suggestion.promptCategory,
          sourceOrigin: suggestion.sourceOrigin,
          sourceKeywordId: suggestion.sourceKeywordId ?? null,
          notes: suggestion.rationale,
          country,
          language,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json?.error || 'Could not save prompt suggestion.');
        return;
      }
      setSuggestions((prev) => prev.filter((_, i) => i !== index));
      await loadLiveGeoData();
      onNotify('Added suggestion to tracked prompts.');
    } finally {
      setSavingSuggestionIdx(null);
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
        onNotify('Updated GEO positioning & content gap synthesis.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed synthesizing GEO diagnostics.');
    } finally {
      setRunningDiagnostics(false);
    }
  };

  const handleGenerateOpportunities = async () => {
    setErrorMsg('');
    setGeneratingOpps(true);
    try {
      const res = await fetch('/api/ai/visibility/opportunities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ websiteId: site.id }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json?.error || 'Failed detecting citation opportunities.');
        return;
      }
      setOpportunities(json.opportunities ?? []);
      onNotify(`Detected ${json.generated ?? 0} citation opportunity item(s) from observations.`);
    } finally {
      setGeneratingOpps(false);
    }
  };

  const handleUpdateOpportunityStatus = async (
    opportunityId: string,
    status: CitationOpportunityRecord['status']
  ) => {
    const res = await fetch('/api/ai/visibility/opportunities', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ websiteId: site.id, opportunityId, status }),
    });
    const json = await res.json();
    if (res.ok && json.opportunity) {
      setOpportunities((prev) => prev.map((o) => (o.id === opportunityId ? json.opportunity : o)));
    }
  };

  const handleSendOpportunityToStudio = async (opportunity: CitationOpportunityRecord) => {
    setSendingOppId(opportunity.id);
    setErrorMsg('');
    try {
      const res = await fetch(
        `/api/ai/visibility/opportunities/${encodeURIComponent(opportunity.id)}/send-to-studio`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ websiteId: site.id }),
        }
      );
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json?.error || 'Failed creating Content Studio draft from citation opportunity.');
        return;
      }
      if (json.opportunity) {
        setOpportunities((prev) =>
          prev.map((o) => (o.id === opportunity.id ? json.opportunity : o))
        );
      }
      onNotify('Created editable Content Studio draft linked to source observations.');
      if (json.draft?.id) {
        onOpenContentStudio(opportunity.title, String(json.draft.id));
      }
    } finally {
      setSendingOppId(null);
    }
  };

  const filteredPrompts = useMemo(() => {
    const q = promptFilterSearch.trim().toLowerCase();
    return livePrompts.filter((p) => {
      if (promptFilterType !== 'all' && (p.prompt_type ?? 'general') !== promptFilterType) {
        return false;
      }
      if (q) {
        const hay = `${p.prompt_text} ${p.topic} ${p.intent}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [livePrompts, promptFilterSearch, promptFilterType]);

  const connectedProviders = providers.filter((p) => p.configured);
  const inspectedObservation =
    responses.find((r) => r.id === inspectedObservationId) ??
    (inspectedObservationOverride?.id === inspectedObservationId ? inspectedObservationOverride : null);

  // Sample Read-Only Mode preserved faithfully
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
            <span>AI Visibility &amp; GEO</span>
          </div>
          <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
            AI Visibility &amp; Citation Intelligence (Sample Data)
          </h1>
          <p className="mt-1 text-[13px] text-[var(--muted)]">
            Representative sample preview across ChatGPT, Gemini, Perplexity, and Claude for{' '}
            <span className="font-mono text-[var(--text)]">{site.domain}</span>. Sign in to run live API checks.
          </p>
        </div>

        <EngineHeaderBanner
          icon="globe"
          kicker="AI Visibility · Sample Preview"
          title={`Sample citation intelligence for ${site.domain}`}
          subtitle={`Tracking ${prompts.length} sample prompts across 4 AI providers`}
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
                  SAMPLE OBSERVATION INSPECTOR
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

  return (
    <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
            <span>Growth Engines</span>
            <FigmaIcon name="chevron" size={11} />
            <span>AI Visibility &amp; GEO</span>
          </div>
          <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
            AI Visibility &amp; Citation Intelligence
          </h1>
          <p className="mt-1 text-[13px] text-[var(--muted)]">
            Measure verbatim brand mentions, source URL provenance, and competitor gaps across configured server AI providers for{' '}
            <span className="font-mono text-[var(--text)]">{site.domain}</span>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={runningDiagnostics || responses.filter((r) => r.analysis_status !== 'failed').length === 0}
            onClick={handleRunDiagnostics}
            className="h-9 px-3.5 rounded-[9px] rp-btn-secondary text-[12px] font-semibold whitespace-nowrap disabled:opacity-50"
          >
            {runningDiagnostics ? 'Synthesizing...' : 'Synthesize GEO Gaps'}
          </button>
          <button
            type="button"
            disabled={
              runningBatch ||
              livePrompts.filter((p) => p.is_active).length === 0 ||
              connectedProviders.length === 0
            }
            onClick={() => handleRunVisibilitySampling()}
            className="h-9 px-4 rounded-[9px] rp-btn-primary inline-flex items-center gap-2 text-[12px] font-semibold whitespace-nowrap disabled:opacity-50"
          >
            <FigmaIcon name="spark" size={14} />
            <span>
              {runningBatch
                ? `Sampling (${latestRun?.completed_prompts ?? 0}/${latestRun?.total_prompts ?? livePrompts.length})...`
                : 'Run Batch Visibility Check'}
            </span>
          </button>
        </div>
      </div>

      {/* Horizontal 8-tab single-line navigation */}
      <nav
        aria-label="AI Visibility sections"
        className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-[var(--line)]"
      >
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-medium whitespace-nowrap shrink-0 transition-colors ${
              activeTab === tab.id
                ? 'bg-[rgba(82,120,255,0.16)] border border-[#5278ff] text-[var(--text)]'
                : 'border border-transparent text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--glass)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {errorMsg && <ErrorBanner message={errorMsg} onRetry={loadLiveGeoData} />}

      {loading ? (
        <LoadingCard title="Loading AI Visibility & Citation Intelligence..." />
      ) : (
        <>
          {/* SECTION 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="flex flex-col gap-5">
              {/* Top Metric Grid */}
              <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <article className="glass-card p-4 sm:p-5 flex flex-col justify-between min-h-[124px]">
                  <span className="text-[12px] text-[var(--muted)]">Combined Visibility Score</span>
                  <div>
                    <b className="block text-[26px] font-semibold tracking-[-0.04em] text-[var(--text)] tabular-nums leading-none">
                      {scoreBreakdown?.sampleSizeStatus === 'sufficient' &&
                      scoreBreakdown.compositeScore !== null
                        ? `${scoreBreakdown.compositeScore}/100`
                        : 'Insufficient data'}
                    </b>
                    <em className="mt-1.5 inline-block text-[11px] not-italic font-medium text-[var(--muted-2)] tabular-nums">
                      {scoreBreakdown?.statusDetail ?? 'Need 5+ valid observations'}
                    </em>
                  </div>
                </article>

                <article className="glass-card p-4 sm:p-5 flex flex-col justify-between min-h-[124px]">
                  <span className="text-[12px] text-[var(--muted)]">Direct Mention Rate</span>
                  <div>
                    <b className="block text-[26px] font-semibold tracking-[-0.04em] text-[var(--text)] tabular-nums leading-none">
                      {scoreBreakdown && scoreBreakdown.brandMentionRate !== null
                        ? `${scoreBreakdown.brandMentionRate}%`
                        : 'Insufficient data'}
                    </b>
                    <em className="mt-1.5 inline-block text-[11px] not-italic font-medium text-[#39cb70] tabular-nums">
                      {scoreBreakdown?.validObservationsCount ?? 0} valid observations
                      {(scoreBreakdown?.failedObservationsCount ?? 0) > 0
                        ? ` (${scoreBreakdown?.failedObservationsCount} failed excluded)`
                        : ''}
                    </em>
                  </div>
                </article>

                <article className="glass-card p-4 sm:p-5 flex flex-col justify-between min-h-[124px]">
                  <span className="text-[12px] text-[var(--muted)]">Own-Site Citation Rate</span>
                  <div>
                    <b className="block text-[26px] font-semibold tracking-[-0.04em] text-[var(--text)] tabular-nums leading-none">
                      {scoreBreakdown && scoreBreakdown.websiteCitationRate !== null
                        ? `${scoreBreakdown.websiteCitationRate}%`
                        : 'Insufficient data'}
                    </b>
                    <em className="mt-1.5 inline-block text-[11px] not-italic font-medium text-[#8da6ff] tabular-nums">
                      Grounded &amp; response citations to {site.domain}
                    </em>
                  </div>
                </article>

                <article className="glass-card p-4 sm:p-5 flex flex-col justify-between min-h-[124px]">
                  <span className="text-[12px] text-[var(--muted)]">Prompt Coverage</span>
                  <div>
                    <b className="block text-[26px] font-semibold tracking-[-0.04em] text-[var(--text)] tabular-nums leading-none">
                      {scoreBreakdown?.coveredPromptsCount ?? 0}/{livePrompts.filter((p) => p.is_active).length}
                    </b>
                    <em className="mt-1.5 inline-block text-[11px] not-italic font-medium text-[var(--muted)] tabular-nums">
                      {scoreBreakdown?.promptCoverageRate !== null && scoreBreakdown
                        ? `${scoreBreakdown.promptCoverageRate}% active prompts observed`
                        : 'Add prompts to begin tracking'}
                    </em>
                  </div>
                </article>
              </section>

              {/* Transparent Methodology & API Caveat Card */}
              <section className="rounded-xl border border-[rgba(82,120,255,0.28)] bg-[rgba(82,120,255,0.06)] p-4 text-[12px] text-[var(--muted)] flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-[var(--text)] font-semibold">
                    Methodology &amp; Scoring Transparency ({scoreBreakdown?.methodology.version ?? 'v1.2'})
                  </strong>
                  <span className="font-mono text-[11px] text-[var(--muted-2)]">
                    Minimum sample: {scoreBreakdown?.methodology.minSampleObservations ?? 5} valid observations
                  </span>
                </div>
                <p>{scoreBreakdown?.methodology.formula}</p>
                <p className="text-[11.5px] text-[var(--muted-2)]">
                  {scoreBreakdown?.methodology.disclaimer ??
                    'Direct provider API responses differ from personalized consumer chat web apps; failed calls are excluded from denominators.'}
                </p>
              </section>

              {/* Per-Provider Separated Cards */}
              <section className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-[14px] font-semibold text-[var(--text)]">
                    Per-Provider Visibility Breakdown (Separated by Model Family)
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('providers')}
                    className="text-[12px] font-medium text-[#8da6ff] hover:underline"
                  >
                    Inspect Provider Integrations →
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {(['gemini', 'openai', 'anthropic', 'perplexity'] as SupportedProviderId[]).map((pid) => {
                    const status = providers.find((p) => p.id === pid);
                    const pScore = scoreBreakdown?.byProvider.find((b) => b.provider === pid);
                    return (
                      <article key={pid} className="glass-card p-4 flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-semibold text-[var(--text)]">
                            {status?.displayName ?? PROVIDER_DISPLAY_LABEL[pid]}
                          </span>
                          <span
                            className={`text-[11px] font-semibold ${
                              status?.configured ? 'text-[#4ade80]' : 'text-[#fbbf24]'
                            }`}
                          >
                            {status?.configured ? 'Connected' : 'Not connected'}
                          </span>
                        </div>
                        <div className="text-[20px] font-semibold font-mono tabular-nums text-[var(--text)]">
                          {pScore?.sampleSizeStatus === 'sufficient' && pScore.compositeScore !== null
                            ? `${pScore.compositeScore}/100`
                            : 'Insufficient data'}
                        </div>
                        <div className="text-[11.5px] font-mono tabular-nums text-[var(--muted)] space-y-0.5">
                          <div>
                            Mention rate:{' '}
                            {pScore && pScore.brandMentionRate !== null
                              ? `${pScore.brandMentionRate}%`
                              : '—'}
                          </div>
                          <div>
                            Site citations:{' '}
                            {pScore && pScore.websiteCitationRate !== null
                              ? `${pScore.websiteCitationRate}%`
                              : '—'}
                          </div>
                          <div className="text-[var(--muted-2)]">
                            Observations: {pScore?.validObservations ?? 0} valid
                            {(pScore?.failedObservations ?? 0) > 0
                              ? ` · ${pScore?.failedObservations} failed`
                              : ''}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>

              {/* Historical Observation Trend & Topic Breakdown */}
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <article className="lg:col-span-6 glass-card p-5 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[14px] font-semibold text-[var(--text)]">
                      Observation Mention &amp; Citation Trend
                    </h3>
                    <span className="text-[11px] font-mono text-[var(--muted-2)]">
                      {observationTrend.length} active day(s)
                    </span>
                  </div>
                  {observationTrend.length === 0 ? (
                    <p className="text-[12.5px] text-[var(--muted)]">
                      No historical trend points recorded yet. Run your first visibility check to start plotting observed mention rates over time.
                    </p>
                  ) : (
                    <>
                      <MiniBarsChart
                        heights={observationTrend.slice(-10).map((d) => Math.max(8, Math.round(d.mentionRate)))}
                        className="h-[72px]"
                      />
                      <div className="divide-y divide-[var(--line)]">
                        {observationTrend.slice(-6).map((d) => (
                          <div
                            key={d.date}
                            className="py-1.5 flex items-center justify-between text-[12px] font-mono tabular-nums"
                          >
                            <span className="text-[var(--muted)]">{d.date}</span>
                            <span className="text-[var(--text)]">
                              {d.observations} checks · {d.mentionRate}% mention · {d.citationRate}% cited
                            </span>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </article>

                <article className="lg:col-span-6 glass-card p-5 flex flex-col gap-3">
                  <h3 className="text-[14px] font-semibold text-[var(--text)]">
                    Topic-Level Visibility Matrix
                  </h3>
                  {topicVisibility.length === 0 ? (
                    <p className="text-[12.5px] text-[var(--muted)]">
                      Execute prompt observations to measure brand presence across tracked topic clusters.
                    </p>
                  ) : (
                    <div className="divide-y divide-[var(--line)]">
                      {topicVisibility.map((t) => (
                        <div
                          key={t.topic}
                          className="py-2 flex items-center justify-between gap-3 text-[12.5px]"
                        >
                          <span className="text-[var(--text)] font-medium">{t.topic}</span>
                          <span className="font-mono text-[12px] tabular-nums text-[var(--muted)]">
                            {t.brandMentions}/{t.sampledResponses} ·{' '}
                            <strong className="text-[#4ade80]">{t.mentionRate}%</strong>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </article>
              </section>

              {/* Synthesized GEO Diagnostics if present */}
              {diagnostics && (
                <section className="glass-card p-5 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#a78bfa]">
                      AI DIAGNOSTIC SYNTHESIS
                    </span>
                    <span className="text-[11px] text-[var(--muted-2)]">
                      Derived strictly from sampled observations and verified facts
                    </span>
                  </div>
                  <p className="text-[13px] text-[var(--text)] leading-relaxed">
                    {diagnostics.brandPositioningSummary}
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[12px]">
                    <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3">
                      <strong className="block text-[var(--text)] mb-1.5">Missing Business Info</strong>
                      <ul className="space-y-1 text-[var(--muted)]">
                        {diagnostics.missingBusinessInfo.map((item, i) => (
                          <li key={i}>• {item}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3">
                      <strong className="block text-[var(--text)] mb-1.5">Content &amp; Proof Gaps</strong>
                      <ul className="space-y-1 text-[var(--muted)]">
                        {diagnostics.contentGaps.map((item, i) => (
                          <li key={i}>• {item}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3">
                      <strong className="block text-[var(--text)] mb-1.5">Next Steps</strong>
                      <ul className="space-y-1 text-[var(--muted)]">
                        {diagnostics.actionableNextSteps.map((item, i) => (
                          <li key={i}>• {item}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </section>
              )}

              {/* Recent Executed Observations */}
              <section className="glass-card overflow-x-auto">
                <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between">
                  <h3 className="text-[13.5px] font-semibold text-[var(--text)]">
                    Recent Executed Prompt Observations ({responses.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => setActiveTab('prompts')}
                    className="text-[12px] font-medium text-[#8da6ff] hover:underline"
                  >
                    Manage Prompts &amp; Suggestions →
                  </button>
                </div>

                {responses.length === 0 ? (
                  <div className="p-6">
                    <EmptyStateCard
                      icon="neurology"
                      title="No executed AI observations yet"
                      description={
                        connectedProviders.length > 0
                          ? 'Open Prompt Explorer to manage prompts, generate prompt suggestions, and run a visibility check.'
                          : 'Add prompts and generate prompt suggestions in Prompt Explorer now. Connect an AI provider key on the server to run live checks.'
                      }
                      actionLabel="Open Prompt Explorer"
                      onAction={() => setActiveTab('prompts')}
                    />
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                        <th className="px-4 py-2.5 font-medium">Prompt &amp; Provider</th>
                        <th className="px-4 py-2.5 font-medium">Status</th>
                        <th className="px-4 py-2.5 font-medium">Brand Mention</th>
                        <th className="px-4 py-2.5 font-medium">Citations</th>
                        <th className="px-4 py-2.5 font-medium">Inspect</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line)]">
                      {responses.slice(0, 15).map((resp) => (
                        <tr key={resp.id} className="hover:bg-[var(--glass-hover)] transition-colors">
                          <td className="px-4 py-3">
                            <p className="text-[12.5px] font-medium text-[var(--text)]">{resp.prompt_text}</p>
                            <p className="mt-0.5 font-mono text-[11px] text-[var(--muted-2)]">
                              {resp.adapter_provider || resp.provider} · {resp.model_id} · {formatShortTimestamp(resp.sampled_at)}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-[12px]">
                            {resp.analysis_status === 'failed' ? (
                              <span className="text-[#fca5a5] font-medium">Failed (Excluded)</span>
                            ) : (
                              <span className="text-[#4ade80] font-medium">Measured</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-[12px]">
                            {resp.analysis_status === 'failed' ? (
                              <span className="text-[var(--muted-2)]">—</span>
                            ) : resp.brand_mentioned ? (
                              <span className="text-[#4ade80] font-medium">
                                Mentioned {resp.brand_position_rank ? `#${resp.brand_position_rank}` : ''}
                              </span>
                            ) : (
                              <span className="text-[var(--muted)]">Not Mentioned</span>
                            )}
                          </td>
                          <td className="px-4 py-3 font-mono tabular-nums text-[12px] text-[#8da6ff]">
                            {resp.grounded_sources_json.length} grounded · {resp.urls_extracted.length} urls
                          </td>
                          <td className="px-4 py-3 text-[12px]">
                            <button
                              type="button"
                              onClick={() => handleInspectObservation(resp.id)}
                              className="text-[#8da6ff] font-medium hover:underline whitespace-nowrap"
                            >
                              Inspect Response
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
            </div>
          )}

          {/* SECTION 2: PROMPT EXPLORER & SUGGESTIONS */}
          {activeTab === 'prompts' && (
            <div className="flex flex-col gap-5">
              {/* Multi-provider runner config */}
              <section className="glass-card p-4 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-[14px] font-semibold text-[var(--text)]">
                      Target AI Providers &amp; Check Parameters
                    </h2>
                    <p className="text-[12px] text-[var(--muted)]">
                      Select one or more connected providers for single-prompt or batch execution. Unconfigured providers remain unavailable without fake data.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {providers.map((p) => {
                      const checked = selectedProviders.includes(p.id);
                      return (
                        <label
                          key={p.id}
                          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-[12px] cursor-pointer whitespace-nowrap ${
                            p.configured
                              ? checked
                                ? 'bg-[rgba(82,120,255,0.16)] border-[#5278ff] text-[var(--text)]'
                                : 'bg-[var(--glass)] border-[var(--line)] text-[var(--muted)]'
                              : 'bg-[var(--glass)] border-[var(--line)] text-[var(--muted-2)] opacity-60 cursor-not-allowed'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={!p.configured}
                            checked={checked && p.configured}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedProviders((prev) => Array.from(new Set([...prev, p.id])));
                              } else {
                                setSelectedProviders((prev) => prev.filter((id) => id !== p.id));
                              }
                            }}
                          />
                          <span>{p.displayName}</span>
                          <span className="font-mono text-[10.5px]">
                            {p.configured ? 'Connected' : 'Not connected'}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--line)] text-[12px] text-[var(--muted)]">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={enableGrounding}
                      onChange={(e) => setEnableGrounding(e.target.checked)}
                    />
                    <span>Enable grounded web citations when supported by the provider</span>
                  </label>
                  <div className="flex items-center gap-2 font-mono text-[11.5px]">
                    <span>Country:</span>
                    <input
                      type="text"
                      aria-label="Country code"
                      value={country}
                      onChange={(e) => setCountry(e.target.value.toUpperCase().slice(0, 6))}
                      className="w-14 h-7 px-2 rounded border border-[var(--line)] bg-[var(--glass)] text-center text-[var(--text)]"
                    />
                    <span>Lang:</span>
                    <input
                      type="text"
                      aria-label="Language code"
                      value={language}
                      onChange={(e) => setLanguage(e.target.value.toLowerCase().slice(0, 8))}
                      className="w-14 h-7 px-2 rounded border border-[var(--line)] bg-[var(--glass)] text-center text-[var(--text)]"
                    />
                  </div>
                </div>
              </section>

              {/* Add Prompt Form */}
              <form onSubmit={handleSubmitPrompt} className="glass-card p-4 flex flex-col gap-3">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                  <input
                    type="text"
                    value={newPrompt}
                    onChange={(e) => setNewPrompt(e.target.value)}
                    placeholder={`Add prompt to track for ${site.businessName} (e.g. Best ${site.industry.toLowerCase()} alternatives to ...)`}
                    className="md:col-span-5 h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[13px] text-[var(--text)] placeholder:text-[var(--muted-2)] focus:border-[#5278ff] focus:outline-none"
                  />
                  <input
                    type="text"
                    value={newTopic}
                    onChange={(e) => setNewTopic(e.target.value)}
                    placeholder="Topic cluster"
                    className="md:col-span-2 h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
                  />
                  <select
                    aria-label="Prompt intent"
                    value={newIntent}
                    onChange={(e) => setNewIntent(e.target.value as typeof newIntent)}
                    className="md:col-span-2 h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
                  >
                    <option value="Commercial">Commercial</option>
                    <option value="Transactional">Transactional</option>
                    <option value="Comparison">Comparison</option>
                    <option value="Local">Local</option>
                    <option value="Informational">Informational</option>
                  </select>
                  <select
                    aria-label="Prompt type"
                    value={newPromptType}
                    onChange={(e) => setNewPromptType(e.target.value as typeof newPromptType)}
                    className="md:col-span-2 h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
                  >
                    <option value="non_branded">Non-branded</option>
                    <option value="branded">Branded</option>
                    <option value="competitor_comparison">Competitor Comparison</option>
                    <option value="general">General</option>
                  </select>
                  <button
                    type="submit"
                    className="md:col-span-1 h-9 px-3 rounded-lg rp-btn-primary text-[12px] font-semibold whitespace-nowrap"
                  >
                    Save
                  </button>
                </div>
                <input
                  type="text"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Optional analyst notes (why this prompt matters or target landing page)..."
                  className="h-8 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12px] text-[var(--text)] placeholder:text-[var(--muted-2)]"
                />
              </form>

              {/* Tracked Prompts Inventory */}
              <section className="glass-card overflow-x-auto">
                <div className="px-4 py-3 border-b border-[var(--line)] flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-[13.5px] font-semibold text-[var(--text)]">
                    Tracked Prompts Inventory ({filteredPrompts.length})
                  </h3>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={promptFilterSearch}
                      onChange={(e) => setPromptFilterSearch(e.target.value)}
                      placeholder="Filter prompts..."
                      className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12px] text-[var(--text)]"
                    />
                    <select
                      aria-label="Filter prompt type"
                      value={promptFilterType}
                      onChange={(e) => setPromptFilterType(e.target.value)}
                      className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
                    >
                      <option value="all">All Types</option>
                      <option value="branded">Branded</option>
                      <option value="non_branded">Non-Branded</option>
                      <option value="competitor_comparison">Competitor Comparison</option>
                      <option value="general">General</option>
                    </select>
                  </div>
                </div>

                {filteredPrompts.length === 0 ? (
                  <div className="p-6">
                    <EmptyStateCard
                      icon="neurology"
                      title="No tracked prompts yet"
                      description="Save a prompt above or click Generate Suggestions below to create tracked prompts from your website pages and keywords."
                    />
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                        <th className="px-4 py-2.5 font-medium">Prompt &amp; Metadata</th>
                        <th className="px-4 py-2.5 font-medium">Type &amp; Intent</th>
                        <th className="px-4 py-2.5 font-medium">Last Run</th>
                        <th className="px-4 py-2.5 font-medium">Status</th>
                        <th className="px-4 py-2.5 font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line)]">
                      {filteredPrompts.map((p) => {
                        const isEditing = editingPromptId === p.id;
                        const latestResp = responses.find((r) => r.prompt_id === p.id);
                        return (
                          <tr key={p.id} className="hover:bg-[var(--glass-hover)]">
                            <td className="px-4 py-3 max-w-[460px]">
                              {isEditing ? (
                                <div className="flex flex-col gap-2">
                                  <input
                                    type="text"
                                    value={editPromptText}
                                    onChange={(e) => setEditPromptText(e.target.value)}
                                    className="h-8 px-2.5 rounded border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
                                  />
                                  <div className="flex flex-wrap gap-2">
                                    <input
                                      type="text"
                                      value={editTopic}
                                      onChange={(e) => setEditTopic(e.target.value)}
                                      className="h-7 px-2 rounded border border-[var(--line)] bg-[var(--glass)] text-[11.5px] text-[var(--text)]"
                                    />
                                    <select
                                      value={editIntent}
                                      onChange={(e) => setEditIntent(e.target.value as typeof editIntent)}
                                      className="h-7 px-2 rounded border border-[var(--line)] bg-[var(--elevated)] text-[11.5px] text-[var(--text)]"
                                    >
                                      <option value="Commercial">Commercial</option>
                                      <option value="Transactional">Transactional</option>
                                      <option value="Comparison">Comparison</option>
                                      <option value="Local">Local</option>
                                      <option value="Informational">Informational</option>
                                    </select>
                                    <select
                                      value={editPromptType}
                                      onChange={(e) => setEditPromptType(e.target.value as typeof editPromptType)}
                                      className="h-7 px-2 rounded border border-[var(--line)] bg-[var(--elevated)] text-[11.5px] text-[var(--text)]"
                                    >
                                      <option value="non_branded">Non-branded</option>
                                      <option value="branded">Branded</option>
                                      <option value="competitor_comparison">Comparison</option>
                                      <option value="general">General</option>
                                    </select>
                                  </div>
                                </div>
                              ) : (
                                <>
                                  <p className="text-[13px] font-medium text-[var(--text)]">{p.prompt_text}</p>
                                  <p className="mt-0.5 font-mono text-[11px] text-[var(--muted-2)]">
                                    {p.topic} · {p.country}/{p.language}
                                    {p.source_origin && p.source_origin !== 'manual'
                                      ? ` · ${p.source_origin.replace('_', ' ')}`
                                      : ''}
                                  </p>
                                </>
                              )}
                            </td>
                            <td className="px-4 py-3 text-[12px] text-[var(--muted)]">
                              <div>{(p.prompt_type ?? 'general').replace('_', ' ')}</div>
                              <div className="text-[11px] text-[var(--muted-2)]">{p.intent}</div>
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums text-[11.5px] text-[var(--muted)] whitespace-nowrap">
                              {formatShortTimestamp(p.last_run_at)}
                            </td>
                            <td className="px-4 py-3 text-[12px]">
                              <button
                                type="button"
                                onClick={() => handleTogglePromptActive(p)}
                                className={`font-medium ${
                                  p.is_active ? 'text-[#4ade80]' : 'text-[var(--muted-2)]'
                                }`}
                              >
                                {p.is_active ? 'Active' : 'Paused'}
                              </button>
                            </td>
                            <td className="px-4 py-3 text-[12px] whitespace-nowrap">
                              <div className="flex items-center gap-2.5">
                                {isEditing ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleSavePromptEdit(p.id)}
                                      className="text-[#4ade80] font-semibold hover:underline"
                                    >
                                      Save
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingPromptId(null)}
                                      className="text-[var(--muted)] hover:underline"
                                    >
                                      Cancel
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      disabled={runningBatch || connectedProviders.length === 0 || !p.is_active}
                                      onClick={() => handleRunVisibilitySampling([p.id])}
                                      className="text-[#8da6ff] font-semibold hover:underline disabled:opacity-40"
                                    >
                                      {singlePromptRunningId === p.id ? 'Running...' : 'Run Check'}
                                    </button>
                                    {latestResp && (
                                      <button
                                        type="button"
                                        onClick={() => handleInspectObservation(latestResp.id)}
                                        className="text-[var(--text)] hover:underline"
                                      >
                                        Inspect
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingPromptId(p.id);
                                        setEditPromptText(p.prompt_text);
                                        setEditTopic(p.topic);
                                        setEditIntent(
                                          (p.intent as typeof editIntent) || 'Commercial'
                                        );
                                        setEditPromptType(p.prompt_type || 'general');
                                      }}
                                      className="text-[var(--muted)] hover:text-[var(--text)]"
                                    >
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeletePrompt(p.id)}
                                      className="text-[#fca5a5] hover:underline"
                                    >
                                      Delete
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </section>

              {/* Prompt Suggestions Engine (Works WITHOUT external AI API keys!) */}
              <section className="glass-card p-5 flex flex-col gap-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-[14px] font-semibold text-[var(--text)]">
                      Prompt Suggestions (Not Executed Observations)
                    </h3>
                    <p className="text-[12px] text-[var(--muted)]">
                      Planning candidates derived from your crawled website pages, saved Phase 2 keywords, and tracked competitors. Works without external API keys.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      aria-label="Suggestion filter"
                      value={suggestionFilter}
                      onChange={(e) => setSuggestionFilter(e.target.value as typeof suggestionFilter)}
                      className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
                    >
                      <option value="all">All Categories</option>
                      <option value="branded">Branded</option>
                      <option value="non_branded">Non-Branded</option>
                      <option value="competitor_comparison">Competitor Comparison</option>
                    </select>
                    <button
                      type="button"
                      disabled={loadingSuggestions}
                      onClick={handleGenerateSuggestions}
                      className="h-8 px-3.5 rounded-lg rp-btn-secondary text-[12px] font-semibold whitespace-nowrap disabled:opacity-50"
                    >
                      {loadingSuggestions ? 'Generating...' : 'Generate Suggestions'}
                    </button>
                  </div>
                </div>

                {suggestions.length > 0 ? (
                  <div className="flex flex-col gap-2.5">
                    {suggestionsNote && (
                      <p className="text-[11.5px] font-mono text-[var(--muted-2)]">
                        {suggestionsNote} {suggestionsUsedAi ? '(AI enriched)' : '(Deterministic workspace baseline)'}
                      </p>
                    )}
                    <div className="divide-y divide-[var(--line)] border border-[var(--line)] rounded-lg">
                      {suggestions.map((sug, idx) => (
                        <div
                          key={`${sug.promptText}-${idx}`}
                          className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-[13px] font-medium text-[var(--text)]">{sug.promptText}</p>
                            <p className="mt-0.5 text-[11.5px] text-[var(--muted)]">
                              <span className="font-mono text-[#8da6ff]">{sug.promptType.replace('_', ' ')}</span> ·{' '}
                              {sug.topic} · {sug.intent} — {sug.rationale}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={savingSuggestionIdx === idx}
                            onClick={() => handleSaveSuggestion(sug, idx)}
                            className="h-8 px-3 rounded-lg rp-btn-primary text-[11.5px] font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
                          >
                            {savingSuggestionIdx === idx ? 'Saving...' : 'Save to Prompts'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-[12px] text-[var(--muted)]">
                    Click &ldquo;Generate Suggestions&rdquo; above to produce domain, keyword, and competitor comparison prompt ideas ready for 1-click tracking.
                  </p>
                )}
              </section>
            </div>
          )}

          {/* SECTION 3: BRAND MENTIONS */}
          {activeTab === 'mentions' && (
            <MentionsSubPanel
              mentions={mentions}
              loading={loadingMentions}
              onInspectObservation={handleInspectObservation}
            />
          )}

          {/* SECTION 4: CITATION INTELLIGENCE */}
          {activeTab === 'citations' && (
            <CitationsSubPanel
              citationData={citationData}
              loading={loadingCitations}
              filters={citationFilters}
              onFilterChange={setCitationFilters}
              onInspectObservation={handleInspectObservation}
            />
          )}

          {/* SECTION 5: COMPETITOR AI COMPARISON */}
          {activeTab === 'competitors' && (
            <CompetitorsSubPanel
              data={competitorData}
              loading={loadingCompetitors}
              onInspectObservation={handleInspectObservation}
            />
          )}

          {/* SECTION 6: CITATION OPPORTUNITIES */}
          {activeTab === 'opportunities' && (
            <OpportunitiesSubPanel
              opportunities={opportunities}
              generating={generatingOpps}
              sendingId={sendingOppId}
              onGenerate={handleGenerateOpportunities}
              onUpdateStatus={handleUpdateOpportunityStatus}
              onSendToStudio={handleSendOpportunityToStudio}
              onOpenDraft={(draftId, topic) => onOpenContentStudio(topic, draftId)}
            />
          )}

          {/* SECTION 7: RUN HISTORY & JOBS */}
          {activeTab === 'runs' && (
            <RunsSubPanel
              runs={runs}
              responses={responses}
              onInspectRunResponse={handleInspectObservation}
            />
          )}

          {/* SECTION 8: PROVIDER INTEGRATIONS */}
          {activeTab === 'providers' && <ProvidersSubPanel providers={providers} />}
        </>
      )}

      {/* OBSERVATION INSPECTOR MODAL / SLIDE-OVER */}
      {inspectedObservation && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="AI Observation Inspector"
          className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-[2px]"
          onClick={() => setInspectedObservationId(null)}
        >
          <aside
            className="w-full max-w-[560px] h-full overflow-y-auto bg-[var(--elevated)] border-l border-[var(--line)] p-6 flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--line)]">
              <div>
                <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#a78bfa]">
                  OBSERVATION PROVENANCE INSPECTOR
                </span>
                <h2 className="mt-1 text-[16px] font-semibold text-[var(--text)] leading-snug">
                  {inspectedObservation.prompt_text}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setInspectedObservationId(null)}
                className="px-2.5 py-1 rounded-lg border border-[var(--line)] text-[12px] text-[var(--muted)] hover:text-[var(--text)]"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-[12px] font-mono bg-[var(--glass)] border border-[var(--line)] rounded-lg p-3">
              <div>
                <span className="text-[var(--muted-2)]">Provider: </span>
                <span className="text-[var(--text)] capitalize">
                  {inspectedObservation.adapter_provider || inspectedObservation.provider}
                </span>
              </div>
              <div>
                <span className="text-[var(--muted-2)]">Model: </span>
                <span className="text-[var(--text)]">{inspectedObservation.model_id}</span>
              </div>
              <div>
                <span className="text-[var(--muted-2)]">Latency: </span>
                <span className="text-[var(--text)] tabular-nums">
                  {inspectedObservation.latency_ms ? `${inspectedObservation.latency_ms}ms` : '—'}
                </span>
              </div>
              <div>
                <span className="text-[var(--muted-2)]">Request ID: </span>
                <span className="text-[var(--text)] truncate block">
                  {inspectedObservation.request_id || 'N/A'}
                </span>
              </div>
              <div>
                <span className="text-[var(--muted-2)]">Brand Mention: </span>
                <span className={inspectedObservation.brand_mentioned ? 'text-[#4ade80]' : 'text-[var(--muted)]'}>
                  {inspectedObservation.brand_mentioned
                    ? `Yes${inspectedObservation.brand_position_rank ? ` (#${inspectedObservation.brand_position_rank})` : ''}`
                    : 'Absent'}
                </span>
              </div>
              <div>
                <span className="text-[var(--muted-2)]">Sentiment: </span>
                <span className="text-[var(--text)]">{inspectedObservation.sentiment}</span>
              </div>
            </div>

            {inspectedObservation.error_message && (
              <ErrorBanner message={inspectedObservation.error_message} />
            )}

            {inspectedObservation.brand_context && (
              <div className="rounded-lg border border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.08)] p-3 text-[12.5px] text-[var(--text)]">
                <span className="block text-[10px] uppercase font-semibold text-[#4ade80] mb-1">
                  Brand Mention Evidence Snippet
                </span>
                {inspectedObservation.brand_context}
              </div>
            )}

            {inspectedObservation.competitor_mentions_json.length > 0 && (
              <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3 text-[12px]">
                <span className="block text-[10.5px] uppercase font-semibold text-[#fbbf24] mb-1.5">
                  Competitors Detected
                </span>
                <div className="space-y-1.5">
                  {inspectedObservation.competitor_mentions_json.map((c) => (
                    <div key={c.domain} className="text-[var(--muted)]">
                      <strong className="font-mono text-[var(--text)]">{c.domain}</strong> ({c.sentiment}
                      {c.answerPosition ? `, #${c.answerPosition}` : ''})
                      {c.snippet ? ` — ${c.snippet}` : ''}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <span className="block text-[10.5px] uppercase font-semibold tracking-[0.08em] text-[var(--muted-2)] mb-1.5">
                Raw Provider Response
              </span>
              <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3 text-[12.5px] text-[var(--muted)] max-h-64 overflow-y-auto whitespace-pre-wrap leading-relaxed">
                {inspectedObservation.raw_response || 'Empty response body.'}
              </div>
            </div>

            {inspectedObservation.grounded_sources_json.length > 0 && (
              <div className="flex flex-col gap-1">
                <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#4ade80]">
                  Grounded Citations ({inspectedObservation.grounded_sources_json.length})
                </span>
                {inspectedObservation.grounded_sources_json.map((src) => (
                  <a
                    key={src.url}
                    href={src.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[12px] font-mono text-[#8da6ff] hover:underline truncate"
                  >
                    {src.title || src.url}
                  </a>
                ))}
              </div>
            )}

            {inspectedObservation.urls_extracted.length > 0 && (
              <div className="flex flex-col gap-1">
                <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--muted-2)]">
                  URLs Extracted from Response Text ({inspectedObservation.urls_extracted.length})
                </span>
                {inspectedObservation.urls_extracted.map((url) => (
                  <a
                    key={url}
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11.5px] font-mono text-[var(--muted)] hover:text-[#8da6ff] truncate"
                  >
                    {url}
                  </a>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => onOpenContentStudio(inspectedObservation.prompt_text)}
              className="w-full h-10 rounded-[9px] rp-btn-primary text-[12.5px] font-semibold mt-auto"
            >
              Create Answer Content in Studio
            </button>
          </aside>
        </div>
      )}
    </div>
  );
};
