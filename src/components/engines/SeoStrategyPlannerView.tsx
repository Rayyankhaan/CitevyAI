'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  KeywordResearchRecord,
  SeoChangeCheckpointItem,
  SeoContentPlanItem,
  SeoPageMapRow,
  SeoPlanStatus,
  StrategySearchIntent,
  WebsiteProfile,
} from '../../types/rankpilot';
import { EmptyStateCard, ErrorBanner, TableSkeleton } from '../ui/AsyncStates';
import { EngineHeaderBanner, FigmaIcon } from '../ui/FigmaPrimitives';

interface CannibalizationAlertItem {
  query: string;
  normalizedQuery: string;
  severity: 'High' | 'Medium';
  kind: 'duplicate_primary_query' | 'primary_supporting_overlap';
  pageUrls: string[];
  recommendation: string;
}

interface InternalLinkRecItem {
  fromUrl: string;
  suggestedTargets: string[];
  rationale: string;
}

interface SeoStrategyPlannerViewProps {
  site: WebsiteProfile;
  searchQuery: string;
  isReadOnlySample: boolean;
  onOpenContentStudio: (topic: string) => void;
  onNotify: (msg: string) => void;
}

const SAMPLE_PAGES: SeoPageMapRow[] = [
  {
    id: 'smp-page-1',
    page_url: '/services/dental-implants',
    page_type: 'service',
    primary_query: 'dental implants bangalore',
    supporting_queries_json: ['titanium implant clinic indiranagar', 'single tooth implant cost'],
    search_intent: 'Transactional',
    monthly_volume: 1900,
    keyword_difficulty: 34,
    cpc_usd: 4.2,
    research_source: 'Google Keyword Planner (Sample)',
    research_country: 'IN',
    research_retrieved_at: '2026-11-15T10:00:00.000Z',
    is_research_stale: false,
    first_change: 'Title tag + H1 alignment & FAQPage schema',
    status: 'Shipped',
    shipped_at: '2026-11-20T09:00:00.000Z',
    last_change_at: '2026-11-20T09:00:00.000Z',
    next_review_date: '2026-12-04T09:00:00.000Z',
    cannibalization_group: null,
    redirect_plan: null,
    internal_link_targets_json: ['/pricing/implants', '/book-consultation'],
    commodity_evidence_json: ['148 patient implant follow-ups', 'CBCT 3D scan case photos'],
    checklist_json: {
      greenScore: 86,
      passedCount: 6,
      totalCount: 7,
      checks: [
        { id: '1', label: 'Primary query present in Title & H1', group: 'Title & H1', passed: true, note: 'Found in title and H1' },
        { id: '2', label: 'Meta description length 120–160 chars', group: 'Meta', passed: true, note: '146 chars' },
        { id: '3', label: 'At least 2 first-party evidence items', group: 'Commodity Test', passed: true, note: '2 verified items attached' },
        { id: '4', label: 'Internal links to commercial conversion page', group: 'Links', passed: true, note: '2 targets configured' },
      ],
    },
    notes: 'Sample row for preview only.',
  },
  {
    id: 'smp-page-2',
    page_url: '/treatments/clear-aligners',
    page_type: 'service',
    primary_query: 'clear aligners indiranagar',
    supporting_queries_json: ['invisible braces cost bangalore'],
    search_intent: 'Commercial',
    monthly_volume: null,
    keyword_difficulty: null,
    cpc_usd: null,
    research_source: 'None yet',
    research_country: 'IN',
    research_retrieved_at: null,
    is_research_stale: false,
    first_change: 'Pending verified keyword research (do not guess metrics)',
    status: 'Proposed',
    shipped_at: null,
    last_change_at: null,
    next_review_date: '2026-12-17T09:00:00.000Z',
    cannibalization_group: null,
    redirect_plan: null,
    internal_link_targets_json: ['/book-consultation'],
    commodity_evidence_json: [],
    checklist_json: {
      greenScore: 68,
      passedCount: 4,
      totalCount: 6,
      checks: [
        { id: '1', label: 'Primary query researched with source & date', group: 'Research', passed: false, note: 'Missing research source' },
        { id: '2', label: 'At least 2 first-party proof items', group: 'Commodity Test', passed: false, note: '0/2 supplied' },
      ],
    },
    notes: 'Demonstrates null/unknown metric discipline.',
  },
];

const SAMPLE_KEYWORDS: KeywordResearchRecord[] = [
  {
    id: 'smp-kw-1',
    keyword: 'dental implants bangalore',
    normalized_keyword: 'dental implants bangalore',
    search_intent: 'Transactional',
    monthly_volume: 1900,
    keyword_difficulty: 34,
    cpc_usd: 4.2,
    research_source: 'Google Keyword Planner (Sample)',
    country_database: 'IN',
    retrieved_at: '2026-11-15T10:00:00.000Z',
    is_stale: false,
    priority_score: 1412,
    notes: 'High buyer intent service query.',
  },
  {
    id: 'smp-kw-2',
    keyword: 'dental implant cost vs bridge',
    normalized_keyword: 'dental implant cost vs bridge',
    search_intent: 'Commercial',
    monthly_volume: 720,
    keyword_difficulty: 22,
    cpc_usd: 2.8,
    research_source: 'Ahrefs Sample Export',
    country_database: 'IN',
    retrieved_at: '2026-11-10T10:00:00.000Z',
    is_stale: false,
    priority_score: 1120,
    notes: 'Strong comparison cluster page opportunity.',
  },
];

const SAMPLE_PLANS: SeoContentPlanItem[] = [
  {
    id: 'smp-plan-1',
    plan_kind: 'cluster_page',
    page_name: 'Dental Implants vs Fixed Bridge Cost Guide',
    target_url: '/guides/dental-implants-vs-bridge',
    pillar_url: '/services/dental-implants',
    cluster_type: 'comparison',
    primary_query: 'dental implant cost vs bridge',
    supporting_queries_json: ['tooth implant longevity vs dental bridge'],
    search_intent: 'Commercial',
    monthly_volume: 720,
    keyword_difficulty: 22,
    cpc_usd: 2.8,
    priority_rank: 1,
    sub_questions_json: ['How long does a titanium implant last vs a 3-unit bridge?', 'What is the 10-year total maintenance cost?'],
    first_party_proof_needed: ['Clinic 10-year warranty breakdown', 'Real anonymized patient X-ray comparison'],
    first_party_evidence_supplied: ['Clinic 10-year maintenance fee table', '2025 patient outcome audit (n=94)'],
    commodity_test_passed: true,
    serp_live_check_notes: 'Top SERP pages lack transparent 10-year total cost math.',
    ships_only_if: 'Clinical fee table & 2 anonymized scans attached.',
    must_not_target_json: ['dental implants bangalore'],
    internal_links_to_add: ['/services/dental-implants', '/book-consultation'],
    thin_cluster_warning: null,
    status: 'Proposed',
    linked_draft_id: null,
  },
];

const SAMPLE_CHECKPOINTS: SeoChangeCheckpointItem[] = [
  {
    id: 'smp-chk-1',
    page_map_id: 'smp-page-1',
    draft_id: null,
    autopilot_action_id: null,
    affected_url: '/services/dental-implants',
    change_type: 'title_meta',
    original_value: 'Dental Implants | Kora Dental',
    proposed_value: 'Dental Implants in Indiranagar, Bangalore | Kora Dental Studio',
    reason: 'Align title tag with primary buyer query and local city modifier.',
    evidence: ['14-day GSC baseline check', 'Section 6 on-page checklist item #1'],
    expected_outcome: 'Improve SERP CTR and local query alignment (measured at 14d & 30d checkpoints).',
    redirect_plan: null,
    approval_status: 'deployed',
    approved_at: '2026-11-19T12:00:00.000Z',
    deployed_at: '2026-11-20T09:00:00.000Z',
    checkpoint_14d_at: '2026-12-04T09:00:00.000Z',
    checkpoint_30d_at: '2026-12-20T09:00:00.000Z',
    measurement_metric: 'GSC clicks & average position on /services/dental-implants',
    rollback_condition: 'Rollback if clicks drop > 30% vs 14d baseline or page de-indexes.',
    revert_order: 1,
    overlaps_checkpoint_id: null,
    baseline_metrics_json: { clicks14d: 184, impressions14d: 3120, avgPosition: 8.4, source: 'sample' },
    measured_14d_json: null,
    measured_30d_json: null,
    gsc_connected_at_measure: false,
    google_update_detected: false,
    evaluation_outcome: 'monitoring',
    rollback_recommendation_note: null,
    created_at: '2026-11-19T11:00:00.000Z',
  },
];

