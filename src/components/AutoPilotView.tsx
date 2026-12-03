'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  approveOrRejectAutoPilotAction,
  executeAutoPilotActionApi,
  fetchAutoPilotWorkspace,
  rollbackAutoPilotActionApi,
  runAutoPilotPlannerApi,
  updateAutoPilotSafetyApi,
  verifyAutoPilotActionApi,
} from '../services/cmsPublisher';
import {
  AutoPilotAction,
  AutoPilotLifecycleState,
  AutoPilotReadiness,
  AutoPilotSafetyPolicy,
  AutoPilotStatus,
  LiveAutoPilotActionRecord,
  LiveIntegrationSummary,
  WebsiteProfile,
} from '../types/rankpilot';
import { ErrorBanner } from './ui/AsyncStates';
import { EngineHeaderBanner, FigmaIcon } from './ui/FigmaPrimitives';

interface AutoPilotViewProps {
  site: WebsiteProfile;
  isReadOnlySample: boolean;
  actions: AutoPilotAction[];
  selectedActionId: string;
  onSelectAction: (id: string) => void;
  onUpdateStatus: (id: string, status: AutoPilotStatus) => void;
  onPublishAllApproved: () => void;
  onVerifyAllPublished: () => void;
  onNavigateToIntegrations: () => void;
  onAwaitingCountChange?: (count: number) => void;
  onNotify: (msg: string) => void;
  searchQuery: string;
}

type AutoPilotSubTab = 'queue' | 'monitor' | 'audit' | 'safety';

const LIFECYCLE_BADGE_FILTERS: {
  state: AutoPilotLifecycleState;
  label: string;
  badgeClass: string;
}[] = [
  { state: 'AWAITING_APPROVAL', label: 'Awaiting Approval', badgeClass: 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]' },
  { state: 'APPROVED', label: 'Approved', badgeClass: 'bg-[#5278ff] text-white' },
  { state: 'EXECUTING', label: 'Executing', badgeClass: 'bg-[rgba(99,102,241,0.22)] text-[#a5b4fc]' },
  { state: 'VERIFYING', label: 'Verifying', badgeClass: 'bg-[#8b5cf6] text-white' },
  { state: 'VERIFIED', label: 'Verified', badgeClass: 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]' },
  { state: 'FAILED', label: 'Failed', badgeClass: 'bg-[rgba(239,68,68,0.14)] text-[#fca5a5]' },
];

function getLifecycleBadgeClass(state: AutoPilotLifecycleState): string {
  switch (state) {
    case 'DISCOVERED':
    case 'PLANNED':
      return 'bg-[rgba(82,120,255,0.14)] text-[#8da6ff]';
    case 'AWAITING_APPROVAL':
      return 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]';
    case 'APPROVED':
      return 'bg-[#5278ff] text-white';
    case 'EXECUTING':
    case 'ROLLBACK_PENDING':
      return 'bg-[rgba(99,102,241,0.25)] text-[#c7d2fe]';
    case 'VERIFYING':
      return 'bg-[#8b5cf6] text-white';
    case 'VERIFIED':
      return 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]';
    case 'FAILED':
      return 'bg-[rgba(239,68,68,0.14)] text-[#fca5a5]';
    case 'ROLLED_BACK':
      return 'bg-[rgba(251,146,60,0.16)] text-[#fdba74]';
    case 'REJECTED':
    case 'CANCELLED':
    case 'EXPIRED':
      return 'bg-[var(--glass)] text-[var(--muted)] border border-[var(--line)]';
  }
}

function getReadinessBadge(readiness: AutoPilotReadiness): { label: string; cls: string } {
  switch (readiness) {
    case 'supported_by_integration':
      return { label: 'Supported by Integration', cls: 'bg-[rgba(34,197,94,0.12)] text-[#4ade80] border-[rgba(34,197,94,0.28)]' };
    case 'published':
      return { label: 'Published (Awaiting Verify)', cls: 'bg-[rgba(139,92,246,0.14)] text-[#c4b5fd] border-[rgba(139,92,246,0.3)]' };
    case 'verified':
      return { label: 'Verified Live', cls: 'bg-[rgba(34,197,94,0.18)] text-[#4ade80] border-[rgba(34,197,94,0.35)]' };
    case 'ready_for_approval':
      return { label: 'Ready for Approval (Setup CMS)', cls: 'bg-[rgba(245,158,11,0.12)] text-[#fbbf24] border-[rgba(245,158,11,0.28)]' };
    case 'preview_only':
    default:
      return { label: 'Preview Only', cls: 'bg-[var(--glass)] text-[var(--muted)] border-[var(--line)]' };
  }
}

