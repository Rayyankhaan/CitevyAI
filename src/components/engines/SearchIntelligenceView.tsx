'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CompetitorRow, WebsiteProfile } from '../../types/rankpilot';
import { EmptyStateCard, ErrorBanner, LoadingCard } from '../ui/AsyncStates';
import { EngineHeaderBanner, FigmaIcon } from '../ui/FigmaPrimitives';

type SearchIntelTab =
  | 'research'
  | 'clusters'
  | 'competitors'
  | 'gaps'
  | 'ranks'
  | 'opportunities';

type KeywordSortKey = 'priority_score' | 'keyword' | 'monthly_volume' | 'keyword_difficulty' | 'cpc_usd';

interface ProviderInfo {
  id: string;
  displayName: string;
  supportsKeywordDiscovery: boolean;
  suppliesVolumeMetrics: boolean;
  suppliesKeywordDifficulty: boolean;
  suppliesCpc: boolean;
  suppliesTrends: boolean;
  supportsSerpRankings: boolean;
  requiresCredentials: boolean;
  envKeysRequired: string[];
  notes: string;
  configured: boolean;
  status: 'configured' | 'not_configured';
}

interface KeywordResearchRun {
  id: string;
  seed_keyword: string;
  country: string;
  language: string;
  provider_id: string;
  provider_label: string;
  metrics_available: boolean;
  status: string;
  results_count: number;
  clusters_count: number;
  created_at: string;
}

interface KeywordRecord {
  id: string;
  keyword: string;
  normalized_keyword: string;
  search_intent: 'Informational' | 'Commercial' | 'Transactional' | 'Navigational' | 'Local';
  intent_source: 'provider' | 'ai_gemini' | 'heuristic' | 'user_override';
  user_corrected_intent: string | null;
  monthly_volume: number | null;
  keyword_difficulty: number | null;
  cpc_usd: number | null;
  research_source: string;
  provider_id: string;
  country_database: string;
  language: string;
  retrieved_at: string | null;
  priority_score: number;
  trend_json: Array<{ year: number; month: number; searchVolume: number | null }> | null;
  serp_features_json: string[];
  matching_page_urls: string[];
  notes: string;
}

interface KeywordClusterRecord {
  id: string;
  cluster_name: string;
  main_topic: string;
  primary_keyword: string;
  normalized_primary_keyword: string;
  primary_intent: string;
  supporting_keywords_json: string[];
  intent_distribution_json: Record<string, number>;
  matching_pages_json: Array<{ url: string; title: string | null; wordCount: number; matchReason: string }>;
  missing_content_opportunities_json: string[];
  keyword_count: number;
  updated_at: string;
}

interface CompetitorCrawledPage {
  id: string;
  competitor_id: string;
  competitor_domain: string;
  url: string;
  http_status: number;
  title: string | null;
  meta_description: string | null;
  h1_texts: string[];
  headings_json: Array<{ level: number; text: string }>;
  internal_links_count: number;
  internal_links_sample: string[];
  schema_types: string[];
  word_count: number;
  extracted_topics: string[];
  response_time_ms: number | null;
  crawled_at: string;
}

interface ContentGapRow {
  id: string;
  gap_type: 'missing_topic' | 'missing_supporting_article' | 'missing_landing_page' | 'weak_existing_page' | 'content_improvement';
  severity: 'Critical' | 'High' | 'Medium' | 'Low';
  title: string;
  topic: string;
  target_url: string | null;
  competitor_domain: string | null;
  recommended_page_type: string;
  source_pages_json: Array<{ url: string; domain: string; title: string | null; wordCount: number }>;
  crawl_evidence_json: string[];
  status: 'open' | 'in_progress' | 'addressed' | 'dismissed';
  detected_at: string;
}

interface ContentOpportunityRow {
  id: string;
  title: string;
  primary_keyword: string;
  supporting_keywords_json: string[];
  search_intent: string;
  recommended_page_type: string;
  target_url: string;
  content_brief: string;
  internal_link_suggestions_json: Array<{ targetUrl: string; anchorSuggestion: string; reason: string }>;
  evidence_source_json: {
    sourceType?: string;
    competitorUrls?: string[];
    ownUrls?: string[];
    evidenceSummary?: string[];
    generatedAt?: string;
  };
  priority_score: number;
  status: 'open' | 'sent_to_studio' | 'drafted' | 'dismissed';
  linked_draft_id: string | null;
}

interface TrackedKeywordRow {
  id: string;
  keyword: string;
  country: string;
  language: string;
  device: 'desktop' | 'mobile';
  target_url: string | null;
  ranking_url: string | null;
  current_position: number | null;
  previous_position: number | null;
  position_change: number | null;
  serp_features_json: string[];
  provider_id: string | null;
  is_measured: boolean;
  last_checked_at: string | null;
  last_error: string | null;
}

interface RankHistoryRow {
  id: string;
  tracked_keyword_id: string;
  keyword: string;
  country: string;
  device: string;
  ranking_url: string | null;
  organic_position: number | null;
  previous_position: number | null;
  position_delta: number | null;
  provider_label: string;
  is_measured: boolean;
  measured_at: string;
}

interface SearchIntelligenceViewProps {
  site: WebsiteProfile;
  isReadOnlySample: boolean;
  onOpenContentStudioDraft: (topic: string, draftId?: string) => void;
  onNotify: (msg: string) => void;
}

const INTENT_COLORS: Record<string, string> = {
  Transactional: 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]',
  Commercial: 'bg-[rgba(82,120,255,0.15)] text-[#9bb0ff]',
  Informational: 'bg-[rgba(139,92,246,0.15)] text-[#c4b5fd]',
  Navigational: 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]',
  Local: 'bg-[rgba(14,165,233,0.15)] text-[#7dd3fc]',
};

const INTENT_SOURCE_LABELS: Record<string, string> = {
  provider: 'Provider',
  ai_gemini: 'AI (Gemini)',
  heuristic: 'Heuristic',
  user_override: 'User Override',
};

const GAP_TYPE_LABELS: Record<ContentGapRow['gap_type'], string> = {
  missing_topic: 'Missing Topic',
  missing_supporting_article: 'Missing Supporting Article',
  missing_landing_page: 'Missing Landing Page',
  weak_existing_page: 'Weak Existing Page',
  content_improvement: 'Content Improvement',
};

const PAGE_SIZE = 15;

