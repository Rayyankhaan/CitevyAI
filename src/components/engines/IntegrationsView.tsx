'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  disconnectIntegrationApi,
  fetchIntegrationsApi,
  saveIntegrationApi,
} from '../../services/cmsPublisher';
import {
  GoogleConnectionRecord,
  GoogleServiceId,
  IntegrationItem,
  LiveIntegrationSummary,
  WebsiteProfile,
} from '../../types/rankpilot';
import { ErrorBanner } from '../ui/AsyncStates';
import { FigmaIcon } from '../ui/FigmaPrimitives';

interface IntegrationsViewProps {
  site: WebsiteProfile;
  isReadOnlySample: boolean;
  integrations: IntegrationItem[];
  onSyncedIntegration: (id: string) => void;
  onNotify: (msg: string) => void;
}

export const IntegrationsView: React.FC<IntegrationsViewProps> = ({
  site,
  isReadOnlySample,
  integrations: sampleIntegrations,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<'center' | 'gsc' | 'ga4' | 'gbp' | 'logs'>('center');
  const [liveIntegrations, setLiveIntegrations] = useState<LiveIntegrationSummary[]>([]);
  const [googleConns, setGoogleConns] = useState<GoogleConnectionRecord[]>([]);
  const [googleOAuthConfigured, setGoogleOAuthConfigured] = useState(false);
  const [auditLogs, setAuditLogs] = useState<
    Array<{ id: string; event_type: string; metadata: Record<string, unknown>; created_at: string }>
  >([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [editingProvider, setEditingProvider] = useState<LiveIntegrationSummary | null>(null);

  const [accountDetail, setAccountDetail] = useState('');
  const [endpointUrl, setEndpointUrl] = useState('');
  const [authMode, setAuthMode] = useState<
    'basic_app_password' | 'bearer_token' | 'hmac_webhook' | 'oauth_token' | 'api_key'
  >('bearer_token');
  const [username, setUsername] = useState('');
  const [secretToken, setSecretToken] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [testConnection, setTestConnection] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selectedPropertyMap, setSelectedPropertyMap] = useState<Record<string, string>>({});

  const loadAll = useCallback(async () => {
    if (isReadOnlySample || !site.id) return;
    setLoading(true);
    setErrorMsg('');
    const [cmsRes, googleRes, healthRes] = await Promise.all([
      fetchIntegrationsApi(site.id),
      fetch(`/api/google/status?websiteId=${encodeURIComponent(site.id)}`).then(async (r) =>
        r.ok ? r.json() : null
      ),
      fetch(`/api/integrations/health?websiteId=${encodeURIComponent(site.id)}`).then(async (r) =>
        r.ok ? r.json() : null
      ),
    ]);
    setLoading(false);
    if (!cmsRes.ok) {
      setErrorMsg(cmsRes.error);
    } else {
      setLiveIntegrations(cmsRes.data.integrations);
    }
    if (googleRes) {
      const conns = (googleRes.connections ?? []) as GoogleConnectionRecord[];
      setGoogleConns(conns);
      setGoogleOAuthConfigured(Boolean(googleRes.googleOAuthConfigured));
      setSelectedPropertyMap((prev) => {
        const next = { ...prev };
        for (const c of conns) {
          if (!next[c.service]) {
            next[c.service] = c.selectedProperty ?? c.availableProperties?.[0]?.id ?? '';
          }
        }
        return next;
      });
    }
    if (healthRes?.logs) {
      setAuditLogs(healthRes.logs);
    }
  }, [isReadOnlySample, site.id]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const startGoogleOAuth = async (service: GoogleServiceId) => {
    if (isReadOnlySample) {
      onNotify('Sample Preview: Sign in to authorize official Google OAuth connections.');
      return;
    }
    setErrorMsg('');
    const res = await fetch('/api/google/oauth/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        websiteId: site.id,
        service,
        returnPath: '/dashboard?section=integrations',
      }),
    });
    const data = (await res.json()) as { authUrl?: string; error?: string };
    if (!res.ok || !data.authUrl) {
      setErrorMsg(data.error ?? 'Failed initiating Google OAuth.');
      return;
    }
    window.location.href = data.authUrl;
  };

  const selectGoogleProperty = async (service: GoogleServiceId, propertyId: string) => {
    if (!propertyId) return;
    setErrorMsg('');
    const res = await fetch('/api/google/status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'select_property',
        websiteId: site.id,
        service,
        propertyId,
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setErrorMsg(data.error ?? `Failed selecting ${service.toUpperCase()} property.`);
      return;
    }
    onNotify(`Saved ${service.toUpperCase()} property (${propertyId}).`);
    await syncGoogleTelemetry(service);
  };

  const syncGoogleTelemetry = async (service: GoogleServiceId) => {
    setErrorMsg('');
    const res = await fetch('/api/google/status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'sync_telemetry', websiteId: site.id, service, days: 28 }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setErrorMsg(data.error ?? `Failed syncing ${service.toUpperCase()} telemetry.`);
      await loadAll();
      return;
    }
    onNotify(`Synced fresh ${service.toUpperCase()} snapshot.`);
    await loadAll();
  };

  const disconnectGoogle = async (service: GoogleServiceId) => {
    const res = await fetch(
      `/api/google/status?websiteId=${encodeURIComponent(site.id)}&service=${service}`,
      { method: 'DELETE' }
    );
    if (res.ok) {
      onNotify(`${service.toUpperCase()} disconnected.`);
      await loadAll();
    }
  };

  const runHealthCheck = async (provider: LiveIntegrationSummary['provider']) => {
    const res = await fetch('/api/integrations/health', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'check_health', websiteId: site.id, provider }),
    });
    const data = (await res.json()) as { testResult?: { message: string }; error?: string };
    if (!res.ok) {
      setErrorMsg(data.error ?? 'Health check failed.');
      return;
    }
    onNotify(data.testResult?.message ?? 'Integration health check completed.');
    await loadAll();
  };

  const openEditor = (item: LiveIntegrationSummary) => {
    setEditingProvider(item);
    setAccountDetail(item.account_detail ?? `${site.domain} (${item.provider})`);
    setEndpointUrl(item.endpoint_url ?? '');
    setAuthMode(
      item.provider === 'wordpress'
        ? 'basic_app_password'
        : item.provider === 'webhook'
        ? 'hmac_webhook'
        : 'bearer_token'
    );
    setUsername('');
    setSecretToken('');
    setWebhookSecret('');
    setTestConnection(Boolean(item.endpoint_url || item.provider === 'webhook' || item.provider === 'wordpress'));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProvider) return;
    setSaving(true);
    setErrorMsg('');
    const res = await saveIntegrationApi({
      websiteId: site.id,
      provider: editingProvider.provider,
      accountDetail: accountDetail.trim(),
      endpointUrl: endpointUrl.trim() || undefined,
      authMode,
      username: username.trim() || undefined,
      secretToken: secretToken.trim() || undefined,
      webhookSecret: webhookSecret.trim() || undefined,
      testConnection,
    });
    setSaving(false);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    const testMsg = res.data.testResult?.message ? ` (${res.data.testResult.message})` : '';
    onNotify(`${editingProvider.name} credentials encrypted & saved${testMsg}`);
    setEditingProvider(null);
    await loadAll();
  };

  const handleDisconnect = async (provider: string, name: string) => {
    setErrorMsg('');
    const res = await disconnectIntegrationApi(site.id, provider);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    onNotify(`${name} disconnected.`);
    await loadAll();
  };

  const renderGooglePanel = (service: GoogleServiceId) => {
    const conn = googleConns.find((c) => c.service === service);
    const snap = conn?.latestSnapshot;
    const summary = (snap?.summary ?? {}) as Record<string, unknown>;
    const rows = Array.isArray(snap?.rows) ? snap!.rows : [];
    const availableProps = conn?.availableProperties ?? [];
    const selectedPropVal =
      selectedPropertyMap[service] ?? conn?.selectedProperty ?? availableProps[0]?.id ?? '';
    const title =
      service === 'gsc'
        ? 'Google Search Console (GSC)'
        : service === 'ga4'
        ? 'Google Analytics 4 (GA4)'
        : 'Google Business Profile (GBP)';

    return (
      <section className="glass-card p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-semibold text-[var(--text)]">{title}</h2>
            <p className="text-[12.5px] text-[var(--muted)] mt-0.5">
              Official Google OAuth 2.0 integration with AES-256-GCM encrypted token storage.
              {!googleOAuthConfigured && ' Server env GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET currently unconfigured.'}
            </p>
          </div>
          <span
            className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold uppercase ${
              conn?.status === 'connected'
                ? 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]'
                : conn?.status === 'pending_property'
                ? 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]'
                : conn?.status === 'token_expired' ||
                  conn?.status === 'insufficient_permissions' ||
                  conn?.status === 'error'
                ? 'bg-[rgba(239,68,68,0.14)] text-[#fca5a5]'
                : 'bg-[var(--glass)] border border-[var(--line)] text-[var(--muted)]'
            }`}
          >
            {conn?.status.replace('_', ' ') ?? 'not connected'}
          </span>
        </div>

        {service === 'gbp' && conn && (
          <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] px-3.5 py-2.5 text-[12px] text-[var(--muted)]">
            GBP API Eligibility:{' '}
            <strong className="text-[var(--text)] uppercase">{conn.eligibilityStatus.replace('_', ' ')}</strong>
            {conn.eligibilityStatus === 'approval_required' &&
              ' — Google Cloud Business Profile API quota approval is required before reading/writing live locations.'}
          </div>
        )}

        {conn?.lastError && (
          <div className="rounded-lg border border-[rgba(239,68,68,0.28)] bg-[rgba(239,68,68,0.08)] px-3.5 py-2 text-[12px] text-[#fca5a5]">
            {conn.lastError}
          </div>
        )}

        {availableProps.length > 0 && (
          <div className="rounded-xl border border-[var(--line)] bg-[var(--glass)] p-3.5 flex flex-col sm:flex-row sm:items-center gap-2.5">
            <label className="text-[12px] font-medium text-[var(--text)] shrink-0">
              Property / Account:
            </label>
            <select
              value={selectedPropVal}
              onChange={(e) =>
                setSelectedPropertyMap((prev) => ({ ...prev, [service]: e.target.value }))
              }
              className="flex-1 h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--elevated)] font-mono text-[12px] text-[var(--text)]"
            >
              {availableProps.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} ({p.id})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!selectedPropVal}
              onClick={() => selectGoogleProperty(service, selectedPropVal)}
              className="h-9 px-3.5 rounded-lg rp-btn-primary text-[12px] font-semibold whitespace-nowrap disabled:opacity-50"
            >
              Save Property &amp; Sync
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => startGoogleOAuth(service)}
            className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold"
          >
            {conn?.status === 'connected' ? `Reconnect ${service.toUpperCase()} OAuth` : `Connect ${service.toUpperCase()} via Google OAuth`}
          </button>
          {(conn?.status === 'connected' || conn?.selectedProperty) && (
            <>
              <button
                type="button"
                onClick={() => syncGoogleTelemetry(service)}
                className="h-9 px-3.5 rounded-lg rp-btn-secondary text-[12px] font-semibold"
              >
                Sync 28d Telemetry
              </button>
              <button
                type="button"
                onClick={() => disconnectGoogle(service)}
                className="h-9 px-3.5 rounded-lg rp-btn-secondary text-[12px] text-[#f87171]"
              >
                Disconnect
              </button>
            </>
          )}
        </div>

        {snap ? (
          <div className="pt-3 border-t border-[var(--line)] flex flex-col gap-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--muted)]">
              <span>
                Property: <strong className="font-mono text-[var(--text)]">{snap.propertyIdentifier}</strong>
              </span>
              <span>
                Range: {snap.dateRangeStart} to {snap.dateRangeEnd} · Retrieved {snap.retrievedAt.slice(0, 16).replace('T', ' ')} UTC
              </span>
            </div>

            {service === 'gsc' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--glass)]">
                  <span className="text-[11px] text-[var(--muted)]">Clicks</span>
                  <b className="block text-[20px] font-semibold text-[var(--text)] tabular-nums">
                    {Number(summary.clicks ?? 0).toLocaleString()}
                  </b>
                </div>
                <div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--glass)]">
                  <span className="text-[11px] text-[var(--muted)]">Impressions</span>
                  <b className="block text-[20px] font-semibold text-[var(--text)] tabular-nums">
                    {Number(summary.impressions ?? 0).toLocaleString()}
                  </b>
                </div>
                <div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--glass)]">
                  <span className="text-[11px] text-[var(--muted)]">Average CTR</span>
                  <b className="block text-[20px] font-semibold text-[var(--text)] tabular-nums">
                    {summary.ctr !== undefined ? `${summary.ctr}%` : '—'}
                  </b>
                </div>
                <div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--glass)]">
                  <span className="text-[11px] text-[var(--muted)]">Average Position</span>
                  <b className="block text-[20px] font-semibold text-[var(--text)] tabular-nums">
                    {summary.avgPosition !== undefined ? String(summary.avgPosition) : '—'}
                  </b>
                </div>
              </div>
            )}

            {service === 'ga4' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--glass)]">
                  <span className="text-[11px] text-[var(--muted)]">Total Sessions</span>
                  <b className="block text-[20px] font-semibold text-[var(--text)] tabular-nums">
                    {Number(summary.sessions ?? 0).toLocaleString()}
                  </b>
                </div>
                <div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--glass)]">
                  <span className="text-[11px] text-[var(--muted)]">Organic Search Sessions</span>
                  <b className="block text-[20px] font-semibold text-[var(--text)] tabular-nums">
                    {Number(summary.organicSessions ?? 0).toLocaleString()}
                  </b>
                </div>
                <div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--glass)]">
                  <span className="text-[11px] text-[var(--muted)]">Conversions</span>
                  <b className="block text-[20px] font-semibold text-[var(--text)] tabular-nums">
                    {Number(summary.conversions ?? 0).toLocaleString()}
                  </b>
                </div>
              </div>
            )}

            {rows.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-[var(--line)]">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                      {Object.keys(rows[0]).slice(0, 6).map((col) => (
                        <th key={col} className="px-3 py-2 font-medium">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {rows.slice(0, 12).map((row, idx) => (
                      <tr key={idx}>
                        {Object.keys(rows[0]).slice(0, 6).map((col) => (
                          <td key={col} className="px-3 py-2 text-[12px] text-[var(--text)] font-mono truncate max-w-[260px]">
                            {typeof row[col] === 'object' ? JSON.stringify(row[col]) : String(row[col] ?? '—')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <p className="text-[12px] text-[var(--muted-2)]">
            No {service.toUpperCase()} telemetry snapshot has been synced yet for {site.domain}.
          </p>
        )}
      </section>
    );
  };

  if (isReadOnlySample) {
    return (
      <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
            <span>Manage</span>
            <FigmaIcon name="chevron" size={11} />
            <span>Integration Center</span>
          </div>
          <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
            Integrations, Google Telemetry &amp; CMS Adapters
          </h1>
          <p className="mt-1 text-[13px] text-[var(--muted)]">
            Link WordPress, Shopify, Webflow, Signed Webhooks, Google Search Console, GA4, and Business Profile.
          </p>
        </div>

        <div className="rounded-xl border border-[rgba(245,158,11,0.28)] bg-[rgba(245,158,11,0.08)] px-4 py-3 text-[12.5px] text-[#fbbf24]">
          <strong>Read-Only Sample Preview:</strong> Sign in to authorize official Google OAuth connections and configure encrypted CMS adapters.
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {sampleIntegrations.map((item) => (
            <article key={item.id} className="glass-card p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between gap-2 mb-4">
                  <span className="w-9 h-9 rounded-[9px] bg-[rgba(82,120,255,0.12)] text-[#8ea4fa] grid place-items-center">
                    <FigmaIcon name="link" size={17} />
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold uppercase tracking-[0.05em] bg-[var(--glass)] border border-[var(--line)] text-[var(--muted)]">
                    {item.statusLabel}
                  </span>
                </div>
                <h2 className="text-[15px] font-semibold text-[var(--text)]">{item.name}</h2>
                <p className="text-[12px] text-[var(--muted)] mt-0.5">{item.category}</p>
                <p className="font-mono text-[11.5px] text-[var(--muted-2)] mt-2.5 truncate">{item.accountDetail}</p>
              </div>
              <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--line)]">
                <span className="text-[11.5px] text-[var(--muted-2)]">Sample state</span>
                <button
                  type="button"
                  onClick={() => onNotify('Sign in to configure real Google OAuth & CMS adapters.')}
                  className="h-8 px-3.5 rounded-lg rp-btn-secondary text-[12px] font-semibold"
                >
                  Connect
                </button>
              </div>
            </article>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
      <div>
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
          <span>Manage</span>
          <FigmaIcon name="chevron" size={11} />
          <span>Integration Center</span>
        </div>
        <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
          Integration Center &amp; Google Telemetry
        </h1>
        <p className="mt-1 text-[13px] text-[var(--muted)]">
          Manage GSC, GA4, GBP, and encrypted CMS connectors for <strong className="text-[var(--text)]">{site.domain}</strong>.
        </p>
      </div>

      {/* Tabs across Integration Screens 5, 6, 7, 8 + Audit Logs */}
      <div className="flex flex-wrap gap-1 p-1 rounded-[10px] border border-[var(--line)] bg-[var(--glass)] w-fit">
        {[
          { id: 'center', label: 'Integration Center' },
          { id: 'gsc', label: 'Google Search Console' },
          { id: 'ga4', label: 'Google Analytics 4' },
          { id: 'gbp', label: 'Google Business Profile' },
          { id: 'logs', label: 'Health & Audit Logs' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id as typeof activeTab)}
            className={`px-3 py-1.5 rounded-[7px] text-[12px] font-medium transition-colors whitespace-nowrap ${
              activeTab === tab.id ? 'bg-[#5278ff] text-white' : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {errorMsg && <ErrorBanner message={errorMsg} />}

      {activeTab === 'gsc' && renderGooglePanel('gsc')}
      {activeTab === 'ga4' && renderGooglePanel('ga4')}
      {activeTab === 'gbp' && renderGooglePanel('gbp')}

      {activeTab === 'logs' && (
        <div className="glass-card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                <th className="px-4 py-3 font-medium">Event</th>
                <th className="px-4 py-3 font-medium">Details</th>
                <th className="px-4 py-3 font-medium">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-4 py-6 text-center text-[12.5px] text-[var(--muted)]">
                    No integration events recorded yet.
                  </td>
                </tr>
              ) : (
                auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-4 py-3 font-mono text-[12px] text-[#8da6ff]">{log.event_type}</td>
                    <td className="px-4 py-3 font-mono text-[11.5px] text-[var(--muted)]">{JSON.stringify(log.metadata)}</td>
                    <td className="px-4 py-3 text-[12px] text-[var(--muted)]">{log.created_at.slice(0, 16).replace('T', ' ')}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === 'center' && (
        <>
          {editingProvider && (
            <form onSubmit={handleSave} className="glass-card p-5 flex flex-col gap-4 border-[#5278ff]">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-[15px] font-semibold text-[var(--text)]">Configure {editingProvider.name}</h2>
                  <p className="text-[12px] text-[var(--muted)]">
                    Supported AutoPilot actions: {editingProvider.capabilities.length > 0 ? editingProvider.capabilities.join(', ') : 'Telemetry only'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingProvider(null)}
                  className="h-8 px-3 rounded-lg rp-btn-secondary text-[12px]"
                >
                  Close
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11.5px] font-medium text-[var(--muted)] mb-1">Account / Property Label</label>
                  <input
                    type="text"
                    required
                    value={accountDetail}
                    onChange={(e) => setAccountDetail(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-[11.5px] font-medium text-[var(--muted)] mb-1">Public HTTPS Endpoint URL</label>
                  <input
                    type="url"
                    value={endpointUrl}
                    onChange={(e) => setEndpointUrl(e.target.value)}
                    placeholder="https://example.com/wp-json/citevy/v1/apply"
                    className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[12px] text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-[11.5px] font-medium text-[var(--muted)] mb-1">Authentication Mode</label>
                  <select
                    value={authMode}
                    onChange={(e) => setAuthMode(e.target.value as typeof authMode)}
                    className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12.5px] text-[var(--text)]"
                  >
                    <option value="bearer_token">Bearer API Token</option>
                    <option value="basic_app_password">WordPress Application Password (Basic)</option>
                    <option value="hmac_webhook">Signed HMAC-SHA256 Webhook</option>
                    <option value="api_key">Provider API Key</option>
                  </select>
                </div>
                {authMode === 'basic_app_password' && (
                  <div>
                    <label className="block text-[11.5px] font-medium text-[var(--muted)] mb-1">WordPress Username</label>
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-[11.5px] font-medium text-[var(--muted)] mb-1">
                    API Token / Password {editingProvider.has_credentials ? '(Leave blank to keep existing)' : ''}
                  </label>
                  <input
                    type="password"
                    value={secretToken}
                    onChange={(e) => setSecretToken(e.target.value)}
                    placeholder="••••••••••••"
                    className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
                  />
                </div>
                {(editingProvider.provider === 'webhook' || editingProvider.provider === 'custom_cms') && (
                  <div>
                    <label className="block text-[11.5px] font-medium text-[var(--muted)] mb-1">HMAC Webhook Signing Secret</label>
                    <input
                      type="password"
                      value={webhookSecret}
                      onChange={(e) => setWebhookSecret(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
                    />
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 text-[12.5px] text-[var(--muted)]">
                <input
                  type="checkbox"
                  checked={testConnection}
                  onChange={(e) => setTestConnection(e.target.checked)}
                  className="w-4 h-4 accent-[#5278ff]"
                />
                <span>Run SSRF-validated connectivity check before marking Connected</span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--line)]">
                <button
                  type="submit"
                  disabled={saving}
                  className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold disabled:opacity-50"
                >
                  {saving ? 'Encrypting & Testing...' : 'Save Encrypted Connector'}
                </button>
              </div>
            </form>
          )}

          {loading ? (
            <div className="glass-card p-8 text-center text-[13px] text-[var(--muted)]">Loading integration status...</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {liveIntegrations.map((item) => {
                const isConnected = item.status === 'connected';
                return (
                  <article
                    key={item.provider}
                    className="glass-card p-5 flex flex-col justify-between gap-4 hover:border-[var(--line-strong)] transition-colors"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-4">
                        <span className="w-9 h-9 rounded-[9px] bg-[rgba(82,120,255,0.12)] text-[#8ea4fa] grid place-items-center">
                          <FigmaIcon name="link" size={17} />
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold uppercase tracking-[0.05em] ${
                            isConnected
                              ? 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]'
                              : item.status === 'token_expired'
                              ? 'bg-[rgba(239,68,68,0.14)] text-[#fca5a5]'
                              : 'bg-[var(--glass)] border border-[var(--line)] text-[var(--muted)]'
                          }`}
                        >
                          {item.status.replace('_', ' ')}
                        </span>
                      </div>
                      <h2 className="text-[15px] font-semibold text-[var(--text)]">{item.name}</h2>
                      <p className="text-[12px] text-[var(--muted)] mt-0.5">{item.category}</p>
                      <p className="font-mono text-[11.5px] text-[var(--muted-2)] mt-2 truncate">
                        {item.endpoint_url || item.account_detail || 'Not configured'}
                      </p>
                      {item.last_error && <p className="text-[11px] text-[#fca5a5] mt-1">{item.last_error}</p>}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--line)]">
                      <span className="text-[11px] text-[var(--muted-2)]">
                        {item.last_synced_at ? `Synced ${new Date(item.last_synced_at).toLocaleDateString()}` : 'No active sync'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {isConnected && (
                          <>
                            <button
                              type="button"
                              onClick={() => runHealthCheck(item.provider)}
                              className="h-8 px-2.5 rounded-lg rp-btn-secondary text-[11.5px]"
                            >
                              Health
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDisconnect(item.provider, item.name)}
                              className="h-8 px-2.5 rounded-lg rp-btn-secondary text-[11.5px] text-[#f87171]"
                            >
                              Disconnect
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditor(item)}
                          className={`h-8 px-3.5 rounded-lg text-[12px] font-semibold ${
                            isConnected ? 'rp-btn-secondary' : 'rp-btn-primary'
                          }`}
                        >
                          {isConnected ? 'Rotate / Config' : 'Connect'}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};