function makeIdempotencyKey(prefix: string, id: string): string {
  return `${prefix}-${id.slice(0, 8)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export const AutoPilotView: React.FC<AutoPilotViewProps> = ({
  site,
  isReadOnlySample,
  actions: sampleActions,
  selectedActionId,
  onSelectAction,
  onUpdateStatus,
  onPublishAllApproved,
  onVerifyAllPublished,
  onNavigateToIntegrations,
  onAwaitingCountChange,
  onNotify,
  searchQuery,
}) => {
  const [subTab, setSubTab] = useState<AutoPilotSubTab>('queue');
  const [activeFilter, setActiveFilter] = useState<AutoPilotLifecycleState | 'ALL'>('ALL');
  const [loading, setLoading] = useState(false);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [planningBusy, setPlanningBusy] = useState(false);
  const [safetyBusy, setSafetyBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [conflictPromptActionId, setConflictPromptActionId] = useState<string | null>(null);

  const [liveActions, setLiveActions] = useState<LiveAutoPilotActionRecord[]>([]);
  const [executions, setExecutions] = useState<
    Array<{
      id: string;
      autopilot_action_id: string;
      execution_type: string;
      adapter_provider: string | null;
      http_status: number | null;
      response_summary: string | null;
      succeeded: boolean;
      created_at: string;
    }>
  >([]);
  const [verifications, setVerifications] = useState<
    Array<{
      id: string;
      autopilot_action_id: string;
      live_url: string;
      http_status: number;
      verified_matched: boolean;
      expected_snapshot: Record<string, unknown>;
      observed_snapshot: Record<string, unknown>;
      evidence: string[];
      mismatch_details: string | null;
      verified_at: string;
    }>
  >([]);
  const [rollbacks, setRollbacks] = useState<
    Array<{
      id: string;
      autopilot_action_id: string;
      third_party_conflict_detected: boolean;
      conflict_details: string | null;
      force_overwritten: boolean;
      status: string;
      error_message: string | null;
      rolled_back_at: string;
    }>
  >([]);
  const [auditEvents, setAuditEvents] = useState<
    Array<{
      id: string;
      autopilot_action_id: string | null;
      event_type: string;
      from_state: string | null;
      to_state: string | null;
      change_hash: string | null;
      details: Record<string, unknown>;
      created_at: string;
    }>
  >([]);
  const [integrations, setIntegrations] = useState<LiveIntegrationSummary[]>([]);
  const [safetyPolicy, setSafetyPolicy] = useState<AutoPilotSafetyPolicy | null>(null);
  const [emergencyReasonInput, setEmergencyReasonInput] = useState('');
  const [selectedLiveId, setSelectedLiveId] = useState<string>('');

  const loadWorkspace = useCallback(async () => {
    if (isReadOnlySample || !site.id) return;
    setLoading(true);
    setErrorMsg('');
    const res = await fetchAutoPilotWorkspace(site.id);
    setLoading(false);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setLiveActions(res.data.actions);
    setExecutions(res.data.executions);
    setVerifications(res.data.verifications);
    setRollbacks(res.data.rollbacks);
    setAuditEvents(res.data.auditEvents);
    setIntegrations(res.data.integrations);
    setSafetyPolicy(res.data.safetyPolicy);
    if (res.data.actions.length > 0) {
      setSelectedLiveId((prev) =>
        res.data.actions.some((a) => a.id === prev) ? prev : res.data.actions[0].id
      );
    }
    if (onAwaitingCountChange) {
      const awaiting = res.data.actions.filter((a) => a.lifecycle_state === 'AWAITING_APPROVAL').length;
      onAwaitingCountChange(awaiting);
    }
  }, [isReadOnlySample, site.id, onAwaitingCountChange]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  // Sample-mode compatibility helpers
  const sampleCounts = useMemo(() => {
    const map: Record<string, number> = {
      AWAITING_APPROVAL: 0,
      APPROVED: 0,
      EXECUTING: 0,
      VERIFYING: 0,
      VERIFIED: 0,
      FAILED: 0,
    };
    sampleActions.forEach((a) => {
      if (a.status === 'Awaiting Approval') map.AWAITING_APPROVAL += 1;
      else if (a.status === 'Approved') map.APPROVED += 1;
      else if (a.status === 'Published') map.VERIFYING += 1;
      else if (a.status === 'Verified') map.VERIFIED += 1;
      else if (a.status === 'Failed') map.FAILED += 1;
    });
    return map;
  }, [sampleActions]);

  const liveCounts = useMemo(() => {
    const map: Record<string, number> = {
      DISCOVERED: 0,
      PLANNED: 0,
      AWAITING_APPROVAL: 0,
      APPROVED: 0,
      EXECUTING: 0,
      VERIFYING: 0,
      VERIFIED: 0,
      FAILED: 0,
      REJECTED: 0,
      ROLLED_BACK: 0,
      CANCELLED: 0,
      EXPIRED: 0,
    };
    liveActions.forEach((a) => {
      map[a.lifecycle_state] = (map[a.lifecycle_state] ?? 0) + 1;
    });
    return map;
  }, [liveActions]);

  const filteredLiveActions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return liveActions.filter((a) => {
      if (activeFilter !== 'ALL' && a.lifecycle_state !== activeFilter) return false;
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q) ||
        a.action_code.toLowerCase().includes(q) ||
        (a.target_url ?? '').toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q)
      );
    });
  }, [liveActions, activeFilter, searchQuery]);

  const selectedLiveAction =
    liveActions.find((a) => a.id === selectedLiveId) ?? filteredLiveActions[0] ?? liveActions[0];

  const handlePlanActions = async () => {
    if (isReadOnlySample) return;
    setPlanningBusy(true);
    setErrorMsg('');
    const res = await runAutoPilotPlannerApi(site.id);
    setPlanningBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    onNotify(`Planner generated ${res.data.createdCount} new action(s) (${res.data.skippedDuplicates} already staged).`);
    await loadWorkspace();
  };

  const handleDecision = async (
    action: LiveAutoPilotActionRecord,
    decision: 'approve' | 'reject' | 'cancel' | 'request_approval'
  ) => {
    setBusyActionId(action.id);
    setErrorMsg('');
    const res = await approveOrRejectAutoPilotAction({
      actionId: action.id,
      decision,
      expectedChangeHash: action.change_hash ?? undefined,
    });
    setBusyActionId(null);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    onNotify(`${action.action_code} updated to ${res.data.action.lifecycle_state}.`);
    await loadWorkspace();
  };

  const handleExecute = async (action: LiveAutoPilotActionRecord, queueOnly = false) => {
    setBusyActionId(action.id);
    setErrorMsg('');
    const res = await executeAutoPilotActionApi({
      actionId: action.id,
      idempotencyKey: makeIdempotencyKey('exec', action.id),
      expectedChangeHash: action.change_hash ?? undefined,
      queueOnly,
    });
    setBusyActionId(null);
    if (!res.ok) {
      setErrorMsg(res.error);
      await loadWorkspace();
      return;
    }
    onNotify(
      res.data.queued
        ? `${action.action_code} queued in background execution worker.`
        : `${action.action_code} executed via ${action.adapter_provider}. Ready for live verification.`
    );
    await loadWorkspace();
  };

  const handleVerify = async (action: LiveAutoPilotActionRecord) => {
    setBusyActionId(action.id);
    setErrorMsg('');
    const res = await verifyAutoPilotActionApi(action.id);
    setBusyActionId(null);
    if (!res.ok) {
      setErrorMsg(res.error);
      await loadWorkspace();
      return;
    }
    onNotify(`${action.action_code} verified live on ${action.target_url ?? site.domain}.`);
    await loadWorkspace();
  };

  const handleRollback = async (action: LiveAutoPilotActionRecord, forceOverwriteConflict = false) => {
    setBusyActionId(action.id);
    setErrorMsg('');
    const res = await rollbackAutoPilotActionApi({
      actionId: action.id,
      idempotencyKey: makeIdempotencyKey('rb', action.id),
      forceOverwriteConflict,
      reason: 'Operator initiated rollback from AutoPilot Action Center.',
    });
    setBusyActionId(null);
    if (!res.ok) {
      if (res.code === 'THIRD_PARTY_EDIT_CONFLICT') {
        setConflictPromptActionId(action.id);
      }
      setErrorMsg(res.error);
      await loadWorkspace();
      return;
    }
    setConflictPromptActionId(null);
    onNotify(`${action.action_code} safely rolled back to previous snapshot.`);
    await loadWorkspace();
  };

  const handleToggleEmergencyStop = async (activate: boolean) => {
    if (isReadOnlySample) return;
    setSafetyBusy(true);
    setErrorMsg('');
    const res = await updateAutoPilotSafetyApi({
      websiteId: site.id,
      emergencyStopActive: activate,
      emergencyStopReason: activate
        ? emergencyReasonInput.trim() || 'Emergency Stop engaged by administrator.'
        : undefined,
    });
    setSafetyBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setSafetyPolicy(res.data.safetyPolicy);
    onNotify(activate ? 'Emergency Stop ENGAGED — all executions paused.' : 'Emergency Stop cleared.');
    await loadWorkspace();
  };

  const handleSaveSafetySettings = async (patch: {
    requireApproval?: boolean;
    minConfidence?: number;
    maxDailyExecutions?: number;
    blockOverlappingChanges?: boolean;
  }) => {
    if (isReadOnlySample) return;
    setSafetyBusy(true);
    const res = await updateAutoPilotSafetyApi({
      websiteId: site.id,
      ...patch,
    });
    setSafetyBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    setSafetyPolicy(res.data.safetyPolicy);
    onNotify('Updated AutoPilot safety guardrails.');
  };

  // Render Read-Only Sample Preview mode preserving existing Stitch experience
  if (isReadOnlySample) {
    const selectedSample =
      sampleActions.find((a) => a.id === selectedActionId) ?? sampleActions[0];
    return (
      <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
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
              Review evidence, preview diffs, approve changes, execute via CMS adapters, verify live, or roll back.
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
              disabled={sampleCounts.APPROVED === 0}
              onClick={onPublishAllApproved}
              className="h-9 px-4 rounded-[9px] rp-btn-primary inline-flex items-center gap-2 text-[12px] font-semibold disabled:opacity-50 whitespace-nowrap"
            >
              <FigmaIcon name="bolt" size={14} />
              <span>Publish Approved ({sampleCounts.APPROVED})</span>
            </button>
          </div>
        </div>

        <EngineHeaderBanner
          icon="bolt"
          kicker="Read-Only Sample Preview"
          title="Approval Guardrails & Safe Execution Engine"
          subtitle={`${sampleCounts.AWAITING_APPROVAL} sample awaiting approval · Sign in to run AutoPilot Planner, encrypted adapters, and live verification`}
          isLiveConnected={false}
        />

        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-7 flex flex-col gap-3">
            {sampleActions.map((action) => {
              const isSelected = selectedSample?.id === action.id;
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
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[rgba(245,158,11,0.14)] text-[#fbbf24]">
                      {action.status} (Sample)
                    </span>
                    <span className="px-2 py-0.5 rounded bg-[var(--glass)] border border-[var(--line)] text-[var(--muted)] font-mono text-[11px]">
                      {action.category}
                    </span>
                  </div>
                  <h2 className="text-[15px] font-semibold text-[var(--text)]">{action.title}</h2>
                  <p className="text-[13px] text-[var(--muted)]">{action.description}</p>
                </article>
              );
            })}
          </div>
          {selectedSample && (
            <aside className="lg:col-span-5 glass-card p-5 flex flex-col gap-4 lg:sticky lg:top-[74px]">
              <div className="pb-3 border-b border-[var(--line)]">
                <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#a78bfa]">
                  SAMPLE INSPECTOR • {selectedSample.code}
                </span>
                <h2 className="mt-1 text-[15px] font-semibold text-[var(--text)]">
                  {selectedSample.inspectorTitle}
                </h2>
              </div>
              <pre className="rounded-lg border border-[var(--line)] bg-[#060913] text-[#e2e8f0] p-3.5 font-mono text-[11.5px] overflow-x-auto leading-relaxed">
                <code>{selectedSample.diff.join('\n')}</code>
              </pre>
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--line)]">
                <button
                  type="button"
                  onClick={() => onUpdateStatus(selectedSample.id, 'Approved')}
                  className="h-9 px-4 rounded-[9px] rp-btn-primary text-[12px] font-semibold"
                >
                  Approve (Sign in Required)
                </button>
              </div>
            </aside>
          )}
        </section>
      </div>
    );
  }

  const connectedAdaptersCount = integrations.filter(
    (i) => i.status === 'connected' && i.capabilities.length > 0
  ).length;

  return (
    <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
      {/* Header & Top Actions */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
            <span>Growth Engines</span>
            <FigmaIcon name="chevron" size={11} />
            <span>AutoPilot</span>
          </div>
          <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
            Autonomous AutoPilot Engine
          </h1>
          <p className="mt-1 text-[13px] text-[var(--muted)]">
            Plan changes from real audits, inspect cryptographic diffs, require explicit human approval, execute via CMS adapters, verify live HTML, or roll back safely.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={planningBusy}
            onClick={handlePlanActions}
            className="h-9 px-3.5 rounded-[9px] rp-btn-secondary inline-flex items-center gap-2 text-[12px] font-semibold disabled:opacity-50 whitespace-nowrap"
          >
            <FigmaIcon name="spark" size={14} />
            <span>{planningBusy ? 'Planning...' : 'Run Action Planner'}</span>
          </button>

          <button
            type="button"
            disabled={safetyBusy}
            onClick={() => handleToggleEmergencyStop(!safetyPolicy?.emergency_stop_active)}
            className={`h-9 px-3.5 rounded-[9px] text-[12px] font-semibold whitespace-nowrap border transition-colors ${
              safetyPolicy?.emergency_stop_active
                ? 'bg-[rgba(34,197,94,0.16)] border-[rgba(34,197,94,0.35)] text-[#4ade80]'
                : 'bg-[rgba(239,68,68,0.14)] border-[rgba(239,68,68,0.4)] text-[#fca5a5] hover:bg-[rgba(239,68,68,0.22)]'
            }`}
          >
            {safetyPolicy?.emergency_stop_active ? 'Clear Emergency Stop' : 'Emergency Stop'}
          </button>
        </div>
      </div>

      {safetyPolicy?.emergency_stop_active && (
        <div className="rounded-xl border border-[rgba(239,68,68,0.45)] bg-[rgba(239,68,68,0.12)] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-[12.5px] text-[#fecaca]">
            <strong className="uppercase tracking-wide text-[#fca5a5]">Emergency Stop Active:</strong>{' '}
            {safetyPolicy.emergency_stop_reason ?? 'All automated CMS executions and queued jobs are halted.'}
          </div>
          <button
            type="button"
            onClick={() => handleToggleEmergencyStop(false)}
            className="h-8 px-3 rounded-lg bg-[#22c55e] text-[#052e16] text-[11.5px] font-semibold"
          >
            Resume Operations
          </button>
        </div>
      )}

      <EngineHeaderBanner
        icon="bolt"
        kicker="Production Execution Lifecycle"
        title={
          connectedAdaptersCount > 0
            ? `${connectedAdaptersCount} Execution Adapter(s) Connected`
            : 'Preview-First Mode (No CMS Adapter Connected Yet)'
        }
        subtitle={`${liveCounts.AWAITING_APPROVAL} awaiting approval · ${liveCounts.APPROVED} approved · ${liveCounts.VERIFYING} awaiting verify · ${liveCounts.VERIFIED} verified live`}
        isLiveConnected={connectedAdaptersCount > 0}
      />

      {/* Sub-view Navigation */}
      <div className="flex flex-wrap gap-1 p-1 rounded-[10px] border border-[var(--line)] bg-[var(--glass)] w-fit">
        {[
          { id: 'queue', label: `Action Queue & Diff (${liveActions.length})` },
          { id: 'monitor', label: `Execution & Verify (${executions.length})` },
          { id: 'audit', label: `Audit Trail (${auditEvents.length})` },
          { id: 'safety', label: 'Safety & Kill Switch' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id as AutoPilotSubTab)}
            className={`px-3 py-1.5 rounded-[7px] text-[12px] font-medium transition-colors whitespace-nowrap ${
              subTab === tab.id ? 'bg-[#5278ff] text-white' : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {errorMsg && <ErrorBanner message={errorMsg} />}

      {subTab === 'queue' && (
        <>
          {/* Lifecycle Pipeline Filters */}
          <section aria-label="AutoPilot status counts" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {LIFECYCLE_BADGE_FILTERS.map((item) => {
              const isSelected = activeFilter === item.state;
              return (
                <button
                  key={item.state}
                  type="button"
                  onClick={() => setActiveFilter(isSelected ? 'ALL' : item.state)}
                  className={`glass-card text-left p-3.5 transition-all ${
                    isSelected
                      ? 'border-[#5278ff] ring-1 ring-[#5278ff] bg-[rgba(82,120,255,0.08)]'
                      : 'hover:border-[var(--line-strong)]'
                  }`}
                >
                  <span className={`inline-block text-[10.5px] font-medium px-2 py-0.5 rounded-full ${item.badgeClass}`}>
                    {item.label}
                  </span>
                  <p className="text-[22px] font-semibold text-[var(--text)] tabular-nums mt-2">
                    {liveCounts[item.state] ?? 0}
                  </p>
                </button>
              );
            })}
          </section>

          {loading ? (
            <div className="glass-card p-8 text-center text-[13px] text-[var(--muted)]">
              Loading AutoPilot workspace from PostgreSQL...
            </div>
          ) : (
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Left Queue */}
              <div className="lg:col-span-7 flex flex-col gap-3">
                {filteredLiveActions.map((action) => {
                  const isSelected = selectedLiveAction?.id === action.id;
                  const readinessBadge = getReadinessBadge(action.readiness);
                  return (
                    <article
                      key={action.id}
                      onClick={() => setSelectedLiveId(action.id)}
                      className={`glass-card cursor-pointer p-4 sm:p-5 flex flex-col gap-2.5 transition-all ${
                        isSelected
                          ? 'border-[#5278ff] ring-1 ring-[#5278ff] bg-[rgba(82,120,255,0.07)]'
                          : 'hover:border-[var(--line-strong)]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold ${getLifecycleBadgeClass(action.lifecycle_state)}`}>
                            {action.lifecycle_state}
                          </span>
                          <span className={`px-2 py-0.5 rounded border text-[10.5px] font-medium ${readinessBadge.cls}`}>
                            {readinessBadge.label}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-[var(--glass)] border border-[var(--line)] text-[var(--muted)] font-mono text-[10.5px]">
                            {action.action_type}
                          </span>
                        </div>
                        <span className="text-[11px] font-medium text-[#8da6ff] tabular-nums">
                          {action.confidence}% Confidence
                        </span>
                      </div>

                      <h2 className="text-[15px] font-semibold text-[var(--text)]">{action.title}</h2>
                      <p className={`text-[12.5px] leading-relaxed ${action.last_error ? 'text-[#fca5a5]' : 'text-[var(--muted)]'}`}>
                        {action.last_error ?? action.description}
                      </p>

                      <div className="flex items-center justify-between pt-2 border-t border-[var(--line)] text-[11px] text-[var(--muted-2)]">
                        <span className="font-mono truncate max-w-[70%]">
                          {action.target_url ?? site.domain} · {action.adapter_provider}
                        </span>
                        <span className="text-[#8da6ff] font-medium">
                          {isSelected ? 'Inspecting →' : action.action_code}
                        </span>
                      </div>
                    </article>
                  );
                })}

                {filteredLiveActions.length === 0 && (
                  <div className="glass-card p-8 text-center flex flex-col items-center gap-3">
                    <FigmaIcon name="bolt" size={28} className="text-[var(--muted-2)]" />
                    <p className="text-[15px] font-semibold text-[var(--text)]">
                      No persisted AutoPilot actions yet
                    </p>
                    <p className="text-[12.5px] text-[var(--muted)] max-w-md">
                      Run the Action Planner to synthesize real opportunities from crawled findings, SEO strategy maps, landing audits, and AEO gaps.
                    </p>
                    <button
                      type="button"
                      disabled={planningBusy}
                      onClick={handlePlanActions}
                      className="px-4 py-2 rounded-lg rp-btn-primary text-[12px] font-semibold"
                    >
                      {planningBusy ? 'Planning...' : 'Run Action Planner'}
                    </button>
                  </div>
                )}
              </div>

              {/* Right Inspector: Diff, Approval Hash, Execution, Verify, Rollback */}
              {selectedLiveAction && (
                <aside className="lg:col-span-5 glass-card p-5 flex flex-col gap-4 lg:sticky lg:top-[74px]">
                  <div className="flex items-start justify-between gap-2 pb-3 border-b border-[var(--line)]">
                    <div className="min-w-0">
                      <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#a78bfa]">
                        INSPECTOR • {selectedLiveAction.action_code}
                      </span>
                      <h2 className="mt-1 text-[15px] font-semibold text-[var(--text)]">
                        {selectedLiveAction.inspector_title}
                      </h2>
                    </div>
                    <span className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold shrink-0 ${getLifecycleBadgeClass(selectedLiveAction.lifecycle_state)}`}>
                      {selectedLiveAction.lifecycle_state}
                    </span>
                  </div>

                  {/* Adapter & Approval Hash Metadata */}
                  <div className="grid grid-cols-2 gap-2 text-[11.5px]">
                    <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-2.5">
                      <span className="text-[10px] uppercase tracking-wider text-[var(--muted-2)]">Adapter</span>
                      <p className="font-mono text-[var(--text)] mt-0.5">{selectedLiveAction.adapter_provider}</p>
                    </div>
                    <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-2.5">
                      <span className="text-[10px] uppercase tracking-wider text-[var(--muted-2)]">Change Hash</span>
                      <p className="font-mono text-[var(--text)] mt-0.5 truncate">
                        {selectedLiveAction.change_hash ? selectedLiveAction.change_hash.slice(0, 14) : 'pending'}
                      </p>
                    </div>
                  </div>

                  {selectedLiveAction.approved_at && (
                    <div className="rounded-lg border border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.08)] px-3 py-2 text-[11.5px] text-[#86efac]">
                      Approved {new Date(selectedLiveAction.approved_at).toLocaleString()} · Hash locked:{' '}
                      <code className="font-mono">{selectedLiveAction.approved_change_hash?.slice(0, 12)}</code>
                    </div>
                  )}

                  {/* Evidence */}
                  <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3.5 flex flex-col gap-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text)]">
                      Evidence &amp; Scope
                    </span>
                    <ul className="text-[12px] text-[var(--muted)] flex flex-col gap-1 leading-relaxed">
                      {(selectedLiveAction.evidence ?? []).map((line, i) => (
                        <li key={i}>• {line}</li>
                      ))}
                    </ul>
                  </div>

                  {/* Original vs Proposed Diff */}
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text)]">
                      Structured Change Diff
                    </span>
                    <pre className="rounded-lg border border-[var(--line)] bg-[#060913] text-[#e2e8f0] p-3.5 font-mono text-[11.5px] overflow-x-auto leading-relaxed max-h-60">
                      <code>
                        {(selectedLiveAction.diff_lines ?? []).map((line, i) => {
                          const isRemoved = line.startsWith('-');
                          const isAdded = line.startsWith('+');
                          return (
                            <span
                              key={i}
                              className={`block ${
                                isRemoved ? 'text-[#f87171]' : isAdded ? 'text-[#4ade80]' : 'text-[#cbd5e1]'
                              }`}
                            >
                              {line}
                            </span>
                          );
                        })}
                      </code>
                    </pre>
                  </div>

                  {conflictPromptActionId === selectedLiveAction.id && (
                    <div className="rounded-lg border border-[rgba(245,158,11,0.45)] bg-[rgba(245,158,11,0.12)] p-3 flex flex-col gap-2 text-[12px] text-[#fde68a]">
                      <strong>Third-party edit detected on live page!</strong>
                      <p>The live page no longer matches either our deployed payload or previous snapshot.</p>
                      <button
                        type="button"
                        disabled={busyActionId === selectedLiveAction.id}
                        onClick={() => handleRollback(selectedLiveAction, true)}
                        className="h-8 px-3 rounded-lg bg-[#ef4444] text-white text-[11.5px] font-semibold w-fit"
                      >
                        Force Overwrite &amp; Roll Back
                      </button>
                    </div>
                  )}

                  {/* Server-Guarded State Transitions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--line)]">
                    {(selectedLiveAction.lifecycle_state === 'DISCOVERED' ||
                      selectedLiveAction.lifecycle_state === 'PLANNED' ||
                      selectedLiveAction.lifecycle_state === 'REJECTED' ||
                      selectedLiveAction.lifecycle_state === 'EXPIRED') && (
                      <>
                        <button
                          type="button"
                          disabled={busyActionId === selectedLiveAction.id}
                          onClick={() => handleDecision(selectedLiveAction, 'cancel')}
                          className="h-9 px-3 rounded-[9px] rp-btn-secondary text-[12px] font-semibold"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={busyActionId === selectedLiveAction.id}
                          onClick={() => handleDecision(selectedLiveAction, 'request_approval')}
                          className="h-9 px-4 rounded-[9px] rp-btn-primary text-[12px] font-semibold"
                        >
                          Submit for Approval
                        </button>
                      </>
                    )}

                    {selectedLiveAction.lifecycle_state === 'AWAITING_APPROVAL' && (
                      <>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyActionId === selectedLiveAction.id}
                            onClick={() => handleDecision(selectedLiveAction, 'reject')}
                            className="h-9 px-3 rounded-[9px] rp-btn-secondary text-[12px] font-semibold"
                          >
                            Reject
                          </button>
                          <button
                            type="button"
                            disabled={busyActionId === selectedLiveAction.id}
                            onClick={() => handleDecision(selectedLiveAction, 'cancel')}
                            className="h-9 px-3 rounded-[9px] rp-btn-secondary text-[12px] font-semibold"
                          >
                            Cancel
                          </button>
                        </div>
                        <button
                          type="button"
                          disabled={busyActionId === selectedLiveAction.id}
                          onClick={() => handleDecision(selectedLiveAction, 'approve')}
                          className="h-9 px-4 rounded-[9px] rp-btn-primary text-[12px] font-semibold"
                        >
                          {busyActionId === selectedLiveAction.id ? 'Approving...' : 'Approve Change'}
                        </button>
                      </>
                    )}

                    {selectedLiveAction.lifecycle_state === 'APPROVED' && (
                      <>
                        <button
                          type="button"
                          disabled={busyActionId === selectedLiveAction.id}
                          onClick={() => handleDecision(selectedLiveAction, 'cancel')}
                          className="h-9 px-3 rounded-[9px] rp-btn-secondary text-[12px] font-semibold"
                        >
                          Cancel
                        </button>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={onNavigateToIntegrations}
                            className="h-9 px-3 rounded-[9px] rp-btn-secondary text-[12px] font-semibold"
                          >
                            Adapters
                          </button>
                          <button
                            type="button"
                            disabled={busyActionId === selectedLiveAction.id || safetyPolicy?.emergency_stop_active}
                            onClick={() => handleExecute(selectedLiveAction, false)}
                            className="h-9 px-4 rounded-[9px] rp-btn-primary text-[12px] font-semibold disabled:opacity-50"
                          >
                            {busyActionId === selectedLiveAction.id ? 'Executing...' : 'Execute via Adapter'}
                          </button>
                        </div>
                      </>
                    )}

                    {selectedLiveAction.lifecycle_state === 'VERIFYING' && (
                      <>
                        <button
                          type="button"
                          disabled={busyActionId === selectedLiveAction.id}
                          onClick={() => handleRollback(selectedLiveAction)}
                          className="h-9 px-3 rounded-[9px] border border-[rgba(239,68,68,0.45)] text-[#fca5a5] text-[12px] font-semibold"
                        >
                          Roll Back
                        </button>
                        <button
                          type="button"
                          disabled={busyActionId === selectedLiveAction.id}
                          onClick={() => handleVerify(selectedLiveAction)}
                          className="h-9 px-4 rounded-[9px] bg-[#22c55e] text-[#052e16] text-[12px] font-semibold"
                        >
                          {busyActionId === selectedLiveAction.id ? 'Verifying...' : 'Verify Live HTML'}
                        </button>
                      </>
                    )}

                    {selectedLiveAction.lifecycle_state === 'VERIFIED' && (
                      <button
                        type="button"
                        disabled={busyActionId === selectedLiveAction.id}
                        onClick={() => handleRollback(selectedLiveAction)}
                        className="h-9 px-4 rounded-[9px] border border-[rgba(239,68,68,0.45)] text-[#fca5a5] hover:bg-[rgba(239,68,68,0.12)] text-[12px] font-semibold"
                      >
                        {busyActionId === selectedLiveAction.id ? 'Rolling back...' : 'Safe Rollback'}
                      </button>
                    )}

                    {selectedLiveAction.lifecycle_state === 'FAILED' && (
                      <>
                        <button
                          type="button"
                          onClick={onNavigateToIntegrations}
                          className="h-9 px-3 rounded-[9px] rp-btn-secondary text-[12px] font-semibold"
                        >
                          Configure Adapter
                        </button>
                        <button
                          type="button"
                          disabled={busyActionId === selectedLiveAction.id}
                          onClick={() => handleDecision(selectedLiveAction, 'request_approval')}
                          className="h-9 px-4 rounded-[9px] rp-btn-primary text-[12px] font-semibold"
                        >
                          Re-Stage for Approval
                        </button>
                      </>
                    )}
                  </div>
                </aside>
              )}
            </section>
          )}
        </>
      )}

      {subTab === 'monitor' && (
        <div className="flex flex-col gap-4">
          <div className="glass-card p-5">
            <h2 className="text-[15px] font-semibold text-[var(--text)] mb-3">
              Live HTML Verifications ({verifications.length})
            </h2>
            {verifications.length === 0 ? (
              <p className="text-[12.5px] text-[var(--muted)]">No live verifications recorded yet.</p>
            ) : (
              <div className="divide-y divide-[var(--line)]">
                {verifications.map((v) => (
                  <div key={v.id} className="py-3 flex flex-col gap-1.5 text-[12.5px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[var(--text)]">{v.live_url}</span>
                      <span className={v.verified_matched ? 'text-[#4ade80] font-semibold' : 'text-[#fca5a5] font-semibold'}>
                        {v.verified_matched ? `Matched (HTTP ${v.http_status})` : `Mismatch (HTTP ${v.http_status})`}
                      </span>
                    </div>
                    {v.mismatch_details && <p className="text-[#fca5a5] text-[12px]">{v.mismatch_details}</p>}
                    <p className="text-[11.5px] text-[var(--muted)]">
                      {(v.evidence ?? []).join(' · ')} · {new Date(v.verified_at).toLocaleString()}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="glass-card p-5">
            <h2 className="text-[15px] font-semibold text-[var(--text)] mb-3">
              Rollback History ({rollbacks.length})
            </h2>
            {rollbacks.length === 0 ? (
              <p className="text-[12.5px] text-[var(--muted)]">No rollbacks executed yet.</p>
            ) : (
              <div className="divide-y divide-[var(--line)]">
                {rollbacks.map((rb) => (
                  <div key={rb.id} className="py-3 text-[12.5px] flex items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-[var(--text)]">
                        Status: {rb.status} {rb.third_party_conflict_detected ? '· 3P Conflict Detected' : ''}
                      </p>
                      {rb.conflict_details && <p className="text-[#fbbf24] text-[11.5px]">{rb.conflict_details}</p>}
                      {rb.error_message && <p className="text-[#fca5a5] text-[11.5px]">{rb.error_message}</p>}
                    </div>
                    <span className="text-[11px] text-[var(--muted-2)]">
                      {new Date(rb.rolled_back_at).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'audit' && (
        <div className="glass-card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                <th className="px-4 py-3 font-medium">Timestamp</th>
                <th className="px-4 py-3 font-medium">Event</th>
                <th className="px-4 py-3 font-medium">Transition</th>
                <th className="px-4 py-3 font-medium">Change Hash</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)] text-[12.5px]">
              {auditEvents.map((ev) => (
                <tr key={ev.id} className="hover:bg-[var(--glass-hover)]">
                  <td className="px-4 py-3 font-mono text-[11.5px] text-[var(--muted)] whitespace-nowrap">
                    {new Date(ev.created_at).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 font-semibold text-[var(--text)]">{ev.event_type}</td>
                  <td className="px-4 py-3 font-mono text-[11.5px] text-[#8da6ff]">
                    {ev.from_state || '—'} → {ev.to_state || '—'}
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-[var(--muted-2)]">
                    {ev.change_hash ? ev.change_hash.slice(0, 14) : '—'}
                  </td>
                </tr>
              ))}
              {auditEvents.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-[var(--muted)]">
                    No audit events logged yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'safety' && safetyPolicy && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="glass-card p-6 flex flex-col gap-4">
            <h2 className="text-[15px] font-semibold text-[var(--text)]">Emergency Stop Kill Switch</h2>
            <p className="text-[12.5px] text-[var(--muted)]">
              Immediately pauses all AutoPilot execution routes, cancels queued background execution jobs, and records an immutable audit event.
            </p>
            <input
              type="text"
              value={emergencyReasonInput}
              onChange={(e) => setEmergencyReasonInput(e.target.value)}
              placeholder="Optional Emergency Stop reason..."
              className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
            />
            <button
              type="button"
              disabled={safetyBusy}
              onClick={() => handleToggleEmergencyStop(!safetyPolicy.emergency_stop_active)}
              className={`h-9 px-4 rounded-lg text-[12px] font-semibold w-fit ${
                safetyPolicy.emergency_stop_active
                  ? 'bg-[#22c55e] text-[#052e16]'
                  : 'bg-[#ef4444] text-white'
              }`}
            >
              {safetyPolicy.emergency_stop_active ? 'Clear Emergency Stop' : 'Activate Emergency Stop'}
            </button>
          </div>

          <div className="glass-card p-6 flex flex-col gap-4">
            <h2 className="text-[15px] font-semibold text-[var(--text)]">Execution Safety Policies</h2>
            <label className="flex items-center justify-between gap-3 text-[13px]">
              <span>Require explicit human approval before execution</span>
              <input
                type="checkbox"
                checked={safetyPolicy.require_approval}
                onChange={(e) => handleSaveSafetySettings({ requireApproval: e.target.checked })}
                className="w-4 h-4 accent-[#5278ff]"
              />
            </label>
            <label className="flex items-center justify-between gap-3 text-[13px]">
              <span>Block overlapping changes within 14d window</span>
              <input
                type="checkbox"
                checked={safetyPolicy.block_overlapping_changes}
                onChange={(e) => handleSaveSafetySettings({ blockOverlappingChanges: e.target.checked })}
                className="w-4 h-4 accent-[#5278ff]"
              />
            </label>
            <div className="flex items-center justify-between gap-3 text-[13px]">
              <span>Max daily executions</span>
              <input
                type="number"
                min={1}
                max={200}
                value={safetyPolicy.max_daily_executions}
                onChange={(e) => handleSaveSafetySettings({ maxDailyExecutions: Number(e.target.value) })}
                className="w-20 h-8 px-2 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-right font-mono"
              />
            </div>
            <div className="flex items-center justify-between gap-3 text-[13px]">
              <span>Minimum confidence floor (%)</span>
              <input
                type="number"
                min={0}
                max={100}
                value={safetyPolicy.min_confidence}
                onChange={(e) => handleSaveSafetySettings({ minConfidence: Number(e.target.value) })}
                className="w-20 h-8 px-2 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-right font-mono"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
