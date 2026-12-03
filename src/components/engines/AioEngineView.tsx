'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AioOpportunity, AutoPilotAction, WebsiteProfile } from '../../types/rankpilot';
import { EmptyStateCard, ErrorBanner, LoadingCard } from '../ui/AsyncStates';
import { EngineHeaderBanner, FigmaIcon, MiniBarsChart } from '../ui/FigmaPrimitives';

interface LiveRecommendationRecord {
  id: string;
  engine: string;
  title: string;
  problem: string | null;
  summary: string;
  evidence: string[];
  severity: string;
  priority: string | null;
  impact_category: string | null;
  estimated_impact: string | null;
  confidence: number;
  effort: 'Low' | 'Medium' | 'High';
  suggested_action: string | null;
  relevant_url: string | null;
  supporting_analysis: string | null;
  source_modules: string[];
  status: 'pending' | 'approved' | 'dismissed' | 'completed' | 'new' | 'queued';
  created_at: string;
}

interface AioEngineViewProps {
  site: WebsiteProfile;
  opportunities: AioOpportunity[];
  isReadOnlySample: boolean;
  onQueueOpportunity: (opp: AioOpportunity, action: AutoPilotAction) => void;
  onDismissOpportunity: (id: string) => void;
  onNotify?: (msg: string) => void;
}