const STATUS_BADGE: Record<string, string> = {
  Proposed: 'bg-[rgba(82,120,255,0.14)] text-[#9bb0ff]',
  Shipped: 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]',
  Waiting: 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]',
  'Waiting for Data': 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]',
  Blocked: 'bg-[rgba(239,68,68,0.16)] text-[#fca5a5]',
  Hold: 'bg-[rgba(249,115,22,0.16)] text-[#fdba74]',
  Done: 'bg-[rgba(34,197,94,0.16)] text-[#4ade80]',
  deployed: 'bg-[rgba(82,120,255,0.14)] text-[#9bb0ff]',
  pending_approval: 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]',
  approved: 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]',
  measured_pass: 'bg-[rgba(34,197,94,0.16)] text-[#4ade80]',
  rollback_recommended: 'bg-[rgba(239,68,68,0.16)] text-[#fca5a5]',
  rolled_back: 'bg-[rgba(148,163,184,0.14)] text-[var(--muted)]',
  rejected: 'bg-[rgba(239,68,68,0.14)] text-[#fca5a5]',
};

export const SeoStrategyPlannerView: React.FC<SeoStrategyPlannerViewProps> = ({
  site,
  searchQuery,
  isReadOnlySample,
  onOpenContentStudio,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<'pages' | 'keywords' | 'opportunities' | 'checkpoints'>('pages');
  const [loading, setLoading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [pages, setPages] = useState<SeoPageMapRow[]>(isReadOnlySample ? SAMPLE_PAGES : []);
  const [keywords, setKeywords] = useState<KeywordResearchRecord[]>(isReadOnlySample ? SAMPLE_KEYWORDS : []);
  const [plans, setPlans] = useState<SeoContentPlanItem[]>(isReadOnlySample ? SAMPLE_PLANS : []);
  const [cannibalizationAlerts, setCannibalizationAlerts] = useState<CannibalizationAlertItem[]>([]);
  const [internalLinks, setInternalLinks] = useState<InternalLinkRecItem[]>([]);
  const [checkpoints, setCheckpoints] = useState<SeoChangeCheckpointItem[]>(isReadOnlySample ? SAMPLE_CHECKPOINTS : []);
  const [gscConnected, setGscConnected] = useState(false);

  // Selected row for Checklist / Edit
  const [selectedPage, setSelectedPage] = useState<SeoPageMapRow | null>(isReadOnlySample ? SAMPLE_PAGES[0] : null);
  const [editOpen, setEditOpen] = useState(false);
  const [editPageUrl, setEditPageUrl] = useState('');
  const [editProposedNewUrl, setEditProposedNewUrl] = useState('');
  const [editRedirectPlan, setEditRedirectPlan] = useState('');
  const [editPageType, setEditPageType] = useState('service');
  const [editPrimaryQuery, setEditPrimaryQuery] = useState('');
  const [editSupportingQueries, setEditSupportingQueries] = useState('');
  const [editIntent, setEditIntent] = useState<StrategySearchIntent>('Commercial');
  const [editFirstChange, setEditFirstChange] = useState('');
  const [editStatus, setEditStatus] = useState<SeoPlanStatus>('Proposed');
  const [editEvidence, setEditEvidence] = useState('');
  const [savingPage, setSavingPage] = useState(false);

  // Add Keyword Research state
  const [kwInput, setKwInput] = useState('');
  const [kwIntent, setKwIntent] = useState<'Transactional' | 'Commercial' | 'Local' | 'Informational' | 'Navigational'>('Commercial');
  const [kwVolume, setKwVolume] = useState('');
  const [kwDifficulty, setKwDifficulty] = useState('');
  const [kwCpc, setKwCpc] = useState('');
  const [kwSource, setKwSource] = useState('Google Keyword Planner');
  const [kwCountry, setKwCountry] = useState('US');
  const [savingKw, setSavingKw] = useState(false);

  // Add Content Plan / Cluster Opportunity state
  const [planKind, setPlanKind] = useState<'new_page' | 'cluster_page' | 'content_queue'>('cluster_page');
  const [planName, setPlanName] = useState('');
  const [planTargetUrl, setPlanTargetUrl] = useState('');
  const [planPillarUrl, setPlanPillarUrl] = useState('');
  const [planClusterType, setPlanClusterType] = useState<'service' | 'industry' | 'use_case' | 'location' | 'comparison' | 'calculator' | 'case_study' | 'how_to' | 'other'>('comparison');
  const [planPrimaryQuery, setPlanPrimaryQuery] = useState('');
  const [planIntent, setPlanIntent] = useState<StrategySearchIntent>('Commercial');
  const [planEvidence, setPlanEvidence] = useState('');
  const [planShipsOnlyIf, setPlanShipsOnlyIf] = useState('');
  const [savingPlan, setSavingPlan] = useState(false);

  // Create Checkpoint state
  const [chkUrl, setChkUrl] = useState('/');
  const [chkType, setChkType] = useState<'title_meta' | 'copy_section' | 'internal_link' | 'new_page' | 'landing_optimization' | 'redirect' | 'schema'>('title_meta');
  const [chkOriginal, setChkOriginal] = useState('');
  const [chkProposed, setChkProposed] = useState('');
  const [chkReason, setChkReason] = useState('');
  const [chkEvidence, setChkEvidence] = useState('');
  const [chkOutcome, setChkOutcome] = useState('Improve organic query alignment & CTR (pending 14d & 30d GSC validation).');
  const [chkMetric, setChkMetric] = useState('GSC 14-day & 30-day clicks, impressions, and average position');
  const [chkRollback, setChkRollback] = useState('Rollback if clicks drop > 30% vs 14d baseline or page de-indexes.');
  const [chkBaselineClicks, setChkBaselineClicks] = useState('');
  const [chkStageAutopilot, setChkStageAutopilot] = useState(true);
  const [savingChk, setSavingChk] = useState(false);

  // Evaluate 14d/30d inline state
  const [evalTargetId, setEvalTargetId] = useState<string | null>(null);
  const [evalPhase, setEvalPhase] = useState<'evaluate_14d' | 'evaluate_30d'>('evaluate_14d');
  const [evalClicks, setEvalClicks] = useState('');
  const [evalIndexed, setEvalIndexed] = useState(true);
  const [evalGoogleUpdate, setEvalGoogleUpdate] = useState(false);
  const [evalNote, setEvalNote] = useState('');

  const loadWorkspace = useCallback(async () => {
    if (isReadOnlySample) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [stratRes, chkRes] = await Promise.all([
        fetch(`/api/seo/strategy/pages?websiteId=${encodeURIComponent(site.id)}`, { cache: 'no-store' }),
        fetch(`/api/seo/checkpoints?websiteId=${encodeURIComponent(site.id)}`, { cache: 'no-store' }),
      ]);
      const stratJson = await stratRes.json();
      const chkJson = await chkRes.json();

      if (!stratRes.ok) {
        setErrorMsg(stratJson.error ?? 'Failed loading SEO Strategy workspace.');
        return;
      }

      const loadedPages: SeoPageMapRow[] = stratJson.pages ?? [];
      setPages(loadedPages);
      setKeywords(stratJson.keywords ?? []);
      setPlans(stratJson.plans ?? []);
      setCannibalizationAlerts(stratJson.cannibalizationAlerts ?? []);
      setInternalLinks(stratJson.internalLinkRecommendations ?? []);
      setGscConnected(Boolean(stratJson.gscConnected || chkJson.gscConnected));
      if (loadedPages.length > 0 && !selectedPage) {
        setSelectedPage(loadedPages[0]);
      }

      if (chkRes.ok) {
        setCheckpoints(chkJson.checkpoints ?? []);
      }
    } catch {
      setErrorMsg('Network error loading SEO Strategy workspace.');
    } finally {
      setLoading(false);
    }
  }, [isReadOnlySample, site.id, selectedPage]);

  useEffect(() => {
    if (isReadOnlySample) {
      setPages(SAMPLE_PAGES);
      setKeywords(SAMPLE_KEYWORDS);
      setPlans(SAMPLE_PLANS);
      setCheckpoints(SAMPLE_CHECKPOINTS);
      setSelectedPage(SAMPLE_PAGES[0]);
      setGscConnected(false);
      return;
    }
    setSelectedPage(null);
    loadWorkspace();
  }, [isReadOnlySample, site.id, loadWorkspace]);

  const handleSyncAndAnalyze = async (useAi: boolean) => {
    if (isReadOnlySample) {
      onNotify('Read-Only Sample Preview: Sign in to sync crawled pages and run strategy analysis.');
      return;
    }
    setAnalyzing(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/seo/strategy/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ websiteId: site.id, useAiSuggestions: useAi }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error ?? 'Strategy analysis failed.');
        return;
      }
      setPages(json.pages ?? []);
      setKeywords(json.keywords ?? []);
      setPlans(json.plans ?? []);
      setCannibalizationAlerts(json.cannibalizationAlerts ?? []);
      setInternalLinks(json.internalLinkRecommendations ?? []);
      onNotify(
        useAi
          ? 'Synced crawled inventory & generated Gemini qualitative strategy mappings.'
          : 'Synced crawled inventory into Page Mapping Table.'
      );
    } catch {
      setErrorMsg('Network error running SEO strategy analysis.');
    } finally {
      setAnalyzing(false);
    }
  };

  const openEditPage = (row?: SeoPageMapRow) => {
    setEditPageUrl(row?.page_url ?? '/');
    setEditProposedNewUrl(row?.page_url ?? '/');
    setEditRedirectPlan(row?.redirect_plan ?? '');
    setEditPageType(row?.page_type ?? 'service');
    setEditPrimaryQuery(row?.primary_query ?? '');
    setEditSupportingQueries((row?.supporting_queries_json ?? []).join(', '));
    setEditIntent(row?.search_intent ?? 'Commercial');
    setEditFirstChange(row?.first_change ?? 'Title tag & meta description only');
    setEditStatus(row?.status ?? 'Proposed');
    setEditEvidence((row?.commodity_evidence_json ?? []).join('\n'));
    setEditOpen(true);
  };

  const handleSavePageMap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlySample) {
      onNotify('Sign in to save page mappings.');
      return;
    }
    setSavingPage(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/seo/strategy/pages', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: site.id,
          pageUrl: editPageUrl,
          proposedNewUrl: editProposedNewUrl !== editPageUrl ? editProposedNewUrl : undefined,
          redirectPlan: editRedirectPlan.trim() || undefined,
          pageType: editPageType,
          primaryQuery: editPrimaryQuery.trim() || null,
          supportingQueries: editSupportingQueries
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          searchIntent: editIntent,
          firstChange: editFirstChange.trim() || 'None',
          status: editStatus,
          commodityEvidence: editEvidence
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error ?? 'Failed saving page mapping.');
        return;
      }
      setPages(json.pages ?? []);
      setCannibalizationAlerts(json.cannibalizationAlerts ?? []);
      setEditOpen(false);
      onNotify(`Saved SEO mapping for ${editPageUrl}`);
    } catch {
      setErrorMsg('Network error saving page mapping.');
    } finally {
      setSavingPage(false);
    }
  };

  const handleSaveKeyword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlySample) {
      onNotify('Sign in to record keyword research.');
      return;
    }
    setSavingKw(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/seo/strategy/keywords', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: site.id,
          keyword: kwInput,
          searchIntent: kwIntent,
          monthlyVolume: kwVolume.trim() === '' ? null : Number(kwVolume),
          keywordDifficulty: kwDifficulty.trim() === '' ? null : Number(kwDifficulty),
          cpcUsd: kwCpc.trim() === '' ? null : Number(kwCpc),
          researchSource: kwSource,
          countryDatabase: kwCountry,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error ?? 'Failed saving keyword research.');
        return;
      }
      setKwInput('');
      setKwVolume('');
      setKwDifficulty('');
      setKwCpc('');
      await loadWorkspace();
      onNotify('Keyword research persisted (unknown metrics kept null — never invented).');
    } catch {
      setErrorMsg('Network error saving keyword research.');
    } finally {
      setSavingKw(false);
    }
  };

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlySample) {
      onNotify('Sign in to create content cluster plans.');
      return;
    }
    setSavingPlan(true);
    setErrorMsg(null);
    try {
      const evidenceLines = planEvidence
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch('/api/seo/strategy/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: site.id,
          planKind,
          pageName: planName,
          targetUrl: planTargetUrl,
          pillarUrl: planPillarUrl.trim() || undefined,
          clusterType: planClusterType,
          primaryQuery: planPrimaryQuery.trim() || null,
          searchIntent: planIntent,
          firstPartyEvidenceSupplied: evidenceLines,
          shipsOnlyIf: planShipsOnlyIf.trim() || 'Requires >= 2 first-party evidence items before approval.',
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error ?? 'Failed creating content plan.');
        return;
      }
      setPlanName('');
      setPlanTargetUrl('');
      setPlanPrimaryQuery('');
      setPlanEvidence('');
      await loadWorkspace();
      onNotify(
        json.commodityTest?.passed
          ? 'Content plan added (Commodity Test passed).'
          : 'Content plan added as Waiting for Data (< 2 first-party evidence items).'
      );
    } catch {
      setErrorMsg('Network error creating content plan.');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleCreateCheckpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlySample) {
      onNotify('Sign in to create SEO change checkpoints.');
      return;
    }
    setSavingChk(true);
    setErrorMsg(null);
    try {
      const ev = chkEvidence
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch('/api/seo/checkpoints', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: site.id,
          affectedUrl: chkUrl,
          changeType: chkType,
          originalValue: chkOriginal,
          proposedValue: chkProposed,
          reason: chkReason,
          evidence: ev.length > 0 ? ev : ['Verified crawl & SEO Strategy review'],
          expectedOutcome: chkOutcome,
          measurementMetric: chkMetric,
          rollbackCondition: chkRollback,
          baselineClicks14d: chkBaselineClicks.trim() ? Number(chkBaselineClicks) : undefined,
          stageInAutopilot: chkStageAutopilot,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error ?? 'Failed creating checkpoint.');
        return;
      }
      setChkOriginal('');
      setChkProposed('');
      setChkReason('');
      await loadWorkspace();
      onNotify(
        json.overlap?.overlapWarning
          ? 'Checkpoint staged with 14-day overlap warning (revert_order incremented).'
          : 'SEO Change Checkpoint staged for human approval.'
      );
    } catch {
      setErrorMsg('Network error creating SEO checkpoint.');
    } finally {
      setSavingChk(false);
    }
  };

  const handleCheckpointAction = async (
    checkpointId: string,
    action: 'approve' | 'reject' | 'mark_deployed' | 'evaluate_14d' | 'evaluate_30d' | 'rollback'
  ) => {
    if (isReadOnlySample) {
      onNotify('Sign in to manage checkpoint approvals and rollbacks.');
      return;
    }
    setErrorMsg(null);
    try {
      const payload: Record<string, unknown> = { action };
      if (action === 'evaluate_14d' || action === 'evaluate_30d') {
        if (evalClicks.trim() !== '') payload.measuredClicks = Number(evalClicks);
        payload.indexed = evalIndexed;
        payload.googleUpdateDetected = evalGoogleUpdate;
        if (evalNote.trim()) payload.note = evalNote.trim();
      }
      const res = await fetch(`/api/seo/checkpoints/${encodeURIComponent(checkpointId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error ?? 'Checkpoint transition failed.');
        return;
      }
      setEvalTargetId(null);
      await loadWorkspace();
      onNotify(`Checkpoint updated (${action.replace('_', ' ')}).`);
    } catch {
      setErrorMsg('Network error updating checkpoint.');
    }
  };

  const filteredPages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return pages;
    return pages.filter(
      (p) =>
        p.page_url.toLowerCase().includes(q) ||
        (p.primary_query ?? '').toLowerCase().includes(q) ||
        p.page_type.toLowerCase().includes(q)
    );
  }, [pages, searchQuery]);

  return (
    <div className="p-4 sm:p-6 lg:p-7 flex flex-col gap-5 page-enter">
      <EngineHeaderBanner
        icon="chart"
        kicker="SEO Strategy Planner · 1 Primary Query Per Page"
        title={`Keyword Governance, Clusters & 14/30-Day Checkpoints — ${site.domain}`}
        subtitle="One primary query per URL, non-fabricated keyword hygiene, commodity proof gates, and controlled change rollbacks."
        isLiveConnected={!isReadOnlySample}
      />

      {errorMsg && <ErrorBanner message={errorMsg} onRetry={loadWorkspace} />}

      {/* Action Bar + Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'pages', label: `Page Mapping (${pages.length})` },
            { id: 'keywords', label: `Keyword Research (${keywords.length})` },
            { id: 'opportunities', label: `Clusters & Queue (${plans.length})` },
            { id: 'checkpoints', label: `14/30d Checkpoints (${checkpoints.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className={`px-3.5 py-2 rounded-lg text-[12px] font-medium border transition-colors ${
                activeTab === tab.id
                  ? 'border-[rgba(82,120,255,0.4)] bg-[rgba(82,120,255,0.14)] text-[var(--text)]'
                  : 'border-[var(--line)] bg-[var(--glass)] text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={analyzing}
            onClick={() => handleSyncAndAnalyze(false)}
            className="px-3.5 py-2 rounded-lg rp-btn-secondary text-[12px] font-medium disabled:opacity-50"
          >
            Sync Crawled Pages
          </button>
          <button
            type="button"
            disabled={analyzing}
            onClick={() => handleSyncAndAnalyze(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg rp-btn-primary text-[12px] font-semibold disabled:opacity-50"
          >
            <FigmaIcon name="spark" size={14} />
            {analyzing ? 'Analyzing...' : 'Run Strategy Planner AI'}
          </button>
        </div>
      </div>

      {loading ? (
        <TableSkeleton rows={6} />
      ) : (
        <>
          {/* TAB 1: PAGE MAPPING & ON-PAGE CHECKLIST */}
          {activeTab === 'pages' && (
            <div className="flex flex-col gap-4">
              {cannibalizationAlerts.length > 0 && (
                <div className="glass-card p-4 border-[rgba(239,68,68,0.3)] bg-[rgba(239,68,68,0.06)]">
                  <div className="flex items-center gap-2 text-[#fca5a5] text-[12.5px] font-semibold mb-2">
                    <FigmaIcon name="shield" size={15} />
                    <span>{cannibalizationAlerts.length} Keyword Cannibalization Conflict(s) Detected</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {cannibalizationAlerts.map((alert) => (
                      <div
                        key={`${alert.kind}-${alert.normalizedQuery}`}
                        className="p-3 rounded-lg border border-[rgba(239,68,68,0.2)] bg-[var(--surface)] text-[12px]"
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <strong className="text-[var(--text)]">&ldquo;{alert.query}&rdquo;</strong>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[rgba(239,68,68,0.16)] text-[#fca5a5]">
                            {alert.severity}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--muted)] mb-1">{alert.recommendation}</p>
                        <p className="text-[11px] font-mono text-[var(--muted-2)]">
                          Pages: {alert.pageUrls.join(', ')}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-start">
                <div className="xl:col-span-2 glass-card overflow-hidden">
                  <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-[13.5px] font-semibold text-[var(--text)]">
                        Existing Page Inventory & Keyword Mapping
                      </h3>
                      <p className="text-[11px] text-[var(--muted)]">
                        One primary query per URL. Unknown search metrics stay blank (never guessed).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openEditPage()}
                      className="px-3 py-1.5 rounded-lg rp-btn-secondary text-[11.5px] font-medium"
                    >
                      + Map Page
                    </button>
                  </div>

                  {filteredPages.length === 0 ? (
                    <div className="p-5">
                      <EmptyStateCard
                        title="No pages mapped yet"
                        description="Run a crawl in SEO Engine, then click Sync Crawled Pages or Run Strategy Planner AI to build your keyword map."
                        actionLabel="Sync Crawled Pages"
                        onAction={() => handleSyncAndAnalyze(false)}
                      />
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse min-w-[920px]">
                        <thead>
                          <tr className="border-b border-[var(--line)] text-[10px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                            <th className="py-2.5 px-3">Page URL & Type</th>
                            <th className="py-2.5 px-3">Primary Query</th>
                            <th className="py-2.5 px-3">Intent</th>
                            <th className="py-2.5 px-3">Vol / KD / CPC</th>
                            <th className="py-2.5 px-3">Source + Date</th>
                            <th className="py-2.5 px-3">First Change</th>
                            <th className="py-2.5 px-3">Status</th>
                            <th className="py-2.5 px-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--line)] text-[12px]">
                          {filteredPages.map((row) => {
                            const isSelected = selectedPage?.id === row.id;
                            return (
                              <tr
                                key={row.id}
                                onClick={() => setSelectedPage(row)}
                                className={`cursor-pointer transition-colors ${
                                  isSelected ? 'bg-[rgba(82,120,255,0.09)]' : 'hover:bg-[var(--glass)]'
                                }`}
                              >
                                <td className="py-2.5 px-3">
                                  <div className="font-mono text-[11.5px] text-[var(--text)] truncate max-w-[190px]">
                                    {row.page_url}
                                  </div>
                                  <span className="text-[10.5px] text-[var(--muted-2)]">{row.page_type}</span>
                                </td>
                                <td className="py-2.5 px-3">
                                  <div className="font-medium text-[var(--text)]">
                                    {row.primary_query ?? <span className="text-[var(--muted-2)] italic">Unassigned</span>}
                                  </div>
                                  {row.supporting_queries_json.length > 0 && (
                                    <div className="text-[10.5px] text-[var(--muted-2)] truncate max-w-[170px]">
                                      +{row.supporting_queries_json.length} supporting
                                    </div>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-[11.5px] text-[var(--muted)]">
                                  {row.search_intent}
                                </td>
                                <td className="py-2.5 px-3 text-[11.5px] tabular-nums text-[var(--muted)]">
                                  {row.monthly_volume !== null ? row.monthly_volume.toLocaleString() : '—'} /{' '}
                                  {row.keyword_difficulty !== null ? row.keyword_difficulty : '—'} /{' '}
                                  {row.cpc_usd !== null ? `$${row.cpc_usd}` : '—'}
                                </td>
                                <td className="py-2.5 px-3 text-[11px] text-[var(--muted)]">
                                  <div className="truncate max-w-[130px]">{row.research_source}</div>
                                  <div className="text-[10px] text-[var(--muted-2)]">
                                    {row.research_retrieved_at
                                      ? `${row.research_country} · ${row.research_retrieved_at.slice(0, 10)}`
                                      : 'Not researched'}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 text-[11.5px] text-[var(--muted)] max-w-[160px] truncate">
                                  {row.first_change}
                                </td>
                                <td className="py-2.5 px-3">
                                  <span
                                    className={`inline-block px-2 py-0.5 rounded-full text-[10.5px] font-medium ${
                                      STATUS_BADGE[row.status] ?? 'bg-[var(--glass)] text-[var(--muted)]'
                                    }`}
                                  >
                                    {row.status}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 text-right">
                                  <button
                                    type="button"
                                    onClick={(ev) => {
                                      ev.stopPropagation();
                                      openEditPage(row);
                                    }}
                                    className="px-2.5 py-1 rounded border border-[var(--line)] text-[11px] text-[var(--text)] hover:bg-[var(--glass-hover)]"
                                  >
                                    Edit
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Right Inspector: On-Page Checklist & 301 Safety */}
                <div className="glass-card p-4 flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[13.5px] font-semibold text-[var(--text)]">
                      Section 6 On-Page Checklist
                    </h3>
                    {selectedPage?.checklist_json?.greenScore !== undefined && (
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${
                          selectedPage.checklist_json.greenScore >= 81
                            ? 'bg-[rgba(34,197,94,0.16)] text-[#4ade80]'
                            : 'bg-[rgba(245,158,11,0.16)] text-[#fbbf24]'
                        }`}
                      >
                        {selectedPage.checklist_json.greenScore}/100 (Aim 81+)
                      </span>
                    )}
                  </div>

                  {!selectedPage ? (
                    <p className="text-[12px] text-[var(--muted)]">
                      Select a mapped page row to inspect title/H1 alignment, internal link targets, commodity proof, and review dates.
                    </p>
                  ) : (
                    <>
                      <div className="p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[11.5px]">
                        <div className="font-mono text-[var(--text)] truncate">{selectedPage.page_url}</div>
                        <div className="text-[var(--muted-2)] mt-1">
                          Next review:{' '}
                          {selectedPage.next_review_date
                            ? selectedPage.next_review_date.slice(0, 10)
                            : '14d after deployment'}
                        </div>
                        {selectedPage.redirect_plan && (
                          <div className="mt-1.5 text-[#fbbf24]">
                            301 Redirect Plan: {selectedPage.redirect_plan}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col gap-1.5">
                        {(selectedPage.checklist_json?.checks ?? []).map((chk) => (
                          <div
                            key={chk.id}
                            className="flex items-start gap-2 p-2 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[11.5px]"
                          >
                            <span
                              className={`mt-0.5 w-4 h-4 rounded-full grid place-items-center shrink-0 text-[10px] ${
                                chk.passed
                                  ? 'bg-[rgba(34,197,94,0.16)] text-[#4ade80]'
                                  : 'bg-[rgba(245,158,11,0.16)] text-[#fbbf24]'
                              }`}
                            >
                              {chk.passed ? '✓' : '!'}
                            </span>
                            <div>
                              <div className="font-medium text-[var(--text)]">{chk.label}</div>
                              <div className="text-[10.5px] text-[var(--muted-2)]">{chk.note}</div>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="pt-2 border-t border-[var(--line)] flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenContentStudio(
                              selectedPage.primary_query || `SEO optimization for ${selectedPage.page_url}`
                            )
                          }
                          className="flex-1 px-3 py-2 rounded-lg rp-btn-secondary text-[11.5px] font-medium"
                        >
                          Draft in Content Studio
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setChkUrl(selectedPage.page_url);
                            setActiveTab('checkpoints');
                          }}
                          className="flex-1 px-3 py-2 rounded-lg rp-btn-primary text-[11.5px] font-semibold"
                        >
                          Stage Checkpoint
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: KEYWORD RESEARCH & DATA HYGIENE */}
          {activeTab === 'keywords' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
              <form onSubmit={handleSaveKeyword} className="glass-card p-4 flex flex-col gap-3">
                <h3 className="text-[13.5px] font-semibold text-[var(--text)]">
                  Record Verified Keyword Research
                </h3>
                <p className="text-[11px] text-[var(--muted)]">
                  Leave Volume, KD, or CPC empty if not retrieved from a live tool. Missing values stay unknown (null), never zero.
                </p>

                <label className="text-[11.5px] text-[var(--muted)]">
                  Keyword Query
                  <input
                    required
                    value={kwInput}
                    onChange={(e) => setKwInput(e.target.value)}
                    placeholder="e.g. dental implants bangalore"
                    className="mt-1 w-full h-9 px-3 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12.5px] text-[var(--text)]"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="text-[11.5px] text-[var(--muted)]">
                    Search Intent
                    <select
                      value={kwIntent}
                      onChange={(e) => setKwIntent(e.target.value as typeof kwIntent)}
                      className="mt-1 w-full h-9 px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                    >
                      <option value="Transactional">Transactional (Highest)</option>
                      <option value="Commercial">Commercial</option>
                      <option value="Local">Local</option>
                      <option value="Informational">Informational</option>
                      <option value="Navigational">Navigational</option>
                    </select>
                  </label>
                  <label className="text-[11.5px] text-[var(--muted)]">
                    Country DB
                    <input
                      required
                      value={kwCountry}
                      onChange={(e) => setKwCountry(e.target.value)}
                      placeholder="US / IN / UK"
                      className="mt-1 w-full h-9 px-3 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <label className="text-[11px] text-[var(--muted)]">
                    Monthly Vol
                    <input
                      type="number"
                      min={0}
                      value={kwVolume}
                      onChange={(e) => setKwVolume(e.target.value)}
                      placeholder="Unknown"
                      className="mt-1 w-full h-9 px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                    />
                  </label>
                  <label className="text-[11px] text-[var(--muted)]">
                    KD (0–100)
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={kwDifficulty}
                      onChange={(e) => setKwDifficulty(e.target.value)}
                      placeholder="Unknown"
                      className="mt-1 w-full h-9 px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                    />
                  </label>
                  <label className="text-[11px] text-[var(--muted)]">
                    CPC (USD)
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      value={kwCpc}
                      onChange={(e) => setKwCpc(e.target.value)}
                      placeholder="Unknown"
                      className="mt-1 w-full h-9 px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                    />
                  </label>
                </div>

                <label className="text-[11.5px] text-[var(--muted)]">
                  Research Source
                  <input
                    required
                    value={kwSource}
                    onChange={(e) => setKwSource(e.target.value)}
                    placeholder="Google Keyword Planner / Ahrefs / Semrush"
                    className="mt-1 w-full h-9 px-3 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                  />
                </label>

                <button
                  type="submit"
                  disabled={savingKw}
                  className="h-9 rounded-lg rp-btn-primary text-[12px] font-semibold disabled:opacity-50"
                >
                  {savingKw ? 'Saving...' : 'Save Keyword Record'}
                </button>
              </form>

              <div className="lg:col-span-2 glass-card overflow-hidden">
                <div className="px-4 py-3 border-b border-[var(--line)]">
                  <h3 className="text-[13.5px] font-semibold text-[var(--text)]">
                    Prioritized Keywords (Buyer Intent First)
                  </h3>
                </div>
                {keywords.length === 0 ? (
                  <div className="p-5">
                    <EmptyStateCard
                      title="No keyword research stored"
                      description="Add keyword research with source, country database, and retrieval date to prioritize commercial pages."
                    />
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[var(--line)] text-[10px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                          <th className="py-2.5 px-3">Keyword</th>
                          <th className="py-2.5 px-3">Intent</th>
                          <th className="py-2.5 px-3">Volume</th>
                          <th className="py-2.5 px-3">KD</th>
                          <th className="py-2.5 px-3">CPC</th>
                          <th className="py-2.5 px-3">Source / Country</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--line)] text-[12px]">
                        {keywords.map((kw) => (
                          <tr key={kw.id} className="hover:bg-[var(--glass)]">
                            <td className="py-2.5 px-3 font-medium text-[var(--text)]">{kw.keyword}</td>
                            <td className="py-2.5 px-3 text-[var(--muted)]">{kw.search_intent}</td>
                            <td className="py-2.5 px-3 tabular-nums text-[var(--muted)]">
                              {kw.monthly_volume !== null ? kw.monthly_volume.toLocaleString() : 'Unknown'}
                            </td>
                            <td className="py-2.5 px-3 tabular-nums text-[var(--muted)]">
                              {kw.keyword_difficulty !== null ? kw.keyword_difficulty : 'Unknown'}
                            </td>
                            <td className="py-2.5 px-3 tabular-nums text-[var(--muted)]">
                              {kw.cpc_usd !== null ? `$${kw.cpc_usd}` : 'Unknown'}
                            </td>
                            <td className="py-2.5 px-3 text-[11px] text-[var(--muted)]">
                              {kw.research_source} · {kw.country_database}
                              {kw.retrieved_at && ` (${kw.retrieved_at.slice(0, 10)})`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: NEW PAGES, CLUSTERS & COMMODITY PROOF QUEUE */}
          {activeTab === 'opportunities' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
              <form onSubmit={handleCreatePlan} className="glass-card p-4 flex flex-col gap-3">
                <h3 className="text-[13.5px] font-semibold text-[var(--text)]">
                  Plan New Page / Cluster Opportunity
                </h3>
                <p className="text-[11px] text-[var(--muted)]">
                  Commodity Test: Attach at least 2 first-party proof items (data, screenshots, case metrics, or distinct POV) before a plan can advance to approval.
                </p>

                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[11px] text-[var(--muted)]">
                    Plan Type
                    <select
                      value={planKind}
                      onChange={(e) => setPlanKind(e.target.value as typeof planKind)}
                      className="mt-1 w-full h-9 px-2 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                    >
                      <option value="cluster_page">Topic Cluster</option>
                      <option value="new_page">New Money Page</option>
                      <option value="content_queue">Production Queue</option>
                    </select>
                  </label>
                  <label className="text-[11px] text-[var(--muted)]">
                    Cluster Format
                    <select
                      value={planClusterType}
                      onChange={(e) => setPlanClusterType(e.target.value as typeof planClusterType)}
                      className="mt-1 w-full h-9 px-2 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                    >
                      <option value="comparison">Comparison</option>
                      <option value="service">Service</option>
                      <option value="industry">Industry</option>
                      <option value="use_case">Use Case</option>
                      <option value="location">Location</option>
                      <option value="calculator">Calculator</option>
                      <option value="case_study">Case Study</option>
                      <option value="how_to">How-to</option>
                    </select>
                  </label>
                </div>

                <label className="text-[11px] text-[var(--muted)]">
                  Page Name
                  <input
                    required
                    value={planName}
                    onChange={(e) => setPlanName(e.target.value)}
                    placeholder="e.g. Implants vs Fixed Bridge Cost Guide"
                    className="mt-1 w-full h-9 px-3 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[11px] text-[var(--muted)]">
                    Target URL
                    <input
                      required
                      value={planTargetUrl}
                      onChange={(e) => setPlanTargetUrl(e.target.value)}
                      placeholder="/guides/implants-vs-bridge"
                      className="mt-1 w-full h-9 px-3 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)] font-mono"
                    />
                  </label>
                  <label className="text-[11px] text-[var(--muted)]">
                    Pillar URL (Optional)
                    <input
                      value={planPillarUrl}
                      onChange={(e) => setPlanPillarUrl(e.target.value)}
                      placeholder="/services/dental-implants"
                      className="mt-1 w-full h-9 px-3 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)] font-mono"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[11px] text-[var(--muted)]">
                    Primary Query
                    <input
                      value={planPrimaryQuery}
                      onChange={(e) => setPlanPrimaryQuery(e.target.value)}
                      placeholder="implants vs bridge cost"
                      className="mt-1 w-full h-9 px-3 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                    />
                  </label>
                  <label className="text-[11px] text-[var(--muted)]">
                    Intent
                    <select
                      value={planIntent}
                      onChange={(e) => setPlanIntent(e.target.value as StrategySearchIntent)}
                      className="mt-1 w-full h-9 px-2 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                    >
                      <option value="Commercial">Commercial</option>
                      <option value="Transactional">Transactional</option>
                      <option value="Local">Local</option>
                      <option value="Informational">Informational</option>
                    </select>
                  </label>
                </div>

                <label className="text-[11px] text-[var(--muted)]">
                  First-Party Evidence (1 per line, need &ge; 2 to pass)
                  <textarea
                    rows={3}
                    value={planEvidence}
                    onChange={(e) => setPlanEvidence(e.target.value)}
                    placeholder={'2025 patient outcome chart (n=94)\nOriginal 10-year cost comparison table'}
                    className="mt-1 w-full p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                  />
                </label>

                <label className="text-[11px] text-[var(--muted)]">
                  Ships Only If Gate
                  <input
                    value={planShipsOnlyIf}
                    onChange={(e) => setPlanShipsOnlyIf(e.target.value)}
                    placeholder="Approved pricing breakdown + clinical review"
                    className="mt-1 w-full h-9 px-3 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                  />
                </label>

                <button
                  type="submit"
                  disabled={savingPlan}
                  className="h-9 rounded-lg rp-btn-primary text-[12px] font-semibold disabled:opacity-50"
                >
                  {savingPlan ? 'Creating Plan...' : 'Add Content Plan'}
                </button>
              </form>

              <div className="lg:col-span-2 flex flex-col gap-4">
                {plans.map((pl) => (
                  <div key={pl.id} className="glass-card p-4 flex flex-col gap-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-[10px] uppercase tracking-[0.08em] text-[#7b98ff] font-semibold">
                          {pl.plan_kind.replace('_', ' ')} · {pl.cluster_type ?? 'cluster'} · {pl.search_intent}
                        </span>
                        <h4 className="text-[14px] font-semibold text-[var(--text)]">{pl.page_name}</h4>
                        <p className="text-[11.5px] font-mono text-[var(--muted-2)]">
                          {pl.target_url} {pl.pillar_url ? `→ Pillar: ${pl.pillar_url}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold ${
                            pl.commodity_test_passed
                              ? 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]'
                              : 'bg-[rgba(239,68,68,0.14)] text-[#fca5a5]'
                          }`}
                        >
                          {pl.commodity_test_passed ? 'Commodity Test Passed' : 'Waiting: <2 Proof Items'}
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-medium ${
                            STATUS_BADGE[pl.status] ?? 'bg-[var(--glass)] text-[var(--muted)]'
                          }`}
                        >
                          {pl.status}
                        </span>
                      </div>
                    </div>

                    {pl.thin_cluster_warning && (
                      <div className="p-2.5 rounded-lg border border-[rgba(245,158,11,0.3)] bg-[rgba(245,158,11,0.08)] text-[11.5px] text-[#fbbf24]">
                        Thin Cluster Warning: {pl.thin_cluster_warning}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11.5px]">
                      <div className="p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)]">
                        <strong className="block text-[var(--text)] mb-1">First-Party Evidence Supplied</strong>
                        {pl.first_party_evidence_supplied.length > 0 ? (
                          <ul className="list-disc pl-4 text-[var(--muted)] space-y-0.5">
                            {pl.first_party_evidence_supplied.map((ev, idx) => (
                              <li key={idx}>{ev}</li>
                            ))}
                          </ul>
                        ) : (
                          <span className="text-[var(--muted-2)]">None supplied yet.</span>
                        )}
                      </div>
                      <div className="p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)]">
                        <strong className="block text-[var(--text)] mb-1">Ships Only If / Must Not Target</strong>
                        <p className="text-[var(--muted)]">{pl.ships_only_if || 'Requires >=2 proof items.'}</p>
                        {pl.must_not_target_json.length > 0 && (
                          <p className="text-[10.5px] text-[#fca5a5] mt-1">
                            Do not target: {pl.must_not_target_json.join(', ')}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onOpenContentStudio(pl.primary_query || pl.page_name)}
                        className="px-3 py-1.5 rounded-lg rp-btn-secondary text-[11.5px] font-medium"
                      >
                        Draft in Content Studio
                      </button>
                    </div>
                  </div>
                ))}

                {internalLinks.length > 0 && (
                  <div className="glass-card p-4">
                    <h4 className="text-[13px] font-semibold text-[var(--text)] mb-2">
                      Internal Linking Recommendations (Support &rarr; Money Pages)
                    </h4>
                    <div className="flex flex-col gap-2">
                      {internalLinks.map((rec) => (
                        <div
                          key={rec.fromUrl}
                          className="p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[11.5px] flex flex-wrap items-center justify-between gap-2"
                        >
                          <span className="font-mono text-[var(--text)]">{rec.fromUrl}</span>
                          <span className="text-[#8da6ff] font-mono">
                            &rarr; {rec.suggestedTargets.join(', ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: SEO CHANGE CHECKPOINTS (14d / 30d & ROLLBACK) */}
          {activeTab === 'checkpoints' && (
            <div className="flex flex-col gap-4">
              <div
                className={`glass-card p-3.5 flex flex-wrap items-center justify-between gap-2 text-[12px] ${
                  gscConnected
                    ? 'border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.06)]'
                    : 'border-[rgba(245,158,11,0.28)] bg-[rgba(245,158,11,0.06)]'
                }`}
              >
                <span>
                  <strong className={gscConnected ? 'text-[#4ade80]' : 'text-[#fbbf24]'}>
                    {gscConnected ? 'Google Search Console Connected:' : 'Search Console Not Connected:'}
                  </strong>{' '}
                  {gscConnected
                    ? 'Checkpoint evaluations record verified Search Console baseline vs 14d/30d post-deployment telemetry.'
                    : 'RankPilot never fabricates rankings or GSC traffic. Connect Search Console in Integrations or enter exported GSC numbers during 14/30d review.'}
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
                <form onSubmit={handleCreateCheckpoint} className="glass-card p-4 flex flex-col gap-3">
                  <h3 className="text-[13.5px] font-semibold text-[var(--text)]">
                    Propose Tracked SEO Change
                  </h3>
                  <p className="text-[11px] text-[var(--muted)]">
                    Rule: 1 meaningful change per page per 14 days. Overlapping changes get stacked revert orders.
                  </p>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[11px] text-[var(--muted)]">
                      Affected URL
                      <input
                        required
                        value={chkUrl}
                        onChange={(e) => setChkUrl(e.target.value)}
                        className="mt-1 w-full h-9 px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] font-mono text-[var(--text)]"
                      />
                    </label>
                    <label className="text-[11px] text-[var(--muted)]">
                      Change Type
                      <select
                        value={chkType}
                        onChange={(e) => setChkType(e.target.value as typeof chkType)}
                        className="mt-1 w-full h-9 px-2 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                      >
                        <option value="title_meta">Title / Meta</option>
                        <option value="copy_section">Copy Section</option>
                        <option value="landing_optimization">Landing Copy</option>
                        <option value="internal_link">Internal Link</option>
                        <option value="schema">Schema Markup</option>
                        <option value="new_page">New Page</option>
                        <option value="redirect">301 Redirect</option>
                      </select>
                    </label>
                  </div>

                  <label className="text-[11px] text-[var(--muted)]">
                    Original Value
                    <textarea
                      required
                      rows={2}
                      value={chkOriginal}
                      onChange={(e) => setChkOriginal(e.target.value)}
                      placeholder="Current live title, copy, or URL"
                      className="mt-1 w-full p-2 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                    />
                  </label>

                  <label className="text-[11px] text-[var(--muted)]">
                    Proposed Value
                    <textarea
                      required
                      rows={2}
                      value={chkProposed}
                      onChange={(e) => setChkProposed(e.target.value)}
                      placeholder="New proposed title, copy, or change"
                      className="mt-1 w-full p-2 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                    />
                  </label>

                  <label className="text-[11px] text-[var(--muted)]">
                    Reason & Qualitative Expected Outcome
                    <input
                      required
                      value={chkReason}
                      onChange={(e) => setChkReason(e.target.value)}
                      placeholder="Why this change helps the buyer query"
                      className="mt-1 w-full h-9 px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                    />
                  </label>

                  <label className="text-[11px] text-[var(--muted)]">
                    Evidence (1 item per line)
                    <textarea
                      rows={2}
                      value={chkEvidence}
                      onChange={(e) => setChkEvidence(e.target.value)}
                      placeholder="Crawled H1 mismatch vs primary query"
                      className="mt-1 w-full p-2 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                    />
                  </label>

                  <label className="text-[11px] text-[var(--muted)]">
                    Rollback Condition
                    <input
                      required
                      value={chkRollback}
                      onChange={(e) => setChkRollback(e.target.value)}
                      className="mt-1 w-full h-9 px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                    />
                  </label>

                  <label className="text-[11px] text-[var(--muted)]">
                    14d GSC Baseline Clicks (Optional)
                    <input
                      type="number"
                      min={0}
                      value={chkBaselineClicks}
                      onChange={(e) => setChkBaselineClicks(e.target.value)}
                      placeholder="Leave blank if GSC unknown"
                      className="mt-1 w-full h-9 px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                    />
                  </label>

                  <label className="flex items-center gap-2 text-[11.5px] text-[var(--text)]">
                    <input
                      type="checkbox"
                      checked={chkStageAutopilot}
                      onChange={(e) => setChkStageAutopilot(e.target.checked)}
                    />
                    Stage in AutoPilot queue (human approval required, never auto-published)
                  </label>

                  <button
                    type="submit"
                    disabled={savingChk}
                    className="h-9 rounded-lg rp-btn-primary text-[12px] font-semibold disabled:opacity-50"
                  >
                    {savingChk ? 'Creating...' : 'Create SEO Change Checkpoint'}
                  </button>
                </form>

                <div className="lg:col-span-2 flex flex-col gap-3">
                  {checkpoints.length === 0 ? (
                    <EmptyStateCard
                      title="No SEO change checkpoints yet"
                      description="Propose a tracked SEO change or stage an approved Landing Page Optimization draft to start 14/30-day review tracking."
                    />
                  ) : (
                    checkpoints.map((cp) => (
                      <div key={cp.id} className="glass-card p-4 flex flex-col gap-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[12.5px] font-semibold text-[var(--text)]">
                                {cp.affected_url}
                              </span>
                              <span className="text-[10.5px] px-2 py-0.5 rounded bg-[var(--glass)] border border-[var(--line)] text-[var(--muted)]">
                                {cp.change_type}
                              </span>
                              {cp.revert_order > 1 && (
                                <span className="text-[10.5px] px-2 py-0.5 rounded bg-[rgba(245,158,11,0.16)] text-[#fbbf24]">
                                  Revert Order #{cp.revert_order} (Overlap)
                                </span>
                              )}
                            </div>
                            <p className="text-[11.5px] text-[var(--muted)] mt-0.5">{cp.reason}</p>
                          </div>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold ${
                              STATUS_BADGE[cp.approval_status] ?? 'bg-[var(--glass)] text-[var(--muted)]'
                            }`}
                          >
                            {cp.approval_status.replace('_', ' ')}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11.5px]">
                          <div className="p-2.5 rounded-lg border border-[rgba(239,68,68,0.2)] bg-[rgba(239,68,68,0.05)]">
                            <span className="block text-[10px] uppercase text-[#fca5a5] mb-0.5">Original</span>
                            <div className="text-[var(--text)] break-words">{cp.original_value}</div>
                          </div>
                          <div className="p-2.5 rounded-lg border border-[rgba(34,197,94,0.2)] bg-[rgba(34,197,94,0.05)]">
                            <span className="block text-[10px] uppercase text-[#4ade80] mb-0.5">Proposed</span>
                            <div className="text-[var(--text)] break-words">{cp.proposed_value}</div>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-4 text-[11px] text-[var(--muted-2)]">
                          <span>14d Check: {cp.checkpoint_14d_at ? cp.checkpoint_14d_at.slice(0, 10) : 'Pending deploy'}</span>
                          <span>30d Check: {cp.checkpoint_30d_at ? cp.checkpoint_30d_at.slice(0, 10) : 'Pending deploy'}</span>
                          <span>
                            Baseline Clicks:{' '}
                            {cp.baseline_metrics_json?.clicks14d !== undefined
                              ? cp.baseline_metrics_json.clicks14d
                              : 'Unknown'}
                          </span>
                          <span>Outcome: {cp.evaluation_outcome}</span>
                        </div>

                        {cp.rollback_recommendation_note && (
                          <div className="p-2.5 rounded-lg border border-[rgba(245,158,11,0.3)] bg-[rgba(245,158,11,0.08)] text-[11.5px] text-[#fbbf24]">
                            {cp.rollback_recommendation_note}
                          </div>
                        )}

                        <div className="flex flex-wrap gap-2">
                          {cp.approval_status === 'pending_approval' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleCheckpointAction(cp.id, 'approve')}
                                className="px-3 py-1.5 rounded-lg rp-btn-primary text-[11.5px] font-semibold"
                              >
                                Approve Change
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCheckpointAction(cp.id, 'reject')}
                                className="px-3 py-1.5 rounded-lg rp-btn-secondary text-[11.5px]"
                              >
                                Reject
                              </button>
                            </>
                          )}
                          {cp.approval_status === 'approved' && (
                            <button
                              type="button"
                              onClick={() => handleCheckpointAction(cp.id, 'mark_deployed')}
                              className="px-3 py-1.5 rounded-lg rp-btn-primary text-[11.5px] font-semibold"
                            >
                              Mark Deployed (Start 14d/30d Clock)
                            </button>
                          )}
                          {['deployed', 'rollback_recommended'].includes(cp.approval_status) && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEvalTargetId(evalTargetId === cp.id ? null : cp.id);
                                  setEvalPhase('evaluate_14d');
                                }}
                                className="px-3 py-1.5 rounded-lg rp-btn-secondary text-[11.5px]"
                              >
                                Record 14d / 30d Review
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCheckpointAction(cp.id, 'rollback')}
                                className="px-3 py-1.5 rounded-lg border border-[rgba(239,68,68,0.35)] bg-[rgba(239,68,68,0.12)] text-[#fca5a5] text-[11.5px] font-medium"
                              >
                                Rollback (Revert #{cp.revert_order})
                              </button>
                            </>
                          )}
                        </div>

                        {evalTargetId === cp.id && (
                          <div className="p-3 rounded-lg bg-[var(--surface)] border border-[var(--line)] grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11.5px]">
                            <select
                              value={evalPhase}
                              onChange={(e) => setEvalPhase(e.target.value as typeof evalPhase)}
                              className="h-8 px-2 rounded bg-[var(--glass)] border border-[var(--line)] text-[var(--text)]"
                            >
                              <option value="evaluate_14d">14-Day Checkpoint</option>
                              <option value="evaluate_30d">30-Day Checkpoint</option>
                            </select>
                            <input
                              type="number"
                              min={0}
                              value={evalClicks}
                              onChange={(e) => setEvalClicks(e.target.value)}
                              placeholder="Measured GSC clicks"
                              className="h-8 px-2.5 rounded bg-[var(--glass)] border border-[var(--line)] text-[var(--text)]"
                            />
                            <input
                              value={evalNote}
                              onChange={(e) => setEvalNote(e.target.value)}
                              placeholder="Review note (optional)"
                              className="h-8 px-2.5 rounded bg-[var(--glass)] border border-[var(--line)] text-[var(--text)]"
                            />
                            <label className="flex items-center gap-2 text-[var(--muted)]">
                              <input
                                type="checkbox"
                                checked={evalIndexed}
                                onChange={(e) => setEvalIndexed(e.target.checked)}
                              />
                              Page still indexed
                            </label>
                            <label className="flex items-center gap-2 text-[var(--muted)]">
                              <input
                                type="checkbox"
                                checked={evalGoogleUpdate}
                                onChange={(e) => setEvalGoogleUpdate(e.target.checked)}
                              />
                              Google Update active (Hold)
                            </label>
                            <button
                              type="button"
                              onClick={() => handleCheckpointAction(cp.id, evalPhase)}
                              className="h-8 rounded rp-btn-primary text-[11.5px] font-semibold"
                            >
                              Submit Evaluation
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Page Mapping Edit Modal */}
      {editOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(2,4,10,0.72)] backdrop-blur-sm p-4"
          onMouseDown={() => setEditOpen(false)}
        >
          <form
            onSubmit={handleSavePageMap}
            onMouseDown={(e) => e.stopPropagation()}
            className="w-full max-w-[540px] rounded-xl border border-[var(--line-strong)] bg-[var(--elevated)] p-5 flex flex-col gap-3 shadow-2xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-[var(--text)]">Edit SEO Page Mapping</h3>
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="text-[var(--muted)] hover:text-[var(--text)]"
              >
                <FigmaIcon name="close" size={16} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="text-[11.5px] text-[var(--muted)]">
                Current Page URL
                <input
                  required
                  value={editPageUrl}
                  onChange={(e) => setEditPageUrl(e.target.value)}
                  className="mt-1 w-full h-9 px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] font-mono text-[var(--text)]"
                />
              </label>
              <label className="text-[11.5px] text-[var(--muted)]">
                Proposed New URL (If Changing)
                <input
                  value={editProposedNewUrl}
                  onChange={(e) => setEditProposedNewUrl(e.target.value)}
                  className="mt-1 w-full h-9 px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] font-mono text-[var(--text)]"
                />
              </label>
            </div>

            {editProposedNewUrl.trim() !== '' && editProposedNewUrl.trim() !== editPageUrl.trim() && (
              <label className="text-[11.5px] text-[#fbbf24]">
                Mandatory 301 Redirect Plan (Never change a working URL without 301)
                <input
                  required
                  value={editRedirectPlan}
                  onChange={(e) => setEditRedirectPlan(e.target.value)}
                  placeholder="301 old-url -> new-url + update internal links"
                  className="mt-1 w-full h-9 px-2.5 rounded-lg bg-[var(--surface)] border border-[rgba(245,158,11,0.4)] text-[12px] text-[var(--text)]"
                />
              </label>
            )}

            <div className="grid grid-cols-3 gap-2">
              <label className="text-[11.5px] text-[var(--muted)]">
                Page Type
                <select
                  value={editPageType}
                  onChange={(e) => setEditPageType(e.target.value)}
                  className="mt-1 w-full h-9 px-2 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                >
                  <option value="home">Home</option>
                  <option value="service">Service</option>
                  <option value="product">Product</option>
                  <option value="pillar">Pillar</option>
                  <option value="comparison">Comparison</option>
                  <option value="cluster_industry">Industry Cluster</option>
                  <option value="cluster_location">Location Cluster</option>
                  <option value="case_study">Case Study</option>
                  <option value="article">Article</option>
                  <option value="landing">Landing</option>
                </select>
              </label>
              <label className="text-[11.5px] text-[var(--muted)]">
                Intent
                <select
                  value={editIntent}
                  onChange={(e) => setEditIntent(e.target.value as StrategySearchIntent)}
                  className="mt-1 w-full h-9 px-2 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                >
                  <option value="Transactional">Transactional</option>
                  <option value="Commercial">Commercial</option>
                  <option value="Local">Local</option>
                  <option value="Informational">Informational</option>
                  <option value="Navigational">Navigational</option>
                  <option value="None">None</option>
                </select>
              </label>
              <label className="text-[11.5px] text-[var(--muted)]">
                Status
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as SeoPlanStatus)}
                  className="mt-1 w-full h-9 px-2 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                >
                  <option value="Proposed">Proposed</option>
                  <option value="Shipped">Shipped</option>
                  <option value="Waiting">Waiting</option>
                  <option value="Hold">Hold</option>
                  <option value="Done">Done</option>
                </select>
              </label>
            </div>

            <label className="text-[11.5px] text-[var(--muted)]">
              Single Primary Query
              <input
                value={editPrimaryQuery}
                onChange={(e) => setEditPrimaryQuery(e.target.value)}
                placeholder="1 primary keyword per page"
                className="mt-1 w-full h-9 px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
              />
            </label>

            <label className="text-[11.5px] text-[var(--muted)]">
              Supporting Queries (Comma separated)
              <input
                value={editSupportingQueries}
                onChange={(e) => setEditSupportingQueries(e.target.value)}
                className="mt-1 w-full h-9 px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
              />
            </label>

            <label className="text-[11.5px] text-[var(--muted)]">
              First Change (Controlled Scope)
              <input
                value={editFirstChange}
                onChange={(e) => setEditFirstChange(e.target.value)}
                className="mt-1 w-full h-9 px-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
              />
            </label>

            <label className="text-[11.5px] text-[var(--muted)]">
              First-Party Proof / Evidence (1 per line)
              <textarea
                rows={2}
                value={editEvidence}
                onChange={(e) => setEditEvidence(e.target.value)}
                className="mt-1 w-full p-2 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="px-4 h-9 rounded-lg rp-btn-secondary text-[12px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPage}
                className="px-4 h-9 rounded-lg rp-btn-primary text-[12px] font-semibold disabled:opacity-50"
              >
                {savingPage ? 'Saving...' : 'Save Mapping'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
