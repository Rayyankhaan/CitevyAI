'use client';

import React, { useState } from 'react';
import { syncExternalConnector } from '../../services/cmsPublisher';
import { IntegrationItem } from '../../types/rankpilot';
import { ErrorBanner } from '../ui/AsyncStates';
import { FigmaIcon } from '../ui/FigmaPrimitives';

interface IntegrationsViewProps {
  integrations: IntegrationItem[];
  onSyncedIntegration: (id: string) => void;
  onNotify: (msg: string) => void;
}

export const IntegrationsView: React.FC<IntegrationsViewProps> = ({
  integrations,
  onSyncedIntegration,
  onNotify,
}) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSyncOrReconnect = async (item: IntegrationItem) => {
    setErrorMsg('');
    setBusyId(item.id);
    const res = await syncExternalConnector(item);
    setBusyId(null);
    if (!res.ok) {
      setErrorMsg(res.error ?? 'Failed to sync connector.');
      return;
    }
    onSyncedIntegration(item.id);
    onNotify(`${item.name} connected & synced.`);
  };

  return (
    <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
      <div>
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
          <span>Manage</span>
          <FigmaIcon name="chevron" size={11} />
          <span>Integrations</span>
        </div>
        <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
          Integrations &amp; Connectors
        </h1>
        <p className="mt-1 text-[13px] text-[var(--muted)]">
          Link Google Search Console, GA4, Business Profile, and CMS endpoints to replace Sample Data with verified property telemetry.
        </p>
      </div>

      <div className="rounded-xl border border-[rgba(245,158,11,0.28)] bg-[rgba(245,158,11,0.08)] px-4 py-3 text-[12.5px] text-[#fbbf24]">
        <strong>Sample Data Preview:</strong> External Google &amp; CMS OAuth connectors are not active yet in Phase 1 and will never simulate a false Live connection.
      </div>

      {errorMsg && <ErrorBanner message={errorMsg} />}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {integrations.map((item) => {
          const isBusy = busyId === item.id;
          return (
            <article
              key={item.id}
              className="glass-card p-5 flex flex-col justify-between gap-4 hover:border-[var(--line-strong)] transition-colors"
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-4">
                  <span className="w-9 h-9 rounded-[9px] bg-[rgba(82,120,255,0.12)] text-[#8ea4fa] grid place-items-center">
                    <FigmaIcon name="link" size={17} />
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold uppercase tracking-[0.05em] ${
                      item.connected
                        ? 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]'
                        : item.statusLabel === 'Token Expired'
                        ? 'bg-[rgba(239,68,68,0.14)] text-[#fca5a5]'
                        : 'bg-[var(--glass)] border border-[var(--line)] text-[var(--muted)]'
                    }`}
                  >
                    {item.statusLabel}
                  </span>
                </div>

                <h2 className="text-[15px] font-semibold text-[var(--text)]">{item.name}</h2>
                <p className="text-[12px] text-[var(--muted)] mt-0.5">{item.category}</p>
                <p className="font-mono text-[11.5px] text-[var(--muted-2)] mt-2.5 truncate">
                  {item.accountDetail}
                </p>
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--line)]">
                <span className="text-[11.5px] text-[var(--muted-2)]">Last sync: {item.lastSynced}</span>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleSyncOrReconnect(item)}
                  className={`h-8 px-3.5 rounded-lg text-[12px] font-semibold disabled:opacity-50 ${
                    item.connected ? 'rp-btn-secondary' : 'rp-btn-primary'
                  }`}
                >
                  {isBusy
                    ? 'Connecting...'
                    : item.connected
                    ? 'Sync Now'
                    : item.statusLabel === 'Token Expired'
                    ? 'Reconnect OAuth'
                    : 'Connect'}
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};