export const AioEngineView: React.FC<AioEngineViewProps> = ({
  site,
  opportunities,
  isReadOnlySample,
  onQueueOpportunity,
  onDismissOpportunity,
  onNotify,
}) => {
  const [engineFilter, setEngineFilter] = useState<'All' | 'AIO' | 'SEO' | 'AEO' | 'GEO' | 'Local'>('All');
  const [loading, setLoading] = useState(false);
  const [synthesizing, setSynthesizing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [liveRecs, setLiveRecs] = useState<LiveRecommendationRecord[]>([]);

  const loadRecommendations = useCallback(async () => {
    if (isReadOnlySample) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/aio/recommendations?websiteId=${encodeURIComponent(site.id)}`);
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json?.error || 'Failed loading AIO recommendations.');
      } else {
        setLiveRecs(json.recommendations ?? []);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error loading AIO Engine.');
    } finally {
      setLoading(false);
    }
  }, [isReadOnlySample, site.id]);

  useEffect(() => {
    if (!isReadOnlySample) {
      loadRecommendations();
    }
  }, [isReadOnlySample, site.id, loadRecommendations]);

  const handleSynthesizeAio = async () => {
    if (isReadOnlySample) return;
    setSynthesizing(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/aio/recommendations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ websiteId: site.id, provider: 'gemini' }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json?.error || 'Failed synthesizing AIO recommendations.');
      } else {
        await loadRecommendations();
        onNotify?.(`Synthesized ${(json.recommendations ?? []).length} cross-engine AIO recommendations.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error synthesizing AIO recommendations.');
    } finally {
      setSynthesizing(false);
    }
  };

  const handleUpdateRecStatus = async (
    rec: LiveRecommendationRecord,
    status: 'approved' | 'dismissed'
  ) => {
    const res = await fetch(`/api/recommendations/${encodeURIComponent(rec.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setErrorMsg(json?.error || 'Failed updating recommendation status.');
      return;
    }

    setLiveRecs((prev) => prev.map((r) => (r.id === rec.id ? { ...r, status } : r)));

    if (status === 'approved') {
      const newId = `ap-aio-${rec.id.slice(0, 6)}`;
      onQueueOpportunity(
        {
          id: rec.id,
          engine: (rec.engine === 'AIO' ? 'GEO' : rec.engine) as AioOpportunity['engine'],
          title: rec.title,
          summary: rec.summary,
          evidence: rec.evidence,
          estimatedUplift: rec.estimated_impact || 'Cross-engine priority',
          confidence: rec.confidence,
          effort: rec.effort,
          status: 'Queued',
        },
        {
          id: newId,
          code: `#${newId.toUpperCase()}`,
          siteId: site.id,
          status: 'Awaiting Approval',
          category: `${rec.engine} • AIO`,
          impact: rec.confidence >= 85 ? 'High Impact' : 'Medium Impact',
          confidence: rec.confidence,
          title: rec.title,
          inspectorTitle: rec.title,
          description: rec.suggested_action || rec.summary,
          target: rec.relevant_url || site.domain,
          evidence: rec.evidence,
          diff: [
            `- Problem: ${rec.problem || rec.summary}`,
            `+ Suggested Action: ${rec.suggested_action || rec.title}`,
          ],
        }
      );
    } else {
      onNotify?.('Recommendation dismissed.');
    }
  };

  if (isReadOnlySample) {
    const visible = opportunities.filter(
      (o) => o.status !== 'Dismissed' && (engineFilter === 'All' || o.engine === engineFilter)
    );

    const handleQueue = (opp: AioOpportunity) => {
      const newId = `ap-aio-${Date.now().toString().slice(-4)}`;
      onQueueOpportunity(opp, {
        id: newId,
        code: `#${newId.toUpperCase()}`,
        siteId: site.id,
        status: 'Awaiting Approval',
        category: `${opp.engine} • AIO`,
        impact: opp.confidence >= 90 ? 'High Impact' : 'Medium Impact',
        confidence: opp.confidence,
        title: opp.title,
        inspectorTitle: opp.title,
        description: opp.summary,
        target: 'WordPress • RankMath API',
        evidence: opp.evidence,
        diff: [
          `- <!-- Opportunity queued from AIO Engine (${opp.estimatedUplift}) -->`,
          `+ <!-- ${opp.title} ready for verification -->`,
        ],
      });
    };

    return (
      <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
            <span>Growth Engines</span>
            <FigmaIcon name="chevron" size={11} />
            <span>AIO Engine</span>
          </div>
          <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
            AIO Engine — Unified Intelligence Queue (Sample Data)
          </h1>
          <p className="mt-1 text-[13px] text-[var(--muted)]">
            Sample cross-engine intelligence across SEO, AEO, GEO, and Local SEO for{' '}
            <span className="font-mono text-[var(--text)]">{site.domain}</span>.
          </p>
        </div>

        <EngineHeaderBanner
          icon="spark"
          kicker="Unified Search Intelligence • Sample Preview"
          title={`Sample opportunity ranking for ${site.domain}`}
          subtitle={`${visible.length} sample prioritized recommendations`}
          isLiveConnected={false}
        />

        <div className="flex flex-wrap gap-1.5">
          {(['All', 'SEO', 'AEO', 'GEO', 'Local'] as const).map((eng) => (
            <button
              key={eng}
              type="button"
              onClick={() => setEngineFilter(eng)}
              className={`px-3 py-1.5 rounded-lg text-[11.5px] font-medium border transition-colors ${
                engineFilter === eng
                  ? 'bg-[rgba(82,120,255,0.16)] border-[#5278ff] text-[var(--text)]'
                  : 'bg-[var(--glass)] border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {eng}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {visible.map((opp) => (
            <article key={opp.id} className="glass-card p-5 flex flex-col justify-between gap-4">
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-semibold text-[#a78bfa]">
                    {opp.engine} • {opp.estimatedUplift}
                  </span>
                  <span className="text-[11px] font-medium text-[#8da6ff] tabular-nums">
                    {opp.confidence}% Confidence • {opp.effort} Effort
                  </span>
                </div>
                <h2 className="text-[15.5px] font-semibold text-[var(--text)]">{opp.title}</h2>
                <p className="text-[13px] text-[var(--muted)] leading-relaxed">{opp.summary}</p>
                <ul className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3 text-[12px] text-[var(--muted)] flex flex-col gap-1">
                  {opp.evidence.map((ev, idx) => (
                    <li key={idx}>• {ev}</li>
                  ))}
                </ul>
              </div>
              <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--line)]">
                <button
                  type="button"
                  onClick={() => onDismissOpportunity(opp.id)}
                  className="h-8 px-3 rounded-lg rp-btn-secondary text-[12px] font-medium"
                >
                  Dismiss
                </button>
                <button
                  type="button"
                  disabled={opp.status === 'Queued'}
                  onClick={() => handleQueue(opp)}
                  className="h-8 px-3.5 rounded-lg rp-btn-primary text-[12px] font-semibold disabled:opacity-60"
                >
                  {opp.status === 'Queued' ? 'Queued' : 'Send to AutoPilot'}
                </button>
              </div>
            </article>
          ))}
        </div>
      </div>
    );
  }

  // Live Authenticated Mode
  const visible = liveRecs.filter(
    (r) => r.status !== 'dismissed' && (engineFilter === 'All' || r.engine === engineFilter)
  );
  const highConfidence = visible.filter((r) => r.confidence >= 85).length;

  return (
    <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
            <span>Growth Engines</span>
            <FigmaIcon name="chevron" size={11} />
            <span>AIO Engine</span>
          </div>
          <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
            AIO Engine — Cross-Engine Intelligence Queue
          </h1>
          <p className="mt-1 text-[13px] text-[var(--muted)]">
            Synthesizes persisted SEO crawl findings, AI crawler policies, sampled AI visibility, citations, and AEO gaps for{' '}
            <span className="font-mono text-[var(--text)]">{site.domain}</span>.
          </p>
        </div>

        <button
          type="button"
          disabled={synthesizing}
          onClick={handleSynthesizeAio}
          className="h-9 px-4 rounded-[9px] rp-btn-primary inline-flex items-center gap-2 text-[12px] font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <FigmaIcon name="spark" size={14} />
          <span>{synthesizing ? 'Synthesizing Cross-Engine Signals...' : 'Synthesize AIO Recommendations'}</span>
        </button>
      </div>

      {errorMsg && <ErrorBanner message={errorMsg} onRetry={loadRecommendations} />}

      <section className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {[
          { label: 'Active Recommendations', val: `${visible.length}`, delta: `${highConfidence} high confidence`, bars: [30, 40, 52, 60, 70, 78, 84, 90] },
          { label: 'Technical Health Baseline', val: site.kpis.technicalHealth.value, delta: site.kpis.technicalHealth.delta, bars: [45, 52, 58, 64, 68, 72, 76, 80] },
          { label: 'AI Mention Baseline', val: site.kpis.aiMentionRate.value, delta: site.kpis.aiMentionRate.delta, bars: [25, 35, 42, 48, 55, 62, 68, 74] },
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
            <div className="absolute right-4 bottom-4 w-[38%]">
              <MiniBarsChart heights={stat.bars} className="h-[50px]" />
            </div>
          </article>
        ))}
      </section>

      <div className="flex flex-wrap gap-1.5">
        {(['All', 'AIO', 'SEO', 'AEO', 'GEO', 'Local'] as const).map((eng) => (
          <button
            key={eng}
            type="button"
            onClick={() => setEngineFilter(eng)}
            className={`px-3 py-1.5 rounded-lg text-[11.5px] font-medium border transition-colors ${
              engineFilter === eng
                ? 'bg-[rgba(82,120,255,0.16)] border-[#5278ff] text-[var(--text)]'
                : 'bg-[var(--glass)] border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {eng}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingCard title="Loading persisted cross-engine recommendations..." />
      ) : visible.length === 0 ? (
        <EmptyStateCard
          icon="bolt"
          title="No persisted recommendations yet"
          description="Run an SEO crawl, AI visibility batch, or AEO analysis first, then click Synthesize AIO Recommendations to generate cross-engine actions backed by evidence."
          actionLabel="Synthesize AIO Recommendations"
          onAction={handleSynthesizeAio}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {visible.map((rec) => (
            <article key={rec.id} className="glass-card p-5 flex flex-col justify-between gap-4">
              <div className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-semibold text-[#a78bfa]">
                    {rec.engine} · {rec.estimated_impact || rec.impact_category || 'Optimization'}
                  </span>
                  <span className="text-[11px] font-medium text-[#8da6ff] tabular-nums">
                    {rec.priority || rec.severity} · {rec.confidence}% Confidence · {rec.effort} Effort
                  </span>
                </div>

                <h2 className="text-[15.5px] font-semibold text-[var(--text)]">{rec.title}</h2>
                <p className="text-[12.5px] text-[var(--muted)] leading-relaxed">
                  {rec.problem || rec.summary}
                </p>

                {rec.relevant_url && (
                  <p className="font-mono text-[11px] text-[#8da6ff] truncate">{rec.relevant_url}</p>
                )}

                {Array.isArray(rec.evidence) && rec.evidence.length > 0 && (
                  <ul className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3 text-[12px] text-[var(--muted)] flex flex-col gap-1">
                    {rec.evidence.map((ev, idx) => (
                      <li key={idx}>• {ev}</li>
                    ))}
                  </ul>
                )}

                {rec.suggested_action && (
                  <p className="text-[12px] text-[var(--text)]">
                    <strong>Suggested action:</strong> {rec.suggested_action}
                  </p>
                )}

                {Array.isArray(rec.source_modules) && rec.source_modules.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {rec.source_modules.map((mod) => (
                      <span
                        key={mod}
                        className="px-2 py-0.5 rounded bg-[var(--glass)] border border-[var(--line)] font-mono text-[10px] text-[var(--muted-2)]"
                      >
                        {mod}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--line)]">
                <button
                  type="button"
                  onClick={() => handleUpdateRecStatus(rec, 'dismissed')}
                  className="h-8 px-3 rounded-lg rp-btn-secondary text-[12px] font-medium"
                >
                  Dismiss
                </button>
                <button
                  type="button"
                  disabled={rec.status === 'approved' || rec.status === 'queued'}
                  onClick={() => handleUpdateRecStatus(rec, 'approved')}
                  className="h-8 px-3.5 rounded-lg rp-btn-primary text-[12px] font-semibold disabled:opacity-60"
                >
                  {rec.status === 'approved' || rec.status === 'queued'
                    ? 'Queued in AutoPilot'
                    : 'Send to AutoPilot'}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
