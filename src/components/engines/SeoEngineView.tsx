'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BRAND } from '../../config/brand';
import { TECHNICAL_PAGES } from '../../data/mockData';
import {
  AutoPilotAction,
  LiveCrawledPage,
  LiveCrawlJobSummary,
  LiveRecommendation,
  LiveRobotsAnalysis,
  LiveSeoFinding,
  LiveSitemapAnalysis,
  TechnicalPageRow,
  WebsiteProfile,
} from '../../types/rankpilot';
import { EmptyStateCard, TableSkeleton } from '../ui/AsyncStates';
import { EngineHeaderBanner, FigmaIcon, MiniBarsChart, MiniLineChart } from '../ui/FigmaPrimitives';

interface SeoEngineViewProps {
  site: WebsiteProfile;
  searchQuery: string;
  isReadOnlySample?: boolean;
  organizationPagesLimit?: number;
  onQueueFix: (action: AutoPilotAction) => void;
  onOpenAutoPilot: () => void;
  onCrawlCompleted?: (job: LiveCrawlJobSummary) => void;
  onNotify?: (msg: string) => void;
}

interface CompareFindingRow {
  id?: string;
  rule_id: string;
  category: string;
  severity: string;
  title: string;
  affected_url: string | null;
  uninspectedReason?: string;
}

interface CrawlComparePayload {
  scoreDelta: number | null;
  pagesDelta: number;
  newlyDiscovered: CompareFindingRow[];
  resolved: CompareFindingRow[];
  persisting: CompareFindingRow[];
  uninspected: CompareFindingRow[];
  summary: {
    newlyDiscoveredCount: number;
    resolvedCount: number;
    persistingCount: number;
    uninspectedCount: number;
  };
}

const SEVERITY_BADGE_MAP: Record<string, string> = {
  Critical: 'bg-[rgba(239,68,68,0.16)] text-[#fca5a5]',
  High: 'bg-[rgba(249,115,22,0.16)] text-[#fdba74]',
  Medium: 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]',
  Warning: 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]',
  Low: 'bg-[rgba(82,120,255,0.14)] text-[#93c5fd]',
  Info: 'bg-[rgba(82,120,255,0.14)] text-[#93c5fd]',
  Healthy: 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]',
};

function verificationStatusBadge(v?: string) {
  switch (v) {
    case 'verified_fixed':
      return { label: 'Verified Fixed', cls: 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]' };
    case 'verified_open':
      return { label: 'Verified Open', cls: 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]' };
    case 'still_failing':
      return { label: 'Still Failing', cls: 'bg-[rgba(239,68,68,0.14)] text-[#fca5a5]' };
    case 'manual_completed':
      return { label: 'Done Manually', cls: 'bg-[rgba(56,189,248,0.14)] text-[#7dd3fc]' };
    case 'uninspected_in_latest_crawl':
      return { label: 'Uninspected', cls: 'bg-[rgba(148,163,184,0.16)] text-[#cbd5e1]' };
    default:
      return null;
  }
}

