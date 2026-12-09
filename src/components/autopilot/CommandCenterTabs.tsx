'use client';

import React, { useState } from 'react';
import type {
  AutoPilotSafetyPolicy,
  AutomationEngineScope,
  AutomationInsightsSummary,
  GlobalKillSwitchState,
} from '@/src/types/rankpilot';
import { FigmaIcon } from '../ui/FigmaPrimitives';

const ALL_ENGINES: Array<{ id: AutomationEngineScope; label: string; desc: string }> = [
  { id: 'seo', label: 'Technical SEO', desc: 'Crawl findings, technical scores, robots & sitemaps' },
  { id: 'keywords', label: 'Keyword Intel', desc: 'Search opportunities & tracked keyword drops' },
  { id: 'ai_visibility', label: 'AI Visibility', desc: 'Competitor citations & brand mention shifts' },
  { id: 'content', label: 'Content Studio', desc: 'Approved drafts, internal link gaps, stale copy' },
  { id: 'system', label: 'CMS & Workers', desc: 'CMS publish failures & dead-letter alerts' },
];

export const CommandCenterTab: React.FC<{
  websiteDomain: string;
  safetyPolicy: AutoPilotSafetyPolicy | null;
  killSwitchState: GlobalKillSwitchState | null;
  insights: AutomationInsightsSummary | null;
  busy: boolean;
  onSaveSafety: (patch: {
    automationEnabled?: boolean;
    monitoredEngines?: AutomationEngineScope[];
    monitoringFrequency?: 'hourly' | 'daily' | 'weekly' | 'manual';
    autoCreateRecommendations?: boolean;
    autoCreateBriefs?: boolean;
    autoScheduleApprovedContent?: boolean;
    requireApproval?: boolean;
    maxDailyExecutions?: number;
  }) => Promise<void>;
  onToggleKillSwitch: (params: {
    scope: 'organization' | 'website' | 'both';
    active: boolean;
    reason?: string;
  }) => Promise<void>;
  onRunMonitoringScan: () => Promise<void>;
}> = ({
  websiteDomain,
  safetyPolicy,
  killSwitchState,
  insights,
  busy,
  onSaveSafety,
  onToggleKillSwitch,
  onRunMonitoringScan,
}) => {
  const [killReason, setKillReason] = useState('');
  const [killScope, setKillScope] = useState<'organization' | 'website' | 'both'>('both');

  const isKillActive = Boolean(killSwitchState?.effectiveKillSwitchActive);
  const monitoredSet = new Set<AutomationEngineScope>(
    safetyPolicy?.monitored_engines ?? ['seo', 'keywords', 'ai_visibility', 'content']
  );

  const toggleEngine = async (engine: AutomationEngineScope) => {
    const next = new Set(monitoredSet);
    if (next.has(engine)) {
      if (next.size <= 1) return;
      next.delete(engine);
    } else {
      next.add(engine);
    }
    await onSaveSafety({ monitoredEngines: Array.from(next) });
  };

  const measured = insights?.measuredMetrics;

  return (
    <div className="flex flex-col gap-5">
      {/* Measured Automation Telemetry KPI Strip */}
      <section className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
        {[
          { label: 'Active Rules', value: measured?.activeRulesCount ?? 0, tone: 'text-[#8da6ff]' },
          { label: 'Pending Approvals', value: measured?.pendingApprovals ?? 0, tone: 'text-[#fbbf24]' },
          { label: 'Verified Runs', value: measured?.completedActions ?? 0, tone: 'text-[#4ade80]' },
          { label: 'Failed Runs', value: measured?.failedActions ?? 0, tone: 'text-[#fca5a5]' },
          { label: 'Monitoring Events', value: measured?.totalMonitoringEvents ?? 0, tone: 'text-[var(--text)]' },
          { label: 'Queued Jobs', value: measured?.queuedJobsCount ?? 0, tone: 'text-[#a5b4fc]' },
        ].map((kpi) => (
          <div key={kpi.label} className="glass-card p-4 flex flex-col gap-1">
            <span className="text-[11px] font-medium text-[var(--muted)]">{kpi.label}</span>
            <p className={`text-[24px] font-semibold tracking-tight tabular-nums ${kpi.tone}`}>
              {kpi.value}
            </p>
          </div>
        ))}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Global & Website Kill Switch */}
        <section className="lg:col-span-5 glass-card p-5 flex flex-col gap-4 border-[rgba(239,68,68,0.28)]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#fca5a5]">
                Emergency Circuit Breaker
              </span>
              <h2 className="mt-1 text-[16px] font-semibold text-[var(--text)]">
                Global &amp; Website Kill Switch
              </h2>
            </div>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${
                isKillActive
                  ? 'bg-[#ef4444] text-white'
                  : 'bg-[rgba(34,197,94,0.16)] text-[#4ade80]'
              }`}
            >
              {isKillActive ? 'HALTED' : 'ARMED & HEALTHY'}
            </span>
          </div>

          <p className="text-[12.5px] text-[var(--muted)] leading-relaxed">
            Instantly blocks all automated rules, workers, and CMS publishing across your organization or this website ({websiteDomain}), and cancels pending queued automation jobs.
          </p>

          <div className="grid grid-cols-2 gap-2 text-[11.5px]">
            <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-2.5">
              <span className="text-[10px] uppercase tracking-wider text-[var(--muted-2)]">Org Kill Switch</span>
              <p className={`font-semibold mt-0.5 ${killSwitchState?.organizationKillSwitchActive ? 'text-[#fca5a5]' : 'text-[#4ade80]'}`}>
                {killSwitchState?.organizationKillSwitchActive ? 'ENGAGED' : 'Clear'}
              </p>
            </div>
            <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-2.5">
              <span className="text-[10px] uppercase tracking-wider text-[var(--muted-2)]">Site Stop</span>
              <p className={`font-semibold mt-0.5 ${killSwitchState?.websiteEmergencyStopActive ? 'text-[#fca5a5]' : 'text-[#4ade80]'}`}>
                {killSwitchState?.websiteEmergencyStopActive ? 'ENGAGED' : 'Clear'}
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <label className="text-[11.5px] font-medium text-[var(--muted)]">
              Target Scope
            </label>
            <select
              value={killScope}
              onChange={(e) => setKillScope(e.target.value as 'organization' | 'website' | 'both')}
              className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
            >
              <option value="both">Organization-Wide + {websiteDomain}</option>
              <option value="organization">Organization-Wide Only</option>
              <option value="website">This Website Only ({websiteDomain})</option>
            </select>

            <input
              type="text"
              value={killReason}
              onChange={(e) => setKillReason(e.target.value)}
              placeholder="Audit reason for pause/resume..."
              className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
            />
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() =>
              onToggleKillSwitch({
                scope: killScope,
                active: !isKillActive,
                reason: killReason.trim() || undefined,
              })
            }
            className={`h-9 px-4 rounded-lg text-[12px] font-semibold whitespace-nowrap inline-flex items-center justify-center gap-2 disabled:opacity-50 ${
              isKillActive
                ? 'bg-[#22c55e] text-[#052e16] hover:brightness-105'
                : 'bg-[#ef4444] text-white hover:brightness-105'
            }`}
          >
            <FigmaIcon name="shield" size={14} />
            <span>{isKillActive ? 'Deactivate Kill Switch & Resume' : 'Engage Global Kill Switch'}</span>
          </button>
        </section>

        {/* Cross-Engine Monitoring Configuration */}
        <section className="lg:col-span-7 glass-card p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--line)]">
            <div>
              <h2 className="text-[16px] font-semibold text-[var(--text)]">
                Cross-Engine Monitoring &amp; Guardrails
              </h2>
              <p className="text-[12px] text-[var(--muted)]">
                Choose which growth engines feed real signals into your automation rules.
              </p>
            </div>
            <button
              type="button"
              disabled={busy || isKillActive}
              onClick={onRunMonitoringScan}
              className="h-9 px-3.5 rounded-[9px] rp-btn-primary text-[12px] font-semibold inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
            >
              <FigmaIcon name="refresh" size={14} />
              <span>Run Monitoring Scan Now</span>
            </button>
          </div>

          {safetyPolicy && (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex items-center justify-between gap-3 p-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px]">
                  <div>
                    <p className="font-semibold text-[var(--text)]">Automation Engine Enabled</p>
                    <p className="text-[11px] text-[var(--muted)]">Allow monitoring scans &amp; rules to evaluate</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={safetyPolicy.automation_enabled ?? true}
                    disabled={busy}
                    onChange={(e) => onSaveSafety({ automationEnabled: e.target.checked })}
                    className="w-4 h-4 accent-[#5278ff]"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 p-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px]">
                  <div>
                    <p className="font-semibold text-[var(--text)]">Human Approval Required</p>
                    <p className="text-[11px] text-[var(--muted)]">CMS edits &amp; publishes require review</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={safetyPolicy.require_approval}
                    disabled={busy}
                    onChange={(e) => onSaveSafety({ requireApproval: e.target.checked })}
                    className="w-4 h-4 accent-[#5278ff]"
                  />
                </label>
              </div>

              <div>
                <p className="text-[11.5px] font-semibold uppercase tracking-wider text-[var(--muted-2)] mb-2">
                  Monitored Growth Engines
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {ALL_ENGINES.map((eng) => {
                    const enabled = monitoredSet.has(eng.id);
                    return (
                      <label
                        key={eng.id}
                        className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                          enabled
                            ? 'border-[rgba(82,120,255,0.45)] bg-[rgba(82,120,255,0.08)]'
                            : 'border-[var(--line)] bg-[var(--glass)]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={enabled}
                          disabled={busy}
                          onChange={() => toggleEngine(eng.id)}
                          className="mt-0.5 w-4 h-4 accent-[#5278ff]"
                        />
                        <div className="min-w-0">
                          <p className="text-[12.5px] font-semibold text-[var(--text)]">{eng.label}</p>
                          <p className="text-[11px] text-[var(--muted)]">{eng.desc}</p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[var(--line)]">
                <div>
                  <label className="block text-[11px] font-medium text-[var(--muted)] mb-1">
                    Monitoring Cadence
                  </label>
                  <select
                    value={safetyPolicy.monitoring_frequency ?? 'daily'}
                    disabled={busy}
                    onChange={(e) =>
                      onSaveSafety({
                        monitoringFrequency: e.target.value as 'hourly' | 'daily' | 'weekly' | 'manual',
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
                  >
                    <option value="hourly">Hourly</option>
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="manual">Manual Only</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[var(--muted)] mb-1">
                    Daily Execution Cap
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={safetyPolicy.max_daily_executions}
                    disabled={busy}
                    onChange={(e) => onSaveSafety({ maxDailyExecutions: Number(e.target.value) })}
                    className="w-full h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)] tabular-nums"
                  />
                </div>

                <div className="flex flex-col justify-end gap-1.5 text-[12px]">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={safetyPolicy.auto_create_recommendations ?? true}
                      disabled={busy}
                      onChange={(e) => onSaveSafety({ autoCreateRecommendations: e.target.checked })}
                      className="w-3.5 h-3.5 accent-[#5278ff]"
                    />
                    <span>Auto-create recommendations</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={safetyPolicy.auto_create_briefs ?? false}
                      disabled={busy}
                      onChange={(e) => onSaveSafety({ autoCreateBriefs: e.target.checked })}
                      className="w-3.5 h-3.5 accent-[#5278ff]"
                    />
                    <span>Auto-create content briefs</span>
                  </label>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export const InsightsTab: React.FC<{
  insights: AutomationInsightsSummary | null;
  loading: boolean;
  onRefresh: () => Promise<void>;
}> = ({ insights, loading, onRefresh }) => {
  if (loading && !insights) {
    return (
      <div className="glass-card p-8 text-center text-[13px] text-[var(--muted)]">
        Computing real automation metrics from PostgreSQL...
      </div>
    );
  }

  if (!insights) {
    return (
      <div className="glass-card p-8 text-center flex flex-col items-center gap-3">
        <p className="text-[14px] font-semibold text-[var(--text)]">No automation telemetry yet</p>
        <button
          type="button"
          onClick={onRefresh}
          className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold"
        >
          Refresh Insights
        </button>
      </div>
    );
  }

  const m = insights.measuredMetrics;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-semibold text-[var(--text)]">Automation Insights &amp; Telemetry</h2>
          <p className="text-[12px] text-[var(--muted)]">
            Measured counts come directly from executed actions, rules, event logs, and worker jobs.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="h-9 px-3.5 rounded-[9px] rp-btn-secondary text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <FigmaIcon name="refresh" size={14} />
          <span>Refresh</span>
        </button>
      </div>

      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="glass-card p-5 flex flex-col gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#4ade80]">
            Measured Runs
          </span>
          <p className="text-[28px] font-semibold text-[var(--text)] tabular-nums">
            {m.completedActions} <span className="text-[13px] text-[var(--muted)] font-normal">/ {m.totalActions} staged</span>
          </p>
          <p className="text-[12px] text-[var(--muted)] tabular-nums">
            {m.failedActions} failed · {m.pendingApprovals} awaiting human approval
          </p>
        </div>

        <div className="glass-card p-5 flex flex-col gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8da6ff]">
            Background Worker Health
          </span>
          <p className="text-[28px] font-semibold text-[var(--text)] tabular-nums">
            {m.queuedJobsCount} queued <span className="text-[13px] text-[var(--muted)] font-normal">· {m.runningJobsCount} running</span>
          </p>
          <p className="text-[12px] text-[var(--muted)] tabular-nums">
            {m.deadLetterJobsCount} dead-letter · {m.failedJobsCount} failed
          </p>
        </div>

        <div className="glass-card p-5 flex flex-col gap-2 border-[rgba(245,158,11,0.3)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#fbbf24]">
              Workflow Prep Saved
            </span>
            <span className="px-2 py-0.5 rounded bg-[rgba(245,158,11,0.14)] text-[#fbbf24] text-[10px] font-semibold">
              ESTIMATE ONLY
            </span>
          </div>
          <p className="text-[28px] font-semibold text-[var(--text)] tabular-nums">
            ~{insights.estimatedImpact.estimatedMinutesSaved} min
          </p>
          <p className="text-[11px] text-[var(--muted)] leading-snug">
            {insights.estimatedImpact.methodologyNote}
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="glass-card p-5">
          <h3 className="text-[14px] font-semibold text-[var(--text)] mb-3">Actions by Engine</h3>
          {insights.actionsByEngine.length === 0 ? (
            <p className="text-[12.5px] text-[var(--muted)]">No categorized actions recorded yet.</p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {insights.actionsByEngine.map((row) => (
                <div key={row.engine} className="flex items-center justify-between gap-3 text-[12.5px] py-2 border-b border-[var(--line)] last:border-b-0">
                  <span className="font-mono font-semibold text-[var(--text)]">{row.engine}</span>
                  <div className="flex items-center gap-3 tabular-nums">
                    <span className="text-[#4ade80]">{row.completed} verified</span>
                    <span className="text-[#fca5a5]">{row.failed} failed</span>
                    <span className="text-[var(--muted)]">{row.count} total</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="glass-card p-5">
          <h3 className="text-[14px] font-semibold text-[var(--text)] mb-3">Most Common Signals Detected</h3>
          {insights.commonIssuesDetected.length === 0 ? (
            <p className="text-[12.5px] text-[var(--muted)]">Run a monitoring scan to populate signal trends.</p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {insights.commonIssuesDetected.map((issue, idx) => (
                <div key={idx} className="flex items-center justify-between gap-3 text-[12.5px] py-2 border-b border-[var(--line)] last:border-b-0">
                  <div className="min-w-0">
                    <p className="font-medium text-[var(--text)] truncate">{issue.title}</p>
                    <p className="text-[11px] font-mono text-[var(--muted)]">
                      {issue.engine} · {issue.severity}
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-[var(--glass)] border border-[var(--line)] font-mono text-[11px] tabular-nums shrink-0">
                    {issue.count}x
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
