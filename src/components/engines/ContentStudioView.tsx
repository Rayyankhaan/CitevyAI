'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ContentGenerationAction,
  generateContentArtifact,
  mapDbDraftToItem,
} from '../../services/aiService';
import {
  AutoPilotAction,
  ContentApprovalRecord,
  ContentBriefRecord,
  ContentCalendarItemRecord,
  ContentCampaignRecord,
  ContentDraftItem,
  ContentDraftWorkflowStatus,
  ContentFormatType,
  ContentOptimizationRunRecord,
  ContentPerformanceRow,
  ContentPublishingJobRecord,
  ContentStrategyRecommendation,
  LiveKnowledgeEntity,
  LiveKnowledgeFact,
  WebsiteProfile,
} from '../../types/rankpilot';
import { EmptyStateCard, ErrorBanner, LoadingCard } from '../ui/AsyncStates';
import { EngineHeaderBanner, FigmaIcon } from '../ui/FigmaPrimitives';
import {
  DraftVersionRecord,
  SeoOptimizerTab,
  VersionHistoryTab,
} from './content/ContentOptimizerAndVersionsTabs';
import {
  ContentCalendarTab,
  ContentPerformanceTab,
  PublishingIntegrationsTab,
} from './content/ContentPlannerOpsTabs';
import {
  ContentBriefsTab,
  ContentOverviewTab,
  ProviderSummaryItem,
  PublishingConnectionSummary,
  StrategyPlannerTab,
} from './content/ContentStrategyBriefTabs';
import { SafeMarkdownPreview } from './content/SafeMarkdownPreview';

const CONTENT_FORMATS: ContentFormatType[] = [
  'SEO Article',
  'Comparison Article',
  'Tutorial Guide',
  'Landing Page Copy',
  'Landing Page Optimization',
  'Product Description',
  'FAQ Block',
  'AEO Direct Answer',
  'FAQPage Schema',
  'Meta Tags',
  'SEO Page Brief',
  'Content Refresh',
];

const AI_ACTIONS: Array<{ id: ContentGenerationAction; label: string }> = [
  { id: 'generate', label: 'Generate Full Draft' },
  { id: 'rewrite_section', label: 'Rewrite Section' },
  { id: 'expand', label: 'Expand Depth' },
  { id: 'shorten', label: 'Make Concise' },
  { id: 'improve_readability', label: 'Improve Readability' },
  { id: 'improve_coverage', label: 'Boost Topical Coverage' },
  { id: 'optimize_intent', label: 'Optimize Search Intent' },
  { id: 'generate_faqs', label: 'Generate FAQs' },
  { id: 'generate_metadata', label: 'Generate Meta Title & Desc' },
];

type StudioTabId =
  | 'overview'
  | 'strategy'
  | 'briefs'
  | 'studio'
  | 'optimizer'
  | 'calendar'
  | 'publishing'
  | 'performance'
  | 'versions'
  | 'knowledge';

const PRIMARY_TABS: Array<{ id: Exclude<StudioTabId, 'knowledge'>; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'strategy', label: 'Strategy Planner' },
  { id: 'briefs', label: 'Content Briefs' },
  { id: 'studio', label: 'AI Writing Studio' },
  { id: 'optimizer', label: 'SEO Optimizer' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'publishing', label: 'Publishing' },
  { id: 'performance', label: 'Performance' },
  { id: 'versions', label: 'Version History' },
];

interface ContentStudioViewProps {
  site: WebsiteProfile;
  isReadOnlySample: boolean;
  initialTopic?: string;
  initialDraftId?: string;
  onSendToAutoPilot: (action: AutoPilotAction) => void;
  onNotify: (msg: string) => void;
}

