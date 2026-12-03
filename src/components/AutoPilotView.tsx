'use client';

import React, { useMemo, useState } from 'react';
import { AutoPilotAction, AutoPilotStatus } from '../types/rankpilot';
import { EngineHeaderBanner, FigmaIcon } from './ui/FigmaPrimitives';

interface AutoPilotViewProps {
  actions: AutoPilotAction[];
  selectedActionId: string;
  onSelectAction: (id: string) => void;
  onUpdateStatus: (id: string, status: AutoPilotStatus) => void;
  onPublishAllApproved: () => void;
  onVerifyAllPublished: () => void;
  onNavigateToIntegrations: () => void;
  searchQuery: string;
}

const PIPELINE_FILTERS: {
  status: AutoPilotStatus;
  badgeClass: string;
}[] = [
  { status: 'Suggested', badgeClass: 'bg-[rgba(82,120,255,0.14)] text-[#8da6ff]' },
  { status: 'Awaiting Approval', badgeClass: 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]' },
  { status: 'Approved', badgeClass: 'bg-[#5278ff] text-white' },
  { status: 'Published', badgeClass: 'bg-[#8b5cf6] text-white' },
  { status: 'Verified', badgeClass: 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]' },
  { status: 'Failed', badgeClass: 'bg-[rgba(239,68,68,0.14)] text-[#fca5a5]' },
];

