'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type { ApiKeyRecord, ApiRequestLogItem, Organization } from '../../types/rankpilot';
import { FigmaIcon } from '../ui/FigmaPrimitives';

interface DeveloperApiViewProps {
  organization: Organization;
  isReadOnlySample?: boolean;
  onNotify: (msg: string) => void;
}

const ALL_SCOPES = [
  'read:audits',
  'read:visibility',
  'read:citations',
  'read:content',
  'read:reports',
  'read:autopilot',
];

export const DeveloperApiView: React.FC<DeveloperApiViewProps> = ({
  organization,
  isReadOnlySample = false,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<'keys' | 'docs'>('keys');
  const [keys, setKeys] = useState<ApiKeyRecord[]>([]);
  const [logs, setLogs] = useState<ApiRequestLogItem[]>([]);
  const [entitled, setEntitled] = useState(true);
  const [entitlementReason, setEntitlementReason] = useState<string | null>(null);
  const [monthlyQuota, setMonthlyQuota] = useState(0);
  const [openApiSpec, setOpenApiSpec] = useState<Record<string, unknown> | null>(null);

  const [keyName, setKeyName] = useState('Production BI Sync');
  const [selectedScopes, setSelectedScopes] = useState<string[]>(ALL_SCOPES);
  const [rateLimitPerMin, setRateLimitPerMin] = useState(60);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const loadData = useCallback(async () => {
    const specRes = await fetch('/api/v1/openapi.json');
    if (specRes.ok) {
      setOpenApiSpec((await specRes.json()) as Record<string, unknown>);
    }
    if (isReadOnlySample || !organization.id) return;
    const res = await fetch(`/api/developer/keys?organizationId=${encodeURIComponent(organization.id)}`);
    if (res.ok) {
      const data = (await res.json()) as {
        keys: ApiKeyRecord[];
        logs: ApiRequestLogItem[];
        entitled: boolean;
        entitlementReason: string | null;
        monthlyApiQuota: number;
      };
      setKeys(data.keys ?? []);
      setLogs(data.logs ?? []);
      setEntitled(Boolean(data.entitled));
      setEntitlementReason(data.entitlementReason);
      setMonthlyQuota(Number(data.monthlyApiQuota ?? 0));
    }
  }, [isReadOnlySample, organization.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlySample) {
      onNotify('Sample Preview: Sign in on Growth+ plan to issue API keys.');
      return;
    }
    setErrorMsg('');
    const res = await fetch('/api/developer/keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create',
        organizationId: organization.id,
        name: keyName,
        scopes: selectedScopes,
        rateLimitPerMin,
      }),
    });
    const data = (await res.json()) as { secretKeyOnce?: string; error?: string };
    if (!res.ok) {
      setErrorMsg(data.error ?? 'Failed creating API key.');
      return;
    }
    setRevealedSecret(data.secretKeyOnce ?? null);
    onNotify('Issued new API key. Copy the secret now — it will not be shown again.');
    await loadData();
  };

  const handleRotate = async (keyId: string) => {
    const res = await fetch('/api/developer/keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'rotate', organizationId: organization.id, keyId }),
    });
    const data = (await res.json()) as { secretKeyOnce?: string; error?: string };
    if (!res.ok) {
      setErrorMsg(data.error ?? 'Rotation failed.');
      return;
    }
    setRevealedSecret(data.secretKeyOnce ?? null);
    onNotify('Rotated API key and revoked previous secret.');
    await loadData();
  };

  const handleRevoke = async (keyId: string) => {
    const res = await fetch(
      `/api/developer/keys?organizationId=${encodeURIComponent(organization.id)}&keyId=${encodeURIComponent(keyId)}`,
      { method: 'DELETE' }
    );
    if (res.ok) {
      onNotify('API key revoked immediately.');
      await loadData();
    }
  };

  return (
    <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
      <div>
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
          <span>Manage</span>
          <FigmaIcon name="chevron" size={11} />
          <span>Developer API</span>
        </div>
        <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
          Developer API Platform &amp; OpenAPI Reference
        </h1>
        <p className="mt-1 text-[13px] text-[var(--muted)]">
          Issue SHA-256 hashed Bearer tokens (<code className="font-mono">cvy_live_...</code>) with granular scopes, rate limits, and versioned <code className="font-mono">/api/v1/*</code> access.
        </p>
      </div>

      <div className="flex flex-wrap gap-1 p-1 rounded-[10px] border border-[var(--line)] bg-[var(--glass)] w-fit">
        {[
          { id: 'keys', label: 'Developer API Dashboard' },
          { id: 'docs', label: 'API Documentation (OpenAPI 3.1)' },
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

      {!entitled && entitlementReason && (
        <div className="rounded-xl border border-[rgba(245,158,11,0.3)] bg-[rgba(245,158,11,0.08)] px-4 py-3 text-[12.5px] text-[#fbbf24]">
          {entitlementReason}
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-[rgba(239,68,68,0.3)] bg-[rgba(239,68,68,0.08)] px-4 py-3 text-[12.5px] text-[#fca5a5]">
          {errorMsg}
        </div>
      )}

      {revealedSecret && (
        <div className="rounded-xl border border-[rgba(34,197,94,0.35)] bg-[rgba(34,197,94,0.08)] p-4 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <strong className="text-[13px] text-[#4ade80]">One-Time API Key Secret (Save Now)</strong>
            <button type="button" onClick={() => setRevealedSecret(null)} className="text-[11px] text-[var(--muted)]">
              Dismiss
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <code className="flex-1 px-3 py-2 rounded-lg bg-[var(--bg)] border border-[var(--line)] font-mono text-[12px] text-[var(--text)]">
              {revealedSecret}
            </code>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(revealedSecret);
                onNotify('Copied API secret key.');
              }}
              className="h-9 px-3.5 rounded-lg rp-btn-primary text-[12px] font-semibold"
            >
              Copy Secret
            </button>
          </div>
        </div>
      )}

      {activeTab === 'keys' ? (
        <div className="flex flex-col gap-4">
          <form onSubmit={handleCreateKey} className="glass-card p-5 flex flex-col gap-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-2">
                <label className="block text-[11.5px] font-medium text-[var(--muted)] mb-1">Key Name</label>
                <input
                  type="text"
                  required
                  value={keyName}
                  onChange={(e) => setKeyName(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block text-[11.5px] font-medium text-[var(--muted)] mb-1">
                  Rate Limit (req / min) · Plan Cap: {monthlyQuota.toLocaleString()}/mo
                </label>
                <input
                  type="number"
                  min={5}
                  max={1000}
                  value={rateLimitPerMin}
                  onChange={(e) => setRateLimitPerMin(Number(e.target.value))}
                  className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[12.5px] text-[var(--text)]"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {ALL_SCOPES.map((sc) => {
                const active = selectedScopes.includes(sc);
                return (
                  <button
                    key={sc}
                    type="button"
                    onClick={() =>
                      setSelectedScopes((prev) =>
                        prev.includes(sc) ? prev.filter((x) => x !== sc) : [...prev, sc]
                      )
                    }
                    className={`px-2.5 py-1 rounded-full font-mono text-[11px] border ${
                      active
                        ? 'border-[#5278ff] bg-[rgba(82,120,255,0.14)] text-[#9bb0ff]'
                        : 'border-[var(--line)] text-[var(--muted)]'
                    }`}
                  >
                    {sc}
                  </button>
                );
              })}
            </div>

            <div className="flex justify-end">
              <button type="submit" disabled={!entitled} className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold disabled:opacity-50">
                + Issue Hashed API Key
              </button>
            </div>
          </form>

          <div className="glass-card overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                  <th className="px-4 py-3 font-medium">Name</th>
                  <th className="px-4 py-3 font-medium">Prefix</th>
                  <th className="px-4 py-3 font-medium">Scopes</th>
                  <th className="px-4 py-3 font-medium">Rate</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {keys.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-[12.5px] text-[var(--muted)]">
                      No API keys issued yet.
                    </td>
                  </tr>
                ) : (
                  keys.map((k) => (
                    <tr key={k.id}>
                      <td className="px-4 py-3 text-[12.5px] font-medium text-[var(--text)]">{k.name}</td>
                      <td className="px-4 py-3 font-mono text-[12px] text-[#8da6ff]">{k.key_prefix}••••</td>
                      <td className="px-4 py-3 font-mono text-[11px] text-[var(--muted)]">{k.scopes.join(', ')}</td>
                      <td className="px-4 py-3 font-mono text-[12px] text-[var(--text)]">{k.rate_limit_per_min}/m</td>
                      <td className="px-4 py-3 text-[12px]">{k.revoked_at ? 'Revoked' : 'Active'}</td>
                      <td className="px-4 py-3 flex gap-2">
                        {!k.revoked_at && (
                          <>
                            <button type="button" onClick={() => handleRotate(k.id)} className="text-[11.5px] text-[#8da6ff] hover:underline">
                              Rotate
                            </button>
                            <button type="button" onClick={() => handleRevoke(k.id)} className="text-[11.5px] text-[#f87171] hover:underline">
                              Revoke
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="glass-card overflow-x-auto">
            <div className="px-4 py-3 border-b border-[var(--line)]">
              <h2 className="text-[14px] font-semibold text-[var(--text)]">Recent API Request Logs ({logs.length})</h2>
            </div>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                  <th className="px-4 py-2.5 font-medium">Method</th>
                  <th className="px-4 py-2.5 font-medium">Endpoint</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-5 text-center text-[12px] text-[var(--muted)]">
                      No public API calls logged yet.
                    </td>
                  </tr>
                ) : (
                  logs.map((l) => (
                    <tr key={l.id}>
                      <td className="px-4 py-2.5 font-mono text-[12px] text-[var(--text)]">{l.method}</td>
                      <td className="px-4 py-2.5 font-mono text-[12px] text-[#8da6ff]">{l.endpoint}</td>
                      <td className="px-4 py-2.5 font-mono text-[12px] text-[var(--text)]">{l.status_code}</td>
                      <td className="px-4 py-2.5 font-mono text-[12px] text-[var(--muted)]">{l.latency_ms}ms</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <section className="glass-card p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[16px] font-semibold text-[var(--text)]">Versioned Public REST Endpoints (/api/v1)</h2>
            <a href="/api/v1/openapi.json" target="_blank" rel="noreferrer" className="text-[12px] text-[#8da6ff] hover:underline">
              Raw openapi.json →
            </a>
          </div>
          <pre className="p-4 rounded-xl bg-[var(--glass)] border border-[var(--line)] font-mono text-[11.5px] text-[var(--text)] overflow-x-auto">
{`curl -H "Authorization: Bearer cvy_live_YOUR_SECRET" \\
  https://your-domain.com/api/v1/audits`}
          </pre>
          {openApiSpec && (
            <pre className="p-4 rounded-xl bg-[var(--glass)] border border-[var(--line)] font-mono text-[11px] text-[var(--muted)] overflow-x-auto max-h-[420px]">
              {JSON.stringify(openApiSpec, null, 2)}
            </pre>
          )}
        </section>
      )}
    </div>
  );
};
