'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AutoPilotAction,
  CrawlerPolicy,
  LiveCrawlerPolicy,
  WebsiteProfile,
} from '../../types/rankpilot';
import { EmptyStateCard, TableSkeleton } from '../ui/AsyncStates';
import { EngineHeaderBanner, FigmaIcon, MiniBarsChart } from '../ui/FigmaPrimitives';

interface CrawlerAuditorViewProps {
  site: WebsiteProfile;
  crawlers: CrawlerPolicy[];
  isReadOnlySample?: boolean;
  refreshTrigger?: number;
  onToggleCrawler: (bot: string) => void;
  onPublishRobotsViaAutoPilot: (action: AutoPilotAction) => void;
  onOpenSeoEngine?: () => void;
}

const CATEGORY_LABELS: Record<LiveCrawlerPolicy['bot_category'], string> = {
  search_crawler: 'Search Crawler',
  user_fetcher: 'User Fetcher',
  model_training: 'Model Training',
  dual_purpose: 'Dual Purpose',
};

const POLICY_STATUS_STYLES: Record<LiveCrawlerPolicy['policy_status'], { label: string; cls: string }> = {
  allowed: { label: 'Allowed', cls: 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]' },
  blocked: { label: 'Blocked', cls: 'bg-[rgba(239,68,68,0.14)] text-[#fca5a5]' },
  partially_restricted: { label: 'Partial', cls: 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]' },
  unspecified: { label: 'Unspecified (Default Allow)', cls: 'bg-[rgba(82,120,255,0.14)] text-[#93c5fd]' },
};

