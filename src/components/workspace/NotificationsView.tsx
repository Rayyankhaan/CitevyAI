'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type {
  NotificationCategory,
  NotificationPreferencesRecord,
  NotificationRecord,
  Organization,
} from '../../types/rankpilot';
import { FigmaIcon } from '../ui/FigmaPrimitives';

interface NotificationsViewProps {
  organization: Organization;
  isReadOnlySample?: boolean;
  onNotify: (msg: string) => void;
}

const CATEGORY_LABELS: Array<{ id: NotificationCategory; label: string }> = [
  { id: 'seo_alert', label: 'SEO Alert' },
  { id: 'ai_visibility_change', label: 'AI Visibility Change' },
  { id: 'citation_change', label: 'Citation Change' },
  { id: 'crawl_failure', label: 'Crawl Failure' },
  { id: 'gsc_anomaly', label: 'GSC Anomaly' },
  { id: 'quota_warning', label: 'Quota Warning' },
  { id: 'billing_event', label: 'Billing Event' },
  { id: 'payment_failure', label: 'Payment Failure' },
  { id: 'integration_failure', label: 'Integration Failure' },
  { id: 'autopilot_approval', label: 'AutoPilot Approval' },
  { id: 'autopilot_execution', label: 'AutoPilot Execution' },
  { id: 'rollback_event', label: 'Rollback Event' },
  { id: 'scheduled_report', label: 'Scheduled Report' },
];

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  organization,
  isReadOnlySample = false,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<'feed' | 'preferences'>('feed');
  const [filterCat, setFilterCat] = useState<string>('all');
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [emailConfigured, setEmailConfigured] = useState(false);
  const [prefs, setPrefs] = useState<NotificationPreferencesRecord>({
    in_app_enabled: true,
    email_enabled: false,
    digest_frequency: 'weekly',
    whatsapp_enabled: false,
    categories_json: Object.fromEntries(CATEGORY_LABELS.map((c) => [c.id, true])) as Record<
      NotificationCategory,
      boolean
    >,
  });

  const loadData = useCallback(async () => {
    if (isReadOnlySample || !organization.id) return;
    const res = await fetch(`/api/notifications?organizationId=${encodeURIComponent(organization.id)}`);
    if (res.ok) {
      const data = (await res.json()) as {
        notifications: NotificationRecord[];
        preferences: NotificationPreferencesRecord;
        emailConfigured: boolean;
      };
      setNotifications(data.notifications ?? []);
      if (data.preferences) setPrefs(data.preferences);
      setEmailConfigured(Boolean(data.emailConfigured));
    }
  }, [isReadOnlySample, organization.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const markRead = async (notificationId?: string, markAll = false) => {
    if (isReadOnlySample) return;
    try {
      const res = await fetch('/api/notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ organizationId: organization.id, notificationId, markAll }),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        onNotify(json.error ?? 'Failed updating notification status.');
        return;
      }
      await loadData();
    } catch {
      onNotify('Network error updating notification status.');
    }
  };

  const savePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlySample) {
      onNotify('Sample Preview: Sign in to save notification preferences.');
      return;
    }
    try {
      const res = await fetch('/api/notifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationId: organization.id,
          inAppEnabled: prefs.in_app_enabled,
          emailEnabled: prefs.email_enabled,
          digestFrequency: prefs.digest_frequency,
          whatsappEnabled: prefs.whatsapp_enabled,
          categories: prefs.categories_json,
        }),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        onNotify(json.error ?? 'Failed saving notification preferences.');
        return;
      }
      onNotify('Saved 13-category notification preferences.');
    } catch {
      onNotify('Network error saving notification preferences.');
    }
  };

  const filtered =
    filterCat === 'all' ? notifications : notifications.filter((n) => n.category === filterCat);

  return (
    <div className="max-w-[1160px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
      <div>
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
          <span>Manage</span>
          <FigmaIcon name="chevron" size={11} />
          <span>Notifications</span>
        </div>
        <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
          Notification Center &amp; Delivery Preferences
        </h1>
        <p className="mt-1 text-[13px] text-[var(--muted)]">
          Monitor SEO alerts, AI visibility shifts, billing events, AutoPilot approvals, and scheduled report delivery.
        </p>
      </div>

      <div className="flex flex-wrap gap-1 p-1 rounded-[10px] border border-[var(--line)] bg-[var(--glass)] w-fit">
        {[
          { id: 'feed', label: `Notification Center (${notifications.filter((n) => !n.is_read).length} unread)` },
          { id: 'preferences', label: 'User Notification Preferences' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id as typeof activeTab)}
            className={`px-3 py-1.5 rounded-[7px] text-[12px] font-medium ${
              activeTab === tab.id ? 'bg-[#5278ff] text-white' : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'feed' ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <select
              value={filterCat}
              onChange={(e) => setFilterCat(e.target.value)}
              className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12.5px] text-[var(--text)]"
            >
              <option value="all">All 13 Categories</option>
              {CATEGORY_LABELS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => markRead(undefined, true)}
              className="h-9 px-3.5 rounded-lg rp-btn-secondary text-[12px] font-semibold"
            >
              Mark All Read
            </button>
          </div>

          {filtered.length === 0 ? (
            <div className="glass-card p-8 text-center text-[13px] text-[var(--muted)]">
              {isReadOnlySample
                ? 'Sample Preview: Notifications record live crawls, billing events, quota warnings, and AutoPilot runs when signed in.'
                : 'No notifications recorded in this filter yet.'}
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {filtered.map((n) => (
                <article
                  key={n.id}
                  className={`glass-card p-4 flex flex-wrap items-start justify-between gap-3 ${
                    !n.is_read ? 'border-[#5278ff]' : ''
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-[rgba(82,120,255,0.14)] text-[#8da6ff]">
                        {n.category.replace(/_/g, ' ')}
                      </span>
                      <span className="text-[11px] text-[var(--muted-2)]">
                        {n.created_at.slice(0, 16).replace('T', ' ')}
                      </span>
                    </div>
                    <h2 className="mt-1.5 text-[14px] font-semibold text-[var(--text)]">{n.title}</h2>
                    <p className="text-[12.5px] text-[var(--muted)] mt-0.5">{n.body}</p>
                  </div>
                  {!n.is_read && (
                    <button
                      type="button"
                      onClick={() => markRead(n.id, false)}
                      className="h-8 px-3 rounded-lg rp-btn-secondary text-[11.5px]"
                    >
                      Mark Read
                    </button>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      ) : (
        <form onSubmit={savePreferences} className="glass-card p-6 flex flex-col gap-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-[var(--line)] bg-[var(--glass)]">
              <div>
                <p className="text-[13px] font-semibold text-[var(--text)]">In-App Notifications</p>
                <p className="text-[11.5px] text-[var(--muted)]">Persist real-time events in Notification Center</p>
              </div>
              <input
                type="checkbox"
                checked={prefs.in_app_enabled}
                onChange={(e) => setPrefs((p) => ({ ...p, in_app_enabled: e.target.checked }))}
                className="w-4 h-4 accent-[#5278ff]"
              />
            </label>

            <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-[var(--line)] bg-[var(--glass)]">
              <div>
                <p className="text-[13px] font-semibold text-[var(--text)]">
                  Transactional Email ({emailConfigured ? 'Provider Configured' : 'Unconfigured'})
                </p>
                <p className="text-[11.5px] text-[var(--muted)]">
                  {emailConfigured ? 'Resend / Postmark active' : 'Logs skipped_unconfigured when provider keys omitted'}
                </p>
              </div>
              <input
                type="checkbox"
                checked={prefs.email_enabled}
                onChange={(e) => setPrefs((p) => ({ ...p, email_enabled: e.target.checked }))}
                className="w-4 h-4 accent-[#5278ff]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-[12px] font-semibold text-[var(--text)] mb-1">Digest Schedule</label>
              <select
                value={prefs.digest_frequency}
                onChange={(e) =>
                  setPrefs((p) => ({
                    ...p,
                    digest_frequency: e.target.value as NotificationPreferencesRecord['digest_frequency'],
                  }))
                }
                className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12.5px] text-[var(--text)]"
              >
                <option value="off">Off</option>
                <option value="daily">Daily Digest</option>
                <option value="weekly">Weekly Summary</option>
              </select>
            </div>
            <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-[var(--line)] bg-[var(--glass)]">
              <div>
                <p className="text-[13px] font-semibold text-[var(--text)]">Optional WhatsApp Alerts</p>
                <p className="text-[11.5px] text-[var(--muted)]">Separate channel flag (disabled unless webhook bridged)</p>
              </div>
              <input
                type="checkbox"
                checked={prefs.whatsapp_enabled}
                onChange={(e) => setPrefs((p) => ({ ...p, whatsapp_enabled: e.target.checked }))}
                className="w-4 h-4 accent-[#5278ff]"
              />
            </label>
          </div>

          <div>
            <h2 className="text-[13px] font-semibold text-[var(--text)] mb-2">Alert Categories (13)</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
              {CATEGORY_LABELS.map((c) => (
                <label
                  key={c.id}
                  className="flex items-center gap-2 p-2.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12px] text-[var(--text)]"
                >
                  <input
                    type="checkbox"
                    checked={prefs.categories_json[c.id] !== false}
                    onChange={(e) =>
                      setPrefs((p) => ({
                        ...p,
                        categories_json: { ...p.categories_json, [c.id]: e.target.checked },
                      }))
                    }
                    className="w-4 h-4 accent-[#5278ff]"
                  />
                  <span>{c.label}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end">
            <button type="submit" className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold">
              Save Preferences
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
