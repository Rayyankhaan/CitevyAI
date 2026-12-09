'use client';

import React, { useState } from 'react';
import type {
  ContentApprovalRecord,
  ContentDraftItem,
  ContentOptimizationRunRecord,
} from '../../../types/rankpilot';
import { EmptyStateCard } from '../../ui/AsyncStates';

export interface DraftVersionRecord {
  id: string;
  version_number: number;
  title: string;
  body: string;
  change_note: string | null;
  source_action?: string | null;
  ai_provider?: string | null;
  optimization_score?: number | null;
  created_at: string;
}

export const SeoOptimizerTab: React.FC<{
  websiteId: string;
  activeDraft: ContentDraftItem | null;
  draftTitle: string;
  draftBody: string;
  targetUrl: string;
  targetKeyword: string;
  searchIntent: 'Informational' | 'Commercial' | 'Transactional' | 'Local' | 'Navigational';
  metaTitle: string;
  metaDescription: string;
  latestRun: ContentOptimizationRunRecord | null;
  runs: ContentOptimizationRunRecord[];
  isReadOnlySample: boolean;
  onRunCompleted: (run: ContentOptimizationRunRecord) => void;
  onNotify: (msg: string) => void;
}> = ({
  websiteId,
  activeDraft,
  draftTitle,
  draftBody,
  targetUrl,
  targetKeyword,
  searchIntent,
  metaTitle,
  metaDescription,
  latestRun,
  runs,
  isReadOnlySample,
  onRunCompleted,
  onNotify,
}) => {
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState('');

  const handleRunOptimizer = async () => {
    if (isReadOnlySample) {
      onNotify('Sign in to run real-time SEO Content Optimization checks.');
      return;
    }
    if (!draftBody.trim() && !draftTitle.trim()) {
      setErr('Add draft content or select a draft before running the SEO Content Optimizer.');
      return;
    }
    setErr('');
    setRunning(true);
    try {
      const res = await fetch('/api/content/optimize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId,
          draftId: activeDraft?.id,
          briefId: activeDraft?.briefId ?? undefined,
          title: draftTitle || activeDraft?.topic || 'Untitled Draft',
          metaTitle: metaTitle || undefined,
          metaDescription: metaDescription || undefined,
          targetUrl: targetUrl || '/',
          primaryKeyword: targetKeyword || activeDraft?.topic || 'content',
          searchIntent,
          bodyMarkdown: draftBody,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.run) {
        setErr(json?.error || 'Failed running SEO optimizer.');
        return;
      }
      onRunCompleted(json.run as ContentOptimizationRunRecord);
      onNotify(`SEO Optimization audited: ${json.run.overall_score}/100.`);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="glass-card p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold text-[var(--text)]">
            SEO Content Optimizer &amp; Anti-Stuffing Audit
          </h2>
          <p className="text-[12px] text-[var(--muted)]">
            Evaluates metadata, heading hierarchy, natural keyword coverage, search intent, internal links, image alt
            hygiene, readability, schema readiness, and duplication/cannibalization risk.
          </p>
        </div>
        <button
          type="button"
          disabled={running || isReadOnlySample}
          onClick={handleRunOptimizer}
          className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          {running ? 'Auditing Content...' : 'Run SEO Optimization Audit'}
        </button>
      </div>

      {err && <p className="text-[12px] text-[#fca5a5] px-1">{err}</p>}

      {!latestRun ? (
        <EmptyStateCard
          icon="target"
          title="No optimization audit run for this draft yet"
          description="Click Run SEO Optimization Audit above to evaluate real SEO hygiene, readability, anti-stuffing checks, and duplicate URL overlap."
        />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="glass-card p-4">
              <span className="text-[11px] text-[var(--muted-2)]">Overall Score</span>
              <p className="mt-1 text-[24px] font-semibold tabular-nums text-[#4ade80]">
                {latestRun.overall_score}/100
              </p>
            </div>
            <div className="glass-card p-4">
              <span className="text-[11px] text-[var(--muted-2)]">Keyword Density</span>
              <p
                className={`mt-1 text-[22px] font-semibold tabular-nums ${
                  latestRun.stuffing_warning ? 'text-[#fca5a5]' : 'text-[var(--text)]'
                }`}
              >
                {latestRun.keyword_density_pct}%
              </p>
              <span className="text-[10.5px] text-[var(--muted)]">
                {latestRun.stuffing_warning ? 'Stuffing penalty active' : 'Natural coverage'}
              </span>
            </div>
            <div className="glass-card p-4">
              <span className="text-[11px] text-[var(--muted-2)]">Readability</span>
              <p className="mt-1 text-[18px] font-semibold text-[var(--text)]">
                {latestRun.readability_grade}
              </p>
            </div>
            <div className="glass-card p-4">
              <span className="text-[11px] text-[var(--muted-2)]">Word Count</span>
              <p className="mt-1 text-[22px] font-semibold tabular-nums text-[var(--text)]">
                {latestRun.word_count}
              </p>
            </div>
            <div className="glass-card p-4">
              <span className="text-[11px] text-[var(--muted-2)]">Duplicate Risk</span>
              <p
                className={`mt-1 text-[16px] font-semibold ${
                  latestRun.duplicate_risk_json.hasOverlap ? 'text-[#fbbf24]' : 'text-[#4ade80]'
                }`}
              >
                {latestRun.duplicate_risk_json.hasOverlap
                  ? `${latestRun.duplicate_risk_json.overlappingUrls.length} URL(s)`
                  : 'Clear'}
              </p>
            </div>
          </div>

          {latestRun.stuffing_warning && (
            <div className="rounded-xl border border-[rgba(239,68,68,0.35)] bg-[rgba(239,68,68,0.1)] p-3.5 text-[12.5px] text-[#fca5a5]">
              Keyword stuffing detected ({latestRun.keyword_density_pct}% density). RankPilot penalizes unnatural
              repetition — replace repetitive exact-match phrases with helpful semantic context.
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 glass-card p-4 flex flex-col gap-2">
              <h3 className="text-[13px] font-semibold text-[var(--text)]">Category Audit Checks</h3>
              {latestRun.checks_json.map((check) => (
                <div
                  key={check.id}
                  className="p-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] flex flex-col gap-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-semibold text-[var(--text)]">{check.label}</span>
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        check.status === 'pass'
                          ? 'text-[#4ade80]'
                          : check.status === 'warning'
                          ? 'text-[#fbbf24]'
                          : 'text-[#fca5a5]'
                      }`}
                    >
                      {check.score}/{check.maxScore} · {check.status}
                    </span>
                  </div>
                  <p className="text-[11.5px] text-[var(--muted)]">{check.evidence}</p>
                  {check.status !== 'pass' && (
                    <p className="text-[11.5px] text-[#8da6ff]">Fix: {check.recommendation}</p>
                  )}
                </div>
              ))}
            </div>

            <div className="lg:col-span-5 flex flex-col gap-4">
              <div className="glass-card p-4 flex flex-col gap-2">
                <h3 className="text-[13px] font-semibold text-[var(--text)]">
                  Priority Recommendations ({latestRun.recommendations_json.length})
                </h3>
                {latestRun.recommendations_json.length === 0 ? (
                  <p className="text-[12px] text-[#4ade80]">All automated SEO content checks passed.</p>
                ) : (
                  latestRun.recommendations_json.map((rec, i) => (
                    <div key={i} className="p-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)]">
                      <span className="text-[10.5px] font-semibold uppercase text-[#fbbf24]">{rec.priority}</span>
                      <p className="text-[12px] font-semibold text-[var(--text)]">{rec.title}</p>
                      <p className="text-[11.5px] text-[var(--muted)]">{rec.action}</p>
                    </div>
                  ))
                )}
              </div>

              {latestRun.duplicate_risk_json.hasOverlap && (
                <div className="glass-card p-4 flex flex-col gap-2">
                  <h3 className="text-[13px] font-semibold text-[#fbbf24]">
                    Cannibalization / Overlap Matches
                  </h3>
                  {latestRun.duplicate_risk_json.overlappingUrls.map((ov, i) => (
                    <div key={i} className="p-2 rounded border border-[var(--line)] bg-[var(--glass)] text-[11.5px]">
                      <span className="font-mono text-[#8da6ff] block">{ov.url}</span>
                      <span className="text-[var(--muted)]">
                        {ov.overlapScore}% overlap · {ov.reason}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {runs.length > 1 && (
                <div className="glass-card p-4">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--muted-2)]">
                    Recent Audits ({runs.length})
                  </span>
                  <div className="mt-2 flex flex-col gap-1">
                    {runs.slice(0, 5).map((r) => (
                      <div key={r.id} className="flex items-center justify-between text-[11.5px] font-mono tabular-nums">
                        <span className="text-[var(--muted)]">{r.created_at.slice(0, 16).replace('T', ' ')}</span>
                        <span className="text-[#8da6ff]">{r.overall_score}/100</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const VersionHistoryTab: React.FC<{
  activeDraft: ContentDraftItem | null;
  versions: DraftVersionRecord[];
  approvals: ContentApprovalRecord[];
  isReadOnlySample: boolean;
  onRestoreVersion: (versionNumber: number) => Promise<void>;
}> = ({ activeDraft, versions, approvals, isReadOnlySample, onRestoreVersion }) => {
  const [selectedVersion, setSelectedVersion] = useState<DraftVersionRecord | null>(versions[0] ?? null);

  React.useEffect(() => {
    setSelectedVersion(versions[0] ?? null);
  }, [versions]);

  if (!activeDraft) {
    return (
      <EmptyStateCard
        icon="refresh"
        title="Select a content draft to inspect revision history"
        description="Every AI generation, editorial rewrite, and manual save creates an immutable version snapshot you can compare and restore."
      />
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      <div className="lg:col-span-5 glass-card p-4 flex flex-col gap-3">
        <div>
          <h3 className="text-[14px] font-semibold text-[var(--text)]">
            Revision History — {activeDraft.title || activeDraft.topic}
          </h3>
          <p className="text-[11.5px] text-[var(--muted)]">
            Current version: v{activeDraft.currentVersion ?? 1} · Status: {activeDraft.status ?? 'draft'}
          </p>
        </div>

        <div className="flex flex-col gap-1.5 max-h-[400px] overflow-y-auto">
          {versions.map((v) => (
            <div
              key={v.id}
              className={`p-3 rounded-lg border transition-colors ${
                selectedVersion?.id === v.id
                  ? 'bg-[rgba(82,120,255,0.12)] border-[#5278ff]'
                  : 'border-[var(--line)] hover:bg-[var(--glass)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedVersion(v)}
                  className="text-left flex-1 min-w-0"
                >
                  <span className="font-mono text-[11.5px] font-semibold text-[#8da6ff]">
                    v{v.version_number} · {v.source_action ?? 'revision'}
                  </span>
                  <p className="text-[12px] text-[var(--text)] truncate">{v.change_note || v.title}</p>
                  <span className="text-[10.5px] font-mono tabular-nums text-[var(--muted-2)]">
                    {v.created_at.slice(0, 19).replace('T', ' ')}
                    {v.ai_provider ? ` · ${v.ai_provider}` : ''}
                  </span>
                </button>
                {!isReadOnlySample && (
                  <button
                    type="button"
                    onClick={() => onRestoreVersion(v.version_number)}
                    className="h-7 px-2.5 rounded border border-[var(--line)] bg-[var(--glass)] text-[11px] font-medium text-[var(--text)] hover:border-[#5278ff] whitespace-nowrap shrink-0"
                  >
                    Restore
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {approvals.length > 0 && (
          <div className="pt-3 border-t border-[var(--line)] flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--muted-2)]">
              Approval Audit Log ({approvals.length})
            </span>
            {approvals.map((ap) => (
              <div key={ap.id} className="p-2 rounded border border-[var(--line)] bg-[var(--glass)] text-[11.5px]">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[#4ade80] capitalize">{ap.decision.replace(/_/g, ' ')}</span>
                  <span className="font-mono text-[10.5px] text-[var(--muted-2)] tabular-nums">
                    v{ap.version_number}
                  </span>
                </div>
                {ap.comment && <p className="text-[var(--muted)] mt-0.5">{ap.comment}</p>}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="lg:col-span-7 glass-card p-5 flex flex-col gap-3">
        {selectedVersion ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="font-mono text-[11px] text-[#8da6ff]">
                  Snapshot v{selectedVersion.version_number}
                </span>
                <h4 className="text-[15px] font-semibold text-[var(--text)]">{selectedVersion.title}</h4>
              </div>
              {!isReadOnlySample && (
                <button
                  type="button"
                  onClick={() => onRestoreVersion(selectedVersion.version_number)}
                  className="h-8 px-3 rounded-lg rp-btn-primary text-[11.5px] font-semibold whitespace-nowrap shrink-0"
                >
                  Restore This Version
                </button>
              )}
            </div>
            <pre className="w-full max-h-[460px] overflow-auto rounded-xl border border-[var(--line)] bg-[#060913] text-[#e2e8f0] p-4 font-mono text-[12px] whitespace-pre-wrap leading-relaxed">
              {selectedVersion.body}
            </pre>
          </>
        ) : (
          <p className="text-[12.5px] text-[var(--muted)]">Select a version on the left to inspect its snapshot.</p>
        )}
      </div>
    </div>
  );
};