export const ContentStudioView: React.FC<ContentStudioViewProps> = ({
  site,
  isReadOnlySample,
  initialTopic,
  initialDraftId,
  onSendToAutoPilot,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<StudioTabId>(
    initialTopic || initialDraftId ? 'studio' : 'overview'
  );

  // Core draft state
  const [activeDraftId, setActiveDraftId] = useState<string | null>(initialDraftId ?? null);
  const activeDraftIdRef = useRef<string | null>(activeDraftId);
  useEffect(() => {
    activeDraftIdRef.current = activeDraftId;
  }, [activeDraftId]);

  const [title, setTitle] = useState(
    initialTopic || (isReadOnlySample ? 'Clear Aligners Cost & Timeline' : '')
  );
  const [topic, setTopic] = useState(
    initialTopic || (isReadOnlySample ? 'Clear Aligners Cost & Timeline' : '')
  );
  const [targetUrl, setTargetUrl] = useState(isReadOnlySample ? '/treatments/aligners' : '/');
  const [targetKeyword, setTargetKeyword] = useState('');
  const [searchIntent, setSearchIntent] = useState<
    'Informational' | 'Commercial' | 'Transactional' | 'Local' | 'Navigational'
  >('Informational');
  const [format, setFormat] = useState<ContentFormatType>('SEO Article');
  const [instructions, setInstructions] = useState('');
  const [sectionTarget, setSectionTarget] = useState('');
  const [selectedBriefId, setSelectedBriefId] = useState<string | null>(null);
  const [aiProvider, setAiProvider] = useState<'gemini' | 'openai' | 'anthropic'>('gemini');
  const [aiAction, setAiAction] = useState<ContentGenerationAction>('generate');
  const [draftStatus, setDraftStatus] = useState<ContentDraftWorkflowStatus>('draft');
  const [draftMetadata, setDraftMetadata] = useState<ContentDraftItem['metadata'] | undefined>(undefined);
  const [draftBody, setDraftBody] = useState(
    isReadOnlySample
      ? `# Sample Content Preview for ${site.domain}\n\nSign in to generate AI-assisted drafts grounded in verified business facts, real SEO briefs, and crawl telemetry.`
      : ''
  );
  const [score, setScore] = useState(isReadOnlySample ? 90 : 0);
  const [editorMode, setEditorMode] = useState<'edit' | 'preview'>('edit');
  const [showBriefPanel, setShowBriefPanel] = useState(false);
  const [showOptimizerPanel, setShowOptimizerPanel] = useState(false);
  const [overwritePending, setOverwritePending] = useState(false);

  // Dirty / autosave tracking
  const [isDirty, setIsDirty] = useState(false);
  const [autosaveState, setAutosaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Workspace datasets
  const [loadingList, setLoadingList] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [savedDrafts, setSavedDrafts] = useState<ContentDraftItem[]>([]);
  const [versions, setVersions] = useState<DraftVersionRecord[]>([]);
  const [approvals, setApprovals] = useState<ContentApprovalRecord[]>([]);
  const [approvalComment, setApprovalComment] = useState('');

  // Phase 4 module datasets
  const [providers, setProviders] = useState<ProviderSummaryItem[]>([
    { id: 'gemini', label: 'Google Gemini', configured: false, model: 'gemini-2.5-flash' },
    { id: 'openai', label: 'OpenAI', configured: false, model: 'gpt-4o-mini' },
    { id: 'anthropic', label: 'Anthropic Claude', configured: false, model: 'claude-3-5-sonnet' },
  ]);
  const [strategyPlans, setStrategyPlans] = useState<ContentStrategyRecommendation[]>([]);
  const [briefs, setBriefs] = useState<ContentBriefRecord[]>([]);
  const [optRuns, setOptRuns] = useState<ContentOptimizationRunRecord[]>([]);
  const [campaigns, setCampaigns] = useState<ContentCampaignRecord[]>([]);
  const [calendarItems, setCalendarItems] = useState<ContentCalendarItemRecord[]>([]);
  const [cmsConnections, setCmsConnections] = useState<PublishingConnectionSummary[]>([]);
  const [publishingJobs, setPublishingJobs] = useState<ContentPublishingJobRecord[]>([]);
  const [performanceRows, setPerformanceRows] = useState<ContentPerformanceRow[]>([]);
  const [gscConnected, setGscConnected] = useState(false);
  const [ga4Connected, setGa4Connected] = useState(false);

  // Business Knowledge Graph state (preserved Phase 3 feature)
  const [kgLoading, setKgLoading] = useState(false);
  const [kgExtracting, setKgExtracting] = useState(false);
  const [kgEntities, setKgEntities] = useState<LiveKnowledgeEntity[]>([]);
  const [kgFacts, setKgFacts] = useState<LiveKnowledgeFact[]>([]);
  const [kgStatusFilter, setKgStatusFilter] = useState<
    'all' | 'verified' | 'pending_review' | 'corrected' | 'rejected'
  >('all');
  const [editingFactId, setEditingFactId] = useState<string | null>(null);
  const [editingFactValue, setEditingFactValue] = useState('');
  const [newEntityName, setNewEntityName] = useState('');
  const [newFactKey, setNewFactKey] = useState('');
  const [newFactValue, setNewFactValue] = useState('');

  useEffect(() => {
    if (initialTopic) {
      setTopic(initialTopic);
      setTitle(initialTopic);
      setActiveTab('studio');
    }
  }, [initialTopic]);

  // Protect unsaved changes on browser close/refresh
  useEffect(() => {
    if (!isDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDirty]);

  const selectDraftIntoEditor = useCallback((d: ContentDraftItem) => {
    setActiveDraftId(d.id);
    setTitle(d.title || d.topic);
    setTopic(d.topic);
    setFormat(d.format);
    setTargetUrl(d.targetUrl);
    setTargetKeyword(d.targetKeyword ?? '');
    if (
      d.searchIntent &&
      ['Informational', 'Commercial', 'Transactional', 'Local', 'Navigational'].includes(d.searchIntent)
    ) {
      setSearchIntent(d.searchIntent as typeof searchIntent);
    }
    setDraftBody(d.body);
    setScore(d.optimizationScore ?? d.score);
    setDraftStatus(d.status ?? 'draft');
    setDraftMetadata(d.metadata);
    setSelectedBriefId(d.briefId ?? null);
    setIsDirty(false);
    setAutosaveState('idle');
    setOverwritePending(false);
  }, []);

  const loadPhase4Datasets = useCallback(async () => {
    if (isReadOnlySample) return;
    setLoadingList(true);
    setKgLoading(true);
    try {
      const [
        draftsRes,
        kgRes,
        provRes,
        stratRes,
        briefsRes,
        optRes,
        calRes,
        pubRes,
        perfRes,
      ] = await Promise.all([
        fetch(`/api/content?websiteId=${encodeURIComponent(site.id)}`),
        fetch(`/api/knowledge?websiteId=${encodeURIComponent(site.id)}`),
        fetch(`/api/ai/providers?websiteId=${encodeURIComponent(site.id)}`),
        fetch(`/api/content/strategy?websiteId=${encodeURIComponent(site.id)}`),
        fetch(`/api/content/briefs?websiteId=${encodeURIComponent(site.id)}`),
        fetch(`/api/content/optimize?websiteId=${encodeURIComponent(site.id)}`),
        fetch(`/api/content/calendar?websiteId=${encodeURIComponent(site.id)}`),
        fetch(`/api/content/publishing?websiteId=${encodeURIComponent(site.id)}`),
        fetch(`/api/content/performance?websiteId=${encodeURIComponent(site.id)}`),
      ]);

      const [
        draftsJson,
        kgJson,
        provJson,
        stratJson,
        briefsJson,
        optJson,
        calJson,
        pubJson,
        perfJson,
      ] = await Promise.all([
        draftsRes.json().catch(() => ({})),
        kgRes.json().catch(() => ({})),
        provRes.json().catch(() => ({})),
        stratRes.json().catch(() => ({})),
        briefsRes.json().catch(() => ({})),
        optRes.json().catch(() => ({})),
        calRes.json().catch(() => ({})),
        pubRes.json().catch(() => ({})),
        perfRes.json().catch(() => ({})),
      ]);

      if (draftsRes.ok && Array.isArray(draftsJson.drafts)) {
        const mapped = draftsJson.drafts.map((d: Record<string, unknown>) => mapDbDraftToItem(d));
        setSavedDrafts(mapped);
        const preferred = initialDraftId ? mapped.find((d: ContentDraftItem) => d.id === initialDraftId) : undefined;
        const target = preferred ?? (mapped.length > 0 && !activeDraftIdRef.current ? mapped[0] : undefined);
        if (target) {
          selectDraftIntoEditor(target);
        } else if (mapped.length === 0 && !initialTopic) {
          setDraftBody('');
          setDraftMetadata(undefined);
        }
      }

      if (kgRes.ok) {
        setKgEntities(kgJson.entities ?? []);
        setKgFacts(kgJson.facts ?? []);
      }
      if (provRes.ok && Array.isArray(provJson.providers)) {
        setProviders(
          provJson.providers.map((p: Record<string, unknown>) => ({
            id: p.id as ProviderSummaryItem['id'],
            label: String(p.label ?? p.id),
            configured: Boolean(p.configured),
            model: String(p.defaultModel ?? p.model ?? ''),
          }))
        );
      }
      if (stratRes.ok) {
        setStrategyPlans(stratJson.recommendations ?? stratJson.plans ?? []);
      }
      if (briefsRes.ok && Array.isArray(briefsJson.briefs)) setBriefs(briefsJson.briefs);
      if (optRes.ok && Array.isArray(optJson.runs)) setOptRuns(optJson.runs);
      if (calRes.ok) {
        setCampaigns(calJson.campaigns ?? []);
        setCalendarItems(calJson.items ?? []);
      }
      if (pubRes.ok) {
        setCmsConnections(pubJson.connectors ?? pubJson.connections ?? []);
        setPublishingJobs(pubJson.jobs ?? []);
      }
      if (perfRes.ok) {
        setPerformanceRows(perfJson.rows ?? []);
        setGscConnected(Boolean(perfJson.telemetryStatus?.gscConnected ?? perfJson.gscConnected));
        setGa4Connected(Boolean(perfJson.telemetryStatus?.ga4Connected ?? perfJson.ga4Connected));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed loading Content Studio.');
    } finally {
      setLoadingList(false);
      setKgLoading(false);
    }
  }, [isReadOnlySample, site.id, initialDraftId, initialTopic, selectDraftIntoEditor]);

  useEffect(() => {
    const nextInitial = initialDraftId ?? null;
    activeDraftIdRef.current = nextInitial;
    setActiveDraftId(nextInitial);
    if (!isReadOnlySample) {
      loadPhase4Datasets();
    }
  }, [isReadOnlySample, site.id, initialDraftId, loadPhase4Datasets]);

  const loadVersionsAndApprovals = useCallback(
    async (draftId: string) => {
      if (isReadOnlySample) return;
      const [verRes, appRes] = await Promise.all([
        fetch(`/api/content/${encodeURIComponent(draftId)}/versions`),
        fetch(
          `/api/content/approvals?websiteId=${encodeURIComponent(site.id)}&draftId=${encodeURIComponent(draftId)}`
        ),
      ]);
      const [verJson, appJson] = await Promise.all([
        verRes.json().catch(() => ({})),
        appRes.json().catch(() => ({})),
      ]);
      if (verRes.ok && Array.isArray(verJson.versions)) setVersions(verJson.versions);
      if (appRes.ok && Array.isArray(appJson.approvals)) setApprovals(appJson.approvals);
    },
    [isReadOnlySample]
  );

  useEffect(() => {
    if (activeDraftId && !isReadOnlySample) {
      loadVersionsAndApprovals(activeDraftId);
    } else {
      setVersions([]);
      setApprovals([]);
    }
  }, [activeDraftId, isReadOnlySample, loadVersionsAndApprovals]);

  // Debounced background autosave (1.5s after body/title changes for existing drafts)
  useEffect(() => {
    if (isReadOnlySample || !activeDraftId || !isDirty) return;
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = setTimeout(async () => {
      setAutosaveState('saving');
      try {
        const res = await fetch(`/api/content/${encodeURIComponent(activeDraftId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'autosave',
            title: title || topic || 'Untitled Draft',
            body: draftBody,
            targetUrl,
            targetKeyword: targetKeyword || undefined,
            searchIntent,
          }),
        });
        if (res.ok) {
          const json = await res.json().catch(() => ({}));
          if (json?.draft) {
            const updated = mapDbDraftToItem(json.draft as Record<string, unknown>);
            setSavedDrafts((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
          }
          setIsDirty(false);
          setAutosaveState('saved');
        } else {
          setAutosaveState('error');
        }
      } catch {
        setAutosaveState('error');
      }
    }, 1500);
    return () => {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    };
  }, [isReadOnlySample, activeDraftId, isDirty, title, topic, draftBody, targetUrl, targetKeyword, searchIntent]);

  const activeDraft = useMemo(
    () => savedDrafts.find((d) => d.id === activeDraftId) ?? null,
    [savedDrafts, activeDraftId]
  );

  const attachedBrief = useMemo(
    () => briefs.find((b) => b.id === (selectedBriefId ?? activeDraft?.briefId)) ?? null,
    [briefs, selectedBriefId, activeDraft?.briefId]
  );

  const latestOptRun = useMemo(
    () => optRuns.find((r) => !activeDraftId || r.draft_id === activeDraftId) ?? null,
    [optRuns, activeDraftId]
  );

  const wordCount = draftBody.trim() ? draftBody.trim().split(/\s+/).filter(Boolean).length : 0;
  const readingTimeMinutes = wordCount > 0 ? Math.max(1, Math.ceil(wordCount / 225)) : 0;

  const selectedProviderInfo = providers.find((p) => p.id === aiProvider);

  const handleGenerate = async (confirmOverwrite = false) => {
    if (isReadOnlySample) {
      onNotify('Read-Only Sample Preview: Sign in to generate persistent AI drafts.');
      return;
    }
    setErrorMsg('');
    if (!topic.trim()) {
      setErrorMsg('Enter a topic or question prompt before generating.');
      return;
    }

    setGenerating(true);
    const res = await generateContentArtifact({
      websiteId: site.id,
      domain: site.domain,
      topic: topic.trim(),
      format,
      targetUrl: targetUrl.trim() || '/',
      targetKeyword: targetKeyword.trim() || undefined,
      searchIntent,
      instructions: instructions.trim() || undefined,
      existingContent: draftBody.trim() ? draftBody : undefined,
      provider: aiProvider,
      action: aiAction,
      draftId: activeDraftId ?? undefined,
      briefId: selectedBriefId ?? undefined,
      sectionTarget: sectionTarget.trim() || undefined,
      confirmOverwrite,
    });
    setGenerating(false);

    if (!res.ok || !res.data) {
      if (res.requiresConfirmOverwrite) {
        setOverwritePending(true);
        setErrorMsg(
          res.error ||
            'Generating a full replacement draft will overwrite existing content. Confirm below to proceed.'
        );
        return;
      }
      setErrorMsg(res.error ?? 'Failed to generate content draft.');
      return;
    }

    setOverwritePending(false);
    const updated = res.data;
    selectDraftIntoEditor(updated);
    setSavedDrafts((prev) => {
      const exists = prev.some((d) => d.id === updated.id);
      return exists ? prev.map((d) => (d.id === updated.id ? updated : d)) : [updated, ...prev];
    });
    await loadVersionsAndApprovals(updated.id);
    onNotify(`Saved ${aiAction.replace(/_/g, ' ')} via ${aiProvider} (v${updated.currentVersion ?? 1}).`);
  };

  const handleCreateManualDraft = async () => {
    if (isReadOnlySample) return;
    setErrorMsg('');
    setSaving(true);
    try {
      const res = await fetch('/api/content', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: site.id,
          title: topic.trim() || title.trim() || 'New Editorial Draft',
          topic: topic.trim() || title.trim() || 'New Editorial Topic',
          format,
          targetUrl: targetUrl.trim() || '/',
          targetKeyword: targetKeyword.trim() || undefined,
          searchIntent,
          briefId: selectedBriefId ?? undefined,
          body: draftBody,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.draft) {
        setErrorMsg(json?.error || 'Could not create manual draft.');
        return;
      }
      const created = mapDbDraftToItem(json.draft as Record<string, unknown>);
      setSavedDrafts((prev) => [created, ...prev]);
      selectDraftIntoEditor(created);
      await loadVersionsAndApprovals(created.id);
      onNotify('Created persistent draft.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRevision = async () => {
    if (isReadOnlySample) return;
    if (!activeDraftId) {
      await handleCreateManualDraft();
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/content/${encodeURIComponent(activeDraftId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update',
          title,
          body: draftBody,
          targetUrl,
          targetKeyword: targetKeyword || undefined,
          searchIntent,
          changeNote: 'Manual editor revision',
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.draft) {
        setErrorMsg(json?.error || 'Failed saving draft revision.');
      } else {
        const updated = mapDbDraftToItem(json.draft as Record<string, unknown>);
        setSavedDrafts((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
        setIsDirty(false);
        setAutosaveState('saved');
        await loadVersionsAndApprovals(activeDraftId);
        onNotify(`Saved revision v${updated.currentVersion}.`);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleApprovalDecision = async (
    decision: 'submitted_for_review' | 'approved' | 'changes_requested' | 'rejected'
  ) => {
    if (isReadOnlySample || !activeDraftId) return;
    setSaving(true);
    try {
      const res = await fetch('/api/content/approvals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: site.id,
          draftId: activeDraftId,
          decision,
          comment: approvalComment.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.error || 'Failed updating approval state.');
      } else {
        if (json?.draft) {
          const updated = mapDbDraftToItem(json.draft as Record<string, unknown>);
          setDraftStatus(updated.status ?? 'draft');
          setSavedDrafts((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
        }
        setApprovalComment('');
        await loadVersionsAndApprovals(activeDraftId);
        onNotify(`Draft marked ${decision.replace(/_/g, ' ')}.`);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicateDraft = async () => {
    if (isReadOnlySample || !activeDraftId) return;
    const res = await fetch(`/api/content/${encodeURIComponent(activeDraftId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'duplicate' }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.draft) {
      const copy = mapDbDraftToItem(json.draft as Record<string, unknown>);
      setSavedDrafts((prev) => [copy, ...prev]);
      selectDraftIntoEditor(copy);
      onNotify('Duplicated content draft.');
    }
  };

  const handleRestoreVersion = async (versionNumber: number) => {
    if (isReadOnlySample || !activeDraftId) return;
    const res = await fetch(`/api/content/${encodeURIComponent(activeDraftId)}/versions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ versionNumber }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.draft) {
      const restored = mapDbDraftToItem(json.draft as Record<string, unknown>);
      setSavedDrafts((prev) => prev.map((d) => (d.id === restored.id ? restored : d)));
      selectDraftIntoEditor(restored);
      await loadVersionsAndApprovals(activeDraftId);
      onNotify(`Restored draft from v${versionNumber}.`);
      setActiveTab('studio');
    }
  };

  const handleDeleteDraft = async (draftId: string) => {
    if (isReadOnlySample) return;
    const res = await fetch(`/api/content/${encodeURIComponent(draftId)}`, { method: 'DELETE' });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setErrorMsg(json?.error || 'Could not delete draft.');
      return;
    }
    const remaining = savedDrafts.filter((d) => d.id !== draftId);
    setSavedDrafts(remaining);
    if (activeDraftId === draftId) {
      if (remaining[0]) {
        selectDraftIntoEditor(remaining[0]);
      } else {
        setActiveDraftId(null);
        setDraftBody('');
      }
    }
    onNotify('Deleted draft.');
  };

  const handleCreateBriefFromPlan = async (plan: ContentStrategyRecommendation) => {
    if (isReadOnlySample) return;
    const res = await fetch('/api/content/briefs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        websiteId: site.id,
        strategyPlanId: plan.id,
        primaryKeyword: plan.target_keyword,
        targetUrl: plan.target_url,
        searchIntent: plan.search_intent,
        useAiEnrichment: false,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.brief) {
      await loadPhase4Datasets();
      setActiveTab('briefs');
      onNotify(`Generated content brief for "${plan.target_keyword}".`);
    } else {
      setErrorMsg(json?.error || 'Failed creating brief from strategy plan.');
    }
  };

  const handleSchedulePlan = async (plan: ContentStrategyRecommendation) => {
    if (isReadOnlySample) return;
    const res = await fetch('/api/content/calendar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'item',
        websiteId: site.id,
        campaignId: plan.campaign_id ?? undefined,
        title: plan.title,
        topic: plan.target_keyword,
        targetKeyword: plan.target_keyword,
        targetUrl: plan.target_url,
        workflowState: 'planned',
      }),
    });
    if (res.ok) {
      await fetch('/api/content/strategy', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ websiteId: site.id, planId: plan.id, status: 'scheduled' }),
      });
      await loadPhase4Datasets();
      setActiveTab('calendar');
      onNotify(`Scheduled "${plan.title}" onto the Content Calendar.`);
    }
  };

  const handleCreateDraftFromBrief = async (brief: ContentBriefRecord) => {
    if (isReadOnlySample) return;
    const outlineMarkdown = brief.outline_json
      .map((node) => `${node.level === 'H3' ? '###' : '##'} ${node.heading}\n\n${node.notes}\n`)
      .join('\n');
    const starterBody = `# ${brief.h1}\n\n${outlineMarkdown}`;
    const res = await fetch('/api/content', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        websiteId: site.id,
        briefId: brief.id,
        campaignId: brief.campaign_id ?? undefined,
        title: brief.seo_title,
        topic: brief.primary_keyword,
        format: 'SEO Article',
        targetUrl: brief.target_url,
        targetKeyword: brief.primary_keyword,
        searchIntent: brief.search_intent,
        body: starterBody,
        metadata: {
          metaTitle: brief.seo_title,
          metaDescription: brief.meta_description,
          internalLinkTargets: brief.internal_linking_suggestions.map((l) => l.url),
          recommendedSchemaType: brief.schema_recommendations[0]?.schemaType,
        },
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.draft) {
      const created = mapDbDraftToItem(json.draft as Record<string, unknown>);
      setSavedDrafts((prev) => [created, ...prev]);
      selectDraftIntoEditor(created);
      setShowBriefPanel(true);
      setActiveTab('studio');
      onNotify(`Created draft from brief "${brief.seo_title}".`);
    } else {
      setErrorMsg(json?.error || 'Could not create draft from brief.');
    }
  };

  const handleExportMarkdown = () => {
    const content = `# ${title}\nTarget URL: ${targetUrl}\nFormat: ${format}\n\n${draftBody}`;
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'draft'}.md`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('Exported draft as Markdown.');
  };

  const handlePushToAutoPilot = () => {
    const newId = `ap-cs-${Date.now().toString().slice(-4)}`;
    onSendToAutoPilot({
      id: newId,
      code: `#${newId.toUpperCase()}`,
      siteId: site.id,
      status: 'Awaiting Approval',
      category: `Studio • ${format}`,
      impact: 'High Impact',
      confidence: score || 80,
      title: `Review & Stage ${format}: ${title || topic}`,
      inspectorTitle: `${format} Staging`,
      description: `Prepared in Content Studio for ${site.domain}${targetUrl}. Held as a human-approved draft until dispatched through an active AutoPilot integration.`,
      target: targetUrl,
      evidence: [
        `Content Studio readiness score: ${score}/100.`,
        `Grounded in verified site knowledge for ${site.domain}.`,
      ],
      diff: draftBody.split('\n').slice(0, 18).map((line) => `+ ${line}`),
    });
  };

  const handleExtractKnowledge = async (useAiEnrichment: boolean) => {
    if (isReadOnlySample) return;
    setKgExtracting(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/knowledge/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ websiteId: site.id, useAiEnrichment, provider: aiProvider }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(json?.error || 'Failed extracting Business Knowledge Graph.');
      } else {
        setKgEntities(json.graph?.entities ?? []);
        setKgFacts(json.graph?.facts ?? []);
        onNotify(`Knowledge Graph updated (${json.insertedEntities ?? 0} new entities extracted).`);
      }
    } finally {
      setKgExtracting(false);
    }
  };

  const handleReviewFact = async (
    factId: string,
    verificationStatus: 'verified' | 'corrected' | 'rejected',
    correctedValue?: string
  ) => {
    const res = await fetch(`/api/knowledge/${encodeURIComponent(factId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetType: 'fact', verificationStatus, correctedValue }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.record) {
      setKgFacts((prev) => prev.map((f) => (f.id === factId ? json.record : f)));
      setEditingFactId(null);
      onNotify(`Fact marked ${verificationStatus}.`);
    }
  };

  const handleAddUserFact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlySample || !newEntityName.trim() || !newFactKey.trim() || !newFactValue.trim()) return;
    const res = await fetch('/api/knowledge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        websiteId: site.id,
        entityType: 'other_entity',
        entityName: newEntityName.trim(),
        factKey: newFactKey.trim(),
        factValue: newFactValue.trim(),
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      if (json.entity) setKgEntities((prev) => [json.entity, ...prev]);
      if (json.fact) setKgFacts((prev) => [json.fact, ...prev]);
      setNewEntityName('');
      setNewFactKey('');
      setNewFactValue('');
      onNotify('Added user-verified business fact.');
    } else {
      setErrorMsg(json?.error || 'Failed adding fact.');
    }
  };

  const verifiedFactsCount = kgFacts.filter(
    (f) => f.verification_status === 'verified' || f.verification_status === 'corrected'
  ).length;
  const filteredFacts = kgFacts.filter(
    (f) => kgStatusFilter === 'all' || f.verification_status === kgStatusFilter
  );

  return (
    <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
            <span>Growth Engines</span>
            <FigmaIcon name="chevron" size={11} />
            <span>Content Intelligence &amp; Studio</span>
          </div>
          <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
            Content Intelligence Studio {isReadOnlySample ? '(Sample Data)' : ''}
          </h1>
          <p className="mt-1 text-[13px] text-[var(--muted)]">
            Plan, brief, draft, optimize, approve, schedule, and publish SEO &amp; AI-visible content for{' '}
            <span className="font-mono text-[var(--text)]">{site.domain}</span>.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setActiveTab(activeTab === 'knowledge' ? 'studio' : 'knowledge')}
          className={`h-9 px-3.5 rounded-lg text-[12px] font-medium whitespace-nowrap shrink-0 self-start ${
            activeTab === 'knowledge' ? 'rp-btn-primary' : 'rp-btn-secondary'
          }`}
        >
          Knowledge Graph ({kgFacts.length})
        </button>
      </div>

      {/* Single-line 9-Tab Phase 4 Navigation */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {PRIMARY_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`h-9 px-3.5 rounded-lg text-[12px] font-medium whitespace-nowrap shrink-0 transition-colors border ${
              activeTab === tab.id
                ? 'bg-[rgba(82,120,255,0.16)] border-[#5278ff] text-[var(--text)]'
                : 'bg-[var(--glass)] border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <EngineHeaderBanner
        icon="content"
        kicker={activeTab === 'knowledge' ? 'Business Knowledge Graph' : 'Content Intelligence System'}
        title={
          activeTab === 'knowledge'
            ? `Verified business entities & facts for ${site.businessName}`
            : `Editorial workflow workspace for ${site.domain}`
        }
        subtitle={
          isReadOnlySample
            ? 'Read-Only Sample Preview · Sign in to save briefs, drafts, optimization audits, and CMS jobs'
            : `${savedDrafts.length} drafts · ${briefs.length} briefs · ${strategyPlans.length} strategy plans · ${verifiedFactsCount} verified facts`
        }
        isLiveConnected={!isReadOnlySample && site.isLiveConnected}
      />

      {errorMsg && <ErrorBanner message={errorMsg} onRetry={loadPhase4Datasets} />}

      {activeTab === 'overview' && (
        <ContentOverviewTab
          domain={site.domain}
          drafts={savedDrafts}
          briefs={briefs}
          strategyPlans={strategyPlans}
          calendarItems={calendarItems}
          providers={providers}
          cmsConnections={cmsConnections}
          verifiedFactsCount={verifiedFactsCount}
          isReadOnlySample={isReadOnlySample}
          onNavigateTab={(tab) => setActiveTab(tab as StudioTabId)}
          onOpenKnowledgeGraph={() => setActiveTab('knowledge')}
        />
      )}

      {activeTab === 'strategy' && (
        <StrategyPlannerTab
          websiteId={site.id}
          plans={strategyPlans}
          loading={loadingList}
          isReadOnlySample={isReadOnlySample}
          onRefresh={loadPhase4Datasets}
          onCreateBriefFromPlan={handleCreateBriefFromPlan}
          onSchedulePlan={handleSchedulePlan}
          onNotify={onNotify}
        />
      )}

      {activeTab === 'briefs' && (
        <ContentBriefsTab
          websiteId={site.id}
          briefs={briefs}
          loading={loadingList}
          isReadOnlySample={isReadOnlySample}
          onRefresh={loadPhase4Datasets}
          onCreateDraftFromBrief={handleCreateDraftFromBrief}
          onNotify={onNotify}
        />
      )}

      {activeTab === 'optimizer' && (
        <SeoOptimizerTab
          websiteId={site.id}
          activeDraft={activeDraft}
          draftTitle={title}
          draftBody={draftBody}
          targetUrl={targetUrl}
          targetKeyword={targetKeyword}
          searchIntent={searchIntent}
          metaTitle={draftMetadata?.metaTitle ?? ''}
          metaDescription={draftMetadata?.metaDescription ?? ''}
          latestRun={latestOptRun}
          runs={optRuns}
          isReadOnlySample={isReadOnlySample}
          onRunCompleted={(run) => {
            setOptRuns((prev) => [run, ...prev]);
            setScore(run.overall_score);
            if (activeDraftId) {
              setSavedDrafts((prev) =>
                prev.map((d) =>
                  d.id === activeDraftId ? { ...d, optimizationScore: run.overall_score } : d
                )
              );
            }
          }}
          onNotify={onNotify}
        />
      )}

      {activeTab === 'calendar' && (
        <ContentCalendarTab
          websiteId={site.id}
          campaigns={campaigns}
          items={calendarItems}
          loading={loadingList}
          isReadOnlySample={isReadOnlySample}
          onRefresh={loadPhase4Datasets}
          onNotify={onNotify}
        />
      )}

      {activeTab === 'publishing' && (
        <PublishingIntegrationsTab
          websiteId={site.id}
          drafts={savedDrafts}
          connections={cmsConnections}
          jobs={publishingJobs}
          loading={loadingList}
          isReadOnlySample={isReadOnlySample}
          onRefresh={loadPhase4Datasets}
          onNotify={onNotify}
        />
      )}

      {activeTab === 'performance' && (
        <ContentPerformanceTab
          websiteId={site.id}
          rows={performanceRows}
          gscConnected={gscConnected}
          ga4Connected={ga4Connected}
          loading={loadingList}
          isReadOnlySample={isReadOnlySample}
          onRefresh={loadPhase4Datasets}
          onNotify={onNotify}
        />
      )}

      {activeTab === 'versions' && (
        <VersionHistoryTab
          activeDraft={activeDraft}
          versions={versions}
          approvals={approvals}
          isReadOnlySample={isReadOnlySample}
          onRestoreVersion={handleRestoreVersion}
        />
      )}

      {activeTab === 'knowledge' && (
        <div className="flex flex-col gap-4">
          <div className="glass-card p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(['all', 'verified', 'pending_review', 'corrected', 'rejected'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setKgStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-lg text-[11.5px] font-medium border capitalize transition-colors ${
                    kgStatusFilter === st
                      ? 'bg-[rgba(82,120,255,0.16)] border-[#5278ff] text-[var(--text)]'
                      : 'bg-[var(--glass)] border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {st.replace('_', ' ')}
                </button>
              ))}
            </div>
            {!isReadOnlySample && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={kgExtracting}
                  onClick={() => handleExtractKnowledge(false)}
                  className="h-9 px-3 rounded-lg rp-btn-secondary text-[12px] font-medium disabled:opacity-50"
                >
                  Sync Profile &amp; Crawl Facts
                </button>
                <button
                  type="button"
                  disabled={kgExtracting}
                  onClick={() => handleExtractKnowledge(true)}
                  className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold disabled:opacity-50"
                >
                  {kgExtracting ? 'Extracting Facts...' : 'Extract + Enrich Knowledge Graph'}
                </button>
              </div>
            )}
          </div>

          {!isReadOnlySample && (
            <form onSubmit={handleAddUserFact} className="glass-card p-4 grid grid-cols-1 md:grid-cols-12 gap-2.5">
              <input
                type="text"
                value={newEntityName}
                onChange={(e) => setNewEntityName(e.target.value)}
                placeholder="Entity"
                className="md:col-span-3 h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
              />
              <input
                type="text"
                value={newFactKey}
                onChange={(e) => setNewFactKey(e.target.value)}
                placeholder="Attribute"
                className="md:col-span-3 h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
              />
              <input
                type="text"
                value={newFactValue}
                onChange={(e) => setNewFactValue(e.target.value)}
                placeholder="Verified Value"
                className="md:col-span-4 h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
              />
              <button type="submit" className="md:col-span-2 h-9 px-3 rounded-lg rp-btn-primary text-[12px] font-semibold">
                Add Fact
              </button>
            </form>
          )}

          {kgLoading ? (
            <LoadingCard title="Loading Business Knowledge Graph..." />
          ) : filteredFacts.length === 0 ? (
            <EmptyStateCard
              icon="shield"
              title="No business knowledge facts in this view"
              description="Extract facts from your website profile, locations, and crawled pages to ground AI content drafts."
            />
          ) : (
            <div className="glass-card overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                    <th className="px-4 py-3 font-medium">Fact &amp; Entity</th>
                    <th className="px-4 py-3 font-medium">Value</th>
                    <th className="px-4 py-3 font-medium">Verification</th>
                    <th className="px-4 py-3 font-medium">Review Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {filteredFacts.map((fact) => {
                    const parent = kgEntities.find((e) => e.id === fact.entity_id);
                    const isEditing = editingFactId === fact.id;
                    return (
                      <tr key={fact.id} className="hover:bg-[var(--glass-hover)]">
                        <td className="px-4 py-3">
                          <p className="text-[12.5px] font-semibold text-[var(--text)]">
                            {parent?.name ?? 'Business Entity'}
                          </p>
                          <p className="font-mono text-[11px] text-[#8da6ff]">{fact.fact_key}</p>
                        </td>
                        <td className="px-4 py-3 text-[12.5px] text-[var(--text)]">
                          {isEditing ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={editingFactValue}
                                onChange={(e) => setEditingFactValue(e.target.value)}
                                className="flex-1 h-8 px-2 rounded border border-[#5278ff] bg-[var(--glass)] text-[12px]"
                              />
                              <button
                                type="button"
                                onClick={() => handleReviewFact(fact.id, 'corrected', editingFactValue)}
                                className="px-2 py-1 rounded bg-[#4ade80] text-[#051018] text-[11px] font-semibold"
                              >
                                Save
                              </button>
                            </div>
                          ) : (
                            <span>{fact.fact_value}</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-[11.5px] capitalize">
                          {fact.verification_status.replace('_', ' ')} ({fact.confidence}%)
                        </td>
                        <td className="px-4 py-3">
                          {!isReadOnlySample && (
                            <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
                              <button
                                type="button"
                                onClick={() => handleReviewFact(fact.id, 'verified')}
                                className="text-[#4ade80] hover:underline"
                              >
                                Verify
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingFactId(fact.id);
                                  setEditingFactValue(fact.fact_value);
                                }}
                                className="text-[#8da6ff] hover:underline"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleReviewFact(fact.id, 'rejected')}
                                className="text-[#fca5a5] hover:underline"
                              >
                                Reject
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeTab === 'studio' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Panel: Multi-Provider AI Assistant + Brief Link + Saved Drafts */}
          <div className="lg:col-span-4 glass-card p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-[var(--text)]">AI Writing Controls</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-medium whitespace-nowrap shrink-0 ${
                  selectedProviderInfo?.configured
                    ? 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]'
                    : 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]'
                }`}
              >
                {selectedProviderInfo?.configured ? 'Provider Ready' : 'AI provider not connected'}
              </span>
            </div>

            <div>
              <label htmlFor="cs-topic" className="block text-[11.5px] font-medium text-[var(--muted)] mb-1">
                Topic or Prompt
              </label>
              <input
                id="cs-topic"
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="cs-url" className="block text-[11px] text-[var(--muted-2)] mb-1">
                  Target URL
                </label>
                <input
                  id="cs-url"
                  type="text"
                  value={targetUrl}
                  onChange={(e) => {
                    setTargetUrl(e.target.value);
                    setIsDirty(true);
                  }}
                  className="w-full h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[11.5px] text-[var(--text)]"
                />
              </div>
              <div>
                <label htmlFor="cs-kw" className="block text-[11px] text-[var(--muted-2)] mb-1">
                  Primary Keyword
                </label>
                <input
                  id="cs-kw"
                  type="text"
                  value={targetKeyword}
                  onChange={(e) => {
                    setTargetKeyword(e.target.value);
                    setIsDirty(true);
                  }}
                  className="w-full h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12px] text-[var(--text)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-[var(--muted-2)] mb-1">Format</label>
                <select
                  value={format}
                  onChange={(e) => setFormat(e.target.value as ContentFormatType)}
                  className="w-full h-9 px-2 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[11.5px] text-[var(--text)]"
                >
                  {CONTENT_FORMATS.map((fmt) => (
                    <option key={fmt} value={fmt}>
                      {fmt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-[var(--muted-2)] mb-1">Search Intent</label>
                <select
                  value={searchIntent}
                  onChange={(e) => setSearchIntent(e.target.value as typeof searchIntent)}
                  className="w-full h-9 px-2 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[11.5px] text-[var(--text)]"
                >
                  <option value="Informational">Informational</option>
                  <option value="Commercial">Commercial</option>
                  <option value="Transactional">Transactional</option>
                  <option value="Local">Local</option>
                  <option value="Navigational">Navigational</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-[var(--muted-2)] mb-1">AI Provider</label>
                <select
                  value={aiProvider}
                  onChange={(e) => setAiProvider(e.target.value as 'gemini' | 'openai' | 'anthropic')}
                  className="w-full h-9 px-2 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[11.5px] text-[var(--text)]"
                >
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label} {p.configured ? '(Connected)' : '(Not connected)'}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-[var(--muted-2)] mb-1">Editorial Action</label>
                <select
                  value={aiAction}
                  onChange={(e) => setAiAction(e.target.value as ContentGenerationAction)}
                  className="w-full h-9 px-2 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[11.5px] text-[var(--text)]"
                >
                  {AI_ACTIONS.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {briefs.length > 0 && (
              <div>
                <label className="block text-[11px] text-[var(--muted-2)] mb-1">Attach Content Brief</label>
                <select
                  value={selectedBriefId ?? ''}
                  onChange={(e) => setSelectedBriefId(e.target.value || null)}
                  className="w-full h-9 px-2 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[11.5px] text-[var(--text)]"
                >
                  <option value="">No attached brief</option>
                  {briefs.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.seo_title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {aiAction === 'rewrite_section' && (
              <input
                type="text"
                value={sectionTarget}
                onChange={(e) => setSectionTarget(e.target.value)}
                placeholder="Section heading or focus to rewrite..."
                className="w-full h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12px] text-[var(--text)]"
              />
            )}

            <textarea
              rows={2}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Optional editorial tone, audience, or internal link directives..."
              className="w-full p-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12px] text-[var(--text)]"
            />

            {overwritePending ? (
              <div className="rounded-lg border border-[rgba(245,158,11,0.35)] bg-[rgba(245,158,11,0.1)] p-3 flex flex-col gap-2">
                <p className="text-[11.5px] text-[#fbbf24]">
                  This draft already contains content. Generating a full replacement will replace the current body
                  (your previous version stays safe in Version History).
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={generating}
                    onClick={() => handleGenerate(true)}
                    className="h-8 px-3 rounded-lg rp-btn-primary text-[11.5px] font-semibold"
                  >
                    Confirm Replace Draft
                  </button>
                  <button
                    type="button"
                    onClick={() => setOverwritePending(false)}
                    className="h-8 px-3 rounded-lg rp-btn-secondary text-[11.5px]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={generating || isReadOnlySample}
                  onClick={() => handleGenerate(false)}
                  className="h-9 px-3 rounded-lg rp-btn-primary inline-flex items-center justify-center gap-1.5 text-[12px] font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <FigmaIcon name="spark" size={14} />
                  <span>{generating ? 'Running AI...' : 'Run AI Action'}</span>
                </button>
                <button
                  type="button"
                  disabled={saving || isReadOnlySample}
                  onClick={handleCreateManualDraft}
                  className="h-9 px-3 rounded-lg rp-btn-secondary text-[12px] font-medium whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  New Manual Draft
                </button>
              </div>
            )}

            <div className="pt-3 border-t border-[var(--line)] flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--muted-2)]">
                Saved Drafts ({savedDrafts.length})
              </span>
              {loadingList ? (
                <p className="text-[12px] text-[var(--muted)]">Loading drafts...</p>
              ) : savedDrafts.length === 0 ? (
                <p className="text-[12px] text-[var(--muted-2)]">
                  No drafts saved yet. Create a manual draft or run AI generation above.
                </p>
              ) : (
                <div className="flex flex-col gap-1 max-h-56 overflow-y-auto">
                  {savedDrafts.map((d) => (
                    <div
                      key={d.id}
                      className={`p-2 rounded-lg flex items-center justify-between gap-2 transition-colors ${
                        activeDraftId === d.id
                          ? 'bg-[rgba(82,120,255,0.12)] border border-[rgba(82,120,255,0.3)]'
                          : 'hover:bg-[var(--glass)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => selectDraftIntoEditor(d)}
                        className="flex-1 min-w-0 text-left"
                      >
                        <span className="block text-[12px] font-medium text-[var(--text)] truncate">
                          {d.title || d.topic}
                        </span>
                        <span className="font-mono text-[10.5px] text-[#8da6ff]">
                          {d.format} · {d.status ?? 'draft'} · v{d.currentVersion ?? 1}
                        </span>
                      </button>
                      {!isReadOnlySample && (
                        <button
                          type="button"
                          onClick={() => handleDeleteDraft(d.id)}
                          className="text-[11px] text-[#fca5a5] hover:underline shrink-0"
                        >
                          Del
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Panel: Rich Editor, Safe Preview, Autosave, Collapsible Panels, Approval Workflow */}
          <div className="lg:col-span-8 flex flex-col gap-4">
            <div className="glass-card p-5 flex flex-col gap-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  type="text"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    setIsDirty(true);
                  }}
                  aria-label="Draft title"
                  placeholder="Draft title..."
                  className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[14px] font-semibold text-[var(--text)]"
                />
                <div className="flex flex-wrap items-center gap-2.5 font-mono text-[11px] tabular-nums">
                  <span className="text-[var(--muted)]">{wordCount} words</span>
                  <span className="text-[var(--muted-2)]">{readingTimeMinutes} min read</span>
                  <span className="text-[#4ade80]">Score: {score}/100</span>
                  <span className="px-2 py-0.5 rounded bg-[var(--glass)] border border-[var(--line)] uppercase text-[10px] text-[#8da6ff]">
                    {draftStatus.replace('_', ' ')}
                  </span>
                  {activeDraftId && (
                    <span className="text-[10.5px] text-[var(--muted-2)]">
                      {autosaveState === 'saving'
                        ? 'Autosaving...'
                        : isDirty
                        ? 'Unsaved edits'
                        : autosaveState === 'saved'
                        ? 'Autosaved'
                        : 'Saved'}
                    </span>
                  )}
                </div>
              </div>

              {/* Editor Mode + Collapsible Brief / Optimizer Toggles */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-y border-[var(--line)] py-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditorMode('edit')}
                    className={`h-8 px-3 rounded-lg text-[11.5px] font-medium ${
                      editorMode === 'edit' ? 'rp-btn-primary' : 'rp-btn-secondary'
                    }`}
                  >
                    Markdown Editor
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditorMode('preview')}
                    className={`h-8 px-3 rounded-lg text-[11.5px] font-medium ${
                      editorMode === 'preview' ? 'rp-btn-primary' : 'rp-btn-secondary'
                    }`}
                  >
                    Safe Preview
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowBriefPanel((v) => !v)}
                    className="h-8 px-3 rounded-lg rp-btn-secondary text-[11.5px] font-medium whitespace-nowrap shrink-0"
                  >
                    {showBriefPanel ? 'Hide Brief' : 'Brief Panel'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowOptimizerPanel((v) => !v)}
                    className="h-8 px-3 rounded-lg rp-btn-secondary text-[11.5px] font-medium whitespace-nowrap shrink-0"
                  >
                    {showOptimizerPanel ? 'Hide Optimizer' : 'Optimizer Panel'}
                  </button>
                </div>
              </div>

              {showBriefPanel && attachedBrief && (
                <div className="rounded-xl border border-[var(--line)] bg-[var(--glass)] p-3.5 text-[12px] flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[var(--text)]">
                      Brief: {attachedBrief.seo_title}
                    </span>
                    <span className="font-mono text-[11px] text-[#8da6ff] tabular-nums">
                      Target {attachedBrief.target_word_count} words
                    </span>
                  </div>
                  <p className="text-[var(--muted)]">
                    H1: {attachedBrief.h1} · Questions: {attachedBrief.questions_to_answer.slice(0, 3).join(' | ')}
                  </p>
                </div>
              )}

              {showOptimizerPanel && latestOptRun && (
                <div className="rounded-xl border border-[var(--line)] bg-[var(--glass)] p-3.5 text-[12px] flex flex-wrap items-center justify-between gap-2">
                  <span>
                    SEO Score: <strong className="text-[#4ade80] tabular-nums">{latestOptRun.overall_score}/100</strong> ·
                    Density: <strong className="tabular-nums">{latestOptRun.keyword_density_pct}%</strong> ·{' '}
                    {latestOptRun.readability_grade}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('optimizer')}
                    className="text-[11.5px] text-[#8da6ff] hover:underline"
                  >
                    Open Full Audit
                  </button>
                </div>
              )}

              {editorMode === 'preview' ? (
                <SafeMarkdownPreview markdown={draftBody} />
              ) : (
                <textarea
                  rows={15}
                  value={draftBody}
                  onChange={(e) => {
                    setDraftBody(e.target.value);
                    setIsDirty(true);
                  }}
                  placeholder="Write or generate structured Markdown, landing copy, comparison tables, FAQs, or schema..."
                  className="w-full rounded-xl border border-[var(--line)] bg-[#060913] text-[#e2e8f0] p-4 font-mono text-[12px] focus:border-[#5278ff] focus:outline-none leading-relaxed"
                />
              )}

              {/* Save, Approval Workflow, Export, AutoPilot */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {!isReadOnlySample && (
                    <>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={handleSaveRevision}
                        className="h-9 px-3 rounded-lg rp-btn-secondary text-[12px] font-medium whitespace-nowrap shrink-0"
                      >
                        {saving ? 'Saving...' : activeDraftId ? 'Save Revision' : 'Save Draft'}
                      </button>
                      {activeDraftId && (
                        <>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleApprovalDecision('submitted_for_review')}
                            className="h-9 px-3 rounded-lg rp-btn-secondary text-[12px] font-medium whitespace-nowrap shrink-0"
                          >
                            Submit Review
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleApprovalDecision('approved')}
                            className="h-9 px-3 rounded-lg border border-[rgba(34,197,94,0.35)] bg-[rgba(34,197,94,0.12)] text-[#4ade80] text-[12px] font-semibold whitespace-nowrap shrink-0"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleApprovalDecision('changes_requested')}
                            className="h-9 px-3 rounded-lg border border-[rgba(245,158,11,0.35)] text-[#fbbf24] text-[12px] font-medium whitespace-nowrap shrink-0"
                          >
                            Request Changes
                          </button>
                          <button
                            type="button"
                            onClick={handleDuplicateDraft}
                            className="h-9 px-3 rounded-lg rp-btn-secondary text-[12px] font-medium whitespace-nowrap shrink-0"
                          >
                            Duplicate
                          </button>
                        </>
                      )}
                    </>
                  )}
                  <button
                    type="button"
                    disabled={!draftBody}
                    onClick={handleExportMarkdown}
                    className="h-9 px-3 rounded-lg rp-btn-secondary text-[12px] font-medium whitespace-nowrap shrink-0 disabled:opacity-40"
                  >
                    Export .md
                  </button>
                </div>

                <button
                  type="button"
                  disabled={!draftBody}
                  onClick={handlePushToAutoPilot}
                  className="h-9 px-4 rounded-[9px] rp-btn-primary inline-flex items-center gap-2 text-[12px] font-semibold whitespace-nowrap shrink-0 disabled:opacity-40"
                >
                  <FigmaIcon name="bolt" size={14} />
                  <span>Stage in AutoPilot</span>
                </button>
              </div>

              {!isReadOnlySample && activeDraftId && (
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={approvalComment}
                    onChange={(e) => setApprovalComment(e.target.value)}
                    placeholder="Optional editorial review note for approval/change request..."
                    className="flex-1 h-8 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[11.5px] text-[var(--text)]"
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