export const SearchIntelligenceView: React.FC<SearchIntelligenceViewProps> = ({
  site,
  isReadOnlySample,
  onOpenContentStudioDraft,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<SearchIntelTab>('research');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Overview payload state
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [runs, setRuns] = useState<KeywordResearchRun[]>([]);
  const [keywords, setKeywords] = useState<KeywordRecord[]>([]);
  const [clusters, setClusters] = useState<KeywordClusterRecord[]>([]);
  const [gaps, setGaps] = useState<ContentGapRow[]>([]);
  const [opportunities, setOpportunities] = useState<ContentOpportunityRow[]>([]);
  const [trackedKeywords, setTrackedKeywords] = useState<TrackedKeywordRow[]>([]);
  const [rankHistory, setRankHistory] = useState<RankHistoryRow[]>([]);
  const [competitors, setCompetitors] = useState<CompetitorRow[]>([]);
  const [competitorPages, setCompetitorPages] = useState<CompetitorCrawledPage[]>([]);
  const [ownPagesCount, setOwnPagesCount] = useState(0);

  // Keyword discovery form state
  const [seedKeyword, setSeedKeyword] = useState('');
  const [country, setCountry] = useState('US');
  const [language, setLanguage] = useState('en');
  const [targetIntent, setTargetIntent] = useState<'All' | 'Informational' | 'Commercial' | 'Transactional' | 'Navigational'>('All');
  const [competitorInput, setCompetitorInput] = useState('');
  const [selectedProvider, setSelectedProvider] = useState<'auto' | 'dataforseo' | 'serper' | 'serpapi' | 'google_search_console' | 'google_autocomplete'>('auto');
  const [discovering, setDiscovering] = useState(false);

  // Filters, sorting & pagination for Keyword Research table
  const [kwSearch, setKwSearch] = useState('');
  const [kwIntentFilter, setKwIntentFilter] = useState<string>('All');
  const [kwSortKey, setKwSortKey] = useState<KeywordSortKey>('priority_score');
  const [kwSortDir, setKwSortDir] = useState<'asc' | 'desc'>('desc');
  const [kwPage, setKwPage] = useState(1);
  const [expandedTrendKwId, setExpandedTrendKwId] = useState<string | null>(null);

  // Cluster filter & expansion
  const [clusterSearch, setClusterSearch] = useState('');
  const [expandedClusterId, setExpandedClusterId] = useState<string | null>(null);

  // Competitor form & drilldown
  const [newCompetitorDomain, setNewCompetitorDomain] = useState('');
  const [crawlingCompetitor, setCrawlingCompetitor] = useState(false);
  const [selectedCompDomain, setSelectedCompDomain] = useState<string>('');

  // Gap & Opportunity state
  const [gapTypeFilter, setGapTypeFilter] = useState<'all' | ContentGapRow['gap_type']>('all');
  const [gapStatusFilter, setGapStatusFilter] = useState<'all' | ContentGapRow['status']>('all');
  const [analyzingGaps, setAnalyzingGaps] = useState(false);
  const [oppIntentFilter, setOppIntentFilter] = useState<string>('All');
  const [oppStatusFilter, setOppStatusFilter] = useState<string>('All');
  const [sendingOppId, setSendingOppId] = useState<string | null>(null);

  // Rank tracking state
  const [trackKwInput, setTrackKwInput] = useState('');
  const [trackTargetUrl, setTrackTargetUrl] = useState('');
  const [trackCountry, setTrackCountry] = useState('US');
  const [trackDevice, setTrackDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [addingTrackKw, setAddingTrackKw] = useState(false);
  const [checkingRanks, setCheckingRanks] = useState(false);
  const [rankBannerError, setRankBannerError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    if (isReadOnlySample) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/keywords/overview?websiteId=${encodeURIComponent(site.id)}`);
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error ?? 'Failed loading Search Intelligence.');
        return;
      }
      setProviders(json.providers ?? []);
      setRuns(json.runs ?? []);
      setKeywords(json.keywords ?? []);
      setClusters(json.clusters ?? []);
      setGaps(json.gaps ?? []);
      setOpportunities(json.opportunities ?? []);
      setTrackedKeywords(json.trackedKeywords ?? []);
      setRankHistory(json.rankHistory ?? []);
      setCompetitors(json.competitors ?? []);
      setCompetitorPages(json.competitorPages ?? []);
      setOwnPagesCount(Number(json.ownPagesCount ?? 0));
      if (Array.isArray(json.competitors) && json.competitors.length > 0) {
        setSelectedCompDomain((prev) => prev || String(json.competitors[0].domain));
      }
    } catch {
      setErrorMsg('Network error loading Search Intelligence.');
    } finally {
      setLoading(false);
    }
  }, [isReadOnlySample, site.id]);

  useEffect(() => {
    setSelectedCompDomain('');
  }, [site.id]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleRunDiscovery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlySample) {
      onNotify('Sign in to run live keyword research against your domain.');
      return;
    }
    if (seedKeyword.trim().length < 2) {
      onNotify('Enter a seed keyword (at least 2 characters).');
      return;
    }
    setDiscovering(true);
    setErrorMsg('');
    const compDomains = competitorInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 5);

    try {
      const res = await fetch('/api/keywords/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: site.id,
          seedKeyword: seedKeyword.trim(),
          country,
          language,
          targetIntent,
          competitorDomains: compDomains,
          provider: selectedProvider,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error ?? 'Keyword discovery failed.');
        return;
      }
      setProviders(json.providers ?? providers);
      setRuns(json.runs ?? runs);
      setKeywords(json.keywords ?? []);
      setClusters(json.clusters ?? []);
      setGaps(json.gaps ?? []);
      setOpportunities(json.opportunities ?? []);
      setKwPage(1);
      onNotify(
        `Discovered ${json.runSummary?.resultsCount ?? 0} keywords across ${json.runSummary?.clustersCount ?? 0} clusters via ${json.runSummary?.providerLabel ?? 'provider'}.`
      );
    } catch {
      setErrorMsg('Network error while discovering keywords.');
    } finally {
      setDiscovering(false);
    }
  };

  const handleIntentOverride = async (
    keywordId: string,
    intent: 'Informational' | 'Commercial' | 'Transactional' | 'Navigational'
  ) => {
    if (isReadOnlySample) return;
    try {
      const res = await fetch('/api/keywords/research', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: site.id,
          keywordId,
          intent,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        onNotify(json.error ?? 'Failed updating search intent.');
        return;
      }
      setKeywords((prev) =>
        prev.map((k) =>
          k.id === keywordId
            ? {
                ...k,
                search_intent: intent,
                intent_source: 'user_override',
                user_corrected_intent: intent,
                priority_score: json.keyword?.priority_score ?? k.priority_score,
              }
            : k
        )
      );
      onNotify(`Updated search intent to ${intent} (User Override).`);
    } catch {
      onNotify('Network error updating intent.');
    }
  };

  const handleQuickTrackKeyword = async (kw: KeywordRecord) => {
    if (isReadOnlySample) {
      onNotify('Sign in to track keyword rankings.');
      return;
    }
    try {
      const res = await fetch('/api/keywords/rank-tracking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: site.id,
          keyword: kw.keyword,
          targetUrl: kw.matching_page_urls[0] ?? undefined,
          country: kw.country_database || 'US',
          language: kw.language || 'en',
          device: 'desktop',
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        onNotify(json.error ?? 'Failed adding keyword to Rank Tracker.');
        return;
      }
      if (json.trackedKeyword) {
        setTrackedKeywords((prev) => {
          const exists = prev.some((t) => t.id === json.trackedKeyword.id);
          return exists
            ? prev.map((t) => (t.id === json.trackedKeyword.id ? json.trackedKeyword : t))
            : [json.trackedKeyword, ...prev];
        });
      }
      onNotify(`Added "${kw.keyword}" to Rank Tracking.`);
    } catch {
      onNotify('Network error adding tracked keyword.');
    }
  };

  const handleAddAndCrawlCompetitor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlySample) {
      onNotify('Sign in to crawl competitor domains.');
      return;
    }
    const clean = newCompetitorDomain.trim();
    if (!clean) return;
    setCrawlingCompetitor(true);
    try {
      const res = await fetch('/api/competitors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: site.id,
          domain: clean,
          runCrawlNow: true,
          maxPages: 8,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        onNotify(json.error ?? 'Failed crawling competitor.');
        return;
      }
      setCompetitors(json.competitors ?? []);
      setCompetitorPages(json.competitorPages ?? []);
      setSelectedCompDomain(clean.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, ''));
      setNewCompetitorDomain('');
      onNotify(`Crawled ${clean} and stored page telemetry.`);
      await loadOverview();
    } catch {
      onNotify('Network error crawling competitor.');
    } finally {
      setCrawlingCompetitor(false);
    }
  };

  const handleRecrawlCompetitor = async (comp: CompetitorRow) => {
    if (!comp.id || isReadOnlySample) return;
    setCrawlingCompetitor(true);
    try {
      const res = await fetch('/api/competitors', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: site.id,
          competitorId: comp.id,
          maxPages: 8,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        onNotify(json.error ?? `Crawl failed for ${comp.domain}.`);
      } else {
        onNotify(`Re-crawled ${comp.domain} successfully.`);
      }
      await loadOverview();
    } catch {
      onNotify('Network error re-crawling competitor.');
    } finally {
      setCrawlingCompetitor(false);
    }
  };

  const handleRefreshGaps = async () => {
    if (isReadOnlySample) {
      onNotify('Sign in to run live content gap analysis.');
      return;
    }
    setAnalyzingGaps(true);
    try {
      const res = await fetch('/api/keywords/gaps', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ websiteId: site.id }),
      });
      const json = await res.json();
      if (!res.ok) {
        onNotify(json.error ?? 'Failed synthesizing content gaps.');
        return;
      }
      setGaps(json.gaps ?? []);
      setOpportunities(json.opportunities ?? []);
      if (Array.isArray(json.clusters)) setClusters(json.clusters);
      onNotify(
        `Synthesized ${(json.gaps ?? []).length} content gaps and ${(json.opportunities ?? []).length} prioritized opportunities.`
      );
    } catch {
      onNotify('Network error refreshing content gaps.');
    } finally {
      setAnalyzingGaps(false);
    }
  };

  const handleUpdateGapStatus = async (gapId: string, status: ContentGapRow['status']) => {
    if (isReadOnlySample) return;
    try {
      const res = await fetch('/api/keywords/gaps', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ websiteId: site.id, gapId, gapStatus: status }),
      });
      if (res.ok) {
        setGaps((prev) => prev.map((g) => (g.id === gapId ? { ...g, status } : g)));
        onNotify(`Gap marked ${status.replace('_', ' ')}.`);
      }
    } catch {
      onNotify('Failed updating gap status.');
    }
  };

  const handleSendOpportunityToStudio = async (opp: ContentOpportunityRow) => {
    if (isReadOnlySample) {
      onNotify('Sign in to create Content Studio drafts from opportunities.');
      return;
    }
    setSendingOppId(opp.id);
    try {
      const res = await fetch(`/api/keywords/opportunities/${encodeURIComponent(opp.id)}/send-to-studio`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ websiteId: site.id }),
      });
      const json = await res.json();
      if (!res.ok) {
        onNotify(json.error ?? 'Failed sending opportunity to Content Studio.');
        return;
      }
      setOpportunities((prev) =>
        prev.map((o) =>
          o.id === opp.id
            ? { ...o, status: 'sent_to_studio', linked_draft_id: json.draft?.id ?? o.linked_draft_id }
            : o
        )
      );
      onNotify(`Created Content Studio brief for "${opp.primary_keyword}".`);
      onOpenContentStudioDraft(opp.title, json.draft?.id);
    } catch {
      onNotify('Network error sending opportunity to Content Studio.');
    } finally {
      setSendingOppId(null);
    }
  };

  const handleAddTrackedKeyword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlySample) {
      onNotify('Sign in to track keywords.');
      return;
    }
    if (trackKwInput.trim().length < 2) return;
    setAddingTrackKw(true);
    try {
      const res = await fetch('/api/keywords/rank-tracking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: site.id,
          keyword: trackKwInput.trim(),
          targetUrl: trackTargetUrl.trim() || undefined,
          country: trackCountry,
          device: trackDevice,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        onNotify(json.error ?? 'Failed adding tracked keyword.');
        return;
      }
      if (json.trackedKeyword) {
        setTrackedKeywords((prev) => [
          json.trackedKeyword,
          ...prev.filter((k) => k.id !== json.trackedKeyword.id),
        ]);
      }
      setTrackKwInput('');
      setTrackTargetUrl('');
      onNotify(`Tracking "${json.trackedKeyword?.keyword ?? trackKwInput}".`);
    } catch {
      onNotify('Network error adding tracked keyword.');
    } finally {
      setAddingTrackKw(false);
    }
  };

  const handleRunRankChecks = async (keywordIds?: string[]) => {
    if (isReadOnlySample) {
      onNotify('Sign in to run live rank checks.');
      return;
    }
    setCheckingRanks(true);
    setRankBannerError(null);
    try {
      const res = await fetch('/api/keywords/rank-tracking', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: site.id,
          keywordIds,
        }),
      });
      const json = await res.json();
      setTrackedKeywords(json.trackedKeywords ?? trackedKeywords);
      setRankHistory(json.rankHistory ?? rankHistory);
      if (!json.ok && json.error) {
        setRankBannerError(json.error);
        onNotify('Rank provider not connected. See configuration instructions.');
      } else {
        onNotify(`Checked ${json.totalChecked ?? 0} tracked keyword(s) (${json.measuredCount ?? 0} measured).`);
      }
    } catch {
      setRankBannerError('Network error running rank check.');
    } finally {
      setCheckingRanks(false);
    }
  };

  const handleDeleteTrackedKeyword = async (keywordId: string) => {
    if (isReadOnlySample) return;
    try {
      const res = await fetch(
        `/api/keywords/rank-tracking?websiteId=${encodeURIComponent(site.id)}&keywordId=${encodeURIComponent(keywordId)}`,
        { method: 'DELETE' }
      );
      if (res.ok) {
        setTrackedKeywords((prev) => prev.filter((k) => k.id !== keywordId));
        onNotify('Removed tracked keyword.');
      }
    } catch {
      onNotify('Failed removing tracked keyword.');
    }
  };

  // Filtered & sorted keywords
  const filteredKeywords = useMemo(() => {
    const q = kwSearch.trim().toLowerCase();
    const list = keywords.filter((k) => {
      if (kwIntentFilter !== 'All' && k.search_intent !== kwIntentFilter) return false;
      if (!q) return true;
      return (
        k.keyword.toLowerCase().includes(q) ||
        k.research_source.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      const mul = kwSortDir === 'asc' ? 1 : -1;
      if (kwSortKey === 'keyword') {
        return a.keyword.localeCompare(b.keyword) * mul;
      }
      const valA = a[kwSortKey] ?? (kwSortDir === 'asc' ? Number.MAX_SAFE_INTEGER : -1);
      const valB = b[kwSortKey] ?? (kwSortDir === 'asc' ? Number.MAX_SAFE_INTEGER : -1);
      return (Number(valA) - Number(valB)) * mul;
    });
  }, [keywords, kwSearch, kwIntentFilter, kwSortKey, kwSortDir]);

  const totalKwPages = Math.max(1, Math.ceil(filteredKeywords.length / PAGE_SIZE));
  const pagedKeywords = filteredKeywords.slice((kwPage - 1) * PAGE_SIZE, kwPage * PAGE_SIZE);

  const filteredClusters = useMemo(() => {
    const q = clusterSearch.trim().toLowerCase();
    if (!q) return clusters;
    return clusters.filter(
      (c) =>
        c.cluster_name.toLowerCase().includes(q) ||
        c.primary_keyword.toLowerCase().includes(q) ||
        c.supporting_keywords_json.some((s) => s.toLowerCase().includes(q))
    );
  }, [clusters, clusterSearch]);

  const filteredGaps = useMemo(() => {
    return gaps.filter((g) => {
      if (gapTypeFilter !== 'all' && g.gap_type !== gapTypeFilter) return false;
      if (gapStatusFilter !== 'all' && g.status !== gapStatusFilter) return false;
      return true;
    });
  }, [gaps, gapTypeFilter, gapStatusFilter]);

  const filteredOpportunities = useMemo(() => {
    return opportunities.filter((o) => {
      if (oppIntentFilter !== 'All' && o.search_intent !== oppIntentFilter) return false;
      if (oppStatusFilter !== 'All' && o.status !== oppStatusFilter) return false;
      return true;
    });
  }, [opportunities, oppIntentFilter, oppStatusFilter]);

  const serpProvidersConfigured = useMemo(
    () => providers.some((p) => p.supportsSerpRankings && p.configured),
    [providers]
  );

  const selectedCompPages = useMemo(() => {
    if (!selectedCompDomain) return competitorPages;
    return competitorPages.filter(
      (p) => p.competitor_domain.toLowerCase() === selectedCompDomain.toLowerCase()
    );
  }, [competitorPages, selectedCompDomain]);

  const toggleSort = (key: KeywordSortKey) => {
    if (kwSortKey === key) {
      setKwSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setKwSortKey(key);
      setKwSortDir(key === 'keyword' ? 'asc' : 'desc');
    }
    setKwPage(1);
  };

  const TABS: Array<{ id: SearchIntelTab; label: string; count?: number }> = [
    { id: 'research', label: 'Keyword Research', count: keywords.length },
    { id: 'clusters', label: 'Keyword Clusters', count: clusters.length },
    { id: 'competitors', label: 'Competitor Analysis', count: competitorPages.length },
    { id: 'gaps', label: 'Content Gaps', count: gaps.filter((g) => g.status === 'open').length },
    { id: 'ranks', label: 'Rank Tracking', count: trackedKeywords.length },
    { id: 'opportunities', label: 'Opportunity Explorer', count: opportunities.length },
  ];

  return (
    <div className="px-4 lg:px-7 py-6 max-w-[1440px] mx-auto flex flex-col gap-5">
      <EngineHeaderBanner
        icon="target"
        kicker="SEARCH INTELLIGENCE"
        title="Keyword Discovery, Competitor Intelligence & Rank Tracking"
        subtitle={`Real keyword discovery, semantic clustering, competitor page analysis, content gaps, SERP rank tracking, and Content Studio briefs for ${site.domain}`}
        isLiveConnected={!isReadOnlySample && (keywords.length > 0 || competitorPages.length > 0)}
      />

      {isReadOnlySample && (
        <div className="glass-card p-5 border border-[rgba(245,158,11,0.3)] flex flex-col gap-2">
          <strong className="text-[13.5px] text-[#fbbf24]">Read-Only Sample Preview</strong>
          <p className="text-[12.5px] text-[var(--muted)]">
            Search Intelligence runs against real search APIs (DataForSEO, Google Search Console, Serper, SerpApi, Google Autocomplete) and SSRF-crawled competitor pages. Sign in to run live keyword discovery, clustering, content gap detection, and SERP rank tracking for your domain.
          </p>
        </div>
      )}

      {/* Real Provider Availability Strip */}
      {!isReadOnlySample && providers.length > 0 && (
        <section className="glass-card p-3.5 flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--muted-2)] mr-1">
            Data Sources:
          </span>
          {providers.map((p) => (
            <span
              key={p.id}
              title={p.notes}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
                p.configured
                  ? 'border-[rgba(34,197,94,0.3)] bg-[rgba(34,197,94,0.08)] text-[#4ade80]'
                  : 'border-[var(--line)] bg-[var(--glass)] text-[var(--muted)]'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  p.configured ? 'bg-[#4ade80]' : 'bg-[var(--muted-2)]'
                }`}
              />
              {p.displayName}
              <span className="text-[10px] opacity-80">
                {p.configured
                  ? p.suppliesVolumeMetrics
                    ? '(Metrics + SERP)'
                    : p.supportsSerpRankings
                    ? '(SERP / Queries)'
                    : '(Live Suggest)'
                  : '(Not configured)'}
              </span>
            </span>
          ))}
        </section>
      )}

      {/* Tab Bar */}
      <nav className="flex flex-wrap gap-1.5 border-b border-[var(--line)] pb-2.5" aria-label="Search Intelligence sections">
        {TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`h-8 px-3 rounded-lg text-[12px] font-medium inline-flex items-center gap-1.5 transition-colors ${
                active
                  ? 'bg-[rgba(82,120,255,0.16)] text-[var(--text)] border border-[rgba(82,120,255,0.45)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--glass)] border border-transparent'
              }`}
            >
              <span>{tab.label}</span>
              {!isReadOnlySample && typeof tab.count === 'number' && (
                <span className="px-1.5 py-0.2 rounded-full bg-[var(--glass)] border border-[var(--line)] text-[10px] tabular-nums">
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {errorMsg && <ErrorBanner message={errorMsg} onRetry={loadOverview} />}

      {loading && !isReadOnlySample ? (
        <LoadingCard title="Loading Search Intelligence workspace..." />
      ) : null}

      {/* ===================================================================== */}
      {/* TAB 1: KEYWORD RESEARCH ENGINE                                        */}
      {/* ===================================================================== */}
      {!loading && activeTab === 'research' && (
        <div className="flex flex-col gap-4">
          <form onSubmit={handleRunDiscovery} className="glass-card p-4 grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-4 flex flex-col gap-1">
              <label className="text-[11px] font-medium text-[var(--muted)]">Seed Keyword *</label>
              <input
                type="text"
                value={seedKeyword}
                onChange={(e) => setSeedKeyword(e.target.value)}
                placeholder="e.g. subscription analytics software"
                className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)] placeholder:text-[var(--muted-2)] focus:border-[#5278ff] focus:outline-none"
              />
            </div>

            <div className="md:col-span-2 flex flex-col gap-1">
              <label className="text-[11px] font-medium text-[var(--muted)]">Country</label>
              <select
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12.5px] text-[var(--text)]"
              >
                <option value="US">United States (US)</option>
                <option value="IN">India (IN)</option>
                <option value="GB">United Kingdom (GB)</option>
                <option value="CA">Canada (CA)</option>
                <option value="AU">Australia (AU)</option>
                <option value="DE">Germany (DE)</option>
                <option value="SG">Singapore (SG)</option>
                <option value="AE">UAE (AE)</option>
              </select>
            </div>

            <div className="md:col-span-2 flex flex-col gap-1">
              <label className="text-[11px] font-medium text-[var(--muted)]">Language</label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12.5px] text-[var(--text)]"
              >
                <option value="en">English (en)</option>
                <option value="es">Spanish (es)</option>
                <option value="fr">French (fr)</option>
                <option value="de">German (de)</option>
                <option value="hi">Hindi (hi)</option>
              </select>
            </div>

            <div className="md:col-span-2 flex flex-col gap-1">
              <label className="text-[11px] font-medium text-[var(--muted)]">Target Intent</label>
              <select
                value={targetIntent}
                onChange={(e) => setTargetIntent(e.target.value as typeof targetIntent)}
                className="h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12.5px] text-[var(--text)]"
              >
                <option value="All">All Intents</option>
                <option value="Commercial">Commercial</option>
                <option value="Transactional">Transactional</option>
                <option value="Informational">Informational</option>
                <option value="Navigational">Navigational</option>
              </select>
            </div>

            <div className="md:col-span-2 flex flex-col gap-1">
              <label className="text-[11px] font-medium text-[var(--muted)]">Data Provider</label>
              <select
                value={selectedProvider}
                onChange={(e) => setSelectedProvider(e.target.value as typeof selectedProvider)}
                className="h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12.5px] text-[var(--text)]"
              >
                <option value="auto">Auto (Best Configured)</option>
                <option value="dataforseo">DataForSEO (Volume/KD/CPC)</option>
                <option value="serper">Serper (Live SERP &amp; PAA)</option>
                <option value="serpapi">SerpApi (Live SERP)</option>
                <option value="google_search_console">Google Search Console</option>
                <option value="google_autocomplete">Google Autocomplete</option>
              </select>
            </div>

            <div className="md:col-span-9 flex flex-col gap-1">
              <label className="text-[11px] font-medium text-[var(--muted)]">
                Optional Competitor Domains (comma-separated, crawled via SSRF guard for topic cross-reference)
              </label>
              <input
                type="text"
                value={competitorInput}
                onChange={(e) => setCompetitorInput(e.target.value)}
                placeholder="e.g. rival-domain.com, another-competitor.io"
                className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[12px] text-[var(--text)] placeholder:text-[var(--muted-2)] focus:border-[#5278ff] focus:outline-none"
              />
            </div>

            <div className="md:col-span-3 flex items-end">
              <button
                type="submit"
                disabled={discovering || isReadOnlySample}
                className="w-full h-9 px-4 rounded-lg rp-btn-primary text-[12.5px] font-semibold disabled:opacity-50"
              >
                {discovering ? 'Discovering & Clustering...' : 'Discover Keywords'}
              </button>
            </div>
          </form>

          {/* Table Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <FigmaIcon name="search" size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted-2)]" />
                <input
                  type="text"
                  value={kwSearch}
                  onChange={(e) => {
                    setKwSearch(e.target.value);
                    setKwPage(1);
                  }}
                  placeholder="Filter discovered keywords..."
                  className="h-8 pl-8 pr-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12px] text-[var(--text)] placeholder:text-[var(--muted-2)]"
                />
              </div>
              <select
                value={kwIntentFilter}
                onChange={(e) => {
                  setKwIntentFilter(e.target.value);
                  setKwPage(1);
                }}
                className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
              >
                <option value="All">All Intents ({keywords.length})</option>
                <option value="Transactional">Transactional</option>
                <option value="Commercial">Commercial</option>
                <option value="Informational">Informational</option>
                <option value="Navigational">Navigational</option>
              </select>
            </div>

            <span className="text-[11.5px] text-[var(--muted)]">
              Showing {pagedKeywords.length} of {filteredKeywords.length} persisted keyword(s) · Unavailable metrics display &ldquo;Unavailable&rdquo; (never invented)
            </span>
          </div>

          {keywords.length === 0 ? (
            <EmptyStateCard
              icon="search"
              title="No keyword research records stored yet"
              description="Enter a seed keyword above to run live discovery through your configured provider or Google Autocomplete, classify intent, and generate semantic clusters."
            />
          ) : (
            <div className="glass-card overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                    <th className="px-4 py-3 font-medium">
                      <button type="button" onClick={() => toggleSort('keyword')} className="hover:text-[var(--text)]">
                        Keyword {kwSortKey === 'keyword' ? (kwSortDir === 'asc' ? '↑' : '↓') : ''}
                      </button>
                    </th>
                    <th className="px-3 py-3 font-medium">Intent &amp; Source</th>
                    <th className="px-3 py-3 font-medium">
                      <button type="button" onClick={() => toggleSort('monthly_volume')} className="hover:text-[var(--text)]">
                        Volume {kwSortKey === 'monthly_volume' ? (kwSortDir === 'asc' ? '↑' : '↓') : ''}
                      </button>
                    </th>
                    <th className="px-3 py-3 font-medium">
                      <button type="button" onClick={() => toggleSort('keyword_difficulty')} className="hover:text-[var(--text)]">
                        KD {kwSortKey === 'keyword_difficulty' ? (kwSortDir === 'asc' ? '↑' : '↓') : ''}
                      </button>
                    </th>
                    <th className="px-3 py-3 font-medium">
                      <button type="button" onClick={() => toggleSort('cpc_usd')} className="hover:text-[var(--text)]">
                        CPC {kwSortKey === 'cpc_usd' ? (kwSortDir === 'asc' ? '↑' : '↓') : ''}
                      </button>
                    </th>
                    <th className="px-3 py-3 font-medium">Trend &amp; Pages</th>
                    <th className="px-3 py-3 font-medium">Provider / Retrieved</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {pagedKeywords.map((kw) => {
                    const trendAvailable = Array.isArray(kw.trend_json) && kw.trend_json.length > 0;
                    const maxTrend = trendAvailable
                      ? Math.max(...kw.trend_json!.map((t) => Number(t.searchVolume ?? 0)), 1)
                      : 1;
                    return (
                      <React.Fragment key={kw.id}>
                        <tr className="hover:bg-[var(--glass-hover)]">
                          <td className="px-4 py-3">
                            <div className="text-[13px] font-medium text-[var(--text)]">{kw.keyword}</div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-[var(--muted-2)]">
                              <span className="font-mono">{kw.country_database}/{kw.language || 'en'}</span>
                              {Array.isArray(kw.serp_features_json) && kw.serp_features_json.length > 0 && (
                                <span className="text-[#8da6ff]">
                                  SERP: {kw.serp_features_json.slice(0, 3).join(', ')}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex flex-col gap-1 items-start">
                              <select
                                aria-label={`Search intent for ${kw.keyword}`}
                                value={kw.search_intent === 'Local' ? 'Commercial' : kw.search_intent}
                                onChange={(e) =>
                                  handleIntentOverride(
                                    kw.id,
                                    e.target.value as 'Informational' | 'Commercial' | 'Transactional' | 'Navigational'
                                  )
                                }
                                className={`h-6 px-2 rounded-full text-[11px] font-semibold border border-transparent focus:border-[#5278ff] ${
                                  INTENT_COLORS[kw.search_intent] ?? INTENT_COLORS.Informational
                                }`}
                              >
                                <option value="Informational">Informational</option>
                                <option value="Commercial">Commercial</option>
                                <option value="Transactional">Transactional</option>
                                <option value="Navigational">Navigational</option>
                              </select>
                              <span className="text-[10px] text-[var(--muted-2)]">
                                Source: {INTENT_SOURCE_LABELS[kw.intent_source] ?? kw.intent_source}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-3 text-[12px] tabular-nums">
                            {kw.monthly_volume !== null && kw.monthly_volume !== undefined ? (
                              <span className="text-[var(--text)] font-medium">
                                {kw.monthly_volume.toLocaleString()}
                              </span>
                            ) : (
                              <span className="text-[var(--muted-2)]">Unavailable</span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-[12px] tabular-nums">
                            {kw.keyword_difficulty !== null && kw.keyword_difficulty !== undefined ? (
                              <span className="text-[var(--text)] font-medium">{kw.keyword_difficulty}/100</span>
                            ) : (
                              <span className="text-[var(--muted-2)]">Unavailable</span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-[12px] tabular-nums">
                            {kw.cpc_usd !== null && kw.cpc_usd !== undefined ? (
                              <span className="text-[var(--text)] font-medium">${Number(kw.cpc_usd).toFixed(2)}</span>
                            ) : (
                              <span className="text-[var(--muted-2)]">Unavailable</span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-[11.5px]">
                            <div className="flex flex-col gap-1">
                              {trendAvailable ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedTrendKwId((cur) => (cur === kw.id ? null : kw.id))
                                  }
                                  className="text-left text-[#8da6ff] hover:underline"
                                >
                                  View {kw.trend_json!.length}m trend
                                </button>
                              ) : (
                                <span className="text-[var(--muted-2)]">Trend: Unavailable</span>
                              )}
                              <span className="text-[10.5px] text-[var(--muted)]">
                                {Array.isArray(kw.matching_page_urls) && kw.matching_page_urls.length > 0
                                  ? `${kw.matching_page_urls.length} matching page(s)`
                                  : 'No matching page'}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-3 text-[11px] text-[var(--muted)]">
                            <div className="truncate max-w-[180px]" title={kw.research_source}>
                              {kw.research_source}
                            </div>
                            <div className="text-[10px] text-[var(--muted-2)] font-mono">
                              {kw.retrieved_at ? kw.retrieved_at.slice(0, 16).replace('T', ' ') : '—'}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleQuickTrackKeyword(kw)}
                              className="h-7 px-2.5 rounded-md rp-btn-secondary text-[11px] font-medium"
                            >
                              + Track Rank
                            </button>
                          </td>
                        </tr>
                        {expandedTrendKwId === kw.id && trendAvailable && (
                          <tr className="bg-[var(--glass)]">
                            <td colSpan={8} className="px-4 py-3">
                              <div className="text-[11px] text-[var(--muted)] mb-2">
                                Monthly Search Volume History ({kw.research_source})
                              </div>
                              <div className="flex items-end gap-2 h-16">
                                {kw.trend_json!.map((pt) => {
                                  const v = Number(pt.searchVolume ?? 0);
                                  const pct = Math.max(8, Math.round((v / maxTrend) * 100));
                                  return (
                                    <div key={`${pt.year}-${pt.month}`} className="flex-1 flex flex-col items-center gap-1">
                                      <div
                                        className="w-full rounded-t bg-[#5278ff]"
                                        style={{ height: `${pct}%` }}
                                        title={`${pt.year}-${String(pt.month).padStart(2, '0')}: ${pt.searchVolume ?? 'Unavailable'}`}
                                      />
                                      <span className="text-[9px] text-[var(--muted-2)] font-mono">
                                        {String(pt.month).padStart(2, '0')}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {totalKwPages > 1 && (
            <div className="flex items-center justify-between text-[12px] text-[var(--muted)]">
              <span>
                Page {kwPage} of {totalKwPages}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={kwPage <= 1}
                  onClick={() => setKwPage((p) => Math.max(1, p - 1))}
                  className="h-8 px-3 rounded-lg rp-btn-secondary text-[12px] disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={kwPage >= totalKwPages}
                  onClick={() => setKwPage((p) => Math.min(totalKwPages, p + 1))}
                  className="h-8 px-3 rounded-lg rp-btn-secondary text-[12px] disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}

          {/* Recent Discovery Runs */}
          {runs.length > 0 && (
            <section className="glass-card p-4 flex flex-col gap-2">
              <h3 className="text-[13px] font-semibold text-[var(--text)]">Recent Keyword Research Runs</h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                {runs.slice(0, 6).map((r) => (
                  <div key={r.id} className="p-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[11.5px]">
                    <div className="flex items-center justify-between gap-2">
                      <strong className="text-[var(--text)] truncate">{r.seed_keyword}</strong>
                      <span className="font-mono text-[10px] text-[#8da6ff]">
                        {r.country}/{r.language}
                      </span>
                    </div>
                    <div className="mt-1 text-[var(--muted)]">
                      {r.results_count} keywords · {r.clusters_count} clusters · {r.provider_label}
                    </div>
                    <div className="mt-0.5 text-[10px] text-[var(--muted-2)] font-mono">
                      {r.created_at.slice(0, 16).replace('T', ' ')} UTC
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: KEYWORD CLUSTERS                                               */}
      {/* ===================================================================== */}
      {!loading && activeTab === 'clusters' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              type="text"
              value={clusterSearch}
              onChange={(e) => setClusterSearch(e.target.value)}
              placeholder="Search topic clusters or supporting keywords..."
              className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)] w-full sm:w-[320px]"
            />
            <span className="text-[12px] text-[var(--muted)]">
              {filteredClusters.length} non-overlapping topic cluster(s) mapped against {ownPagesCount} crawled own page(s)
            </span>
          </div>

          {filteredClusters.length === 0 ? (
            <EmptyStateCard
              icon="target"
              title="No keyword clusters built yet"
              description="Run Keyword Research to group discovered queries into non-overlapping topic clusters matched against your crawled website pages."
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              {filteredClusters.map((cl) => {
                const isExpanded = expandedClusterId === cl.id;
                const intents = Object.entries(cl.intent_distribution_json ?? {});
                return (
                  <article key={cl.id} className="glass-card p-5 flex flex-col gap-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="text-[10.5px] uppercase tracking-[0.08em] text-[#8da6ff] font-semibold">
                          Topic: {cl.main_topic}
                        </span>
                        <h3 className="text-[15px] font-semibold text-[var(--text)] mt-0.5">
                          {cl.cluster_name}
                        </h3>
                        <p className="text-[11.5px] text-[var(--muted)] mt-0.5">
                          Primary Keyword: <strong className="text-[var(--text)]">{cl.primary_keyword}</strong>
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${
                            INTENT_COLORS[cl.primary_intent] ?? INTENT_COLORS.Informational
                          }`}
                        >
                          {cl.primary_intent}
                        </span>
                        <span className="text-[11px] text-[var(--muted-2)] tabular-nums">
                          {cl.keyword_count} keyword(s)
                        </span>
                      </div>
                    </div>

                    {/* Intent Distribution */}
                    {intents.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 text-[10.5px]">
                        {intents.map(([k, v]) => (
                          <span
                            key={k}
                            className="px-2 py-0.5 rounded border border-[var(--line)] bg-[var(--glass)] text-[var(--muted)]"
                          >
                            {k}: <strong className="text-[var(--text)]">{v}</strong>
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Supporting Keywords */}
                    <div>
                      <div className="text-[11px] font-medium text-[var(--muted)] mb-1">
                        Supporting Keywords ({cl.supporting_keywords_json.length})
                      </div>
                      {cl.supporting_keywords_json.length === 0 ? (
                        <span className="text-[11.5px] text-[var(--muted-2)]">Standalone primary cluster term</span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {(isExpanded
                            ? cl.supporting_keywords_json
                            : cl.supporting_keywords_json.slice(0, 6)
                          ).map((sup) => (
                            <span
                              key={sup}
                              className="px-2 py-0.5 rounded-md bg-[var(--glass)] border border-[var(--line)] text-[11px] text-[var(--text)]"
                            >
                              {sup}
                            </span>
                          ))}
                          {cl.supporting_keywords_json.length > 6 && (
                            <button
                              type="button"
                              onClick={() => setExpandedClusterId(isExpanded ? null : cl.id)}
                              className="text-[11px] text-[#8da6ff] hover:underline"
                            >
                              {isExpanded
                                ? 'Show less'
                                : `+${cl.supporting_keywords_json.length - 6} more`}
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Matching Own Pages */}
                    <div className="pt-2 border-t border-[var(--line)]">
                      <div className="text-[11px] font-medium text-[var(--muted)] mb-1">
                        Matching Website Pages ({cl.matching_pages_json.length})
                      </div>
                      {cl.matching_pages_json.length === 0 ? (
                        <span className="text-[11.5px] text-[#fbbf24]">
                          No crawled own page matches this topic cluster yet.
                        </span>
                      ) : (
                        <div className="flex flex-col gap-1">
                          {cl.matching_pages_json.map((mp) => (
                            <div key={mp.url} className="text-[11.5px] flex items-center justify-between gap-2">
                              <span className="font-mono text-[#8da6ff] truncate" title={mp.url}>
                                {mp.url}
                              </span>
                              <span className="text-[10.5px] text-[var(--muted-2)] whitespace-nowrap">
                                {mp.wordCount}w · {mp.matchReason}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Missing Content Opportunities */}
                    {cl.missing_content_opportunities_json.length > 0 && (
                      <div className="p-2.5 rounded-lg bg-[rgba(245,158,11,0.08)] border border-[rgba(245,158,11,0.22)] text-[11.5px] text-[var(--text)]">
                        {cl.missing_content_opportunities_json.map((msg, i) => (
                          <div key={i}>{msg}</div>
                        ))}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: COMPETITOR ANALYSIS (SSRF-CRAWLED COMPETITOR PAGES)            */}
      {/* ===================================================================== */}
      {!loading && activeTab === 'competitors' && (
        <div className="flex flex-col gap-4">
          <div className="glass-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <form onSubmit={handleAddAndCrawlCompetitor} className="flex-1 flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={newCompetitorDomain}
                onChange={(e) => setNewCompetitorDomain(e.target.value)}
                placeholder="Crawl competitor domain (e.g. subscription-x-ray.vercel.app)"
                className="flex-1 h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[12px] text-[var(--text)]"
              />
              <button
                type="submit"
                disabled={crawlingCompetitor || isReadOnlySample}
                className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold whitespace-nowrap disabled:opacity-50"
              >
                {crawlingCompetitor ? 'Crawling Competitor...' : 'Add & SSRF-Crawl Competitor'}
              </button>
            </form>
          </div>

          <div className="glass-card p-3.5 text-[11.5px] text-[var(--muted)] flex flex-wrap items-center justify-between gap-2">
            <span>
              All competitor metrics (titles, meta descriptions, H1/H2/H3 structure, word counts, internal links, JSON-LD schema types, response times) come strictly from live SSRF-hardened crawls.
            </span>
            <span className="text-[var(--muted-2)]">
              Organic traffic, backlinks &amp; domain authority: <strong className="text-[var(--text)]">Unavailable</strong> (requires external provider)
            </span>
          </div>

          {competitors.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedCompDomain('')}
                className={`h-8 px-3 rounded-lg text-[12px] border ${
                  selectedCompDomain === ''
                    ? 'border-[#5278ff] bg-[rgba(82,120,255,0.14)] text-[var(--text)]'
                    : 'border-[var(--line)] text-[var(--muted)]'
                }`}
              >
                All Competitors ({competitorPages.length} pages)
              </button>
              {competitors.map((comp) => (
                <div key={comp.domain} className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setSelectedCompDomain(comp.domain)}
                    className={`h-8 px-3 rounded-lg text-[12px] font-mono border ${
                      selectedCompDomain === comp.domain
                        ? 'border-[#5278ff] bg-[rgba(82,120,255,0.14)] text-[var(--text)]'
                        : 'border-[var(--line)] text-[var(--muted)]'
                    }`}
                  >
                    {comp.domain} ({comp.pagesCrawled ?? 0}p)
                  </button>
                  {comp.id && (
                    <button
                      type="button"
                      disabled={crawlingCompetitor}
                      onClick={() => handleRecrawlCompetitor(comp)}
                      title={`Re-crawl ${comp.domain}`}
                      className="h-8 px-2 rounded-lg rp-btn-secondary text-[11px]"
                    >
                      ↻
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {selectedCompPages.length === 0 ? (
            <EmptyStateCard
              icon="users"
              title="No competitor crawled pages stored yet"
              description="Add and crawl a public competitor domain above to inspect its page titles, H1/heading structure, topics, word count, internal links, and JSON-LD schema."
            />
          ) : (
            <div className="glass-card overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                    <th className="px-4 py-3 font-medium">Competitor Page URL</th>
                    <th className="px-3 py-3 font-medium">Title &amp; Meta Description</th>
                    <th className="px-3 py-3 font-medium">H1 &amp; Headings</th>
                    <th className="px-3 py-3 font-medium">Words / Links</th>
                    <th className="px-3 py-3 font-medium">Topics &amp; Schema</th>
                    <th className="px-4 py-3 font-medium">HTTP / Speed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {selectedCompPages.map((cp) => (
                    <tr key={cp.id} className="hover:bg-[var(--glass-hover)] align-top">
                      <td className="px-4 py-3 max-w-[260px]">
                        <div className="font-mono text-[11px] text-[#a78bfa]">{cp.competitor_domain}</div>
                        <div className="font-mono text-[11.5px] text-[#8da6ff] break-all mt-0.5">{cp.url}</div>
                      </td>
                      <td className="px-3 py-3 max-w-[280px]">
                        <div className="text-[12.5px] font-medium text-[var(--text)]">
                          {cp.title || <span className="text-[var(--muted-2)]">Missing title</span>}
                        </div>
                        <div className="text-[11px] text-[var(--muted)] mt-1 line-clamp-2">
                          {cp.meta_description || <span className="text-[var(--muted-2)]">No meta description</span>}
                        </div>
                      </td>
                      <td className="px-3 py-3 max-w-[240px]">
                        <div className="text-[12px] text-[var(--text)]">
                          H1: {cp.h1_texts[0] || <span className="text-[var(--muted-2)]">Missing</span>}
                        </div>
                        <div className="text-[10.5px] text-[var(--muted-2)] mt-1">
                          {Array.isArray(cp.headings_json) ? `${cp.headings_json.length} heading(s) captured` : '0 headings'}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-[12px] tabular-nums text-[var(--muted)]">
                        <div><strong className="text-[var(--text)]">{cp.word_count}</strong> words</div>
                        <div className="text-[11px]">{cp.internal_links_count} internal links</div>
                      </td>
                      <td className="px-3 py-3 max-w-[240px]">
                        <div className="flex flex-wrap gap-1">
                          {(cp.extracted_topics ?? []).slice(0, 4).map((t) => (
                            <span
                              key={t}
                              className="px-1.5 py-0.5 rounded bg-[var(--glass)] border border-[var(--line)] text-[10px] text-[var(--text)]"
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                        <div className="text-[10.5px] text-[#8da6ff] mt-1">
                          Schema: {cp.schema_types.length > 0 ? cp.schema_types.join(', ') : 'None'}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11.5px] tabular-nums">
                        <div className={cp.http_status === 200 ? 'text-[#4ade80]' : 'text-[#fbbf24]'}>
                          HTTP {cp.http_status}
                        </div>
                        <div className="text-[10.5px] text-[var(--muted-2)]">
                          {cp.response_time_ms ? `${cp.response_time_ms}ms` : '—'}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: CONTENT GAPS                                                   */}
      {/* ===================================================================== */}
      {!loading && activeTab === 'gaps' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={gapTypeFilter}
                onChange={(e) => setGapTypeFilter(e.target.value as typeof gapTypeFilter)}
                className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
              >
                <option value="all">All Gap Categories</option>
                <option value="missing_topic">Missing Topics</option>
                <option value="missing_landing_page">Missing Landing Pages</option>
                <option value="missing_supporting_article">Missing Supporting Articles</option>
                <option value="weak_existing_page">Weak Existing Pages</option>
                <option value="content_improvement">Content Improvements</option>
              </select>
              <select
                value={gapStatusFilter}
                onChange={(e) => setGapStatusFilter(e.target.value as typeof gapStatusFilter)}
                className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
              >
                <option value="all">All Statuses</option>
                <option value="open">Open</option>
                <option value="in_progress">In Progress</option>
                <option value="addressed">Addressed</option>
                <option value="dismissed">Dismissed</option>
              </select>
            </div>
            <button
              type="button"
              disabled={analyzingGaps || isReadOnlySample}
              onClick={handleRefreshGaps}
              className="h-8 px-3.5 rounded-lg rp-btn-primary text-[12px] font-semibold disabled:opacity-50"
            >
              {analyzingGaps ? 'Synthesizing...' : 'Re-Run Gap Analysis'}
            </button>
          </div>

          {filteredGaps.length === 0 ? (
            <EmptyStateCard
              icon="spark"
              title="No content gaps matching your filter"
              description="Run Keyword Research or Crawl a Competitor, then click Re-Run Gap Analysis to detect missing topics, weak pages, and supporting article gaps."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredGaps.map((gap) => (
                <article key={gap.id} className="glass-card p-5 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2 py-0.5 rounded bg-[rgba(82,120,255,0.14)] text-[#9bb0ff] text-[10px] font-semibold uppercase">
                        {GAP_TYPE_LABELS[gap.gap_type]}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                          gap.severity === 'Critical' || gap.severity === 'High'
                            ? 'bg-[rgba(239,68,68,0.14)] text-[#fca5a5]'
                            : gap.severity === 'Medium'
                            ? 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]'
                            : 'bg-[rgba(82,120,255,0.14)] text-[#8da6ff]'
                        }`}
                      >
                        {gap.severity}
                      </span>
                    </div>

                    <h3 className="mt-2 text-[14.5px] font-semibold text-[var(--text)]">{gap.title}</h3>
                    <div className="mt-1 text-[11.5px] text-[var(--muted)]">
                      Topic: <strong className="text-[var(--text)]">{gap.topic}</strong>
                      {gap.competitor_domain && (
                        <span> · Competitor: <span className="font-mono text-[#a78bfa]">{gap.competitor_domain}</span></span>
                      )}
                    </div>

                    {Array.isArray(gap.crawl_evidence_json) && gap.crawl_evidence_json.length > 0 && (
                      <ul className="mt-2.5 flex flex-col gap-1 text-[12px] text-[var(--muted)] list-disc list-inside">
                        {gap.crawl_evidence_json.map((ev, idx) => (
                          <li key={idx}>{ev}</li>
                        ))}
                      </ul>
                    )}

                    {Array.isArray(gap.source_pages_json) && gap.source_pages_json.length > 0 && (
                      <div className="mt-2.5 flex flex-col gap-1">
                        <span className="text-[10.5px] uppercase tracking-[0.06em] text-[var(--muted-2)]">
                          Supporting Crawl Pages
                        </span>
                        {gap.source_pages_json.slice(0, 3).map((sp) => (
                          <div key={sp.url} className="font-mono text-[10.5px] text-[#8da6ff] truncate">
                            {sp.url} ({sp.wordCount}w)
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="pt-2 border-t border-[var(--line)] flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] uppercase font-semibold text-[var(--muted-2)]">
                      Status: {gap.status.replace('_', ' ')}
                    </span>
                    <div className="flex gap-1.5">
                      {gap.status !== 'addressed' && (
                        <button
                          type="button"
                          onClick={() => handleUpdateGapStatus(gap.id, 'addressed')}
                          className="h-7 px-2.5 rounded-md rp-btn-secondary text-[11px]"
                        >
                          Mark Addressed
                        </button>
                      )}
                      {gap.status !== 'dismissed' && (
                        <button
                          type="button"
                          onClick={() => handleUpdateGapStatus(gap.id, 'dismissed')}
                          className="h-7 px-2.5 rounded-md rp-btn-secondary text-[11px] text-[var(--muted)]"
                        >
                          Dismiss
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 5: KEYWORD RANK TRACKING                                          */}
      {/* ===================================================================== */}
      {!loading && activeTab === 'ranks' && (
        <div className="flex flex-col gap-4">
          {/* Provider Connection Notice */}
          <div
            className={`glass-card p-4 border ${
              serpProvidersConfigured
                ? 'border-[rgba(34,197,94,0.3)]'
                : 'border-[rgba(245,158,11,0.3)]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[13px] font-semibold text-[var(--text)]">
                  SERP Rank Provider Status:{' '}
                  <span className={serpProvidersConfigured ? 'text-[#4ade80]' : 'text-[#fbbf24]'}>
                    {serpProvidersConfigured ? 'Connected' : 'Not connected'}
                  </span>
                </div>
                <p className="text-[12px] text-[var(--muted)] mt-1">
                  {serpProvidersConfigured
                    ? 'Live organic positions, ranking URLs, and SERP features are measured directly through your configured provider.'
                    : 'No SERP rank provider or Google Search Console property is connected yet. Configure DATAFORSEO_LOGIN/DATAFORSEO_PASSWORD, SERPER_API_KEY, SERPAPI_API_KEY, or connect Google Search Console in Integrations. Citevy AI never fabricates ranking positions.'}
                </p>
              </div>
              {trackedKeywords.length > 0 && (
                <button
                  type="button"
                  disabled={checkingRanks || isReadOnlySample}
                  onClick={() => handleRunRankChecks()}
                  className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold whitespace-nowrap disabled:opacity-50"
                >
                  {checkingRanks ? 'Checking Live SERP...' : 'Check All Rankings'}
                </button>
              )}
            </div>
            {rankBannerError && (
              <div className="mt-2.5 p-2.5 rounded-lg bg-[rgba(239,68,68,0.1)] border border-[rgba(239,68,68,0.25)] text-[11.5px] text-[#fca5a5]">
                {rankBannerError}
              </div>
            )}
          </div>

          <form onSubmit={handleAddTrackedKeyword} className="glass-card p-4 grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <div className="md:col-span-4">
              <input
                type="text"
                value={trackKwInput}
                onChange={(e) => setTrackKwInput(e.target.value)}
                placeholder="Keyword to track (e.g. ai visibility platform)"
                className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
              />
            </div>
            <div className="md:col-span-3">
              <input
                type="text"
                value={trackTargetUrl}
                onChange={(e) => setTrackTargetUrl(e.target.value)}
                placeholder="Target URL (optional, e.g. /pricing)"
                className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[12px] text-[var(--text)]"
              />
            </div>
            <div className="md:col-span-2">
              <select
                value={trackCountry}
                onChange={(e) => setTrackCountry(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12.5px] text-[var(--text)]"
              >
                <option value="US">US</option>
                <option value="IN">IN</option>
                <option value="GB">GB</option>
                <option value="CA">CA</option>
                <option value="AU">AU</option>
              </select>
            </div>
            <div className="md:col-span-1">
              <select
                value={trackDevice}
                onChange={(e) => setTrackDevice(e.target.value as 'desktop' | 'mobile')}
                className="w-full h-9 px-2 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
              >
                <option value="desktop">Desktop</option>
                <option value="mobile">Mobile</option>
              </select>
            </div>
            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={addingTrackKw || isReadOnlySample}
                className="w-full h-9 px-3 rounded-lg rp-btn-primary text-[12px] font-semibold disabled:opacity-50"
              >
                {addingTrackKw ? 'Adding...' : 'Track Keyword'}
              </button>
            </div>
          </form>

          {trackedKeywords.length === 0 ? (
            <EmptyStateCard
              icon="chart"
              title="No keywords tracked for rank monitoring yet"
              description="Add a keyword above or click '+ Track Rank' on any discovered keyword to record SERP rank history snapshots."
            />
          ) : (
            <div className="glass-card overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                    <th className="px-4 py-3 font-medium">Keyword</th>
                    <th className="px-3 py-3 font-medium">Position</th>
                    <th className="px-3 py-3 font-medium">Delta</th>
                    <th className="px-3 py-3 font-medium">Ranking URL</th>
                    <th className="px-3 py-3 font-medium">SERP Features</th>
                    <th className="px-3 py-3 font-medium">Provider / Last Checked</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {trackedKeywords.map((tk) => (
                    <tr key={tk.id} className="hover:bg-[var(--glass-hover)]">
                      <td className="px-4 py-3">
                        <div className="text-[13px] font-medium text-[var(--text)]">{tk.keyword}</div>
                        <div className="text-[10.5px] font-mono text-[var(--muted-2)]">
                          {tk.country} · {tk.device}
                        </div>
                      </td>
                      <td className="px-3 py-3 font-mono text-[13px] tabular-nums">
                        {!tk.is_measured ? (
                          <span className="text-[var(--muted-2)] text-[11.5px] font-sans">
                            {serpProvidersConfigured ? 'Pending check' : 'Not connected'}
                          </span>
                        ) : tk.current_position !== null && tk.current_position !== undefined ? (
                          <strong className="text-[var(--text)]">#{tk.current_position}</strong>
                        ) : (
                          <span className="text-[var(--muted)] text-[11.5px] font-sans">Not in top 100</span>
                        )}
                      </td>
                      <td className="px-3 py-3 font-mono text-[12px] tabular-nums">
                        {tk.position_change !== null && tk.position_change !== undefined ? (
                          <span
                            className={
                              tk.position_change > 0
                                ? 'text-[#4ade80]'
                                : tk.position_change < 0
                                ? 'text-[#fca5a5]'
                                : 'text-[var(--muted)]'
                            }
                          >
                            {tk.position_change > 0 ? `+${tk.position_change}` : tk.position_change}
                          </span>
                        ) : (
                          <span className="text-[var(--muted-2)]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3 font-mono text-[11.5px] text-[#8da6ff] max-w-[240px] truncate">
                        {tk.ranking_url || tk.target_url || '—'}
                      </td>
                      <td className="px-3 py-3 text-[11px] text-[var(--muted)]">
                        {Array.isArray(tk.serp_features_json) && tk.serp_features_json.length > 0
                          ? tk.serp_features_json.join(', ')
                          : '—'}
                      </td>
                      <td className="px-3 py-3 text-[11px] text-[var(--muted)]">
                        <div>{tk.provider_id || (serpProvidersConfigured ? 'Configured' : 'Not connected')}</div>
                        <div className="text-[10px] font-mono text-[var(--muted-2)]">
                          {tk.last_checked_at ? tk.last_checked_at.slice(0, 16).replace('T', ' ') : 'Never checked'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={checkingRanks}
                            onClick={() => handleRunRankChecks([tk.id])}
                            className="h-7 px-2.5 rounded-md rp-btn-secondary text-[11px]"
                          >
                            Check
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTrackedKeyword(tk.id)}
                            className="h-7 px-2 rounded-md rp-btn-secondary text-[11px] text-[#fca5a5]"
                          >
                            Remove
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {rankHistory.length > 0 && (
            <section className="glass-card p-4 flex flex-col gap-2">
              <h3 className="text-[13px] font-semibold text-[var(--text)]">Recent Rank Check History</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[11.5px]">
                  <thead>
                    <tr className="border-b border-[var(--line)] text-[10px] uppercase text-[var(--muted-2)]">
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 px-3">Keyword</th>
                      <th className="py-2 px-3">Position</th>
                      <th className="py-2 px-3">Delta</th>
                      <th className="py-2 pl-3">Provider</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {rankHistory.slice(0, 15).map((h) => (
                      <tr key={h.id}>
                        <td className="py-2 pr-3 font-mono text-[var(--muted-2)]">
                          {h.measured_at.slice(0, 16).replace('T', ' ')}
                        </td>
                        <td className="py-2 px-3 text-[var(--text)]">{h.keyword}</td>
                        <td className="py-2 px-3 font-mono">
                          {h.is_measured
                            ? h.organic_position !== null
                              ? `#${h.organic_position}`
                              : 'Not in top 100'
                            : 'Not measured'}
                        </td>
                        <td className="py-2 px-3 font-mono">
                          {h.position_delta !== null ? h.position_delta : '—'}
                        </td>
                        <td className="py-2 pl-3 text-[var(--muted)]">{h.provider_label}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 6: OPPORTUNITY EXPLORER                                           */}
      {/* ===================================================================== */}
      {!loading && activeTab === 'opportunities' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={oppIntentFilter}
                onChange={(e) => setOppIntentFilter(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
              >
                <option value="All">All Intents</option>
                <option value="Transactional">Transactional</option>
                <option value="Commercial">Commercial</option>
                <option value="Informational">Informational</option>
              </select>
              <select
                value={oppStatusFilter}
                onChange={(e) => setOppStatusFilter(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
              >
                <option value="All">All Statuses</option>
                <option value="open">Open</option>
                <option value="sent_to_studio">Sent to Content Studio</option>
                <option value="drafted">Drafted</option>
              </select>
            </div>
            <span className="text-[12px] text-[var(--muted)]">
              Prioritized by commercial search intent, cluster size &amp; crawl evidence
            </span>
          </div>

          {filteredOpportunities.length === 0 ? (
            <EmptyStateCard
              icon="spark"
              title="No content opportunities generated yet"
              description="Run Keyword Research or Re-Run Gap Analysis to synthesize prioritized briefs ready to send directly to Content Studio."
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredOpportunities.map((opp) => (
                <article key={opp.id} className="glass-card p-5 flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${
                            INTENT_COLORS[opp.search_intent] ?? INTENT_COLORS.Commercial
                          }`}
                        >
                          {opp.search_intent}
                        </span>
                        <span className="px-2 py-0.5 rounded border border-[var(--line)] bg-[var(--glass)] text-[10.5px] uppercase text-[var(--muted)]">
                          {opp.recommended_page_type}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono text-[#8da6ff]">
                        Priority {opp.priority_score}
                      </span>
                    </div>

                    <h3 className="mt-2.5 text-[15px] font-semibold text-[var(--text)]">{opp.title}</h3>
                    <div className="mt-1 flex flex-wrap gap-2 text-[11.5px] text-[var(--muted)]">
                      <span>
                        Primary: <strong className="text-[var(--text)]">{opp.primary_keyword}</strong>
                      </span>
                      <span>·</span>
                      <span className="font-mono text-[#8da6ff]">{opp.target_url}</span>
                    </div>

                    {Array.isArray(opp.supporting_keywords_json) && opp.supporting_keywords_json.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {opp.supporting_keywords_json.slice(0, 5).map((kw) => (
                          <span
                            key={kw}
                            className="px-1.5 py-0.5 rounded bg-[var(--glass)] border border-[var(--line)] text-[10.5px] text-[var(--muted)]"
                          >
                            {kw}
                          </span>
                        ))}
                      </div>
                    )}

                    <p className="mt-3 text-[12.5px] text-[var(--text)] leading-relaxed">
                      {opp.content_brief}
                    </p>

                    {Array.isArray(opp.internal_link_suggestions_json) &&
                      opp.internal_link_suggestions_json.length > 0 && (
                        <div className="mt-3 pt-2.5 border-t border-[var(--line)]">
                          <div className="text-[10.5px] uppercase tracking-[0.06em] text-[var(--muted-2)] mb-1">
                            Internal Linking Targets
                          </div>
                          {opp.internal_link_suggestions_json.slice(0, 3).map((link, idx) => (
                            <div key={idx} className="text-[11px] text-[var(--muted)] truncate">
                              <span className="font-mono text-[#8da6ff]">{link.targetUrl}</span> —{' '}
                              <span>{link.anchorSuggestion}</span>
                            </div>
                          ))}
                        </div>
                      )}

                    {Array.isArray(opp.evidence_source_json?.evidenceSummary) &&
                      opp.evidence_source_json.evidenceSummary.length > 0 && (
                        <div className="mt-2.5 text-[11px] text-[var(--muted-2)]">
                          Evidence: {opp.evidence_source_json.evidenceSummary[0]}
                        </div>
                      )}
                  </div>

                  <div className="pt-2 border-t border-[var(--line)] flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[var(--muted)]">
                      Status:{' '}
                      <strong className="text-[var(--text)]">
                        {opp.status === 'sent_to_studio' ? 'Sent to Content Studio' : opp.status}
                      </strong>
                    </span>
                    <button
                      type="button"
                      disabled={sendingOppId === opp.id}
                      onClick={() =>
                        opp.linked_draft_id
                          ? onOpenContentStudioDraft(opp.title, opp.linked_draft_id)
                          : handleSendOpportunityToStudio(opp)
                      }
                      className="h-8 px-3.5 rounded-lg rp-btn-primary text-[12px] font-semibold whitespace-nowrap disabled:opacity-50"
                    >
                      {sendingOppId === opp.id
                        ? 'Sending...'
                        : opp.linked_draft_id
                        ? 'Open in Content Studio →'
                        : 'Send to Content Studio →'}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
