'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type { SubscriptionPlanConfig } from '../../types/rankpilot';
import { FigmaIcon } from '../ui/FigmaPrimitives';

interface AdminViewProps {
  isPlatformAdmin: boolean;
  onNotify: (msg: string) => void;
}

export const AdminView: React.FC<AdminViewProps> = ({ isPlatformAdmin, onNotify }) => {
  const [errorMsg, setErrorMsg] = useState('');
  const [data, setData] = useState<{
    plans: SubscriptionPlanConfig[];
    organizations: Array<{ id: string; name: string; plan_id: string; pages_limit: number; prompts_limit: number; created_at: string }>;
    users: Array<{ id: string; email: string; full_name: string; is_platform_admin: boolean }>;
    webhookEvents: Array<{ id: string; provider: string; event_type: string; processing_status: string; created_at: string }>;
    backgroundJobs: Array<{ id: string; job_type: string; status: string; attempts: number; created_at: string }>;
    auditLogs: Array<{ id: string; admin_email: string; action: string; target_type: string; target_id: string | null; created_at: string }>;
  } | null>(null);

  const loadAdmin = useCallback(async () => {
    if (!isPlatformAdmin) return;
    setErrorMsg('');
    const res = await fetch('/api/admin');
    const json = await res.json();
    if (!res.ok) {
      setErrorMsg(json.error ?? 'Failed loading Platform Admin telemetry.');
      return;
    }
    setData(json);
  }, [isPlatformAdmin]);

  useEffect(() => {
    loadAdmin();
  }, [loadAdmin]);

  if (!isPlatformAdmin) {
    return (
      <div className="max-w-[960px] w-full mx-auto px-4 sm:px-7 py-10">
        <div className="glass-card p-8 text-center border-[rgba(239,68,68,0.3)]">
          <h1 className="text-[18px] font-semibold text-[#fca5a5]">Platform Administration Restricted (403)</h1>
          <p className="text-[13px] text-[var(--muted)] mt-2">
            Only authenticated platform administrators (<code className="font-mono">profiles.is_platform_admin</code> or server <code className="font-mono">PLATFORM_ADMIN_EMAILS</code>) may access global tenant controls.
          </p>
        </div>
      </div>
    );
  }

  const updatePlanPricing = async (plan: SubscriptionPlanConfig) => {
    setErrorMsg('');
    const res = await fetch('/api/admin', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'update_plan',
        planId: plan.id,
        monthlyPriceInr: plan.monthlyPriceInr,
        annualPriceInr: plan.annualPriceInr,
        monthlyPriceUsd: plan.monthlyPriceUsd,
        gracePeriodDays: plan.gracePeriodDays,
        quotas: plan.quotas,
        entitlements: plan.entitlements,
      }),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      const msg = json.error ?? `Failed updating ${plan.name} plan.`;
      setErrorMsg(msg);
      onNotify(msg);
      return;
    }
    onNotify(`Saved updated configuration for ${plan.name} plan.`);
    await loadAdmin();
  };

  const updatePlanField = (
    planId: SubscriptionPlanConfig['id'],
    updater: (plan: SubscriptionPlanConfig) => SubscriptionPlanConfig
  ) => {
    setData((prev) =>
      prev
        ? {
            ...prev,
            plans: prev.plans.map((item) => (item.id === planId ? updater(item) : item)),
          }
        : prev
    );
  };

  return (
    <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
      <div>
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
          <span>Platform</span>
          <FigmaIcon name="chevron" size={11} />
          <span>Administration</span>
        </div>
        <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
          Citevy AI Platform Administration
        </h1>
        <p className="mt-1 text-[13px] text-[var(--muted)]">
          Manage multi-tenant organizations, configurable plan pricing &amp; quotas, payment webhooks, background jobs, and audit logs.
        </p>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-[rgba(239,68,68,0.3)] bg-[rgba(239,68,68,0.08)] px-4 py-3 text-[12.5px] text-[#fca5a5]">
          {errorMsg}
        </div>
      )}

      {data && (
        <>
          <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: 'Organizations', val: data.organizations.length },
              { label: 'Registered Users', val: data.users.length },
              { label: 'Payment Webhooks', val: data.webhookEvents.length },
              { label: 'Background Jobs', val: data.backgroundJobs.length },
            ].map((stat) => (
              <div key={stat.label} className="glass-card p-4">
                <span className="text-[12px] text-[var(--muted)]">{stat.label}</span>
                <b className="block text-[24px] font-semibold text-[var(--text)] mt-1 tabular-nums">{stat.val}</b>
              </div>
            ))}
          </section>

          <section className="glass-card p-5 flex flex-col gap-3">
            <h2 className="text-[15px] font-semibold text-[var(--text)]">Configurable Plan Catalog &amp; Quotas</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
              {data.plans.map((p) => (
                <div key={p.id} className="p-3.5 rounded-xl border border-[var(--line)] bg-[var(--glass)] flex flex-col gap-2">
                  <b className="text-[14px] text-[var(--text)]">{p.name}</b>
                  <label className="text-[11px] text-[var(--muted)]">
                    INR / mo:
                    <input
                      type="number"
                      value={p.monthlyPriceInr}
                      onChange={(e) => {
                        const nextVal = Number(e.target.value);
                        updatePlanField(p.id, (item) => ({ ...item, monthlyPriceInr: nextVal }));
                      }}
                      className="mt-1 w-full h-8 px-2 rounded border border-[var(--line)] bg-[var(--elevated)] font-mono text-[12px] text-[var(--text)]"
                    />
                  </label>
                  <label className="text-[11px] text-[var(--muted)]">
                    Crawl Pages Cap:
                    <input
                      type="number"
                      value={p.quotas.crawl_pages}
                      onChange={(e) => {
                        const nextCap = Number(e.target.value);
                        updatePlanField(p.id, (item) => ({
                          ...item,
                          quotas: { ...item.quotas, crawl_pages: nextCap },
                        }));
                      }}
                      className="mt-1 w-full h-8 px-2 rounded border border-[var(--line)] bg-[var(--elevated)] font-mono text-[12px] text-[var(--text)]"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => updatePlanPricing(p)}
                    className="mt-1 h-8 rounded-lg rp-btn-primary text-[11.5px] font-semibold"
                  >
                    Save Plan Config
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="glass-card overflow-x-auto">
            <div className="px-4 py-3 border-b border-[var(--line)]">
              <h2 className="text-[14px] font-semibold text-[var(--text)]">Platform Admin Audit Logs</h2>
            </div>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                  <th className="px-4 py-2.5 font-medium">Admin</th>
                  <th className="px-4 py-2.5 font-medium">Action</th>
                  <th className="px-4 py-2.5 font-medium">Target</th>
                  <th className="px-4 py-2.5 font-medium">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {data.auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-4 py-2.5 text-[12px] text-[var(--text)]">{log.admin_email}</td>
                    <td className="px-4 py-2.5 font-mono text-[12px] text-[#8da6ff]">{log.action}</td>
                    <td className="px-4 py-2.5 text-[12px] text-[var(--muted)]">{log.target_type} {log.target_id ?? ''}</td>
                    <td className="px-4 py-2.5 text-[12px] text-[var(--muted)]">{log.created_at.slice(0, 16).replace('T', ' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
};