export const CrawlerAuditorView: React.FC<CrawlerAuditorViewProps> = ({
  site,
  crawlers,
  isReadOnlySample = false,
  refreshTrigger = 0,
  onToggleCrawler,
  onPublishRobotsViaAutoPilot,
  onOpenSeoEngine,
}) => {
  const [loading, setLoading] = useState(false);
  const [livePolicies, setLivePolicies] = useState<LiveCrawlerPolicy[]>([]);
  const [liveRobotsRaw, setLiveRobotsRaw] = useState<string | null>(null);
  const [liveRobotsFound, setLiveRobotsFound] = useState<boolean | null>(null);
  const [selectedBot, setSelectedBot] = useState<LiveCrawlerPolicy | null>(null);

  const loadLiveAudit = useCallback(async () => {
    if (isReadOnlySample) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/crawler-audit?websiteId=${encodeURIComponent(site.id)}`, {
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json();
      const policies: LiveCrawlerPolicy[] = data.policies ?? [];
      setLivePolicies(policies);
      setLiveRobotsRaw(data.robots?.raw_content ?? null);
      setLiveRobotsFound(data.robots ? Boolean(data.robots.found) : null);
      setSelectedBot((prev) =>
        prev && policies.some((p) => p.bot_name === prev.bot_name) ? prev : policies[0] ?? null
      );
    } finally {
      setLoading(false);
    }
  }, [isReadOnlySample, site.id]);

  useEffect(() => {
    if (!isReadOnlySample) {
      loadLiveAudit();
    }
  }, [isReadOnlySample, site.id, refreshTrigger, loadLiveAudit]);

  // ============================================================================
  // SAMPLE PREVIEW MODE (Preserves interactive sample robots.txt simulator)
  // ============================================================================
  if (isReadOnlySample) {
    const robotsLines = crawlers.map(
      (c) => `User-agent: ${c.bot}\n${c.allowed ? 'Allow: /' : 'Disallow: /'}`
    );
    const allowedCount = crawlers.filter((c) => c.allowed).length;
    const blockedCount = crawlers.length - allowedCount;

    const handleQueueRobots = () => {
      const newId = `ap-rob-${Date.now().toString().slice(-4)}`;
      onPublishRobotsViaAutoPilot({
        id: newId,
        code: `#${newId.toUpperCase()}`,
        siteId: site.id,
        status: 'Awaiting Approval',
        category: 'AI Crawler',
        impact: 'High Impact',
        confidence: 97,
        title: `Update robots.txt AI crawler policies for ${site.domain}`,
        inspectorTitle: 'robots.txt Policy Update',
        description: 'Sample draft preview (sign in to persist changes).',
        target: 'WordPress • Virtual robots.txt',
        evidence: [`${allowedCount} of ${crawlers.length} bots enabled in sample preview.`],
        diff: crawlers.map((c) => `+ User-agent: ${c.bot} -> ${c.allowed ? 'Allow: /' : 'Disallow: /'}`),
      });
    };

    return (
      <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
              <span>Growth Engines</span>
              <FigmaIcon name="chevron" size={11} />
              <span>AI Crawler Auditor</span>
            </div>
            <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
              AI Crawler Auditor
            </h1>
            <p className="mt-1 text-[13px] text-[var(--muted)]">
              Sample Preview: Inspect <span className="font-mono text-[var(--text)]">{site.domain}/robots.txt</span> directives for search engines and AI bots.
            </p>
          </div>
          <button
            type="button"
            onClick={handleQueueRobots}
            className="h-9 px-4 rounded-[9px] rp-btn-primary inline-flex items-center gap-2 text-[12px] font-semibold whitespace-nowrap shrink-0"
          >
            <FigmaIcon name="shield" size={14} />
            <span>Queue robots.txt in AutoPilot</span>
          </button>
        </div>

        <EngineHeaderBanner
          icon="shield"
          kicker="AI Access Diagnostics • Sample Preview"
          title={`Sample crawler policy status for ${site.domain}`}
          subtitle={`${allowedCount} bots allowed · ${blockedCount} bots blocked · Read-only sample simulator`}
          isLiveConnected={false}
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-8 glass-card overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                  <th className="px-4 py-3 font-medium">User-Agent</th>
                  <th className="px-4 py-3 font-medium">Provider</th>
                  <th className="px-4 py-3 font-medium">Purpose</th>
                  <th className="px-4 py-3 font-medium">Directive</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {crawlers.map((crawler) => (
                  <tr key={crawler.bot} className="hover:bg-[var(--glass-hover)] transition-colors">
                    <td className="px-4 py-3 font-mono text-[12.5px] font-semibold text-[var(--text)]">{crawler.bot}</td>
                    <td className="px-4 py-3 text-[12.5px] text-[var(--muted)]">{crawler.vendor}</td>
                    <td className="px-4 py-3 text-[12px] text-[var(--muted)]">{crawler.purpose}</td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => onToggleCrawler(crawler.bot)}
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${
                          crawler.allowed
                            ? 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]'
                            : 'bg-[rgba(239,68,68,0.14)] text-[#fca5a5]'
                        }`}
                      >
                        {crawler.allowed ? 'Allowed' : 'Blocked'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <aside className="lg:col-span-4 glass-card p-5 flex flex-col gap-3 lg:sticky lg:top-[74px]">
            <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#8da6ff]">
              SAMPLE ROBOTS.TXT PREVIEW
            </span>
            <h2 className="text-[15px] font-semibold text-[var(--text)]">Draft Simulator</h2>
            <pre className="rounded-lg border border-[var(--line)] bg-[#060913] text-[#e2e8f0] p-3.5 font-mono text-[11.5px] overflow-x-auto leading-relaxed">
              <code>{robotsLines.join('\n\n')}</code>
            </pre>
          </aside>
        </div>
      </div>
    );
  }

  // ============================================================================
  // LIVE AUTHENTICATED AI CRAWLER AUDITOR
  // ============================================================================
  const allowedCount = livePolicies.filter((p) => p.allowed).length;
  const blockedCount = livePolicies.filter((p) => p.policy_status === 'blocked').length;
  const explicitCount = livePolicies.filter((p) => p.explicit_policy).length;

  return (
    <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
            <span>Growth Engines</span>
            <FigmaIcon name="chevron" size={11} />
            <span>AI Crawler Auditor</span>
          </div>
          <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
            AI Crawler Auditor
          </h1>
          <p className="mt-1 text-[13px] text-[var(--muted)]">
            Live audit of <span className="font-mono text-[var(--text)]">{site.domain}/robots.txt</span> across search crawlers, on-demand user fetchers, and model training bots.
          </p>
        </div>

        {onOpenSeoEngine && (
          <button
            type="button"
            onClick={onOpenSeoEngine}
            className="h-9 px-4 rounded-[9px] rp-btn-primary inline-flex items-center gap-2 text-[12px] font-semibold whitespace-nowrap shrink-0"
          >
            <FigmaIcon name="refresh" size={14} />
            <span>Re-crawl in SEO Engine</span>
          </button>
        )}
      </div>

      <EngineHeaderBanner
        icon="shield"
        kicker="Live Robots.txt AI Access Audit"
        title={
          livePolicies.length > 0
            ? `Analyzed ${livePolicies.length} AI & search user-agents for ${site.domain}`
            : `Awaiting first live crawl for ${site.domain}`
        }
        subtitle={
          livePolicies.length > 0
            ? `${allowedCount} permitted · ${blockedCount} blocked · ${explicitCount} explicit User-agent directives`
            : 'Run a live crawl in SEO Engine to fetch and evaluate robots.txt'
        }
        isLiveConnected={livePolicies.length > 0}
      />

      {loading ? (
        <TableSkeleton rows={6} cols={4} />
      ) : livePolicies.length === 0 ? (
        <EmptyStateCard
          icon="shield"
          title={`No AI Crawler Audit recorded yet for ${site.domain}`}
          description="Run a live crawl in the SEO Engine to fetch /robots.txt and evaluate GPTBot, OAI-SearchBot, ChatGPT-User, PerplexityBot, Googlebot, Google-Extended, ClaudeBot, anthropic-ai, and Bytespider."
          actionLabel="Open SEO Engine"
          onAction={onOpenSeoEngine}
        />
      ) : (
        <>
          <section className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {[
              {
                label: 'Permitted User-Agents',
                val: `${allowedCount} / ${livePolicies.length}`,
                delta: `${Math.round((allowedCount / Math.max(1, livePolicies.length)) * 100)}% crawl access`,
                bars: [50, 62, 70, 76, 82, 86, 90, 94],
              },
              {
                label: 'Explicit Bot Directives',
                val: `${explicitCount}`,
                delta: `${livePolicies.length - explicitCount} fallback to * / default`,
                bars: [32, 42, 48, 56, 62, 68, 72, 76],
              },
              {
                label: 'Blocked User-Agents',
                val: `${blockedCount}`,
                delta: blockedCount > 0 ? 'Disallowed at root "/"' : 'No bots blocked at "/"',
                bars: [60, 50, 42, 36, 30, 24, 18, 12],
                warn: blockedCount > 0,
              },
            ].map((stat) => (
              <article key={stat.label} className="glass-card relative overflow-hidden p-4 sm:p-5 h-[126px] flex flex-col justify-between">
                <span className="text-[12px] text-[var(--muted)]">{stat.label}</span>
                <div>
                  <b className="block text-[26px] font-semibold tracking-[-0.04em] text-[var(--text)] tabular-nums leading-none">
                    {stat.val}
                  </b>
                  <em className={`mt-1.5 inline-block text-[11px] not-italic font-medium ${stat.warn ? 'text-[#fbbf24]' : 'text-[#39cb70]'}`}>
                    {stat.delta}
                  </em>
                </div>
                <div className="absolute right-4 bottom-4 w-[40%]">
                  <MiniBarsChart heights={stat.bars} className="h-[52px]" />
                </div>
              </article>
            ))}
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-8 glass-card overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                    <th className="px-4 py-3 font-medium">User-Agent</th>
                    <th className="px-4 py-3 font-medium">Role Category</th>
                    <th className="px-4 py-3 font-medium">Rule Source</th>
                    <th className="px-4 py-3 font-medium">Policy Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {livePolicies.map((policy) => {
                    const badge = POLICY_STATUS_STYLES[policy.policy_status] ?? POLICY_STATUS_STYLES.allowed;
                    return (
                      <tr
                        key={policy.bot_name}
                        onClick={() => setSelectedBot(policy)}
                        className={`cursor-pointer transition-colors hover:bg-[var(--glass-hover)] ${
                          selectedBot?.bot_name === policy.bot_name ? 'bg-[rgba(82,120,255,0.08)]' : ''
                        }`}
                      >
                        <td className="px-4 py-3">
                          <b className="block font-mono text-[12.5px] font-semibold text-[var(--text)]">
                            {policy.bot_name}
                          </b>
                          <span className="text-[11px] text-[var(--muted-2)]">{policy.vendor}</span>
                        </td>
                        <td className="px-4 py-3 text-[12px] text-[var(--muted)]">
                          {CATEGORY_LABELS[policy.bot_category] ?? policy.bot_category}
                        </td>
                        <td className="px-4 py-3 text-[11.5px] text-[var(--muted)]">
                          {policy.explicit_policy ? 'Explicit User-agent' : 'Wildcard / Unspecified'}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <aside className="lg:col-span-4 glass-card p-5 flex flex-col gap-3.5 lg:sticky lg:top-[74px]">
              {selectedBot && (
                <>
                  <div className="pb-3 border-b border-[var(--line)]">
                    <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#8da6ff]">
                      BOT POLICY EVIDENCE
                    </span>
                    <h2 className="mt-1 font-mono text-[15px] font-semibold text-[var(--text)]">
                      {selectedBot.bot_name}
                    </h2>
                    <p className="text-[12px] text-[var(--muted)]">{selectedBot.purpose}</p>
                  </div>

                  {selectedBot.source_evidence && (
                    <div className="rounded-lg border border-[var(--line)] bg-[var(--glass)] p-3 text-[11.5px] font-mono text-[var(--muted)] break-all">
                      {selectedBot.source_evidence}
                    </div>
                  )}

                  {selectedBot.explanation && (
                    <p className="text-[12px] text-[var(--muted)] leading-relaxed">
                      {selectedBot.explanation}
                    </p>
                  )}
                </>
              )}

              <div>
                <span className="block text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--muted-2)] mb-1.5">
                  Fetched robots.txt ({liveRobotsFound ? 'HTTP 200' : 'Not Found'})
                </span>
                <pre className="rounded-lg border border-[var(--line)] bg-[#060913] text-[#e2e8f0] p-3 font-mono text-[11px] overflow-x-auto max-h-[220px] leading-relaxed">
                  <code>{liveRobotsRaw || 'No robots.txt file returned during crawl.'}</code>
                </pre>
              </div>
            </aside>
          </div>
        </>
      )}
    </div>
  );
};