export const SeoEngineView: React.FC<SeoEngineViewProps> = ({
  site,
  searchQuery,
  isReadOnlySample = false,
  organizationPagesLimit = 50,
  onQueueFix,
  onOpenAutoPilot,
  onCrawlCompleted,
  onNotify,
}) => {
  // Sample preview state (read-only mode)
  const [sampleTab, setSampleTab] = useState<'pages' | 'cwv' | 'schema'>('pages');
  const [sampleSeverityFilter, setSampleSeverityFilter] = useState<'All' | 'Critical' | 'Warning' | 'Healthy'>('All');
  const [selectedSamplePage, setSelectedSamplePage] = useState<TechnicalPageRow | null>(TECHNICAL_PAGES[0]);

  // Live mode state
  const [liveTab, setLiveTab] = useState<
    'findings' | 'pages' | 'robots-sitemap' | 'recommendations' | 'compare'
  >('findings');
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [history, setHistory] = useState<LiveCrawlJobSummary[]>(
    site.crawlHistory && site.crawlHistory.length > 0
      ? site.crawlHistory
      : site.latestCrawlJob
      ? [site.latestCrawlJob]
      : []
  );
  const [activeJob, setActiveJob] = useState<LiveCrawlJobSummary | null>(site.latestCrawlJob ?? null);
  const [selectedJobId, setSelectedJobId] = useState<string>(site.latestCrawlJob?.id ?? '');
  const selectedJobIdRef = useRef<string>(selectedJobId);
  useEffect(() => {
    selectedJobIdRef.current = selectedJobId;
  }, [selectedJobId]);

  // Crawl config drawer/panel
  const [configOpen, setConfigOpen] = useState(false);
  const [startingCrawl, setStartingCrawl] = useState(false);
  const [cancellingCrawl, setCancellingCrawl] = useState(false);
  const [reanalyzing, setReanalyzing] = useState(false);
  const [maxPages, setMaxPages] = useState(
    Math.min(site.crawlConfig?.maxPages ?? 25, organizationPagesLimit || 25)
  );
  const [maxDepth, setMaxDepth] = useState(site.crawlConfig?.maxDepth ?? 3);
  const [timeoutMs, setTimeoutMs] = useState(8000);
  const [userAgent, setUserAgent] = useState<string>(BRAND.crawlerUserAgent);
  const [respectRobotsTxt, setRespectRobotsTxt] = useState(
    site.crawlConfig?.respectRobotsTxt ?? true
  );
  const [checkExternalLinks, setCheckExternalLinks] = useState(
    site.crawlConfig?.checkExternalLinks ?? true
  );

  // Live data collections
  const [findings, setFindings] = useState<LiveSeoFinding[]>([]);
  const [findingsTotal, setFindingsTotal] = useState(0);
  const [findingsPage, setFindingsPage] = useState(1);
  const [severityFilter, setSeverityFilter] = useState<'All' | 'Critical' | 'High' | 'Medium' | 'Low'>('All');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [selectedFinding, setSelectedFinding] = useState<LiveSeoFinding | null>(null);

  const [pages, setPages] = useState<LiveCrawledPage[]>([]);
  const [pagesTotal, setPagesTotal] = useState(0);
  const [pagesPage, setPagesPage] = useState(1);
  const [selectedLivePage, setSelectedLivePage] = useState<LiveCrawledPage | null>(null);

  const [robotsAnalysis, setRobotsAnalysis] = useState<LiveRobotsAnalysis | null>(null);
  const [sitemapAnalyses, setSitemapAnalyses] = useState<LiveSitemapAnalysis[]>([]);
  const [recommendations, setRecommendations] = useState<LiveRecommendation[]>([]);
  const [rejectingRecId, setRejectingRecId] = useState<string | null>(null);
  const [rejectReasonText, setRejectReasonText] = useState('');

  // Compare crawls state
  const [compareBaseJobId, setCompareBaseJobId] = useState<string>('');
  const [compareTargetJobId, setCompareTargetJobId] = useState<string>('');
  const [comparingCrawls, setComparingCrawls] = useState(false);
  const [compareResult, setCompareResult] = useState<CrawlComparePayload | null>(null);

  const pageSize = 20;

  const loadLiveOverview = useCallback(async () => {
    if (isReadOnlySample) return;
    setLoadingOverview(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/seo/overview?websiteId=${encodeURIComponent(site.id)}`, {
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error ?? 'Failed to load SEO overview.');
        return;
      }
      const jobs: LiveCrawlJobSummary[] = data.history ?? [];
      setHistory(jobs);
      setRecommendations(data.recommendations ?? []);

      const currentSelectedId = selectedJobIdRef.current;
      const target =
        jobs.find((j) => j.id === currentSelectedId) ??
        data.latestJob ??
        jobs[0] ??
        null;
      setActiveJob(target);
      if (target && !currentSelectedId) {
        setSelectedJobId(target.id);
      }
      const completed = jobs.filter((j) => j.status === 'completed');
      if (completed.length >= 2) {
        setCompareTargetJobId((prev) => prev || completed[0].id);
        setCompareBaseJobId((prev) => prev || completed[1].id);
      }
    } catch {
      setErrorMsg('Network error loading live SEO overview.');
    } finally {
      setLoadingOverview(false);
    }
  }, [isReadOnlySample, site.id]);

  const loadJobDetails = useCallback(
    async (jobId: string) => {
      if (isReadOnlySample || !jobId) return;
      setLoadingList(true);
      try {
        const q = encodeURIComponent(searchQuery.trim());
        const [fRes, pRes, rRes, sRes] = await Promise.all([
          fetch(
            `/api/crawl/${encodeURIComponent(jobId)}/findings?page=${findingsPage}&pageSize=${pageSize}&severity=${severityFilter}&category=${categoryFilter}&search=${q}`,
            { cache: 'no-store' }
          ),
          fetch(
            `/api/crawl/${encodeURIComponent(jobId)}/pages?page=${pagesPage}&pageSize=${pageSize}&search=${q}`,
            { cache: 'no-store' }
          ),
          fetch(`/api/robots?websiteId=${encodeURIComponent(site.id)}`, { cache: 'no-store' }),
          fetch(`/api/sitemaps?websiteId=${encodeURIComponent(site.id)}`, { cache: 'no-store' }),
        ]);

        if (fRes.ok) {
          const fData = await fRes.json();
          const list: LiveSeoFinding[] = fData.findings ?? [];
          setFindings(list);
          setFindingsTotal(fData.total ?? 0);
          setSelectedFinding((prev) =>
            prev && list.some((i) => i.id === prev.id) ? prev : list[0] ?? null
          );
        }
        if (pRes.ok) {
          const pData = await pRes.json();
          const list: LiveCrawledPage[] = pData.pages ?? [];
          setPages(list);
          setPagesTotal(pData.total ?? 0);
          setSelectedLivePage((prev) =>
            prev && list.some((i) => i.id === prev.id) ? prev : list[0] ?? null
          );
        }
        if (rRes.ok) {
          const rData = await rRes.json();
          setRobotsAnalysis(rData.robots ?? null);
        }
        if (sRes.ok) {
          const sData = await sRes.json();
          setSitemapAnalyses(sData.sitemaps ?? []);
        }
      } catch {
        // handled cleanly in UI state
      } finally {
        setLoadingList(false);
      }
    },
    [isReadOnlySample, site.id, findingsPage, pagesPage, severityFilter, categoryFilter, searchQuery]
  );

  // Reset selected job when switching websites
  useEffect(() => {
    setSelectedJobId(site.latestCrawlJob?.id ?? '');
    setActiveJob(site.latestCrawlJob ?? null);
    setFindings([]);
    setPages([]);
    setRobotsAnalysis(null);
    setSitemapAnalyses([]);
    setRecommendations([]);
    setCompareResult(null);
    setCompareBaseJobId('');
    setCompareTargetJobId('');
    setFindingsPage(1);
    setPagesPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site.id]);

  useEffect(() => {
    if (!isReadOnlySample) {
      loadLiveOverview();
    }
  }, [isReadOnlySample, site.id, loadLiveOverview]);

  useEffect(() => {
    if (!isReadOnlySample && selectedJobId) {
      loadJobDetails(selectedJobId);
    }
  }, [isReadOnlySample, selectedJobId, loadJobDetails]);

  // Poll active queued/running crawl job every 2s
  useEffect(() => {
    if (isReadOnlySample || !activeJob) return;
    if (activeJob.status !== 'queued' && activeJob.status !== 'running') return;

    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/crawl/${encodeURIComponent(activeJob.id)}`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = await res.json();
        const updated: LiveCrawlJobSummary | undefined = data.job;
        if (!updated) return;

        setActiveJob(updated);
        setHistory((prev) => prev.map((j) => (j.id === updated.id ? updated : j)));

        if (
          updated.status === 'completed' ||
          updated.status === 'failed' ||
          updated.status === 'cancelled'
        ) {
          window.clearInterval(timer);
          await loadLiveOverview();
          await loadJobDetails(updated.id);
          if (updated.status === 'completed') {
            onCrawlCompleted?.(updated);
            onNotify?.(
              `Live crawl finished for ${site.domain}: ${updated.pages_crawled} pages, score ${updated.technical_score ?? 'Not enough data'}/100.`
            );
          } else if (updated.status === 'cancelled') {
            onNotify?.(`Crawl cancelled for ${site.domain} (${updated.pages_crawled} pages saved).`);
          } else {
            onNotify?.(`Crawl failed for ${site.domain}: ${updated.error_message ?? 'Unknown error'}`);
          }
        }
      } catch {
        // transient poll error ignored
      }
    }, 2000);

    return () => window.clearInterval(timer);
  }, [isReadOnlySample, activeJob, site.domain, loadLiveOverview, loadJobDetails, onCrawlCompleted, onNotify]);

  const handleStartLiveCrawl = async () => {
    if (isReadOnlySample) {
      onNotify?.('Read-Only Sample Preview: Sign in to crawl your own domain.');
      return;
    }

    setStartingCrawl(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/crawl', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: site.id,
          maxPages,
          maxDepth,
          timeoutMs,
          userAgent,
          respectRobotsTxt,
          checkExternalLinks,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error ?? 'Failed to start crawl.');
        onNotify?.(data.error ?? 'Unable to start crawl.');
        return;
      }

      const newJob: LiveCrawlJobSummary = {
        id: data.jobId,
        status: 'queued',
        pages_discovered: 1,
        pages_crawled: 0,
        pages_queued: 1,
        errors_count: 0,
        technical_score: null,
        critical_count: 0,
        high_count: 0,
        medium_count: 0,
        low_count: 0,
        created_at: new Date().toISOString(),
      };
      setActiveJob(newJob);
      setSelectedJobId(newJob.id);
      setHistory((prev) => [newJob, ...prev]);
      setConfigOpen(false);
      onNotify?.(`Started live SSRF-protected crawl for ${site.domain} (up to ${data.effectiveMaxPages} pages).`);
    } catch {
      setErrorMsg('Network error starting website crawl.');
    } finally {
      setStartingCrawl(false);
    }
  };

  const handleCancelCrawl = async () => {
    if (!activeJob || cancellingCrawl) return;
    setCancellingCrawl(true);
    try {
      const res = await fetch('/api/crawl', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: activeJob.id, action: 'cancel' }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotify?.(data.error ?? 'Failed to cancel crawl.');
        return;
      }
      setActiveJob((prev) => (prev ? { ...prev, status: 'cancelled' } : prev));
      setHistory((prev) =>
        prev.map((j) => (j.id === activeJob.id ? { ...j, status: 'cancelled' } : j))
      );
      onNotify?.('Cancellation requested. Active pages stopped cleanly.');
    } catch {
      onNotify?.('Network error cancelling crawl.');
    } finally {
      setCancellingCrawl(false);
    }
  };

  const handleReanalyze = async () => {
    if (isReadOnlySample || !selectedJobId) return;
    setReanalyzing(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/seo/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: selectedJobId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error ?? 'Failed to re-analyze crawl.');
        return;
      }
      await loadLiveOverview();
      await loadJobDetails(selectedJobId);
      onNotify?.(
        `Re-analyzed ${site.domain}: ${data.findingsCount} findings (Score ${
          data.overallScoreOrNull !== null ? `${data.overallScoreOrNull}/100` : 'Not enough data'
        }).`
      );
    } catch {
      setErrorMsg('Network error re-running analyzer.');
    } finally {
      setReanalyzing(false);
    }
  };

  const handleRunComparison = async () => {
    if (!compareBaseJobId || !compareTargetJobId) {
      onNotify?.('Select two completed crawls to compare.');
      return;
    }
    if (compareBaseJobId === compareTargetJobId) {
      onNotify?.('Choose two different crawl runs to compare.');
      return;
    }
    setComparingCrawls(true);
    try {
      const res = await fetch(
        `/api/crawl/compare?websiteId=${encodeURIComponent(site.id)}&baseJobId=${encodeURIComponent(
          compareBaseJobId
        )}&compareJobId=${encodeURIComponent(compareTargetJobId)}`,
        { cache: 'no-store' }
      );
      const data = await res.json();
      if (!res.ok) {
        onNotify?.(data.error ?? 'Failed to compare crawl runs.');
        return;
      }
      setCompareResult(data.comparison ?? null);
    } catch {
      onNotify?.('Network error comparing crawl runs.');
    } finally {
      setComparingCrawls(false);
    }
  };

  const handleUpdateFindingStatus = async (
    findingId: string,
    status: 'open' | 'queued' | 'resolved' | 'dismissed'
  ) => {
    try {
      const res = await fetch('/api/seo/findings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ findingId, status }),
      });
      if (!res.ok) {
        const d = await res.json();
        onNotify?.(d.error ?? 'Failed to update finding.');
        return;
      }
      setFindings((prev) => prev.map((f) => (f.id === findingId ? { ...f, status } : f)));
      if (selectedFinding?.id === findingId) {
        setSelectedFinding({ ...selectedFinding, status });
      }
      onNotify?.(`Finding marked as ${status}.`);
    } catch {
      onNotify?.('Network error updating finding status.');
    }
  };

  const handleRecommendationAction = async (
    recId: string,
    payload: {
      action?: 'approve' | 'reject' | 'mark_manual_done' | 'verify_via_crawl';
      status?: 'pending' | 'approved' | 'dismissed' | 'completed';
      rejectedReason?: string;
    }
  ) => {
    try {
      const res = await fetch(`/api/recommendations/${encodeURIComponent(recId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await res.json();
      if (!res.ok) {
        onNotify?.(d.error ?? 'Failed to update recommendation.');
        return;
      }
      if (d.recommendation) {
        setRecommendations((prev) =>
          prev.map((r) => (r.id === recId ? { ...r, ...d.recommendation } : r))
        );
      }
      setRejectingRecId(null);
      setRejectReasonText('');
      onNotify?.(d.message ?? `Recommendation updated (${d.recommendation?.status ?? 'done'}).`);
    } catch {
      onNotify?.('Network error updating recommendation.');
    }
  };

  const handleQueueLiveFinding = (finding: LiveSeoFinding) => {
    const newId = `ap-seo-${Date.now().toString().slice(-4)}`;
    onQueueFix({
      id: newId,
      code: `#${newId.toUpperCase()}`,
      siteId: site.id,
      status: 'Awaiting Approval',
      category: `SEO • ${finding.category}`,
      impact:
        finding.severity === 'Critical' || finding.severity === 'High'
          ? 'High Impact'
          : 'Medium Impact',
      confidence: finding.confidence,
      title: `${finding.title}${finding.affected_url ? ` on ${finding.affected_url}` : ''}`,
      inspectorTitle: finding.title,
      description: finding.recommended_fix,
      target: finding.affected_url ?? `https://${site.domain}/`,
      evidence: finding.evidence.length > 0 ? finding.evidence : [finding.description],
      diff: [
        `- <!-- Finding: ${finding.rule_id} (${finding.severity}) -->`,
        `+ <!-- Recommended fix: ${finding.recommended_fix} -->`,
      ],
    });
  };

  const handleStageRecommendation = (rec: LiveRecommendation) => {
    const newId = `ap-rec-${Date.now().toString().slice(-4)}`;
    onQueueFix({
      id: newId,
      code: `#${newId.toUpperCase()}`,
      siteId: site.id,
      status: 'Awaiting Approval',
      category: `SEO • ${rec.engine}`,
      impact:
        rec.severity === 'Critical' || rec.severity === 'High'
          ? 'High Impact'
          : 'Medium Impact',
      confidence: rec.confidence,
      title: rec.title,
      inspectorTitle: rec.title,
      description: rec.suggested_action ?? rec.summary,
      target: rec.affected_pages[0] ?? `https://${site.domain}/`,
      evidence: rec.evidence.length > 0 ? rec.evidence : [rec.summary],
      diff: [
        `- <!-- Current issue: ${rec.problem ?? rec.summary} -->`,
        `+ <!-- Action: ${rec.suggested_action ?? rec.implementation_guidance ?? rec.summary} -->`,
      ],
    });
  };

  // Sample mode filtered pages
  const filteredSamplePages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return TECHNICAL_PAGES.filter((p) => {
      if (sampleSeverityFilter !== 'All' && p.severity !== sampleSeverityFilter) return false;
      if (!q) return true;
      return p.url.toLowerCase().includes(q) || p.schemaStatus.toLowerCase().includes(q);
    });
  }, [sampleSeverityFilter, searchQuery]);

  // ============================================================================
  // RENDER READ-ONLY SAMPLE PREVIEW MODE
  // ============================================================================
  if (isReadOnlySample) {
    return (
      <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
              <span>Growth Engines</span>
              <FigmaIcon name="chevron" size={11} />
              <span>SEO Engine</span>
            </div>
            <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
              SEO Engine
            </h1>
            <p className="mt-1 text-[13px] text-[var(--muted)]">
              Technical health, indexing, metadata, and crawl diagnostics for{' '}
              <span className="font-mono text-[var(--text)]">{site.domain}</span>.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleStartLiveCrawl}
              className="h-9 px-3.5 rounded-[9px] rp-btn-secondary inline-flex items-center gap-2 text-[12px] font-semibold whitespace-nowrap"
            >
              <FigmaIcon name="refresh" size={14} />
              <span>Sign in to Crawl</span>
            </button>
            <button
              type="button"
              onClick={onOpenAutoPilot}
              className="h-9 px-4 rounded-[9px] rp-btn-primary inline-flex items-center gap-2 text-[12px] font-semibold whitespace-nowrap"
            >
              <FigmaIcon name="bolt" size={14} />
              <span>Open AutoPilot</span>
            </button>
          </div>
        </div>

        <EngineHeaderBanner
          icon="chart"
          kicker="Organic Search Intelligence • Sample Preview"
          title={`Sample diagnostics for ${site.domain}`}
          subtitle="Read-only representative sample dataset · Sign in to crawl live websites"
          isLiveConnected={false}
        />

        <section className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {[
            { label: 'Technical Health', val: site.kpis.technicalHealth.value, delta: site.kpis.technicalHealth.delta, bars: [52, 68, 64, 78, 84, 88, 90, 92] },
            { label: 'Indexable Pages', val: '98.5%', delta: 'Sample Data', bars: [70, 74, 80, 86, 88, 92, 95, 98] },
            { label: 'Open Crawl Issues', val: '5', delta: '2 Critical · 2 Warning (Sample)', bars: [88, 72, 65, 58, 49, 44, 38, 30], warn: true },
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
              <div className="absolute right-4 bottom-4 w-[40%]">
                <MiniBarsChart heights={stat.bars} className="h-[52px]" />
              </div>
            </article>
          ))}
        </section>

        <div className="glass-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">90 DAY TREND</span>
              <h2 className="text-[15px] font-semibold text-[var(--text)]">Organic visibility trajectory</h2>
            </div>
            <span className="text-[11px] text-[var(--muted)]">Sample Baseline</span>
          </div>
          <MiniLineChart className="w-full h-[120px]" gradientId="seoTrendFill" />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-[10px] border border-[var(--line)] bg-[var(--glass)]">
            {[
              { id: 'pages', label: 'Crawled Pages' },
              { id: 'cwv', label: 'Core Web Vitals (Sample)' },
              { id: 'schema', label: 'Metadata & Schema' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSampleTab(tab.id as 'pages' | 'cwv' | 'schema')}
                className={`px-3 py-1.5 rounded-[7px] text-[12px] font-medium transition-colors whitespace-nowrap ${
                  sampleTab === tab.id ? 'bg-[#5278ff] text-white' : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            {(['All', 'Critical', 'Warning', 'Healthy'] as const).map((sev) => (
              <button
                key={sev}
                type="button"
                onClick={() => setSampleSeverityFilter(sev)}
                className={`px-3 py-1.5 rounded-lg text-[11.5px] font-medium border transition-colors whitespace-nowrap ${
                  sampleSeverityFilter === sev
                    ? 'bg-[rgba(82,120,255,0.16)] border-[#5278ff] text-[var(--text)]'
                    : 'bg-[var(--glass)] border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {sev}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-8 glass-card overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                  <th className="px-4 py-3 font-medium">URL</th>
                  <th className="px-4 py-3 font-medium">
                    {sampleTab === 'cwv' ? 'LCP / CLS / INP' : sampleTab === 'schema' ? 'Title Len' : 'HTTP'}
                  </th>
                  <th className="px-4 py-3 font-medium">Schema</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {filteredSamplePages.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => setSelectedSamplePage(row)}
                    className={`cursor-pointer transition-colors hover:bg-[var(--glass-hover)] ${
                      selectedSamplePage?.id === row.id ? 'bg-[rgba(82,120,255,0.08)]' : ''
                    }`}
                  >
                    <td className="px-4 py-3 font-mono text-[12px] text-[var(--text)]">{row.url}</td>
                    <td className="px-4 py-3 font-mono text-[11.5px] text-[var(--muted)] tabular-nums">
                      {sampleTab === 'cwv'
                        ? `${row.lcp} / ${row.cls} / ${row.inp}`
                        : sampleTab === 'schema'
                        ? `${row.titleLength} chars`
                        : row.statusCode}
                    </td>
                    <td className="px-4 py-3 text-[12.5px] text-[var(--muted)]">{row.schemaStatus}</td>
                    <td className="px-4 py-3">
                      <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${SEVERITY_BADGE_MAP[row.severity]}`}>
                        {row.severity}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {selectedSamplePage && (
            <aside className="lg:col-span-4 glass-card p-5 flex flex-col gap-4 lg:sticky lg:top-[74px]">
              <div className="pb-3 border-b border-[var(--line)]">
                <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#8da6ff]">
                  SAMPLE URL INSPECTOR
                </span>
                <h2 className="mt-1 font-mono text-[14px] font-semibold text-[var(--text)] break-all">
                  {selectedSamplePage.url}
                </h2>
              </div>
              <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3.5">
                <span className="block text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text)] mb-1">
                  Sample Diagnosis
                </span>
                <p className="text-[12.5px] text-[var(--muted)] leading-relaxed">
                  {selectedSamplePage.recommendation}
                </p>
              </div>
            </aside>
          )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // RENDER AUTHENTICATED LIVE SEO ENGINE WORKSPACE
  // ============================================================================
  const isJobRunning = activeJob?.status === 'queued' || activeJob?.status === 'running';
  const totalIssuesCount = activeJob
    ? activeJob.critical_count + activeJob.high_count + activeJob.medium_count + activeJob.low_count
    : 0;
  const indexableCount = pages.filter((p) => p.is_indexable).length;
  const indexablePct =
    pages.length > 0 ? `${Math.round((indexableCount / pages.length) * 100)}%` : activeJob ? '—' : 'Pending';
  const progressPct = activeJob
    ? Math.min(
        100,
        Math.round(
          (activeJob.pages_crawled / Math.max(1, activeJob.pages_discovered || maxPages)) * 100
        )
      )
    : 0;

  const completedHistory = history.filter((j) => j.status === 'completed');
  const categoryScores = activeJob?.category_scores_json;
  const statusDist = activeJob?.status_distribution_json;

  const techScoreDisplay =
    activeJob?.technical_score !== null && activeJob?.technical_score !== undefined
      ? `${activeJob.technical_score}/100`
      : activeJob && activeJob.status === 'completed'
      ? 'Not enough data'
      : 'Not Crawled';

  return (
    <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
            <span>Growth Engines</span>
            <FigmaIcon name="chevron" size={11} />
            <span>SEO Engine</span>
            <span
              className={`ml-2 px-2 py-0.5 rounded text-[9.5px] font-semibold uppercase tracking-normal ${
                site.verificationStatus === 'verified'
                  ? 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]'
                  : 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]'
              }`}
            >
              {site.verificationStatus === 'verified' ? 'Domain Verified' : 'Domain Unverified'}
            </span>
          </div>
          <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
            SEO Engine
          </h1>
          <p className="mt-1 text-[13px] text-[var(--muted)]">
            Live SSRF-hardened website crawl, robots.txt &amp; sitemap validation, and crawl diff diagnostics for{' '}
            <span className="font-mono text-[var(--text)]">{site.domain}</span>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {history.length > 0 && (
            <select
              aria-label="Select crawl job history"
              value={selectedJobId}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedJobId(nextId);
                const found = history.find((h) => h.id === nextId) ?? null;
                setActiveJob(found);
                setFindingsPage(1);
                setPagesPage(1);
              }}
              className="h-9 px-2.5 rounded-[9px] border border-[var(--line)] bg-[var(--glass)] text-[12px] text-[var(--text)] focus:outline-none"
            >
              {history.map((h) => (
                <option key={h.id} value={h.id}>
                  {new Date(h.created_at).toLocaleDateString()} · {h.status} ({h.pages_crawled}p)
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            disabled={reanalyzing || !selectedJobId || isJobRunning}
            onClick={handleReanalyze}
            className="h-9 px-3 rounded-[9px] rp-btn-secondary inline-flex items-center gap-1.5 text-[12px] font-medium whitespace-nowrap disabled:opacity-50"
          >
            <FigmaIcon name="refresh" size={13} />
            <span>{reanalyzing ? 'Analyzing...' : 'Re-run Analyzer'}</span>
          </button>
          <button
            type="button"
            onClick={() => setConfigOpen((prev) => !prev)}
            className="h-9 px-3 rounded-[9px] rp-btn-secondary inline-flex items-center gap-1.5 text-[12px] font-medium whitespace-nowrap"
          >
            <FigmaIcon name="settings" size={13} />
            <span>Crawl Config</span>
          </button>
          <button
            type="button"
            disabled={startingCrawl || isJobRunning}
            onClick={handleStartLiveCrawl}
            className="h-9 px-4 rounded-[9px] rp-btn-primary inline-flex items-center gap-2 text-[12px] font-semibold whitespace-nowrap disabled:opacity-60"
          >
            <FigmaIcon name="bolt" size={14} />
            <span>{startingCrawl ? 'Starting...' : isJobRunning ? 'Crawling...' : 'Start Live Crawl'}</span>
          </button>
        </div>
      </div>

      {/* Crawl Configuration Drawer */}
      {configOpen && (
        <section className="glass-card p-5 border border-[rgba(82,120,255,0.3)] flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[14px] font-semibold text-[var(--text)]">
                Live Crawler Configuration ({site.domain})
              </h2>
              <p className="text-[12px] text-[var(--muted)]">
                Plan limit: {organizationPagesLimit} pages/month · Private IPs, localhost, and non-standard ports are blocked by SSRF guard.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setConfigOpen(false)}
              className="text-[var(--muted)] hover:text-[var(--text)]"
            >
              <FigmaIcon name="close" size={16} />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
              <span>Max Pages (1–100)</span>
              <input
                type="number"
                min={1}
                max={Math.min(100, organizationPagesLimit || 100)}
                value={maxPages}
                onChange={(e) => setMaxPages(Number(e.target.value) || 25)}
                className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[var(--text)] font-mono"
              />
            </label>
            <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
              <span>Max Depth (1–5)</span>
              <input
                type="number"
                min={1}
                max={5}
                value={maxDepth}
                onChange={(e) => setMaxDepth(Number(e.target.value) || 3)}
                className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[var(--text)] font-mono"
              />
            </label>
            <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
              <span>Timeout (ms)</span>
              <input
                type="number"
                min={2000}
                max={15000}
                step={1000}
                value={timeoutMs}
                onChange={(e) => setTimeoutMs(Number(e.target.value) || 8000)}
                className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[var(--text)] font-mono"
              />
            </label>
            <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
              <span>Crawler User-Agent</span>
              <input
                type="text"
                value={userAgent}
                onChange={(e) => setUserAgent(e.target.value)}
                className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[var(--text)] font-mono text-[11px]"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-4 text-[12px] text-[var(--text)]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={respectRobotsTxt}
                  onChange={(e) => setRespectRobotsTxt(e.target.checked)}
                />
                <span>Respect robots.txt Disallow &amp; Crawl-delay</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={checkExternalLinks}
                  onChange={(e) => setCheckExternalLinks(e.target.checked)}
                />
                <span>Verify sample external links (HEAD)</span>
              </label>
            </div>
            <button
              type="button"
              disabled={startingCrawl || isJobRunning}
              onClick={handleStartLiveCrawl}
              className="h-9 px-4 rounded-[9px] rp-btn-primary text-[12px] font-semibold"
            >
              Launch Live Crawl
            </button>
          </div>
        </section>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-[rgba(239,68,68,0.3)] bg-[rgba(239,68,68,0.08)] px-4 py-3 text-[12.5px] text-[#fca5a5] flex items-center justify-between gap-2">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-xs underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Active Live Crawl Progress Banner with Cooperative Cancel */}
      {isJobRunning && activeJob && (
        <div className="glass-card p-4 border border-[rgba(82,120,255,0.35)] flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
            <span className="font-semibold text-[var(--text)]">
              Crawl {activeJob.status === 'queued' ? 'Queued' : 'Running'}: {site.domain}
            </span>
            <div className="flex items-center gap-3">
              <span className="font-mono text-[#8da6ff] tabular-nums">
                {activeJob.pages_crawled} crawled · {activeJob.pages_discovered} discovered · {activeJob.errors_count} errors
              </span>
              <button
                type="button"
                disabled={cancellingCrawl}
                onClick={handleCancelCrawl}
                className="h-7 px-2.5 rounded-md border border-[rgba(239,68,68,0.4)] bg-[rgba(239,68,68,0.12)] text-[11px] font-semibold text-[#fca5a5] hover:bg-[rgba(239,68,68,0.2)] disabled:opacity-50"
              >
                {cancellingCrawl ? 'Cancelling...' : 'Cancel Crawl'}
              </button>
            </div>
          </div>
          <div className="h-2 rounded-full bg-[var(--line)] overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#5278ff] to-[#39cb70] transition-all duration-300"
              style={{ width: `${Math.max(8, progressPct)}%` }}
            />
          </div>
        </div>
      )}

      <EngineHeaderBanner
        icon="chart"
        kicker="Technical SEO & Crawl Diagnostics"
        title={
          activeJob
            ? `Live crawl diagnostics for ${site.domain} (${activeJob.status})`
            : `No live crawl run yet for ${site.domain}`
        }
        subtitle={
          activeJob
            ? `Score: ${techScoreDisplay} · ${activeJob.pages_crawled} pages crawled (${
                activeJob.pages_failed ?? 0
              } failed) · ${totalIssuesCount} findings${
                activeJob.duration_ms ? ` · ${(activeJob.duration_ms / 1000).toFixed(1)}s` : ''
              }`
            : 'Click "Start Live Crawl" to fetch robots.txt, sitemaps, and HTML pages.'
        }
        isLiveConnected={Boolean(activeJob && activeJob.status === 'completed')}
      />

      {/* 3-Column Stat Grid */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {[
          {
            label: 'Technical SEO Score',
            val: techScoreDisplay,
            delta: activeJob ? `${activeJob.pages_crawled} pages crawled` : 'Run first crawl',
            bars: [45, 58, 64, 72, 78, 84, 88, activeJob?.technical_score ?? 40],
          },
          {
            label: 'Indexable Pages (Page Slice)',
            val: indexablePct,
            delta: pages.length > 0 ? `${indexableCount} of ${pages.length} loaded pages indexable` : 'No pages loaded',
            bars: [60, 66, 72, 78, 82, 86, 90, 94],
          },
          {
            label: 'Open Crawl Findings',
            val: `${totalIssuesCount}`,
            delta: activeJob
              ? `${activeJob.critical_count} Critical · ${activeJob.high_count} High · ${activeJob.medium_count} Med`
              : '0 findings',
            bars: [88, 72, 65, 58, 49, 44, 38, 30],
            warn: totalIssuesCount > 0,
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
            <div className="absolute right-4 bottom-4 w-[40%]">
              <MiniBarsChart heights={stat.bars} className="h-[52px]" />
            </div>
          </article>
        ))}
      </section>

      {/* 6-Category Sub-Scores & HTTP Status Distribution Breakdown */}
      {(categoryScores || statusDist) && (
        <section className="glass-card p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
                SCORING METHODOLOGY &amp; CATEGORY BREAKDOWN
              </span>
              <h2 className="text-[14.5px] font-semibold text-[var(--text)]">
                Deterministic category scores &amp; HTTP status distribution
              </h2>
            </div>
            <span className="text-[11px] text-[var(--muted-2)]">
              On-site crawl heuristic only — does not measure Google rankings or PageRank.
            </span>
          </div>

          {categoryScores && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {[
                { label: 'Crawlability (20%)', val: categoryScores.crawlability },
                { label: 'Indexability (20%)', val: categoryScores.indexability },
                { label: 'Metadata (20%)', val: categoryScores.metadata },
                { label: 'Content Struct (15%)', val: categoryScores.contentStructure },
                { label: 'Internal Links (10%)', val: categoryScores.internalLinking },
                { label: 'Tech Health (15%)', val: categoryScores.technicalHealth },
              ].map((cat) => (
                <div key={cat.label} className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3">
                  <span className="block text-[10.5px] text-[var(--muted)]">{cat.label}</span>
                  <b className="mt-1 block font-mono text-[16px] text-[var(--text)] tabular-nums">
                    {cat.val !== null ? `${cat.val}/100` : 'Insufficient'}
                  </b>
                  <div className="mt-1.5 h-1.5 rounded-full bg-[var(--line)] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        (cat.val ?? 0) >= 80
                          ? 'bg-[#39cb70]'
                          : (cat.val ?? 0) >= 55
                          ? 'bg-[#fbbf24]'
                          : 'bg-[#f87171]'
                      }`}
                      style={{ width: `${cat.val ?? 0}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {statusDist && (
            <div className="flex flex-wrap items-center gap-3 text-[11.5px] font-mono text-[var(--muted)] pt-2 border-t border-[var(--line)]">
              <span className="text-[#4ade80]">2xx OK: {statusDist.status2xx}</span>
              <span className="text-[#93c5fd]">3xx Redirect: {statusDist.status3xx}</span>
              <span className="text-[#fbbf24]">4xx Client Err: {statusDist.status4xx}</span>
              <span className="text-[#fca5a5]">5xx Server Err: {statusDist.status5xx}</span>
              <span className="text-[#fca5a5]">Transport/Timeout (0): {statusDist.transportError}</span>
              <span className="text-[var(--muted-2)]">Robots Blocked: {statusDist.blockedByRobots}</span>
            </div>
          )}
        </section>
      )}

      {!activeJob && !loadingOverview ? (
        <EmptyStateCard
          icon="troubleshoot"
          title={`No crawl results yet for ${site.domain}`}
          description="Launch your first live website crawl to inspect real HTTP status codes, indexability directives, broken links, robots.txt, XML sitemaps, and deterministic SEO recommendations."
          actionLabel="Start Live Crawl"
          onAction={handleStartLiveCrawl}
        />
      ) : (
        <>
          {/* Sub-Tabs & Severity Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-[10px] border border-[var(--line)] bg-[var(--glass)]">
              {[
                { id: 'findings', label: `Findings (${findingsTotal})` },
                { id: 'pages', label: `Crawled Pages (${pagesTotal})` },
                { id: 'robots-sitemap', label: 'Robots & Sitemaps' },
                { id: 'recommendations', label: `Recommendations (${recommendations.length})` },
                { id: 'compare', label: 'Compare Crawls' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLiveTab(tab.id as typeof liveTab)}
                  className={`px-3 py-1.5 rounded-[7px] text-[12px] font-medium transition-colors whitespace-nowrap ${
                    liveTab === tab.id ? 'bg-[#5278ff] text-white' : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {liveTab === 'findings' && (
              <div className="flex flex-wrap items-center gap-1.5">
                {(['All', 'Critical', 'High', 'Medium', 'Low'] as const).map((sev) => (
                  <button
                    key={sev}
                    type="button"
                    onClick={() => {
                      setSeverityFilter(sev);
                      setFindingsPage(1);
                    }}
                    className={`px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium border transition-colors whitespace-nowrap ${
                      severityFilter === sev
                        ? 'bg-[rgba(82,120,255,0.16)] border-[#5278ff] text-[var(--text)]'
                        : 'bg-[var(--glass)] border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {sev}
                  </button>
                ))}
                <select
                  aria-label="Filter findings by category"
                  value={categoryFilter}
                  onChange={(e) => {
                    setCategoryFilter(e.target.value);
                    setFindingsPage(1);
                  }}
                  className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[11.5px] text-[var(--text)]"
                >
                  <option value="All">All Categories</option>
                  <option value="content">Content &amp; Meta</option>
                  <option value="indexability">Indexability</option>
                  <option value="links">Links</option>
                  <option value="images">Images</option>
                  <option value="technical">Technical</option>
                  <option value="performance">Performance Signals</option>
                  <option value="robots_sitemap">Robots &amp; Sitemaps</option>
                </select>
              </div>
            )}
          </div>

          {loadingOverview || loadingList ? (
            <TableSkeleton rows={5} cols={4} />
          ) : liveTab === 'findings' ? (
            findings.length === 0 ? (
              <EmptyStateCard
                icon="check_circle"
                title="No SEO findings match these filters"
                description="Reset filters or run a fresh crawl to inspect other categories."
                actionLabel="Reset Filters"
                onAction={() => {
                  setSeverityFilter('All');
                  setCategoryFilter('All');
                  setFindingsPage(1);
                }}
              />
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                <div className="lg:col-span-8 glass-card overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                        <th className="px-4 py-3 font-medium">Finding</th>
                        <th className="px-4 py-3 font-medium">Category</th>
                        <th className="px-4 py-3 font-medium">Severity</th>
                        <th className="px-4 py-3 font-medium">Verification &amp; State</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line)]">
                      {findings.map((f) => {
                        const vBadge = verificationStatusBadge(f.verification_status);
                        return (
                          <tr
                            key={f.id}
                            onClick={() => setSelectedFinding(f)}
                            className={`cursor-pointer transition-colors hover:bg-[var(--glass-hover)] ${
                              selectedFinding?.id === f.id ? 'bg-[rgba(82,120,255,0.08)]' : ''
                            }`}
                          >
                            <td className="px-4 py-3">
                              <b className="block text-[12.5px] font-medium text-[var(--text)]">{f.title}</b>
                              <span className="font-mono text-[11px] text-[var(--muted-2)] break-all">
                                {f.affected_url ?? site.domain}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-[11.5px] capitalize text-[var(--muted)]">
                              {f.category.replace('_', ' ')}
                            </td>
                            <td className="px-4 py-3">
                              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${SEVERITY_BADGE_MAP[f.severity] ?? SEVERITY_BADGE_MAP.Medium}`}>
                                {f.severity}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-[11.5px] capitalize text-[var(--muted)]">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span>{f.status}</span>
                                {vBadge && (
                                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${vBadge.cls}`}>
                                    {vBadge.label}
                                  </span>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {findingsTotal > pageSize && (
                    <div className="px-4 py-3 border-t border-[var(--line)] flex items-center justify-between text-[12px] text-[var(--muted)]">
                      <span>
                        Page {findingsPage} of {Math.ceil(findingsTotal / pageSize)} ({findingsTotal} findings)
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={findingsPage <= 1}
                          onClick={() => setFindingsPage((p) => Math.max(1, p - 1))}
                          className="px-2.5 py-1 rounded border border-[var(--line)] disabled:opacity-40"
                        >
                          Prev
                        </button>
                        <button
                          type="button"
                          disabled={findingsPage * pageSize >= findingsTotal}
                          onClick={() => setFindingsPage((p) => p + 1)}
                          className="px-2.5 py-1 rounded border border-[var(--line)] disabled:opacity-40"
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {selectedFinding && (
                  <aside className="lg:col-span-4 glass-card p-5 flex flex-col gap-3.5 lg:sticky lg:top-[74px]">
                    <div className="pb-3 border-b border-[var(--line)]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#8da6ff]">
                          {selectedFinding.rule_id}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium ${SEVERITY_BADGE_MAP[selectedFinding.severity] ?? ''}`}>
                          {selectedFinding.severity}
                        </span>
                      </div>
                      <h2 className="mt-1.5 text-[14px] font-semibold text-[var(--text)]">
                        {selectedFinding.title}
                      </h2>
                      {selectedFinding.affected_url && (
                        <p className="mt-1 font-mono text-[11px] text-[var(--muted)] break-all">
                          {selectedFinding.affected_url}
                        </p>
                      )}
                    </div>

                    <p className="text-[12.5px] text-[var(--muted)] leading-relaxed">
                      {selectedFinding.description}
                    </p>

                    {selectedFinding.evidence?.length > 0 && (
                      <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3">
                        <span className="block text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--text)] mb-1">
                          Measured Evidence
                        </span>
                        <ul className="text-[11.5px] font-mono text-[var(--muted)] flex flex-col gap-1 break-all">
                          {selectedFinding.evidence.map((ev, i) => (
                            <li key={i}>• {ev}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="rounded-lg border border-[rgba(82,120,255,0.25)] bg-[rgba(82,120,255,0.06)] p-3">
                      <span className="block text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#8da6ff] mb-1">
                        Recommended Fix
                      </span>
                      <p className="text-[12px] text-[var(--text)] leading-relaxed">
                        {selectedFinding.recommended_fix}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleUpdateFindingStatus(selectedFinding.id, 'resolved')}
                        className="flex-1 h-8 px-2.5 rounded-lg rp-btn-secondary text-[11.5px] font-medium"
                      >
                        Mark Resolved
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUpdateFindingStatus(selectedFinding.id, 'dismissed')}
                        className="flex-1 h-8 px-2.5 rounded-lg rp-btn-secondary text-[11.5px] font-medium"
                      >
                        Dismiss
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleQueueLiveFinding(selectedFinding)}
                      className="w-full h-9 rounded-[9px] rp-btn-primary inline-flex items-center justify-center gap-2 text-[12px] font-semibold"
                    >
                      <FigmaIcon name="bolt" size={14} />
                      <span>Stage Draft in AutoPilot</span>
                    </button>
                  </aside>
                )}
              </div>
            )
          ) : liveTab === 'pages' ? (
            pages.length === 0 ? (
              <EmptyStateCard
                icon="troubleshoot"
                title="No crawled pages recorded for this job"
                description="Start a live crawl or adjust your search query."
                actionLabel="Start Live Crawl"
                onAction={handleStartLiveCrawl}
              />
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                <div className="lg:col-span-8 glass-card overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                        <th className="px-4 py-3 font-medium">URL</th>
                        <th className="px-4 py-3 font-medium">HTTP</th>
                        <th className="px-4 py-3 font-medium">TTFB</th>
                        <th className="px-4 py-3 font-medium">Indexable</th>
                        <th className="px-4 py-3 font-medium">Schema</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line)]">
                      {pages.map((p) => (
                        <tr
                          key={p.id}
                          onClick={() => setSelectedLivePage(p)}
                          className={`cursor-pointer transition-colors hover:bg-[var(--glass-hover)] ${
                            selectedLivePage?.id === p.id ? 'bg-[rgba(82,120,255,0.08)]' : ''
                          }`}
                        >
                          <td className="px-4 py-3 font-mono text-[11.5px] text-[var(--text)] break-all">
                            {p.url}
                          </td>
                          <td className="px-4 py-3 font-mono text-[12px] tabular-nums text-[var(--muted)]">
                            {p.blocked_by_robots ? 'Robots' : p.http_status}
                          </td>
                          <td className="px-4 py-3 font-mono text-[11.5px] tabular-nums text-[var(--muted)]">
                            {p.response_time_ms !== null ? `${p.response_time_ms} ms` : '—'}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                                p.is_indexable
                                  ? 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]'
                                  : 'bg-[rgba(239,68,68,0.14)] text-[#fca5a5]'
                              }`}
                            >
                              {p.is_indexable ? 'Indexable' : p.blocked_by_robots ? 'Blocked' : 'Noindex'}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-[11.5px] text-[var(--muted)]">
                            {p.schema_types.length > 0 ? p.schema_types.join(', ') : 'None'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {pagesTotal > pageSize && (
                    <div className="px-4 py-3 border-t border-[var(--line)] flex items-center justify-between text-[12px] text-[var(--muted)]">
                      <span>
                        Page {pagesPage} of {Math.ceil(pagesTotal / pageSize)} ({pagesTotal} pages)
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={pagesPage <= 1}
                          onClick={() => setPagesPage((p) => Math.max(1, p - 1))}
                          className="px-2.5 py-1 rounded border border-[var(--line)] disabled:opacity-40"
                        >
                          Prev
                        </button>
                        <button
                          type="button"
                          disabled={pagesPage * pageSize >= pagesTotal}
                          onClick={() => setPagesPage((p) => p + 1)}
                          className="px-2.5 py-1 rounded border border-[var(--line)] disabled:opacity-40"
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {selectedLivePage && (
                  <aside className="lg:col-span-4 glass-card p-5 flex flex-col gap-3.5 lg:sticky lg:top-[74px]">
                    <div className="pb-3 border-b border-[var(--line)]">
                      <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#8da6ff]">
                        LIVE PAGE SIGNALS
                      </span>
                      <h2 className="mt-1 font-mono text-[13px] font-semibold text-[var(--text)] break-all">
                        {selectedLivePage.url}
                      </h2>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center">
                      {[
                        { k: 'Response', v: selectedLivePage.response_time_ms ? `${selectedLivePage.response_time_ms}ms` : '—' },
                        { k: 'HTML Size', v: selectedLivePage.html_size_bytes ? `${Math.round(selectedLivePage.html_size_bytes / 1024)}KB` : '—' },
                        { k: 'Words', v: `${selectedLivePage.word_count}` },
                      ].map((m) => (
                        <div key={m.k} className="p-2 rounded-lg border border-[var(--line)] bg-[var(--glass)]">
                          <span className="block text-[10px] uppercase text-[var(--muted-2)]">{m.k}</span>
                          <span className="font-mono text-[12.5px] font-semibold text-[var(--text)] tabular-nums">
                            {m.v}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="text-[12px] text-[var(--muted)] flex flex-col gap-1.5">
                      <div>
                        <strong className="text-[var(--text)]">Title ({selectedLivePage.title?.length ?? 0}):</strong>{' '}
                        {selectedLivePage.title ?? 'Missing'}
                      </div>
                      <div>
                        <strong className="text-[var(--text)]">Meta Desc ({selectedLivePage.meta_description?.length ?? 0}):</strong>{' '}
                        {selectedLivePage.meta_description ?? 'Missing'}
                      </div>
                      <div>
                        <strong className="text-[var(--text)]">Canonical:</strong>{' '}
                        <span className="font-mono text-[11px] break-all">
                          {selectedLivePage.canonical_url ?? 'Missing'}
                        </span>
                      </div>
                      <div>
                        <strong className="text-[var(--text)]">Links:</strong>{' '}
                        {selectedLivePage.internal_links_count} out int · {selectedLivePage.incoming_internal_links} in int · {selectedLivePage.external_links_count} ext
                      </div>
                      <div>
                        <strong className="text-[var(--text)]">Images:</strong>{' '}
                        {selectedLivePage.images_total} total ({selectedLivePage.images_missing_alt} missing alt)
                      </div>
                    </div>

                    <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-2.5 text-[11px] text-[var(--muted-2)]">
                      Core Web Vitals (LCP / CLS / INP) are left unmeasured during HTML crawls and require PageSpeed Insights / CrUX integration.
                    </div>
                  </aside>
                )}
              </div>
            )
          ) : liveTab === 'robots-sitemap' ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              <div className="lg:col-span-6 glass-card p-5 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--muted-2)]">
                      ROBOTS.TXT ANALYZER
                    </span>
                    <h2 className="text-[15px] font-semibold text-[var(--text)]">
                      {robotsAnalysis?.robots_url ?? `https://${site.domain}/robots.txt`}
                    </h2>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                      robotsAnalysis?.found
                        ? 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]'
                        : 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]'
                    }`}
                  >
                    HTTP {robotsAnalysis?.fetch_status ?? '—'}
                  </span>
                </div>

                {robotsAnalysis?.parse_errors?.length ? (
                  <div className="rounded-lg border border-[rgba(245,158,11,0.3)] bg-[rgba(245,158,11,0.08)] p-3 text-[12px] text-[#fbbf24]">
                    {robotsAnalysis.parse_errors.map((err, i) => (
                      <div key={i}>• {err}</div>
                    ))}
                  </div>
                ) : null}

                <pre className="rounded-lg border border-[var(--line)] bg-[#060913] text-[#e2e8f0] p-3.5 font-mono text-[11px] overflow-x-auto max-h-[340px] leading-relaxed">
                  <code>
                    {robotsAnalysis?.raw_content ||
                      'No robots.txt content fetched (HTTP 404 or crawl pending).'}
                  </code>
                </pre>
              </div>

              <div className="lg:col-span-6 glass-card p-5 flex flex-col gap-3">
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--muted-2)]">
                    XML SITEMAP ANALYZER
                  </span>
                  <h2 className="text-[15px] font-semibold text-[var(--text)]">
                    Discovered Sitemaps ({sitemapAnalyses.length})
                  </h2>
                </div>

                {sitemapAnalyses.length === 0 ? (
                  <p className="text-[12.5px] text-[var(--muted)]">
                    No XML sitemap data recorded for this crawl yet.
                  </p>
                ) : (
                  <div className="flex flex-col gap-3">
                    {sitemapAnalyses.map((sm) => (
                      <div key={sm.id} className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3.5 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11.5px] text-[var(--text)] break-all">
                            {sm.sitemap_url}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium shrink-0 ${
                              sm.valid
                                ? 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]'
                                : 'bg-[rgba(239,68,68,0.14)] text-[#fca5a5]'
                            }`}
                          >
                            {sm.valid ? `Valid (${sm.sitemap_type})` : `Invalid (HTTP ${sm.fetch_status})`}
                          </span>
                        </div>
                        <div className="text-[11.5px] text-[var(--muted)]">
                          URLs: {sm.total_urls} · Not yet crawled: {sm.missing_from_crawl_count}
                        </div>
                        {sm.errors?.length > 0 && (
                          <div className="text-[11px] text-[#fca5a5]">
                            {sm.errors.join(' · ')}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : liveTab === 'compare' ? (
            <div className="glass-card p-5 flex flex-col gap-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
                    RE-CRAWL VERIFICATION &amp; CRAWL DIFF
                  </span>
                  <h2 className="mt-1 text-[15px] font-semibold text-[var(--text)]">
                    Compare two completed crawl runs
                  </h2>
                  <p className="text-[12px] text-[var(--muted)]">
                    Prior findings are only marked Verified Resolved when their URL was cleanly inspected in the later crawl without HTTP 0, 5xx, or robots blocks.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Baseline crawl"
                    value={compareBaseJobId}
                    onChange={(e) => setCompareBaseJobId(e.target.value)}
                    className="h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12px] text-[var(--text)]"
                  >
                    <option value="">Baseline crawl...</option>
                    {completedHistory.map((h) => (
                      <option key={h.id} value={h.id}>
                        {new Date(h.created_at).toLocaleString()} ({h.pages_crawled}p, {h.technical_score ?? 'N/A'}/100)
                      </option>
                    ))}
                  </select>
                  <span className="text-[12px] text-[var(--muted)]">vs</span>
                  <select
                    aria-label="Comparison crawl"
                    value={compareTargetJobId}
                    onChange={(e) => setCompareTargetJobId(e.target.value)}
                    className="h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12px] text-[var(--text)]"
                  >
                    <option value="">Latest crawl...</option>
                    {completedHistory.map((h) => (
                      <option key={h.id} value={h.id}>
                        {new Date(h.created_at).toLocaleString()} ({h.pages_crawled}p, {h.technical_score ?? 'N/A'}/100)
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={comparingCrawls || completedHistory.length < 2}
                    onClick={handleRunComparison}
                    className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold disabled:opacity-50"
                  >
                    {comparingCrawls ? 'Comparing...' : 'Run Comparison'}
                  </button>
                </div>
              </div>

              {completedHistory.length < 2 ? (
                <div className="p-4 rounded-xl border border-dashed border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--muted)]">
                  At least two completed crawls are required to run a before/after comparison. Run another crawl after deploying fixes.
                </div>
              ) : compareResult ? (
                <div className="flex flex-col gap-4">
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                    {[
                      {
                        label: 'Score Delta',
                        val:
                          compareResult.scoreDelta !== null
                            ? `${compareResult.scoreDelta >= 0 ? '+' : ''}${compareResult.scoreDelta} pts`
                            : 'N/A',
                      },
                      {
                        label: 'Pages Delta',
                        val: `${compareResult.pagesDelta >= 0 ? '+' : ''}${compareResult.pagesDelta}`,
                      },
                      { label: 'Verified Resolved', val: `${compareResult.summary.resolvedCount}` },
                      { label: 'Newly Discovered', val: `${compareResult.summary.newlyDiscoveredCount}` },
                      { label: 'Persisting Open', val: `${compareResult.summary.persistingCount}` },
                      { label: 'Uninspected', val: `${compareResult.summary.uninspectedCount}` },
                    ].map((stat) => (
                      <div key={stat.label} className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3">
                        <span className="block text-[10.5px] text-[var(--muted-2)]">{stat.label}</span>
                        <b className="mt-1 block font-mono text-[16px] text-[var(--text)]">{stat.val}</b>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    <div className="rounded-xl border border-[var(--line)] bg-[var(--glass)] p-4">
                      <h3 className="text-[13px] font-semibold text-[#4ade80] mb-2">
                        Verified Resolved ({compareResult.resolved.length})
                      </h3>
                      {compareResult.resolved.length === 0 ? (
                        <p className="text-[12px] text-[var(--muted)]">No cleanly verified resolved findings between these runs.</p>
                      ) : (
                        <ul className="flex flex-col gap-2 text-[12px]">
                          {compareResult.resolved.map((f, idx) => (
                            <li key={`${f.rule_id}-${idx}`} className="border-b border-[var(--line)] pb-1.5 last:border-b-0">
                              <b className="text-[var(--text)]">{f.title}</b>
                              <span className="block font-mono text-[11px] text-[var(--muted-2)]">
                                {f.affected_url ?? site.domain}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="rounded-xl border border-[var(--line)] bg-[var(--glass)] p-4">
                      <h3 className="text-[13px] font-semibold text-[#fca5a5] mb-2">
                        Newly Discovered ({compareResult.newlyDiscovered.length})
                      </h3>
                      {compareResult.newlyDiscovered.length === 0 ? (
                        <p className="text-[12px] text-[var(--muted)]">No new issues introduced in the comparison crawl.</p>
                      ) : (
                        <ul className="flex flex-col gap-2 text-[12px]">
                          {compareResult.newlyDiscovered.map((f, idx) => (
                            <li key={`${f.rule_id}-${idx}`} className="border-b border-[var(--line)] pb-1.5 last:border-b-0">
                              <b className="text-[var(--text)]">{f.title}</b>
                              <span className="block font-mono text-[11px] text-[var(--muted-2)]">
                                {f.affected_url ?? site.domain}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="rounded-xl border border-[var(--line)] bg-[var(--glass)] p-4">
                      <h3 className="text-[13px] font-semibold text-[#fbbf24] mb-2">
                        Persisting Findings ({compareResult.persisting.length})
                      </h3>
                      {compareResult.persisting.length === 0 ? (
                        <p className="text-[12px] text-[var(--muted)]">No persisting findings.</p>
                      ) : (
                        <ul className="flex flex-col gap-2 text-[12px]">
                          {compareResult.persisting.slice(0, 12).map((f, idx) => (
                            <li key={`${f.rule_id}-${idx}`} className="border-b border-[var(--line)] pb-1.5 last:border-b-0">
                              <b className="text-[var(--text)]">{f.title}</b>
                              <span className="block font-mono text-[11px] text-[var(--muted-2)]">
                                {f.affected_url ?? site.domain}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="rounded-xl border border-[var(--line)] bg-[var(--glass)] p-4">
                      <h3 className="text-[13px] font-semibold text-[#cbd5e1] mb-2">
                        Uninspected in Later Crawl ({compareResult.uninspected.length})
                      </h3>
                      {compareResult.uninspected.length === 0 ? (
                        <p className="text-[12px] text-[var(--muted)]">All prior affected URLs were cleanly re-inspected.</p>
                      ) : (
                        <ul className="flex flex-col gap-2 text-[12px]">
                          {compareResult.uninspected.map((f, idx) => (
                            <li key={`${f.rule_id}-${idx}`} className="border-b border-[var(--line)] pb-1.5 last:border-b-0">
                              <b className="text-[var(--text)]">{f.title}</b>
                              <span className="block font-mono text-[11px] text-[var(--muted-2)]">
                                {f.affected_url ?? site.domain}
                              </span>
                              <span className="block text-[11px] text-[#fbbf24]">
                                Reason: {f.uninspectedReason}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-[12.5px] text-[var(--muted)]">
                  Select a baseline crawl and a comparison crawl above, then click &ldquo;Run Comparison&rdquo;.
                </p>
              )}
            </div>
          ) : (
            // Recommendations Tab
            recommendations.length === 0 ? (
              <EmptyStateCard
                icon="bolt"
                title="No pending recommendations"
                description="Run a live crawl or re-run the analyzer to generate prioritized technical SEO recommendations."
                actionLabel="Run Analyzer"
                onAction={handleReanalyze}
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {recommendations.map((rec) => {
                  const recVBadge = verificationStatusBadge(rec.verification_status);
                  const guidanceText =
                    rec.implementation_guidance ?? rec.suggested_action ?? rec.summary;
                  return (
                    <article key={rec.id} className="glass-card p-5 flex flex-col justify-between gap-4">
                      <div className="flex flex-col gap-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${SEVERITY_BADGE_MAP[rec.severity] ?? SEVERITY_BADGE_MAP.Medium}`}>
                            {rec.severity} · {rec.effort} Effort
                          </span>
                          <div className="flex items-center gap-1.5">
                            {recVBadge && (
                              <span className={`px-2 py-0.5 rounded text-[10px] font-medium ${recVBadge.cls}`}>
                                {recVBadge.label}
                              </span>
                            )}
                            <span className="text-[11px] font-mono text-[var(--muted-2)] uppercase">
                              {rec.status}
                            </span>
                          </div>
                        </div>
                        <h2 className="text-[15px] font-semibold text-[var(--text)]">{rec.title}</h2>
                        <p className="text-[12.5px] text-[var(--muted)] leading-relaxed">{rec.summary}</p>
                        {rec.estimated_impact && (
                          <p className="text-[11.5px] text-[#8da6ff]">{rec.estimated_impact}</p>
                        )}
                        {rec.rejected_reason && (
                          <p className="text-[11px] text-[#fca5a5]">
                            Rejected reason: {rec.rejected_reason}
                          </p>
                        )}
                        {rec.evidence?.length > 0 && (
                          <ul className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3 text-[11.5px] font-mono text-[var(--muted)] flex flex-col gap-1 break-all">
                            {rec.evidence.slice(0, 4).map((ev, idx) => (
                              <li key={idx}>• {ev}</li>
                            ))}
                          </ul>
                        )}
                        <div className="rounded-lg border border-[rgba(82,120,255,0.25)] bg-[rgba(82,120,255,0.06)] p-3">
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#8da6ff]">
                              Implementation Guidance
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(guidanceText);
                                onNotify?.('Copied implementation guidance.');
                              }}
                              className="text-[11px] text-[#8da6ff] hover:underline"
                            >
                              Copy Guidance
                            </button>
                          </div>
                          <p className="text-[12px] text-[var(--text)] leading-relaxed">{guidanceText}</p>
                        </div>
                      </div>

                      {rejectingRecId === rec.id && (
                        <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-[var(--line)]">
                          <input
                            type="text"
                            value={rejectReasonText}
                            onChange={(e) => setRejectReasonText(e.target.value)}
                            placeholder="Reason for rejecting (e.g. intentional design)..."
                            className="flex-1 h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12px] text-[var(--text)]"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              handleRecommendationAction(rec.id, {
                                action: 'reject',
                                rejectedReason: rejectReasonText.trim() || 'Rejected by reviewer',
                              })
                            }
                            className="h-8 px-3 rounded-lg bg-[rgba(239,68,68,0.2)] text-[#fca5a5] text-[11.5px] font-semibold"
                          >
                            Confirm Reject
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectingRecId(null);
                              setRejectReasonText('');
                            }}
                            className="h-8 px-2.5 rounded-lg rp-btn-secondary text-[11.5px]"
                          >
                            Cancel
                          </button>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--line)]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={rec.status === 'dismissed'}
                            onClick={() => setRejectingRecId(rec.id)}
                            className="h-8 px-2.5 rounded-lg rp-btn-secondary text-[11.5px] font-medium disabled:opacity-50"
                          >
                            Reject
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleRecommendationAction(rec.id, { action: 'verify_via_crawl' })
                            }
                            className="h-8 px-2.5 rounded-lg rp-btn-secondary text-[11.5px] font-medium"
                          >
                            Verify via Crawl
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStageRecommendation(rec)}
                            className="h-8 px-2.5 rounded-lg rp-btn-secondary text-[11.5px] font-medium"
                          >
                            Stage AutoPilot
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={rec.status === 'completed'}
                            onClick={() =>
                              handleRecommendationAction(rec.id, { action: 'mark_manual_done' })
                            }
                            className="h-8 px-2.5 rounded-lg rp-btn-secondary text-[11.5px] font-medium disabled:opacity-50"
                          >
                            Done Manually
                          </button>
                          <button
                            type="button"
                            disabled={rec.status === 'approved'}
                            onClick={() =>
                              handleRecommendationAction(rec.id, { action: 'approve' })
                            }
                            className="h-8 px-3 rounded-lg rp-btn-primary text-[11.5px] font-semibold disabled:opacity-60"
                          >
                            {rec.status === 'approved' ? 'Approved' : 'Approve Fix'}
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )
          )}
        </>
      )}
    </div>
  );
};
