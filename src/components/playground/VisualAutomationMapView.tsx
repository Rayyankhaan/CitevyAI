'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { NavSectionId } from '@/src/types/rankpilot';
import { FigmaIcon } from '../ui/FigmaPrimitives';
import { AUTOMATION_MAP_NODES, AutomationMapNodeSpec } from './automationMapData';
import type { PlaygroundModuleId } from './playgroundData';

interface LiveNodeStatus {
  nodeId: string;
  status: 'connected' | 'partial' | 'not_configured';
  statusLabel: string;
  detail: string;
}

interface PlaygroundStatusResponse {
  ok: boolean;
  timestamp: string;
  authenticatedContext: boolean;
  nodeStatuses: Record<string, LiveNodeStatus>;
}

interface VisualAutomationMapViewProps {
  websiteId?: string;
  websiteDomain?: string;
  onOpenPlaygroundModule?: (moduleId: PlaygroundModuleId) => void;
  onOpenDashboardSection?: (section: NavSectionId) => void;
}

export const VisualAutomationMapView: React.FC<VisualAutomationMapViewProps> = ({
  websiteId,
  websiteDomain,
  onOpenPlaygroundModule,
  onOpenDashboardSection,
}) => {
  const [selectedNodeId, setSelectedNodeId] = useState<AutomationMapNodeSpec['id']>('website');
  const [loadingStatus, setLoadingStatus] = useState<boolean>(true);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [livePayload, setLivePayload] = useState<PlaygroundStatusResponse | null>(null);

  const fetchLiveStatus = useCallback(async () => {
    setLoadingStatus(true);
    setStatusError(null);
    try {
      const qs = websiteId ? `?websiteId=${encodeURIComponent(websiteId)}` : '';
      const res = await fetch(`/api/playground/status${qs}`, { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`Status check returned HTTP ${res.status}`);
      }
      const data = (await res.json()) as PlaygroundStatusResponse;
      setLivePayload(data);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Unable to read live connection status.');
    } finally {
      setLoadingStatus(false);
    }
  }, [websiteId]);

  useEffect(() => {
    void fetchLiveStatus();
  }, [fetchLiveStatus]);

  const selectedNode = useMemo(
    () => AUTOMATION_MAP_NODES.find((n) => n.id === selectedNodeId) ?? AUTOMATION_MAP_NODES[0],
    [selectedNodeId]
  );

  const selectedStatus: LiveNodeStatus | null =
    livePayload?.nodeStatuses?.[selectedNode.id] ?? null;

  const statusCounts = useMemo(() => {
    const counts = { connected: 0, partial: 0, not_configured: 0 };
    if (!livePayload?.nodeStatuses) return counts;
    for (const node of AUTOMATION_MAP_NODES) {
      const st = livePayload.nodeStatuses[node.id]?.status ?? 'not_configured';
      counts[st] += 1;
    }
    return counts;
  }, [livePayload]);

  const badgeStyle = (st?: LiveNodeStatus['status']) => {
    if (st === 'connected') {
      return 'border-[rgba(34,197,94,0.32)] bg-[rgba(34,197,94,0.1)] text-[#4ade80]';
    }
    if (st === 'partial') {
      return 'border-[rgba(245,158,11,0.34)] bg-[rgba(245,158,11,0.1)] text-[#fbbf24]';
    }
    return 'border-[rgba(148,163,184,0.24)] bg-[var(--bg-2)] text-[var(--muted)]';
  };

  return (
    <div className="flex flex-col gap-5 page-enter">
      {/* Header & Truthful Live Diagnostic Summary */}
      <section className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-mono uppercase tracking-[0.08em] text-[#7c99ff]">
            Citevy AI Architecture • 11-Node Automation Pipeline
          </span>
          <h2 className="mt-1 text-[20px] font-semibold tracking-[-0.02em] text-[var(--text)]">
            Visual Automation Map &amp; Live Readiness Inspector
          </h2>
          <p className="mt-1 text-[12.5px] text-[var(--muted)]">
            Click any stage to inspect inputs, processing logic, PostgreSQL tables, and real live integration readiness
            {websiteDomain ? ` for ${websiteDomain}` : ''}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {!loadingStatus && livePayload && (
            <div className="flex items-center gap-3 px-3 py-1.5 rounded-lg border border-[var(--line)] bg-[var(--bg-2)] text-[11.5px] font-mono tabular-nums">
              <span className="text-[#4ade80]">{statusCounts.connected} Ready</span>
              <span className="text-[#fbbf24]">{statusCounts.partial} Partial</span>
              <span className="text-[var(--muted)]">{statusCounts.not_configured} Unconfigured</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => void fetchLiveStatus()}
            disabled={loadingStatus}
            className="rp-btn-secondary h-9 px-3.5 rounded-lg text-[12px] font-medium inline-flex items-center gap-1.5 disabled:opacity-60"
          >
            <FigmaIcon name="refresh" size={13} className={loadingStatus ? 'animate-spin' : ''} />
            <span>{loadingStatus ? 'Checking...' : 'Refresh Live Status'}</span>
          </button>
        </div>
      </section>

      {statusError && (
        <div className="p-3 rounded-xl border border-[rgba(239,68,68,0.3)] bg-[rgba(239,68,68,0.1)] text-[12.5px] text-[#fca5a5]">
          Could not verify live environment diagnostics: {statusError}
        </div>
      )}

      {/* Interactive 11-Node Flow Grid + Detail Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-[1.2fr_0.8fr] gap-5 items-start">
        {/* Connected Pipeline Nodes */}
        <section
          aria-label="11-node Citevy AI automation workflow"
          className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {AUTOMATION_MAP_NODES.map((node, idx) => {
              const isSelected = node.id === selectedNode.id;
              const live = livePayload?.nodeStatuses?.[node.id];
              return (
                <div key={node.id} className="relative flex items-stretch">
                  <button
                    type="button"
                    onClick={() => setSelectedNodeId(node.id)}
                    className={`w-full p-3.5 rounded-xl border text-left transition-colors flex flex-col justify-between gap-2.5 ${
                      isSelected
                        ? 'border-[#5278ff] bg-[rgba(82,120,255,0.12)]'
                        : 'border-[var(--line)] bg-[var(--bg-2)] hover:border-[var(--line-strong)] hover:bg-[var(--glass)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-[#7c99ff] tabular-nums">
                        {String(node.step).padStart(2, '0')}
                      </span>
                      {loadingStatus ? (
                        <span className="text-[10.5px] font-mono text-[var(--muted-2)]">Checking</span>
                      ) : (
                        <span
                          className={`text-[10.5px] font-mono px-2 py-0.5 rounded border ${badgeStyle(
                            live?.status
                          )}`}
                        >
                          {live?.status === 'connected'
                            ? 'Ready'
                            : live?.status === 'partial'
                            ? 'Partial'
                            : 'Setup Needed'}
                        </span>
                      )}
                    </div>

                    <div>
                      <h3 className="text-[14px] font-semibold text-[var(--text)]">{node.title}</h3>
                      <p className="mt-0.5 text-[11.5px] text-[var(--muted)]">{node.layer}</p>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-[var(--muted-2)] pt-1 border-t border-[var(--line)]">
                      <span className="font-mono truncate">{node.databaseRecords[0]}</span>
                      {idx < AUTOMATION_MAP_NODES.length - 1 ? (
                        <span className="text-[#5278ff] font-mono">
                          → {String(node.step + 1).padStart(2, '0')}
                        </span>
                      ) : (
                        <span className="text-[#22d3ee] font-mono">Loop</span>
                      )}
                    </div>
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Rich Node Inspector Panel */}
        <aside
          aria-label="Automation node inspector"
          className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 flex flex-col gap-4"
        >
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--line)]">
            <div>
              <span className="text-[11px] font-mono text-[#7c99ff]">
                NODE {String(selectedNode.step).padStart(2, '0')} / 11 • {selectedNode.layer}
              </span>
              <h3 className="mt-1 text-[19px] font-semibold text-[var(--text)]">
                {selectedNode.title}
              </h3>
            </div>
            {selectedStatus && (
              <span
                className={`shrink-0 text-[11px] font-mono px-2.5 py-1 rounded-lg border ${badgeStyle(
                  selectedStatus.status
                )}`}
              >
                {selectedStatus.statusLabel}
              </span>
            )}
          </div>

          {/* 1. Purpose */}
          <div>
            <small className="text-[10.5px] font-mono uppercase tracking-[0.08em] text-[var(--muted-2)]">
              Purpose
            </small>
            <p className="mt-1 text-[13px] text-[var(--text)] leading-relaxed">
              {selectedNode.purpose}
            </p>
          </div>

          {/* 2. Input Data & 3. Processing Logic & 4. Output */}
          <div className="grid grid-cols-1 gap-3 p-3.5 rounded-xl border border-[var(--line)] bg-[var(--bg-2)]">
            <div>
              <small className="text-[10.5px] font-mono uppercase tracking-[0.08em] text-[#22d3ee]">
                Input Data
              </small>
              <p className="mt-0.5 text-[12.5px] text-[var(--muted)] leading-relaxed">
                {selectedNode.inputData}
              </p>
            </div>
            <div className="pt-2 border-t border-[var(--line)]">
              <small className="text-[10.5px] font-mono uppercase tracking-[0.08em] text-[#7c99ff]">
                Processing Logic
              </small>
              <p className="mt-0.5 text-[12.5px] text-[var(--muted)] leading-relaxed">
                {selectedNode.processingLogic}
              </p>
            </div>
            <div className="pt-2 border-t border-[var(--line)]">
              <small className="text-[10.5px] font-mono uppercase tracking-[0.08em] text-[#4ade80]">
                Output
              </small>
              <p className="mt-0.5 text-[12.5px] text-[var(--muted)] leading-relaxed">
                {selectedNode.outputData}
              </p>
            </div>
          </div>

          {/* 5. Related Database Records */}
          <div>
            <small className="text-[10.5px] font-mono uppercase tracking-[0.08em] text-[var(--muted-2)]">
              Related PostgreSQL Tables
            </small>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {selectedNode.databaseRecords.map((tbl) => (
                <code
                  key={tbl}
                  className="text-[11px] font-mono px-2 py-0.5 rounded border border-[var(--line)] bg-[var(--bg-2)] text-[#cbd5e1]"
                >
                  {tbl}
                </code>
              ))}
            </div>
          </div>

          {/* 6. Required Integrations */}
          <div>
            <small className="text-[10.5px] font-mono uppercase tracking-[0.08em] text-[var(--muted-2)]">
              Required Integrations &amp; Env Keys
            </small>
            <ul className="mt-1.5 flex flex-col gap-1 text-[12px] font-mono text-[var(--muted)]">
              {selectedNode.requiredIntegrations.map((req) => (
                <li key={req}>• {req}</li>
              ))}
            </ul>
          </div>

          {/* 7. Real Live Current Connection Status */}
          <div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--bg-2)]">
            <small className="text-[10.5px] font-mono uppercase tracking-[0.08em] text-[var(--muted-2)]">
              Current Live Connection Status
            </small>
            <p className="mt-1 text-[12.5px] text-[var(--text)]">
              {loadingStatus
                ? 'Checking server diagnostics...'
                : selectedStatus?.detail ?? 'Environment status unavailable.'}
            </p>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            {onOpenPlaygroundModule && (
              <button
                type="button"
                onClick={() => onOpenPlaygroundModule(selectedNode.playgroundModule)}
                className="rp-btn-primary h-9 px-3.5 rounded-lg text-[12px] font-semibold inline-flex items-center gap-1.5"
              >
                <span>Simulate This Stage</span>
                <FigmaIcon name="arrow" size={13} />
              </button>
            )}
            {onOpenDashboardSection && (
              <button
                type="button"
                onClick={() => onOpenDashboardSection(selectedNode.dashboardSection)}
                className="rp-btn-secondary h-9 px-3.5 rounded-lg text-[12px] font-medium"
              >
                Open Live Workspace Module
              </button>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