export const AutoPilotView: React.FC<AutoPilotViewProps> = ({
  actions,
  selectedActionId,
  onSelectAction,
  onUpdateStatus,
  onPublishAllApproved,
  onVerifyAllPublished,
  onNavigateToIntegrations,
  searchQuery,
}) => {
  const [activeFilter, setActiveFilter] = useState<AutoPilotStatus | 'All'>('All');

  const counts = useMemo(() => {
    const map: Record<AutoPilotStatus, number> = {
      Suggested: 0,
      'Awaiting Approval': 0,
      Approved: 0,
      Published: 0,
      Verified: 0,
      Failed: 0,
      Rejected: 0,
    };
    actions.forEach((a) => {
      map[a.status] += 1;
    });
    return map;
  }, [actions]);

  const filteredActions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return actions.filter((a) => {
      if (activeFilter !== 'All' && a.status !== activeFilter) return false;
      if (activeFilter === 'All' && a.status === 'Rejected') return false;
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q) ||
        a.code.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q)
      );
    });
  }, [actions, activeFilter, searchQuery]);

  const selectedAction =
    actions.find((a) => a.id === selectedActionId) ?? filteredActions[0] ?? actions[0];

  const getStatusBadgeStyle = (status: AutoPilotStatus) => {
    switch (status) {
      case 'Suggested':
        return 'bg-[rgba(82,120,255,0.14)] text-[#8da6ff]';
      case 'Awaiting Approval':
        return 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]';
      case 'Approved':
        return 'bg-[#5278ff] text-white';
      case 'Published':
        return 'bg-[#8b5cf6] text-white';
      case 'Verified':
        return 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]';
      case 'Failed':
        return 'bg-[rgba(239,68,68,0.14)] text-[#fca5a5]';
      case 'Rejected':
        return 'bg-[var(--glass)] text-[var(--muted)]';
    }
  };

  return (
    <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
      {/* Header & Bulk Actions */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
            <span>Growth Engines</span>
            <FigmaIcon name="chevron" size={11} />
            <span>AutoPilot</span>
          </div>
          <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
            AutoPilot Action Center
          </h1>
          <p className="mt-1 text-[13px] text-[var(--muted)]">
            Review evidence, preview exact diffs, approve changes, publish to CMS, verify live, or roll back.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onVerifyAllPublished}
            className="h-9 px-3.5 rounded-[9px] rp-btn-secondary inline-flex items-center gap-2 text-[12px] font-semibold whitespace-nowrap"
          >
            <span>Verify All Published</span>
          </button>
          <button
            type="button"
            disabled={counts.Approved === 0}
            onClick={onPublishAllApproved}
            className="h-9 px-4 rounded-[9px] rp-btn-primary inline-flex items-center gap-2 text-[12px] font-semibold disabled:opacity-50 whitespace-nowrap"
          >
            <FigmaIcon name="bolt" size={14} />
            <span>Publish Approved ({counts.Approved})</span>
          </button>
        </div>
      </div>

      <EngineHeaderBanner
        icon="bolt"
        kicker="Controlled Autonomous Growth"
        title="Approval Guardrails Active"
        subtitle={`${counts['Awaiting Approval']} awaiting approval · ${counts.Verified} verified changes · Phase 5 persists CMS executions`}
        isLiveConnected={false}
      />

      {/* Status Pipeline Summary */}
      <section aria-label="AutoPilot status counts" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {PIPELINE_FILTERS.map((item) => {
          const isSelected = activeFilter === item.status;
          return (
            <button
              key={item.status}
              type="button"
              onClick={() => setActiveFilter(isSelected ? 'All' : item.status)}
              className={`glass-card text-left p-3.5 transition-all ${
                isSelected
                  ? 'border-[#5278ff] ring-1 ring-[#5278ff] bg-[rgba(82,120,255,0.08)]'
                  : 'hover:border-[var(--line-strong)]'
              }`}
            >
              <span className={`inline-block text-[10.5px] font-medium px-2 py-0.5 rounded-full ${item.badgeClass}`}>
                {item.status}
              </span>
              <p className="text-[22px] font-semibold text-[var(--text)] tabular-nums mt-2">
                {counts[item.status]}
              </p>
            </button>
          );
        })}
      </section>

      {activeFilter !== 'All' && (
        <div className="glass-card flex items-center justify-between px-4 py-2 text-[12px]">
          <span className="text-[var(--muted)]">
            Showing <strong className="text-[var(--text)]">{filteredActions.length}</strong> action(s) in{' '}
            <strong className="text-[var(--text)]">{activeFilter}</strong>
          </span>
          <button
            type="button"
            onClick={() => setActiveFilter('All')}
            className="text-[#8da6ff] font-medium hover:underline"
          >
            Show All Queue
          </button>
        </div>
      )}

      {/* Split Queue + Preview & Diff Inspector */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Queue */}
        <div className="lg:col-span-7 flex flex-col gap-3">
          {filteredActions.map((action) => {
            const isSelected = selectedAction?.id === action.id;
            return (
              <article
                key={action.id}
                onClick={() => onSelectAction(action.id)}
                className={`glass-card cursor-pointer p-4 sm:p-5 flex flex-col gap-2.5 transition-all ${
                  isSelected
                    ? 'border-[#5278ff] ring-1 ring-[#5278ff] bg-[rgba(82,120,255,0.07)]'
                    : 'hover:border-[var(--line-strong)]'
                }`}
              >
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${getStatusBadgeStyle(action.status)}`}>
                      {action.status}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-[var(--glass)] border border-[var(--line)] text-[var(--muted)] font-mono text-[11px]">
                      {action.category}
                    </span>
                    {action.confidence && (
                      <span className="text-[11px] font-medium text-[#8da6ff] tabular-nums">
                        {action.impact} · {action.confidence}% Confidence
                      </span>
                    )}
                  </div>

                  {(action.status === 'Verified' || action.status === 'Published') && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateStatus(action.id, 'Awaiting Approval');
                      }}
                      className="px-2.5 py-1 rounded-md border border-[rgba(239,68,68,0.4)] text-[#fca5a5] text-[11px] font-medium hover:bg-[rgba(239,68,68,0.12)] whitespace-nowrap"
                    >
                      Roll Back Change
                    </button>
                  )}

                  {action.status === 'Failed' && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateStatus(action.id, 'Verified');
                      }}
                      className="px-2.5 py-1 rounded-md rp-btn-secondary text-[11px] font-medium whitespace-nowrap"
                    >
                      Retry Publish
                    </button>
                  )}
                </div>

                <h2 className="text-[15px] font-semibold text-[var(--text)]">{action.title}</h2>
                <p
                  className={`text-[13px] leading-relaxed ${
                    action.status === 'Failed' ? 'text-[#fca5a5]' : 'text-[var(--muted)]'
                  }`}
                >
                  {action.status === 'Failed' && action.errorNote ? action.errorNote : action.description}
                </p>

                {isSelected && (
                  <div className="flex items-center justify-between pt-2.5 border-t border-[var(--line)] text-[11.5px]">
                    <span className="font-mono text-[var(--muted-2)]">Target: {action.target}</span>
                    <span className="text-[#8da6ff] font-medium">Inspecting in panel →</span>
                  </div>
                )}
              </article>
            );
          })}

          {filteredActions.length === 0 && (
            <div className="glass-card p-8 text-center flex flex-col items-center gap-3">
              <FigmaIcon name="bolt" size={28} className="text-[var(--muted-2)]" />
              <p className="text-[15px] font-semibold text-[var(--text)]">
                No AutoPilot actions match this filter
              </p>
              <button
                type="button"
                onClick={() => setActiveFilter('All')}
                className="px-4 py-2 rounded-lg rp-btn-primary text-[12px] font-semibold"
              >
                Reset Filter
              </button>
            </div>
          )}
        </div>

        {/* Right Inspector & Diff Preview */}
        {selectedAction && (
          <aside className="lg:col-span-5 glass-card p-5 flex flex-col gap-4 lg:sticky lg:top-[74px]">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-[var(--line)]">
              <div className="min-w-0">
                <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#a78bfa]">
                  INSPECTOR • {selectedAction.code}
                </span>
                <h2 className="mt-1 text-[15px] font-semibold text-[var(--text)]">
                  {selectedAction.inspectorTitle}
                </h2>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium shrink-0 ${getStatusBadgeStyle(
                  selectedAction.status
                )}`}
              >
                {selectedAction.status}
              </span>
            </div>

            {/* Evidence */}
            <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3.5 flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text)]">
                Evidence &amp; Impact
              </span>
              <ul className="text-[12.5px] text-[var(--muted)] flex flex-col gap-1 leading-relaxed">
                {selectedAction.evidence.map((line, i) => (
                  <li key={i}>• {line}</li>
                ))}
              </ul>
            </div>

            {/* Diff Preview */}
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text)]">
                Proposed Change Diff
              </span>
              <pre className="rounded-lg border border-[var(--line)] bg-[#060913] text-[#e2e8f0] p-3.5 font-mono text-[11.5px] overflow-x-auto leading-relaxed">
                <code>
                  {selectedAction.diff.map((line, i) => {
                    const isRemoved = line.startsWith('-');
                    const isAdded = line.startsWith('+');
                    return (
                      <span
                        key={i}
                        className={`block ${
                          isRemoved
                            ? 'text-[#f87171]'
                            : isAdded
                            ? 'text-[#4ade80]'
                            : 'text-[#cbd5e1]'
                        }`}
                      >
                        {line}
                      </span>
                    );
                  })}
                </code>
              </pre>
            </div>

            {/* Action Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--line)]">
              {selectedAction.status === 'Failed' ? (
                <>
                  <button
                    type="button"
                    onClick={onNavigateToIntegrations}
                    className="h-9 px-3.5 rounded-[9px] rp-btn-secondary text-[12px] font-semibold"
                  >
                    Open Integrations
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateStatus(selectedAction.id, 'Verified')}
                    className="h-9 px-4 rounded-[9px] rp-btn-primary text-[12px] font-semibold"
                  >
                    Retry Publish
                  </button>
                </>
              ) : selectedAction.status === 'Verified' || selectedAction.status === 'Published' ? (
                <>
                  <button
                    type="button"
                    onClick={() => onUpdateStatus(selectedAction.id, 'Awaiting Approval')}
                    className="h-9 px-3.5 rounded-[9px] border border-[rgba(239,68,68,0.45)] text-[#fca5a5] hover:bg-[rgba(239,68,68,0.12)] text-[12px] font-semibold"
                  >
                    Roll Back Change
                  </button>
                  {selectedAction.status === 'Published' && (
                    <button
                      type="button"
                      onClick={() => onUpdateStatus(selectedAction.id, 'Verified')}
                      className="h-9 px-4 rounded-[9px] bg-[#22c55e] text-[#052e16] text-[12px] font-semibold hover:opacity-90"
                    >
                      Verify Live
                    </button>
                  )}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onUpdateStatus(selectedAction.id, 'Rejected')}
                    className="h-9 px-3.5 rounded-[9px] rp-btn-secondary text-[12px] font-semibold"
                  >
                    Reject
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onUpdateStatus(selectedAction.id, 'Approved')}
                      className="h-9 px-3.5 rounded-[9px] border border-[#5278ff] text-[#8da6ff] hover:bg-[rgba(82,120,255,0.12)] text-[12px] font-semibold"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateStatus(selectedAction.id, 'Verified')}
                      className="h-9 px-4 rounded-[9px] rp-btn-primary text-[12px] font-semibold"
                    >
                      Approve &amp; Publish
                    </button>
                  </div>
                </>
              )}
            </div>
          </aside>
        )}
      </section>
    </div>
  );
};
