'use client';

import React, { useState } from 'react';
import type {
  ContentCalendarItemRecord,
  ContentCampaignRecord,
  ContentDraftItem,
  ContentPerformanceRow,
  ContentPublishingJobRecord,
} from '../../../types/rankpilot';
import { EmptyStateCard, LoadingCard } from '../../ui/AsyncStates';
import type { PublishingConnectionSummary } from './ContentStrategyBriefTabs';

export const ContentCalendarTab: React.FC<{
  websiteId: string;
  campaigns: ContentCampaignRecord[];
  items: ContentCalendarItemRecord[];
  loading: boolean;
  isReadOnlySample: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({ websiteId, campaigns, items, loading, isReadOnlySample, onRefresh, onNotify }) => {
  const [stateFilter, setStateFilter] = useState<string>('all');
  const [searchFilter, setSearchFilter] = useState('');
  const [campaignName, setCampaignName] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newTopic, setNewTopic] = useState('');
  const [newTargetUrl, setNewTargetUrl] = useState('/');
  const [newDueAt, setNewDueAt] = useState('');
  const [newScheduledPublishAt, setNewScheduledPublishAt] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlySample || !campaignName.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/content/calendar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'campaign',
          websiteId,
          name: campaignName.trim(),
          status: 'active',
        }),
      });
      if (res.ok) {
        setCampaignName('');
        await onRefresh();
        onNotify('Created editorial campaign.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlySample || !newTitle.trim() || !newTopic.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/content/calendar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'item',
          websiteId,
          title: newTitle.trim(),
          topic: newTopic.trim(),
          targetUrl: newTargetUrl.trim() || '/',
          dueAt: newDueAt ? new Date(newDueAt).toISOString() : undefined,
          scheduledPublishAt: newScheduledPublishAt
            ? new Date(newScheduledPublishAt).toISOString()
            : undefined,
          workflowState: 'planned',
        }),
      });
      if (res.ok) {
        setNewTitle('');
        setNewTopic('');
        setNewDueAt('');
        setNewScheduledPublishAt('');
        await onRefresh();
        onNotify('Added content item to editorial calendar.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleTransitionState = async (
    itemId: string,
    workflowState: ContentCalendarItemRecord['workflow_state']
  ) => {
    if (isReadOnlySample) return;
    const res = await fetch('/api/content/calendar', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ websiteId, itemId, workflowState }),
    });
    if (res.ok) {
      await onRefresh();
      onNotify(`Calendar item updated to ${workflowState}.`);
    }
  };

  const handleDeleteItem = async (itemId: string) => {
    if (isReadOnlySample) return;
    const res = await fetch(
      `/api/content/calendar?websiteId=${encodeURIComponent(websiteId)}&itemId=${encodeURIComponent(itemId)}`,
      {
        method: 'DELETE',
      }
    );
    if (res.ok) {
      await onRefresh();
      onNotify('Removed calendar item.');
    }
  };

  const filtered = items.filter((it) => {
    if (stateFilter !== 'all' && it.workflow_state !== stateFilter) return false;
    if (
      searchFilter.trim() &&
      !`${it.title} ${it.topic} ${it.assignee_email ?? ''} ${it.target_url}`
        .toLowerCase()
        .includes(searchFilter.trim().toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  return (
    <div className="flex flex-col gap-4">
      {!isReadOnlySample && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form onSubmit={handleCreateCampaign} className="lg:col-span-4 glass-card p-4 flex flex-col gap-2.5">
            <h3 className="text-[13px] font-semibold text-[var(--text)]">Create Editorial Campaign</h3>
            <input
              type="text"
              value={campaignName}
              onChange={(e) => setCampaignName(e.target.value)}
              placeholder="Campaign name (e.g. Q4 Product Guides)"
              className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
            />
            <button
              type="submit"
              disabled={submitting || !campaignName.trim()}
              className="h-9 px-3 rounded-lg rp-btn-secondary text-[12px] font-medium disabled:opacity-50"
            >
              Add Campaign ({campaigns.length})
            </button>
          </form>

          <form onSubmit={handleCreateItem} className="lg:col-span-8 glass-card p-4 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
            <div className="sm:col-span-4">
              <label className="block text-[11px] text-[var(--muted-2)] mb-1">Deliverable Title</label>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Article or Page Title"
                className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-[11px] text-[var(--muted-2)] mb-1">Topic / Keyword</label>
              <input
                type="text"
                value={newTopic}
                onChange={(e) => setNewTopic(e.target.value)}
                placeholder="Target query"
                className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-[11px] text-[var(--muted-2)] mb-1">Target URL</label>
              <input
                type="text"
                value={newTargetUrl}
                onChange={(e) => setNewTargetUrl(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[12px] text-[var(--text)]"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-[11px] text-[var(--muted-2)] mb-1">Draft Due Date</label>
              <input
                type="date"
                value={newDueAt}
                onChange={(e) => setNewDueAt(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12px] text-[var(--text)]"
              />
            </div>
            <div className="sm:col-span-4">
              <label className="block text-[11px] text-[var(--muted-2)] mb-1">Scheduled Publish</label>
              <input
                type="date"
                value={newScheduledPublishAt}
                onChange={(e) => setNewScheduledPublishAt(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12px] text-[var(--text)]"
              />
            </div>
            <div className="sm:col-span-4">
              <button
                type="submit"
                disabled={submitting || !newTitle.trim() || !newTopic.trim()}
                className="w-full h-9 px-3 rounded-lg rp-btn-primary text-[12px] font-semibold disabled:opacity-50"
              >
                Schedule Item
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="glass-card p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(['all', 'planned', 'drafting', 'review', 'approved', 'published'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStateFilter(st)}
              className={`px-3 py-1.5 rounded-lg text-[11.5px] font-medium border capitalize whitespace-nowrap shrink-0 ${
                stateFilter === st
                  ? 'bg-[rgba(82,120,255,0.16)] border-[#5278ff] text-[var(--text)]'
                  : 'bg-[var(--glass)] border-[var(--line)] text-[var(--muted)]'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
        <input
          type="text"
          value={searchFilter}
          onChange={(e) => setSearchFilter(e.target.value)}
          placeholder="Filter by topic, URL, or assignee..."
          className="h-8 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12px] text-[var(--text)] min-w-[220px]"
        />
      </div>

      {loading ? (
        <LoadingCard title="Loading Content Calendar..." />
      ) : filtered.length === 0 ? (
        <EmptyStateCard
          icon="grid"
          title="No calendar deliverables match this view"
          description="Schedule recommendations from the Strategy Planner or add editorial deliverables above."
        />
      ) : (
        <div className="glass-card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                <th className="px-4 py-3 font-medium">Deliverable</th>
                <th className="px-4 py-3 font-medium">Target URL</th>
                <th className="px-4 py-3 font-medium">Due / Scheduled</th>
                <th className="px-4 py-3 font-medium">Workflow State</th>
                <th className="px-4 py-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {filtered.map((item) => (
                <tr key={item.id} className="hover:bg-[var(--glass-hover)]">
                  <td className="px-4 py-3">
                    <p className="text-[12.5px] font-semibold text-[var(--text)]">{item.title}</p>
                    <p className="text-[11px] text-[var(--muted)]">{item.topic}</p>
                  </td>
                  <td className="px-4 py-3 font-mono text-[11.5px] text-[#8da6ff]">{item.target_url}</td>
                  <td className="px-4 py-3 text-[11.5px] tabular-nums text-[var(--muted)]">
                    <span className="block">
                      Due: {item.due_at ? item.due_at.slice(0, 10) : 'Unscheduled'}
                    </span>
                    <span className="block text-[10.5px]">
                      {item.published_at
                        ? `Published: ${item.published_at.slice(0, 10)}`
                        : item.scheduled_publish_at
                        ? `Scheduled: ${item.scheduled_publish_at.slice(0, 10)}`
                        : 'Not scheduled'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {!isReadOnlySample ? (
                      <select
                        value={item.workflow_state}
                        onChange={(e) =>
                          handleTransitionState(
                            item.id,
                            e.target.value as ContentCalendarItemRecord['workflow_state']
                          )
                        }
                        className="h-8 px-2 rounded border border-[var(--line)] bg-[var(--elevated)] text-[11.5px] text-[var(--text)] capitalize"
                      >
                        <option value="planned">planned</option>
                        <option value="drafting">drafting</option>
                        <option value="review">review</option>
                        <option value="approved">approved</option>
                        <option value="published">published</option>
                      </select>
                    ) : (
                      <span className="text-[11.5px] capitalize">{item.workflow_state}</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {!isReadOnlySample && (
                      <button
                        type="button"
                        onClick={() => handleDeleteItem(item.id)}
                        className="text-[11.5px] text-[#fca5a5] hover:underline"
                      >
                        Remove
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export const PublishingIntegrationsTab: React.FC<{
  websiteId: string;
  drafts: ContentDraftItem[];
  connections: PublishingConnectionSummary[];
  jobs: ContentPublishingJobRecord[];
  loading: boolean;
  isReadOnlySample: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({ websiteId, drafts, connections, jobs, loading, isReadOnlySample, onRefresh, onNotify }) => {
  const approvedDrafts = drafts.filter((d) =>
    ['approved', 'scheduled', 'published'].includes(d.status ?? 'draft')
  );
  const [selectedDraftId, setSelectedDraftId] = useState(approvedDrafts[0]?.id ?? '');
  const [provider, setProvider] = useState<PublishingConnectionSummary['provider']>('wordpress');
  const [targetStatus, setTargetStatus] = useState<'draft' | 'scheduled' | 'publish'>('draft');
  const [scheduledFor, setScheduledFor] = useState('');
  const [userConfirmedPublish, setUserConfirmedPublish] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [err, setErr] = useState('');

  React.useEffect(() => {
    if (!selectedDraftId && approvedDrafts[0]?.id) {
      setSelectedDraftId(approvedDrafts[0].id);
    }
  }, [approvedDrafts, selectedDraftId]);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlySample) return;
    setErr('');
    if (!selectedDraftId) {
      setErr('Approve a draft in AI Writing Studio before publishing.');
      return;
    }
    if (!userConfirmedPublish) {
      setErr('Check the explicit publish confirmation box before dispatching to your CMS.');
      return;
    }
    setPublishing(true);
    try {
      const res = await fetch('/api/content/publishing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId,
          draftId: selectedDraftId,
          provider,
          targetStatus,
          scheduledFor: scheduledFor ? new Date(scheduledFor).toISOString() : undefined,
          userConfirmedPublish,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErr(json?.error || `Publish failed (${res.status}).`);
      } else {
        setUserConfirmedPublish(false);
        await onRefresh();
        onNotify(`Dispatched draft to ${provider} (${json.job?.job_status ?? targetStatus}).`);
      }
    } finally {
      setPublishing(false);
    }
  };

  const handleRetryJob = async (jobId: string) => {
    if (isReadOnlySample) return;
    const res = await fetch(`/api/content/publishing/${encodeURIComponent(jobId)}/retry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ websiteId }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setErr(json?.error || 'Retry failed.');
    } else {
      await onRefresh();
      onNotify(`Retried publishing job (${json.job?.job_status}).`);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {connections.map((conn) => (
          <div key={conn.provider} className="glass-card p-4 flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12.5px] font-semibold text-[var(--text)]">{conn.name}</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-medium whitespace-nowrap shrink-0 ${
                  conn.status === 'connected'
                    ? 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]'
                    : 'bg-[var(--glass)] border border-[var(--line)] text-[var(--muted-2)]'
                }`}
              >
                {conn.status === 'connected' ? 'Connected' : 'Not connected'}
              </span>
            </div>
            <span className="text-[11px] font-mono text-[var(--muted-2)] truncate">
              {conn.endpointUrl ?? 'Configure credentials in Settings > Integrations'}
            </span>
          </div>
        ))}
      </div>

      {!isReadOnlySample && (
        <form onSubmit={handlePublish} className="glass-card p-5 flex flex-col gap-3">
          <h3 className="text-[14px] font-semibold text-[var(--text)]">
            Publish Approved Draft to CMS
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-4">
              <label className="block text-[11px] text-[var(--muted-2)] mb-1">Approved Draft</label>
              <select
                value={selectedDraftId}
                onChange={(e) => setSelectedDraftId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
              >
                {approvedDrafts.length === 0 ? (
                  <option value="">No approved drafts available</option>
                ) : (
                  approvedDrafts.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title || d.topic} ({d.status})
                    </option>
                  ))
                )}
              </select>
            </div>
            <div className="md:col-span-3">
              <label className="block text-[11px] text-[var(--muted-2)] mb-1">CMS Provider</label>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value as PublishingConnectionSummary['provider'])}
                className="w-full h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
              >
                {connections.map((c) => (
                  <option key={c.provider} value={c.provider}>
                    {c.name} ({c.status === 'connected' ? 'Connected' : 'Not connected'})
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block text-[11px] text-[var(--muted-2)] mb-1">CMS Target State</label>
              <select
                value={targetStatus}
                onChange={(e) => setTargetStatus(e.target.value as 'draft' | 'scheduled' | 'publish')}
                className="w-full h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
              >
                <option value="draft">Draft</option>
                <option value="scheduled">Scheduled</option>
                <option value="publish">Publish Live</option>
              </select>
            </div>
            <div className="md:col-span-3">
              <label className="block text-[11px] text-[var(--muted-2)] mb-1">Schedule Time (Optional)</label>
              <input
                type="datetime-local"
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12px] text-[var(--text)]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-[12px] text-[var(--text)] cursor-pointer">
              <input
                type="checkbox"
                checked={userConfirmedPublish}
                onChange={(e) => setUserConfirmedPublish(e.target.checked)}
              />
              <span>Confirm editorial review is complete and authorize CMS dispatch</span>
            </label>
            <button
              type="submit"
              disabled={publishing || approvedDrafts.length === 0}
              className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {publishing ? 'Dispatching...' : 'Dispatch to CMS'}
            </button>
          </div>
          {err && <p className="text-[12px] text-[#fca5a5]">{err}</p>}
        </form>
      )}

      {loading ? (
        <LoadingCard title="Loading Publishing Jobs..." />
      ) : jobs.length === 0 ? (
        <EmptyStateCard
          icon="link"
          title="No CMS publishing jobs yet"
          description="Approved drafts dispatched to WordPress, Webflow, Shopify, Custom CMS, or Signed Webhook adapters appear here with remote IDs and retry controls."
        />
      ) : (
        <div className="glass-card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                <th className="px-4 py-3 font-medium">Provider</th>
                <th className="px-4 py-3 font-medium">Target / Job Status</th>
                <th className="px-4 py-3 font-medium">Remote Reference</th>
                <th className="px-4 py-3 font-medium">Attempts</th>
                <th className="px-4 py-3 font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {jobs.map((job) => (
                <tr key={job.id} className="hover:bg-[var(--glass-hover)]">
                  <td className="px-4 py-3 text-[12.5px] font-semibold capitalize text-[var(--text)]">
                    {job.provider.replace('_', ' ')}
                  </td>
                  <td className="px-4 py-3 text-[12px]">
                    <span className="font-mono text-[#8da6ff] block">{job.job_status}</span>
                    {job.error_message && (
                      <span className="text-[11px] text-[#fca5a5] block max-w-[260px] truncate">
                        {job.error_message}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-[var(--muted)]">
                    {job.remote_url ? (
                      <span className="text-[#4ade80]">{job.remote_url}</span>
                    ) : job.remote_post_id ? (
                      <span>ID: {job.remote_post_id}</span>
                    ) : (
                      <span>Unavailable</span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-[11.5px] tabular-nums text-[var(--muted)]">
                    {job.attempt_count}/{job.max_attempts}
                  </td>
                  <td className="px-4 py-3">
                    {!isReadOnlySample &&
                      job.job_status === 'failed' &&
                      job.attempt_count < job.max_attempts && (
                        <button
                          type="button"
                          onClick={() => handleRetryJob(job.id)}
                          className="h-8 px-3 rounded-lg rp-btn-secondary text-[11.5px] font-medium"
                        >
                          Retry
                        </button>
                      )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export const ContentPerformanceTab: React.FC<{
  websiteId: string;
  rows: ContentPerformanceRow[];
  gscConnected: boolean;
  ga4Connected: boolean;
  loading: boolean;
  isReadOnlySample: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}> = ({ websiteId, rows, gscConnected, ga4Connected, loading, isReadOnlySample, onRefresh, onNotify }) => {
  const [capturing, setCapturing] = useState(false);

  const handleCaptureSnapshot = async () => {
    if (isReadOnlySample) return;
    setCapturing(true);
    try {
      const res = await fetch('/api/content/performance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ websiteId }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        await onRefresh();
        const count = Array.isArray(json?.rows) ? json.rows.length : (json.capturedCount ?? 0);
        onNotify(`Captured ${count} honest performance snapshots.`);
      }
    } finally {
      setCapturing(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="glass-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-[12px]">
          <span className="text-[var(--muted)]">
            Search Console:{' '}
            <strong className={gscConnected ? 'text-[#4ade80]' : 'text-[#fbbf24]'}>
              {gscConnected ? 'Connected' : 'Not connected (Unavailable)'}
            </strong>
          </span>
          <span className="text-[var(--muted)]">
            Google Analytics 4:{' '}
            <strong className={ga4Connected ? 'text-[#4ade80]' : 'text-[#fbbf24]'}>
              {ga4Connected ? 'Connected' : 'Not connected (Unavailable)'}
            </strong>
          </span>
        </div>
        {!isReadOnlySample && (
          <button
            type="button"
            disabled={capturing}
            onClick={handleCaptureSnapshot}
            className="h-9 px-3.5 rounded-lg rp-btn-primary text-[12px] font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {capturing ? 'Snapshotting...' : 'Capture Performance Snapshot'}
          </button>
        )}
      </div>

      {loading ? (
        <LoadingCard title="Correlating Content Performance..." />
      ) : rows.length === 0 ? (
        <EmptyStateCard
          icon="chart"
          title="No content drafts to track yet"
          description="Draft or publish content pages to correlate live GSC impressions/clicks, crawl indexability, SEO optimizer scores, and AI citation sightings."
        />
      ) : (
        <div className="glass-card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                <th className="px-4 py-3 font-medium">Page / Draft</th>
                <th className="px-4 py-3 font-medium">GSC Impressions / Clicks</th>
                <th className="px-4 py-3 font-medium">GA4 Organic</th>
                <th className="px-4 py-3 font-medium">Crawl Indexability</th>
                <th className="px-4 py-3 font-medium">AI Citations</th>
                <th className="px-4 py-3 font-medium">SEO Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {rows.map((row, idx) => (
                <tr key={row.draftId ?? `perf-${idx}`} className="hover:bg-[var(--glass-hover)]">
                  <td className="px-4 py-3">
                    <p className="text-[12.5px] font-semibold text-[var(--text)]">{row.title}</p>
                    <p className="font-mono text-[11px] text-[#8da6ff]">{row.targetUrl}</p>
                    <p className="text-[10.5px] text-[var(--muted-2)] mt-0.5">
                      {row.provenanceNotes.join(' · ')}
                    </p>
                  </td>
                  <td className="px-4 py-3 font-mono text-[12px] tabular-nums text-[var(--text)]">
                    {row.gscAvailable ? (
                      <span>
                        {row.impressions ?? 0} imp · {row.clicks ?? 0} clicks
                        {row.avgPosition !== null ? ` · pos ${row.avgPosition}` : ''}
                      </span>
                    ) : (
                      <span className="text-[var(--muted-2)]">Unavailable</span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-[12px] tabular-nums text-[var(--text)]">
                    {row.ga4Available && row.organicSessions !== null ? (
                      <span>{row.organicSessions} sessions</span>
                    ) : (
                      <span className="text-[var(--muted-2)]">Unavailable</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-[12px]">
                    <span
                      className={
                        row.indexAvailable
                          ? 'text-[#4ade80]'
                          : 'text-[var(--muted-2)]'
                      }
                    >
                      {row.indexedStatus}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono text-[12px] tabular-nums text-[var(--text)]">
                    {row.aiCitationCount}
                  </td>
                  <td className="px-4 py-3 font-mono text-[12px] tabular-nums text-[#8da6ff]">
                    {row.optimizationScore !== null ? `${row.optimizationScore}/100` : 'Unscored'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
