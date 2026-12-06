'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { generateContentArtifact } from '../../services/aiService';
import {
  AutoPilotAction,
  ContentDraftItem,
  LiveKnowledgeEntity,
  LiveKnowledgeFact,
  WebsiteProfile,
} from '../../types/rankpilot';
import { EmptyStateCard, ErrorBanner, LoadingCard } from '../ui/AsyncStates';
import { EngineHeaderBanner, FigmaIcon } from '../ui/FigmaPrimitives';

const CONTENT_FORMATS: ContentDraftItem['format'][] = [
  'SEO Article',
  'Landing Page Copy',
  'Product Description',
  'FAQ Block',
  'AEO Direct Answer',
  'FAQPage Schema',
  'Meta Tags',
  'SEO Page Brief',
  'Content Refresh',
];

interface DraftVersionRecord {
  id: string;
  version_number: number;
  title: string;
  body: string;
  change_note: string | null;
  created_at: string;
}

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
  const [studioTab, setStudioTab] = useState<'studio' | 'knowledge'>('studio');

  // Content generation & editing state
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
  const [searchIntent, setSearchIntent] = useState<'Informational' | 'Commercial' | 'Transactional' | 'Local' | 'Navigational'>('Informational');
  const [format, setFormat] = useState<ContentDraftItem['format']>('AEO Direct Answer');
  const [instructions, setInstructions] = useState('');
  const [draftStatus, setDraftStatus] = useState<'draft' | 'approved' | 'archived'>('draft');
  const [draftMetadata, setDraftMetadata] = useState<ContentDraftItem['metadata'] | undefined>(undefined);
  const [draftBody, setDraftBody] = useState(
    isReadOnlySample
      ? `{\n  "@context": "https://schema.org",\n  "@type": "FAQPage",\n  "mainEntity": [{\n    "@type": "Question",\n    "name": "Sample preview draft for ${site.domain}",\n    "acceptedAnswer": {\n      "@type": "Answer",\n      "text": "Sign in to generate and save Gemini drafts grounded in your verified Knowledge Graph."\n    }\n  }]\n}`
      : ''
  );
  const [score, setScore] = useState(isReadOnlySample ? 90 : 0);
  const [loadingList, setLoadingList] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [savedDrafts, setSavedDrafts] = useState<ContentDraftItem[]>([]);
  const [versions, setVersions] = useState<DraftVersionRecord[]>([]);

  // Business Knowledge Graph state
  const [kgLoading, setKgLoading] = useState(false);
  const [kgExtracting, setKgExtracting] = useState(false);
  const [kgEntities, setKgEntities] = useState<LiveKnowledgeEntity[]>([]);
  const [kgFacts, setKgFacts] = useState<LiveKnowledgeFact[]>([]);
  const [kgStatusFilter, setKgStatusFilter] = useState<'all' | 'verified' | 'pending_review' | 'corrected' | 'rejected'>('all');
  const [editingFactId, setEditingFactId] = useState<string | null>(null);
  const [editingFactValue, setEditingFactValue] = useState('');
  const [newEntityName, setNewEntityName] = useState('');
  const [newFactKey, setNewFactKey] = useState('');
  const [newFactValue, setNewFactValue] = useState('');

  useEffect(() => {
    if (initialTopic) {
      setTopic(initialTopic);
      setTitle(initialTopic);
    }
  }, [initialTopic]);

  const mapDbDraftToItem = (d: Record<string, unknown>): ContentDraftItem => ({
    id: String(d.id),
    title: String(d.title ?? d.topic ?? 'Untitled Draft'),
    topic: String(d.topic ?? ''),
    format: (d.format ?? 'AEO Direct Answer') as ContentDraftItem['format'],
    targetUrl: String(d.target_url ?? '/'),
    targetKeyword: d.target_keyword ? String(d.target_keyword) : undefined,
    searchIntent: d.search_intent ? String(d.search_intent) : undefined,
    score: Number(d.aeo_score ?? 80),
    wordCount: Number(d.word_count ?? 0),
    body: String(d.body ?? ''),
    status: (d.status ?? 'draft') as 'draft' | 'approved' | 'archived',
    currentVersion: Number(d.current_version ?? 1),
    metadata: (d.metadata_json ?? {}) as ContentDraftItem['metadata'],
    createdAt: String(d.created_at ?? ''),
  });

  const loadDraftsAndKnowledge = useCallback(async () => {
    if (isReadOnlySample) return;
    setLoadingList(true);
    setKgLoading(true);
    try {
      const [draftsRes, kgRes] = await Promise.all([
        fetch(`/api/content?websiteId=${encodeURIComponent(site.id)}`),
        fetch(`/api/knowledge?websiteId=${encodeURIComponent(site.id)}`),
      ]);
      const draftsJson = await draftsRes.json();
      const kgJson = await kgRes.json();

      if (draftsRes.ok && Array.isArray(draftsJson.drafts)) {
        const mapped: ContentDraftItem[] = draftsJson.drafts.map((d: Record<string, unknown>) =>
          mapDbDraftToItem(d)
        );
        setSavedDrafts(mapped);
        const preferred = initialDraftId ? mapped.find((d) => d.id === initialDraftId) : undefined;
        const targetDraft = preferred ?? (mapped.length > 0 && !activeDraftIdRef.current ? mapped[0] : undefined);
        if (targetDraft) {
          setActiveDraftId(targetDraft.id);
          setTitle(targetDraft.title || targetDraft.topic);
          setTopic(targetDraft.topic);
          setFormat(targetDraft.format);
          setTargetUrl(targetDraft.targetUrl);
          setTargetKeyword(targetDraft.targetKeyword ?? '');
          if (
            targetDraft.searchIntent &&
            ['Informational', 'Commercial', 'Transactional', 'Local', 'Navigational'].includes(
              targetDraft.searchIntent
            )
          ) {
            setSearchIntent(targetDraft.searchIntent as typeof searchIntent);
          }
          setDraftBody(targetDraft.body);
          setScore(targetDraft.score);
          setDraftStatus(targetDraft.status ?? 'draft');
          setDraftMetadata(targetDraft.metadata);
        } else if (mapped.length === 0) {
          setDraftBody('');
          setDraftMetadata(undefined);
        }
      }

      if (kgRes.ok) {
        setKgEntities(kgJson.entities ?? []);
        setKgFacts(kgJson.facts ?? []);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed loading Content Studio.');
    } finally {
      setLoadingList(false);
      setKgLoading(false);
    }
  }, [isReadOnlySample, site.id, initialDraftId]);

  useEffect(() => {
    const nextInitial = initialDraftId ?? null;
    activeDraftIdRef.current = nextInitial;
    setActiveDraftId(nextInitial);
    if (!isReadOnlySample) {
      loadDraftsAndKnowledge();
    }
  }, [isReadOnlySample, site.id, initialDraftId, loadDraftsAndKnowledge]);

  const loadVersionsForDraft = async (draftId: string) => {
    if (isReadOnlySample) return;
    const res = await fetch(`/api/content/${encodeURIComponent(draftId)}`);
    const json = await res.json();
    if (res.ok && Array.isArray(json.versions)) {
      setVersions(json.versions);
    }
  };

  useEffect(() => {
    if (activeDraftId && !isReadOnlySample) {
      loadVersionsForDraft(activeDraftId);
    } else {
      setVersions([]);
    }
  }, [activeDraftId, isReadOnlySample]);

  const handleGenerate = async () => {
    if (isReadOnlySample) {
      onNotify('Read-Only Sample Preview: Sign in to generate persistent Gemini drafts.');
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
      existingContent: format === 'Content Refresh' ? draftBody : undefined,
    });
    setGenerating(false);

    if (!res.ok || !res.data) {
      setErrorMsg(res.error ?? 'Failed to generate content draft.');
      return;
    }

    const created = res.data;
    setActiveDraftId(created.id);
    setTitle(created.title || created.topic);
    setDraftBody(created.body);
    setScore(created.score);
    setDraftStatus(created.status ?? 'draft');
    setDraftMetadata(created.metadata);
    setSavedDrafts((prev) => [created, ...prev]);
    await loadVersionsForDraft(created.id);
    onNotify(`Generated and saved ${format} draft (v1).`);
  };

  const handleSaveDraft = async (nextStatus?: 'draft' | 'approved' | 'archived') => {
    if (isReadOnlySample || !activeDraftId) return;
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
          status: nextStatus ?? draftStatus,
          changeNote: nextStatus ? `Marked ${nextStatus}` : 'Saved editor changes',
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json?.error || 'Failed saving draft revision.');
      } else {
        const updated = mapDbDraftToItem(json.draft);
        setDraftStatus(updated.status ?? 'draft');
        setSavedDrafts((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
        await loadVersionsForDraft(activeDraftId);
        onNotify(nextStatus ? `Draft marked ${nextStatus}.` : `Saved revision v${updated.currentVersion}.`);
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
    const json = await res.json();
    if (res.ok && json.draft) {
      const copy = mapDbDraftToItem(json.draft);
      setSavedDrafts((prev) => [copy, ...prev]);
      setActiveDraftId(copy.id);
      setTitle(copy.title || copy.topic);
      setDraftBody(copy.body);
      onNotify('Duplicated content draft.');
    }
  };

  const handleRestoreVersion = async (versionNumber: number) => {
    if (isReadOnlySample || !activeDraftId) return;
    const res = await fetch(`/api/content/${encodeURIComponent(activeDraftId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'restore', restoreVersionNumber: versionNumber }),
    });
    const json = await res.json();
    if (res.ok && json.draft) {
      const restored = mapDbDraftToItem(json.draft);
      setTitle(restored.title || restored.topic);
      setDraftBody(restored.body);
      await loadVersionsForDraft(activeDraftId);
      onNotify(`Restored draft from v${versionNumber}.`);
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
        setActiveDraftId(remaining[0].id);
        setTitle(remaining[0].title || remaining[0].topic);
        setDraftBody(remaining[0].body);
      } else {
        setActiveDraftId(null);
        setDraftBody('');
      }
    }
    onNotify('Deleted draft.');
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

  const handleExtractKnowledge = async (useAiEnrichment: boolean) => {
    if (isReadOnlySample) return;
    setKgExtracting(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/knowledge/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ websiteId: site.id, useAiEnrichment, provider: 'gemini' }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json?.error || 'Failed extracting Business Knowledge Graph.');
      } else {
        setKgEntities(json.graph?.entities ?? []);
        setKgFacts(json.graph?.facts ?? []);
        onNotify(`Knowledge Graph updated (${json.insertedEntities} new entities extracted).`);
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
      body: JSON.stringify({
        targetType: 'fact',
        verificationStatus,
        correctedValue,
      }),
    });
    const json = await res.json();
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
    const json = await res.json();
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

  const wordCount = draftBody.trim() ? draftBody.trim().split(/\s+/).filter(Boolean).length : 0;
  const verifiedFactsCount = kgFacts.filter(
    (f) => f.verification_status === 'verified' || f.verification_status === 'corrected'
  ).length;
  const pendingFactsCount = kgFacts.filter((f) => f.verification_status === 'pending_review').length;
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
            <span>Content Studio &amp; Knowledge Graph</span>
          </div>
          <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
            Content Studio {isReadOnlySample ? '(Sample Data)' : ''}
          </h1>
          <p className="mt-1 text-[13px] text-[var(--muted)]">
            Generate, version, and approve SEO articles, AEO direct answers, and FAQs grounded in verified facts for{' '}
            <span className="font-mono text-[var(--text)]">{site.domain}</span>.
          </p>
        </div>

        <div className="flex items-center gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--glass)] p-1 self-start">
          <button
            type="button"
            onClick={() => setStudioTab('studio')}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors ${
              studioTab === 'studio' ? 'rp-btn-primary' : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            Content Studio
          </button>
          <button
            type="button"
            onClick={() => setStudioTab('knowledge')}
            className={`px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors ${
              studioTab === 'knowledge' ? 'rp-btn-primary' : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            Knowledge Graph ({kgFacts.length})
          </button>
        </div>
      </div>

      <EngineHeaderBanner
        icon="content"
        kicker={studioTab === 'studio' ? 'Grounded Content Workspace' : 'Business Knowledge Graph'}
        title={
          studioTab === 'studio'
            ? `Drafting workspace for ${site.domain}`
            : `Verified business entities & facts for ${site.businessName}`
        }
        subtitle={
          isReadOnlySample
            ? 'Read-Only Sample Preview · Sign in to generate and save drafts'
            : `${verifiedFactsCount} verified facts · ${pendingFactsCount} pending review · ${savedDrafts.length} saved drafts`
        }
        isLiveConnected={!isReadOnlySample && site.isLiveConnected}
      />

      {errorMsg && <ErrorBanner message={errorMsg} onRetry={loadDraftsAndKnowledge} />}

      {studioTab === 'knowledge' ? (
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
                placeholder="Entity (e.g. Invisalign Package)"
                className="md:col-span-3 h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
              />
              <input
                type="text"
                value={newFactKey}
                onChange={(e) => setNewFactKey(e.target.value)}
                placeholder="Attribute (e.g. warranty_years)"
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
                Add Verified Fact
              </button>
            </form>
          )}

          {kgLoading ? (
            <LoadingCard title="Loading Business Knowledge Graph..." />
          ) : filteredFacts.length === 0 ? (
            <EmptyStateCard
              icon="shield"
              title="No business knowledge facts in this view"
              description="Click Extract + Enrich Knowledge Graph above to extract structured entities and facts from your website profile, locations, and crawled pages."
              actionLabel={isReadOnlySample ? undefined : 'Extract Knowledge Graph'}
              onAction={isReadOnlySample ? undefined : () => handleExtractKnowledge(true)}
            />
          ) : (
            <div className="glass-card overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                    <th className="px-4 py-3 font-medium">Fact &amp; Entity</th>
                    <th className="px-4 py-3 font-medium">Value</th>
                    <th className="px-4 py-3 font-medium">Provenance</th>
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
                        <td className="px-4 py-3 text-[12.5px] text-[var(--text)] max-w-[320px]">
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
                        <td className="px-4 py-3 text-[11.5px] text-[var(--muted)]">
                          <span className="block capitalize">{fact.source_origin.replace('_', ' ')}</span>
                          {fact.source_url && (
                            <span className="block font-mono text-[10.5px] text-[var(--muted-2)] truncate max-w-[180px]">
                              {fact.source_url}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium capitalize ${
                              fact.verification_status === 'verified' || fact.verification_status === 'corrected'
                                ? 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]'
                                : fact.verification_status === 'rejected'
                                ? 'bg-[rgba(239,68,68,0.14)] text-[#fca5a5]'
                                : 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]'
                            }`}
                          >
                            {fact.verification_status.replace('_', ' ')} ({fact.confidence}%)
                          </span>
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
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Panel: Generator Controls + Saved Drafts */}
          <div className="lg:col-span-5 glass-card p-5 flex flex-col gap-3.5">
            <div>
              <label htmlFor="cs-topic" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                Target Topic or Question
              </label>
              <input
                id="cs-topic"
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[13px] text-[var(--text)] focus:border-[#5278ff] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="cs-url" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                  Target URL / Path
                </label>
                <input
                  id="cs-url"
                  type="text"
                  value={targetUrl}
                  onChange={(e) => setTargetUrl(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[12px] text-[var(--text)] focus:border-[#5278ff] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="cs-keyword" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                  Target Keyword
                </label>
                <input
                  id="cs-keyword"
                  type="text"
                  value={targetKeyword}
                  onChange={(e) => setTargetKeyword(e.target.value)}
                  placeholder="Optional focus term"
                  className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)] focus:border-[#5278ff] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="cs-format" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                  Content Format
                </label>
                <select
                  id="cs-format"
                  value={format}
                  onChange={(e) => setFormat(e.target.value as ContentDraftItem['format'])}
                  className="w-full h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
                >
                  {CONTENT_FORMATS.map((fmt) => (
                    <option key={fmt} value={fmt}>
                      {fmt}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="cs-intent" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                  Search Intent
                </label>
                <select
                  id="cs-intent"
                  value={searchIntent}
                  onChange={(e) =>
                    setSearchIntent(
                      e.target.value as 'Informational' | 'Commercial' | 'Transactional' | 'Local' | 'Navigational'
                    )
                  }
                  className="w-full h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
                >
                  <option value="Informational">Informational</option>
                  <option value="Commercial">Commercial</option>
                  <option value="Transactional">Transactional</option>
                  <option value="Local">Local</option>
                  <option value="Navigational">Navigational</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="cs-notes" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                Editorial Instructions (Optional)
              </label>
              <textarea
                id="cs-notes"
                rows={2}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="Audience notes, tone, or specific crawled URLs to link..."
                className="w-full p-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12px] text-[var(--text)] focus:border-[#5278ff] focus:outline-none"
              />
            </div>

            <button
              type="button"
              disabled={generating || isReadOnlySample}
              onClick={handleGenerate}
              className="w-full h-10 rounded-[9px] rp-btn-primary inline-flex items-center justify-center gap-2 text-[12.5px] font-semibold disabled:opacity-50"
            >
              <FigmaIcon name="spark" size={15} />
              <span>{generating ? 'Generating with Gemini...' : 'Generate Grounded Draft'}</span>
            </button>

            <div className="pt-3 border-t border-[var(--line)] flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--muted-2)]">
                Saved Drafts ({savedDrafts.length})
              </span>
              {loadingList ? (
                <p className="text-[12px] text-[var(--muted)]">Loading drafts...</p>
              ) : savedDrafts.length === 0 ? (
                <p className="text-[12px] text-[var(--muted-2)]">
                  {isReadOnlySample ? 'Sample preview mode active.' : 'No drafts saved yet. Generate your first draft above.'}
                </p>
              ) : (
                <div className="flex flex-col gap-1 max-h-60 overflow-y-auto">
                  {savedDrafts.map((d) => (
                    <div
                      key={d.id}
                      className={`p-2 rounded-lg flex items-center justify-between gap-2 transition-colors ${
                        activeDraftId === d.id ? 'bg-[rgba(82,120,255,0.12)] border border-[rgba(82,120,255,0.3)]' : 'hover:bg-[var(--glass)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveDraftId(d.id);
                          setTitle(d.title || d.topic);
                          setTopic(d.topic);
                          setFormat(d.format);
                          setTargetUrl(d.targetUrl);
                          setDraftBody(d.body);
                          setScore(d.score);
                          setDraftStatus(d.status ?? 'draft');
                          setDraftMetadata(d.metadata);
                        }}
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

          {/* Right Panel: Persistent Editor + Version History + Export */}
          <div className="lg:col-span-7 glass-card p-5 flex flex-col gap-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                aria-label="Draft title"
                className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[14px] font-semibold text-[var(--text)]"
              />
              <div className="flex items-center gap-3 font-mono text-[11.5px] tabular-nums">
                <span className="text-[var(--muted)]">{wordCount} words</span>
                <span className="text-[#4ade80]">Readiness: {score}/100</span>
                <span className="px-2 py-0.5 rounded bg-[var(--glass)] border border-[var(--line)] uppercase text-[10px] text-[#8da6ff]">
                  {draftStatus}
                </span>
              </div>
            </div>

            {draftMetadata &&
              (draftMetadata.metaTitle ||
                draftMetadata.metaDescription ||
                draftMetadata.recommendedSchemaType ||
                (draftMetadata.internalLinkTargets?.length ?? 0) > 0) && (
                <div className="rounded-xl border border-[var(--line)] bg-[var(--glass)] p-3.5 grid grid-cols-1 md:grid-cols-2 gap-2.5 text-[11.5px]">
                  {draftMetadata.metaTitle && (
                    <div>
                      <span className="text-[var(--muted-2)] block">Meta Title</span>
                      <span className="text-[var(--text)] font-medium">{draftMetadata.metaTitle}</span>
                    </div>
                  )}
                  {draftMetadata.recommendedSchemaType && (
                    <div>
                      <span className="text-[var(--muted-2)] block">Recommended Schema</span>
                      <span className="font-mono text-[#8da6ff]">{draftMetadata.recommendedSchemaType}</span>
                    </div>
                  )}
                  {draftMetadata.metaDescription && (
                    <div className="md:col-span-2">
                      <span className="text-[var(--muted-2)] block">Meta Description</span>
                      <span className="text-[var(--muted)]">{draftMetadata.metaDescription}</span>
                    </div>
                  )}
                  {draftMetadata.internalLinkTargets && draftMetadata.internalLinkTargets.length > 0 && (
                    <div className="md:col-span-2">
                      <span className="text-[var(--muted-2)] block">Suggested Internal Links (Crawled Pages)</span>
                      <div className="flex flex-wrap gap-1.5 mt-1">
                        {draftMetadata.internalLinkTargets.map((u) => (
                          <span key={u} className="px-2 py-0.5 rounded bg-[var(--elevated)] border border-[var(--line)] font-mono text-[10.5px] text-[#8da6ff]">
                            {u}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

            <textarea
              rows={14}
              value={draftBody}
              onChange={(e) => setDraftBody(e.target.value)}
              placeholder="Generated markdown, schema, or brief appears here..."
              className="w-full rounded-xl border border-[var(--line)] bg-[#060913] text-[#e2e8f0] p-4 font-mono text-[12px] focus:border-[#5278ff] focus:outline-none leading-relaxed"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {!isReadOnlySample && activeDraftId && (
                  <>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSaveDraft()}
                      className="h-9 px-3 rounded-lg rp-btn-secondary text-[12px] font-medium"
                    >
                      {saving ? 'Saving...' : 'Save Revision'}
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSaveDraft('approved')}
                      className="h-9 px-3 rounded-lg border border-[rgba(34,197,94,0.35)] bg-[rgba(34,197,94,0.12)] text-[#4ade80] text-[12px] font-semibold"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={handleDuplicateDraft}
                      className="h-9 px-3 rounded-lg rp-btn-secondary text-[12px] font-medium"
                    >
                      Duplicate
                    </button>
                  </>
                )}
                <button
                  type="button"
                  disabled={!draftBody}
                  onClick={handleExportMarkdown}
                  className="h-9 px-3 rounded-lg rp-btn-secondary text-[12px] font-medium disabled:opacity-40"
                >
                  Export .md
                </button>
              </div>

              <button
                type="button"
                disabled={!draftBody}
                onClick={handlePushToAutoPilot}
                className="h-9 px-4 rounded-[9px] rp-btn-primary inline-flex items-center gap-2 text-[12px] font-semibold disabled:opacity-40"
              >
                <FigmaIcon name="bolt" size={14} />
                <span>Stage in AutoPilot Queue</span>
              </button>
            </div>

            {versions.length > 0 && (
              <div className="pt-3 border-t border-[var(--line)] flex flex-col gap-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--muted-2)]">
                  Version History ({versions.length})
                </span>
                <div className="flex flex-wrap gap-2">
                  {versions.slice(0, 6).map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => handleRestoreVersion(v.version_number)}
                      className="px-2.5 py-1 rounded-lg border border-[var(--line)] bg-[var(--glass)] hover:border-[#5278ff] text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
                    >
                      v{v.version_number}: {v.change_note || 'Revision'}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
