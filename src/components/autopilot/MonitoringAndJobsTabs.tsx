'use client';

import React, { useState } from 'react';
import type {
  AutomationEngineScope,
  AutomationMonitoringEventRecord,
  BackgroundJobRecord,
} from '@/src/types/rankpilot';
import { FigmaIcon } from '../ui/FigmaPrimitives';

export const MonitoringEventsTab: React.FC<{
  events: AutomationMonitoringEventRecord[];
  busy: boolean;
  onRunScan: () => Promise<void>;
}> = ({ events, busy, onRunScan }) => {
  const [engineFilter, setEngineFilter] = useState<'all' | AutomationEngineScope>('all');

  const filtered = events.filter((ev) => engineFilter === 'all' || ev.engine === engineFilter);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'seo', 'keywords', 'ai_visibility', 'content', 'system'] as const).map((eng) => (
            <button
              key={eng}
              type="button"
              onClick={() => setEngineFilter(eng)}
              className={`px-3 py-1.5 rounded-lg text-[11.5px] font-medium whitespace-nowrap ${
                engineFilter === eng
                  ? 'bg-[#5278ff] text-white'
                  : 'bg-[var(--glass)] border border-[var(--line)] text-[var(--muted)]'
              }`}
            >
              {eng === 'all' ? `All Engines (${events.length})` : eng}
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={onRunScan}
          className="h-9 px-3.5 rounded-[9px] rp-btn-primary text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
        >
          <FigmaIcon name="refresh" size={14} />
          <span>Scan Website Signals</span>
        </button>
      </div>

      <div className="glass-card divide-y divide-[var(--line)]">
        {filtered.map((ev) => (
          <div key={ev.id} className="p-4 flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                    ev.severity === 'critical'
                      ? 'bg-[rgba(239,68,68,0.18)] text-[#fca5a5]'
                      : ev.severity === 'high'
                      ? 'bg-[rgba(245,158,11,0.16)] text-[#fbbf24]'
                      : 'bg-[var(--glass)] border border-[var(--line)] text-[var(--muted)]'
                  }`}
                >
                  {ev.severity}
                </span>
                <span className="px-2 py-0.5 rounded bg-[var(--glass)] border border-[var(--line)] font-mono text-[10px] text-[#8da6ff]">
                  {ev.engine} · {ev.event_type}
                </span>
              </div>
              <span className="font-mono text-[11px] text-[var(--muted-2)] tabular-nums">
                {new Date(ev.detected_at).toLocaleString()}
              </span>
            </div>
            <h3 className="text-[13.5px] font-semibold text-[var(--text)]">{ev.title}</h3>
            <p className="text-[12.5px] text-[var(--muted)]">{ev.summary}</p>
          </div>
        ))}

        {filtered.length === 0 && (
          <div className="p-8 text-center text-[12.5px] text-[var(--muted)]">
            No monitoring events match the current filter. Click &ldquo;Scan Website Signals&rdquo; to evaluate real site telemetry.
          </div>
        )}
      </div>
    </div>
  );
};

export const JobQueueTab: React.FC<{
  jobs: BackgroundJobRecord[];
  busy: boolean;
  onRefresh: () => Promise<void>;
  onEnqueueJob: (jobType: 'monitoring_scan' | 'rule_evaluation' | 'scheduled_crawl' | 'report_generate') => Promise<void>;
  onRetryJob: (jobId: string) => Promise<void>;
  onCancelJob: (jobId: string) => Promise<void>;
}> = ({ jobs, busy, onRefresh, onEnqueueJob, onRetryJob, onCancelJob }) => {
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const filtered = jobs.filter((j) => statusFilter === 'all' || j.status === statusFilter);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'queued', 'running', 'completed', 'failed', 'dead_letter', 'cancelled'] as const).map(
            (st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 rounded-lg text-[11.5px] font-medium whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-[#5278ff] text-white'
                    : 'bg-[var(--glass)] border border-[var(--line)] text-[var(--muted)]'
                }`}
              >
                {st}
              </button>
            )
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => onEnqueueJob('monitoring_scan')}
            className="h-8 px-3 rounded-lg rp-btn-secondary text-[11.5px] font-semibold whitespace-nowrap"
          >
            + Queue Monitor Scan
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onEnqueueJob('scheduled_crawl')}
            className="h-8 px-3 rounded-lg rp-btn-secondary text-[11.5px] font-semibold whitespace-nowrap"
          >
            + Queue Re-Crawl
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onRefresh}
            className="h-8 px-3 rounded-lg rp-btn-secondary text-[11.5px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
          >
            <FigmaIcon name="refresh" size={13} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <div className="glass-card divide-y divide-[var(--line)]">
        {filtered.map((job) => (
          <div key={job.id} className="p-4 flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold uppercase ${
                    job.status === 'completed'
                      ? 'bg-[rgba(34,197,94,0.16)] text-[#4ade80]'
                      : job.status === 'running'
                      ? 'bg-[rgba(99,102,241,0.22)] text-[#a5b4fc]'
                      : job.status === 'dead_letter' || job.status === 'failed'
                      ? 'bg-[rgba(239,68,68,0.18)] text-[#fca5a5]'
                      : job.status === 'cancelled'
                      ? 'bg-[var(--glass)] text-[var(--muted)] border border-[var(--line)]'
                      : 'bg-[rgba(245,158,11,0.16)] text-[#fbbf24]'
                  }`}
                >
                  {job.status}
                </span>
                <span className="font-mono text-[12px] font-semibold text-[var(--text)]">
                  {job.job_type}
                </span>
                <span className="text-[11px] font-mono text-[var(--muted)] tabular-nums">
                  Attempt {job.attempts ?? 0}/{job.max_attempts ?? 3} · Priority {job.priority ?? 50}
                </span>
                {job.locked_by && (
                  <span className="text-[10.5px] font-mono text-[#a5b4fc]">
                    Worker: {job.locked_by}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {(job.status === 'queued' || job.status === 'running') && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onCancelJob(job.id)}
                    className="h-7 px-2.5 rounded-lg border border-[rgba(239,68,68,0.4)] text-[#fca5a5] text-[11px] font-semibold whitespace-nowrap"
                  >
                    Cancel
                  </button>
                )}
                {(job.status === 'failed' || job.status === 'dead_letter' || job.status === 'cancelled') && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onRetryJob(job.id)}
                    className="h-7 px-2.5 rounded-lg rp-btn-primary text-[11px] font-semibold whitespace-nowrap"
                  >
                    Retry Job
                  </button>
                )}
                <span className="font-mono text-[11px] text-[var(--muted-2)] tabular-nums">
                  {new Date(job.created_at).toLocaleString()}
                </span>
              </div>
            </div>

            {job.last_error && (
              <p className="text-[12px] text-[#fca5a5] font-mono">{job.last_error}</p>
            )}

            {job.recent_attempts && job.recent_attempts.length > 0 && (
              <div className="text-[11px] text-[var(--muted)] font-mono flex flex-wrap gap-2 pt-1">
                {job.recent_attempts.slice(0, 3).map((att) => (
                  <span key={att.id} className="px-2 py-0.5 rounded bg-[var(--glass)] border border-[var(--line)]">
                    #{att.attempt_number} {att.status} {att.duration_ms != null ? `(${att.duration_ms}ms)` : ''}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}

        {filtered.length === 0 && (
          <div className="p-8 text-center text-[12.5px] text-[var(--muted)]">
            No background jobs match &ldquo;{statusFilter}&rdquo;.
          </div>
        )}
      </div>
    </div>
  );
};
