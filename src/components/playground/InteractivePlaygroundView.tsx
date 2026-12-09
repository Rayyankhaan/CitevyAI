'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { FigmaIcon, ScoreRing } from '../ui/FigmaPrimitives';
import {
  PLAYGROUND_MODULES,
  PLAYGROUND_SCENARIOS,
  PlaygroundModuleId,
  PlaygroundScenario,
} from './playgroundData';

interface InteractivePlaygroundViewProps {
  initialModule?: PlaygroundModuleId;
  onOpenAutomationMap?: () => void;
  onOpenLiveWorkspace?: () => void;
}

type SimRole = 'viewer' | 'editor' | 'admin' | 'owner';
type SimLifecycleState =
  | 'AWAITING_APPROVAL'
  | 'CHANGES_REQUESTED'
  | 'APPROVED'
  | 'VERIFYING'
  | 'VERIFIED'
  | 'REJECTED'
  | 'ROLLED_BACK';

function computeMiniHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const hex = (h >>> 0).toString(16).padStart(8, '0');
  return `sha256:${hex}e4a9...c71b`;
}

export const InteractivePlaygroundView: React.FC<InteractivePlaygroundViewProps> = ({
  initialModule = 'website-audit',
  onOpenAutomationMap,
  onOpenLiveWorkspace,
}) => {
  const [scenarioId, setScenarioId] = useState<string>(PLAYGROUND_SCENARIOS[0].id);
  const [activeModule, setActiveModule] = useState<PlaygroundModuleId>(initialModule);

  useEffect(() => {
    setActiveModule(initialModule);
  }, [initialModule]);

  const scenario: PlaygroundScenario = useMemo(
    () => PLAYGROUND_SCENARIOS.find((s) => s.id === scenarioId) ?? PLAYGROUND_SCENARIOS[0],
    [scenarioId]
  );

  // Module 1: Website Audit state
  const [crawlDepth, setCrawlDepth] = useState<number>(2);
  const [crawlMaxPages, setCrawlMaxPages] = useState<number>(25);
  const [crawlRunning, setCrawlRunning] = useState(false);
  const [crawlProgress, setCrawlProgress] = useState<number>(100);
  const [selectedCrawlUrl, setSelectedCrawlUrl] = useState<string>(scenario.crawledPages[0].url);

  // Module 2: SEO Explorer state
  const [severityFilter, setSeverityFilter] = useState<'All' | 'Critical' | 'High' | 'Medium' | 'Low'>('All');
  const [resolvedFindingIds, setResolvedFindingIds] = useState<string[]>([]);

  // Module 3: AI Visibility Explorer state
  const [engineFilter, setEngineFilter] = useState<'All' | 'ChatGPT' | 'Gemini' | 'Perplexity' | 'Claude'>('All');
  const [intentFilter, setIntentFilter] = useState<'All' | 'Commercial' | 'Transactional' | 'Informational'>('All');
  const [selectedPromptId, setSelectedPromptId] = useState<string>(scenario.aiVisibilityPrompts[0].id);

  // Module 4 -> 5: Citation handoff & Content Studio state
  const [draftTitle, setDraftTitle] = useState<string>(scenario.contentSample.title);
  const [draftBody, setDraftBody] = useState<string>(scenario.contentSample.initialDraft);
  const [targetKeyword, setTargetKeyword] = useState<string>(scenario.contentSample.targetKeyword);
  const [studioNotice, setStudioNotice] = useState<string | null>(null);

  // Module 6: Automation Workflow Visualizer state
  const [selectedEventId, setSelectedEventId] = useState<string>(
    scenario.automationRuleSample.sampleEvents[0].id
  );
  const [ruleCooldownMin, setRuleCooldownMin] = useState<number>(
    scenario.automationRuleSample.cooldownMinutes
  );
  const [evalStep, setEvalStep] = useState<'idle' | 'matched' | 'skipped'>('idle');
  const [evalMessage, setEvalMessage] = useState<string>('');

  // Module 7: AutoPilot Approval Simulator state
  const [simRole, setSimRole] = useState<SimRole>('admin');
  const [approvalState, setApprovalState] = useState<SimLifecycleState>('AWAITING_APPROVAL');
  const [proposedMetaInput, setProposedMetaInput] = useState<string>(scenario.approvalCandidate.afterMeta);
  const [approvedHash, setApprovedHash] = useState<string | null>(null);
  const [reviewComment, setReviewComment] = useState<string>('');
  const [approvalFeedback, setApprovalFeedback] = useState<{ tone: 'ok' | 'err' | 'warn'; text: string } | null>(
    null
  );
  const [simAuditLog, setSimAuditLog] = useState<Array<{ time: string; event: string; actor: string }>>([
    { time: '00:00', event: 'Action staged in AWAITING_APPROVAL with baseline snapshot', actor: 'rules-engine' },
  ]);

  // Module 8: Kill Switch Demonstration state
  const [orgKillSwitch, setOrgKillSwitch] = useState<boolean>(false);
  const [siteEmergencyStop, setSiteEmergencyStop] = useState<boolean>(false);
  const [killSwitchReason, setKillSwitchReason] = useState<string>(
    'Template release rollback check on production layout'
  );
  const [queuedSimJobs, setQueuedSimJobs] = useState<number>(4);
  const [cancelledSimJobs, setCancelledSimJobs] = useState<number>(0);

  // Module 9: Growth Analytics state
  const [timeframe, setTimeframe] = useState<'7d' | '30d' | '90d'>('30d');

  // Reset sandbox state cleanly when switching simulated domain scenario
  useEffect(() => {
    setSelectedCrawlUrl(scenario.crawledPages[0]?.url ?? '');
    setResolvedFindingIds([]);
    setSeverityFilter('All');
    setEngineFilter('All');
    setIntentFilter('All');
    setSelectedPromptId(scenario.aiVisibilityPrompts[0]?.id ?? '');
    setDraftTitle(scenario.contentSample.title);
    setDraftBody(scenario.contentSample.initialDraft);
    setTargetKeyword(scenario.contentSample.targetKeyword);
    setStudioNotice(null);
    setSelectedEventId(scenario.automationRuleSample.sampleEvents[0]?.id ?? '');
    setRuleCooldownMin(scenario.automationRuleSample.cooldownMinutes);
    setEvalStep('idle');
    setEvalMessage('');
    setApprovalState('AWAITING_APPROVAL');
    setProposedMetaInput(scenario.approvalCandidate.afterMeta);
    setApprovedHash(null);
    setReviewComment('');
    setApprovalFeedback(null);
    setSimAuditLog([
      { time: '00:00', event: 'Action staged in AWAITING_APPROVAL with baseline snapshot', actor: 'rules-engine' },
    ]);
    setOrgKillSwitch(false);
    setSiteEmergencyStop(false);
    setQueuedSimJobs(4);
    setCancelledSimJobs(0);
  }, [scenario]);

  const effectiveKillSwitch = orgKillSwitch || siteEmergencyStop;

  // Derived SEO score for Module 2
  const simulatedSeoScore = useMemo(() => {
    const gained = scenario.seoFindings
      .filter((f) => resolvedFindingIds.includes(f.id))
      .reduce((acc, f) => acc + f.scoreDelta, 0);
    return Math.min(99, scenario.baseTechnicalScore + gained);
  }, [scenario, resolvedFindingIds]);

  const filteredFindings = useMemo(() => {
    if (severityFilter === 'All') return scenario.seoFindings;
    return scenario.seoFindings.filter((f) => f.severity === severityFilter);
  }, [scenario, severityFilter]);

  // Derived prompts for Module 3
  const filteredPrompts = useMemo(() => {
    return scenario.aiVisibilityPrompts.filter((p) => {
      if (engineFilter !== 'All' && p.engine !== engineFilter) return false;
      if (intentFilter !== 'All' && p.intent !== intentFilter) return false;
      return true;
    });
  }, [scenario, engineFilter, intentFilter]);

  const activePrompt =
    filteredPrompts.find((p) => p.id === selectedPromptId) ?? filteredPrompts[0] ?? null;

  // Derived Content Studio Optimization Score for Module 5
  const contentChecks = useMemo(() => {
    const lowerBody = draftBody.toLowerCase();
    const lowerKw = targetKeyword.trim().toLowerCase();
    return {
      hasH1: /^#\s+.+/m.test(draftBody),
      hasKeywordInTitle: lowerKw.length > 0 && draftTitle.toLowerCase().includes(lowerKw.split(' ')[0]),
      hasDirectAnswer: lowerBody.includes('direct answer'),
      hasFaqSchema: lowerBody.includes('frequently asked questions') || lowerBody.includes('faqpage'),
      hasInternalLinks: /\[[^\]]+\]\(\//.test(draftBody),
      wordCount: draftBody.trim().split(/\s+/).filter(Boolean).length,
    };
  }, [draftBody, draftTitle, targetKeyword]);

  const contentOptScore = useMemo(() => {
    let score = 34;
    if (contentChecks.hasH1) score += 12;
    if (contentChecks.hasKeywordInTitle) score += 12;
    if (contentChecks.hasDirectAnswer) score += 16;
    if (contentChecks.hasFaqSchema) score += 14;
    if (contentChecks.hasInternalLinks) score += 8;
    if (contentChecks.wordCount >= 60) score += 4;
    return Math.min(100, score);
  }, [contentChecks]);

  // Derived SHA-256 hash preview for Module 7
  const currentPayloadHash = useMemo(
    () =>
      computeMiniHash(
        `${scenario.approvalCandidate.targetUrl}|${scenario.approvalCandidate.afterTitle}|${proposedMetaInput}`
      ),
    [scenario, proposedMetaInput]
  );

  const hashMismatchDetected =
    approvedHash !== null &&
    approvedHash !== currentPayloadHash &&
    (approvalState === 'APPROVED' || approvalState === 'AWAITING_APPROVAL');

  const handleRunSimulatedCrawl = () => {
    if (crawlRunning) return;
    setCrawlRunning(true);
    setCrawlProgress(15);
    window.setTimeout(() => setCrawlProgress(58), 260);
    window.setTimeout(() => {
      setCrawlProgress(100);
      setCrawlRunning(false);
    }, 620);
  };

  const handleEvaluateWorkflowEvent = () => {
    if (effectiveKillSwitch) {
      setEvalStep('skipped');
      setEvalMessage('Blocked: Global or Website Kill Switch is active in the simulator.');
      return;
    }
    const ev =
      scenario.automationRuleSample.sampleEvents.find((e) => e.id === selectedEventId) ??
      scenario.automationRuleSample.sampleEvents[0];
    if (!ev) return;

    const passesSeverity = ev.severity === 'critical';
    const passesScoreDrop = ev.scoreDrop >= 5;
    if (passesSeverity && passesScoreDrop) {
      setEvalStep('matched');
      setEvalMessage(
        `Rule matched "${ev.label}". Staged governed recommendation in AWAITING_APPROVAL (${ruleCooldownMin}m cooldown armed).`
      );
    } else {
      setEvalStep('skipped');
      setEvalMessage(
        `Event "${ev.label}" did not satisfy rule condition severity == "critical" AND scoreDrop >= 5. Zero actions staged.`
      );
    }
  };

  const appendAudit = (event: string, actor: string = simRole) => {
    const now = new Date();
    const stamp = `${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
    setSimAuditLog((prev) => [{ time: stamp, event, actor }, ...prev].slice(0, 8));
  };

  const handleSimApprove = () => {
    if (simRole === 'viewer') {
      setApprovalFeedback({
        tone: 'err',
        text: '403 Forbidden: "viewer" role cannot approve AutoPilot actions (editor/admin/owner required).',
      });
      appendAudit('Blocked viewer approval attempt (403 RBAC)', 'viewer');
      return;
    }
    setApprovalState('APPROVED');
    setApprovedHash(currentPayloadHash);
    setApprovalFeedback({
      tone: 'ok',
      text: `Approved by ${simRole}. Cryptographic change_hash locked (${currentPayloadHash}).`,
    });
    appendAudit(`Approved action (hash ${currentPayloadHash})`);
  };

  const handleSimRequestChanges = () => {
    if (simRole === 'viewer') {
      setApprovalFeedback({ tone: 'err', text: '403 Forbidden: Viewer role cannot request changes.' });
      return;
    }
    const note = reviewComment.trim() || 'Tighten value proposition phrasing before publishing.';
    setApprovalState('CHANGES_REQUESTED');
    setApprovedHash(null);
    setApprovalFeedback({ tone: 'warn', text: `Returned to review: "${note}".` });
    appendAudit(`Requested changes: "${note}"`);
  };

  const handleSimReject = () => {
    if (simRole === 'viewer') {
      setApprovalFeedback({ tone: 'err', text: '403 Forbidden: Viewer role cannot reject actions.' });
      return;
    }
    setApprovalState('REJECTED');
    setApprovedHash(null);
    setApprovalFeedback({ tone: 'warn', text: 'Action rejected and recorded in audit trail.' });
    appendAudit('Rejected action');
  };

  const handleSimExecuteAndVerify = () => {
    if (effectiveKillSwitch) {
      setApprovalFeedback({
        tone: 'err',
        text: '423 Locked: Kill Switch is active. Clear Module 08 Kill Switch before dispatching CMS execution.',
      });
      return;
    }
    if (simRole === 'viewer') {
      setApprovalFeedback({ tone: 'err', text: '403 Forbidden: Viewer role cannot execute CMS writes.' });
      return;
    }
    if (approvalState !== 'APPROVED') {
      setApprovalFeedback({
        tone: 'err',
        text: '409 Conflict: Action must be in APPROVED state before CMS execution.',
      });
      return;
    }
    if (approvedHash !== currentPayloadHash) {
      setApprovalState('AWAITING_APPROVAL');
      setApprovedHash(null);
      setApprovalFeedback({
        tone: 'err',
        text: '409 Hash Mismatch: Payload was edited after approval. Approval automatically invalidated -> re-approval required!',
      });
      appendAudit('Execution blocked: payload hash mismatch invalidated approval', 'safety-gate');
      return;
    }
    setApprovalState('VERIFIED');
    setApprovalFeedback({
      tone: 'ok',
      text: `Executed via ${scenario.approvalCandidate.adapter} adapter & verified live HTML metadata match.`,
    });
    appendAudit(`Dispatched to ${scenario.approvalCandidate.adapter} -> HTTP 200 live HTML verified`);
  };

  const handleSimRollback = () => {
    if (simRole === 'viewer') {
      setApprovalFeedback({ tone: 'err', text: '403 Forbidden: Viewer role cannot execute rollback.' });
      return;
    }
    if (approvalState !== 'VERIFIED') {
      setApprovalFeedback({
        tone: 'warn',
        text: 'Rollback runs after an action has been executed and verified.',
      });
      return;
    }
    setApprovalState('ROLLED_BACK');
    setApprovalFeedback({
      tone: 'ok',
      text: 'Rolled back cleanly to recorded baseline snapshot.',
    });
    appendAudit('Rolled back live page to baseline snapshot');
  };

  const handleToggleKillSwitch = (scope: 'org' | 'site', nextVal: boolean) => {
    if (scope === 'org') setOrgKillSwitch(nextVal);
    else setSiteEmergencyStop(nextVal);

    if (nextVal) {
      setCancelledSimJobs((prev) => prev + queuedSimJobs);
      setQueuedSimJobs(0);
    }
  };

  const currentSeries = scenario.growthSeries[timeframe];
  const latestPoint = currentSeries[currentSeries.length - 1];
  const firstPoint = currentSeries[0];

  const activeModuleMeta =
    PLAYGROUND_MODULES.find((m) => m.id === activeModule) ?? PLAYGROUND_MODULES[0];

  return (
    <div className="flex flex-col gap-5 page-enter">
      {/* Explicit Simulated Environment Banner */}
      <section className="rounded-xl border border-[rgba(245,158,11,0.32)] bg-[rgba(245,158,11,0.08)] px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <span className="w-8 h-8 rounded-lg bg-[rgba(245,158,11,0.16)] text-[#fbbf24] grid place-items-center shrink-0 mt-0.5">
            <FigmaIcon name="spark" size={16} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="text-[12.5px] font-semibold text-[#fde68a] tracking-wide uppercase">
                Simulated Demo Data — Interactive Product Playground
              </strong>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[rgba(8,11,22,0.55)] text-[#cbd5e1] border border-[rgba(148,163,184,0.2)]">
                Isolated Sandbox (No Customer DB Writes)
              </span>
            </div>
            <p className="mt-1 text-[12px] text-[var(--muted)] leading-relaxed">
              Explore all 9 Citevy AI workflows end-to-end with realistic interactive test scenarios. Customer workspace records and connected API keys remain untouched.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label className="text-[11px] text-[var(--muted)] flex items-center gap-2">
            <span>Scenario:</span>
            <select
              aria-label="Select simulated website scenario"
              value={scenarioId}
              onChange={(e) => setScenarioId(e.target.value)}
              className="h-8 px-2.5 rounded-lg border border-[var(--line-strong)] bg-[var(--surface)] text-[12px] font-mono text-[var(--text)] focus:outline-none focus:border-[#5278ff]"
            >
              {PLAYGROUND_SCENARIOS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.domain}
                </option>
              ))}
            </select>
          </label>
          {onOpenAutomationMap && (
            <button
              type="button"
              onClick={onOpenAutomationMap}
              className="rp-btn-secondary h-8 px-3 rounded-lg text-[12px] font-medium inline-flex items-center gap-1.5"
            >
              <FigmaIcon name="link" size={13} />
              Visual Automation Map
            </button>
          )}
          {onOpenLiveWorkspace && (
            <button
              type="button"
              onClick={onOpenLiveWorkspace}
              className="rp-btn-primary h-8 px-3 rounded-lg text-[12px] font-semibold inline-flex items-center gap-1.5"
            >
              <span>Open Live Workspace</span>
              <FigmaIcon name="arrow" size={13} />
            </button>
          )}
        </div>
      </section>

      {/* Main Split: 9-Module Selector + Active Interactive Explorer */}
      <div className="grid grid-cols-1 xl:grid-cols-[270px_1fr] gap-5 items-start">
        {/* Left Navigation List for All 9 Playground Experiences */}
        <aside className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-2 flex flex-row xl:flex-col gap-1 overflow-x-auto">
          {PLAYGROUND_MODULES.map((mod) => {
            const isActive = mod.id === activeModule;
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => setActiveModule(mod.id)}
                className={`shrink-0 xl:w-full px-3 py-2.5 rounded-lg text-left transition-colors flex items-center gap-2.5 ${
                  isActive
                    ? 'bg-[rgba(82,120,255,0.14)] text-[var(--text)] border border-[rgba(82,120,255,0.34)]'
                    : 'text-[var(--muted)] hover:bg-[var(--glass)] hover:text-[var(--text)] border border-transparent'
                }`}
              >
                <span className="font-mono text-[11px] font-semibold text-[#7c99ff] tabular-nums">
                  {mod.number}
                </span>
                <span className="text-[12.5px] font-medium whitespace-nowrap xl:whitespace-normal truncate">
                  {mod.shortLabel}
                </span>
              </button>
            );
          })}
        </aside>

        {/* Active Module Workspace */}
        <section className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5 flex flex-col gap-5 min-w-0">
          <header className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[var(--line)]">
            <div>
              <span className="text-[11px] font-mono uppercase tracking-[0.08em] text-[#7c99ff]">
                Playground {activeModuleMeta.number} • Simulated Demo ({scenario.domain})
              </span>
              <h2 className="mt-1 text-[20px] font-semibold tracking-[-0.02em] text-[var(--text)]">
                {activeModuleMeta.label}
              </h2>
              <p className="mt-1 text-[13px] text-[var(--muted)]">{activeModuleMeta.description}</p>
            </div>
            {effectiveKillSwitch && (
              <span className="px-2.5 py-1 rounded-lg border border-[rgba(239,68,68,0.35)] bg-[rgba(239,68,68,0.12)] text-[#fca5a5] text-[11px] font-semibold">
                Kill Switch Engaged (Module 08)
              </span>
            )}
          </header>

          {/* 01. Website Audit Playground */}
          {activeModule === 'website-audit' && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-end justify-between gap-3 p-3.5 rounded-xl border border-[var(--line)] bg-[var(--bg-2)]">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="text-[12px] text-[var(--muted)] flex flex-col gap-1">
                    <span>Max Depth</span>
                    <select
                      value={crawlDepth}
                      onChange={(e) => setCrawlDepth(Number(e.target.value))}
                      className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[12px] text-[var(--text)] tabular-nums"
                    >
                      <option value={1}>Depth 1</option>
                      <option value={2}>Depth 2</option>
                      <option value={3}>Depth 3</option>
                    </select>
                  </label>
                  <label className="text-[12px] text-[var(--muted)] flex flex-col gap-1">
                    <span>Page Cap</span>
                    <select
                      value={crawlMaxPages}
                      onChange={(e) => setCrawlMaxPages(Number(e.target.value))}
                      className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[12px] text-[var(--text)] tabular-nums"
                    >
                      <option value={10}>10 pages</option>
                      <option value={25}>25 pages</option>
                      <option value={50}>50 pages</option>
                    </select>
                  </label>
                </div>

                <button
                  type="button"
                  onClick={handleRunSimulatedCrawl}
                  disabled={crawlRunning}
                  className="rp-btn-primary h-9 px-4 rounded-lg text-[12.5px] font-semibold inline-flex items-center gap-2 disabled:opacity-60"
                >
                  <FigmaIcon name="refresh" size={14} className={crawlRunning ? 'animate-spin' : ''} />
                  <span>{crawlRunning ? `Crawling (${crawlProgress}%)...` : 'Run Simulated Crawl'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-xl border border-[var(--line)] bg-[var(--bg-2)]">
                  <small className="text-[11px] text-[var(--muted)]">Pages Sampled</small>
                  <strong className="mt-1 block text-[22px] font-semibold text-[var(--text)] tabular-nums">
                    {scenario.crawledPages.length} / {crawlMaxPages}
                  </strong>
                  <span className="text-[11px] text-[var(--muted-2)]">Depth limit: {crawlDepth} hops</span>
                </div>
                <div className="p-3.5 rounded-xl border border-[var(--line)] bg-[var(--bg-2)]">
                  <small className="text-[11px] text-[var(--muted)]">Robots.txt &amp; Sitemap</small>
                  <strong className="mt-1 block text-[22px] font-semibold text-[#4ade80] tabular-nums">
                    HTTP {scenario.robotsSummary.status}
                  </strong>
                  <span className="text-[11px] font-mono text-[var(--muted-2)] truncate block">
                    {scenario.robotsSummary.sitemapsDeclared[0]}
                  </span>
                </div>
                <div className="p-3.5 rounded-xl border border-[var(--line)] bg-[var(--bg-2)]">
                  <small className="text-[11px] text-[var(--muted)]">AI Crawler Policies</small>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {scenario.robotsSummary.aiBots.map((b) => (
                      <span
                        key={b.bot}
                        className={`text-[10.5px] font-mono px-2 py-0.5 rounded border ${
                          b.policy === 'Allowed'
                            ? 'border-[rgba(34,197,94,0.28)] text-[#4ade80] bg-[rgba(34,197,94,0.08)]'
                            : 'border-[rgba(239,68,68,0.3)] text-[#fca5a5] bg-[rgba(239,68,68,0.1)]'
                        }`}
                      >
                        {b.bot}: {b.policy}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-[var(--line)]">
                <table className="w-full text-left border-collapse text-[12.5px]">
                  <thead>
                    <tr className="border-b border-[var(--line)] bg-[var(--bg-2)] text-[11px] uppercase tracking-[0.06em] text-[var(--muted)]">
                      <th className="py-2.5 px-3 font-medium">URL</th>
                      <th className="py-2.5 px-3 font-medium">Status</th>
                      <th className="py-2.5 px-3 font-medium">Title &amp; Meta</th>
                      <th className="py-2.5 px-3 font-medium">Schema</th>
                      <th className="py-2.5 px-3 font-medium text-right">Words</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {scenario.crawledPages.map((pg) => (
                      <tr
                        key={pg.url}
                        onClick={() => setSelectedCrawlUrl(pg.url)}
                        className={`cursor-pointer transition-colors ${
                          selectedCrawlUrl === pg.url ? 'bg-[rgba(82,120,255,0.08)]' : 'hover:bg-[var(--glass)]'
                        }`}
                      >
                        <td className="py-2.5 px-3 font-mono text-[11.5px] text-[var(--text)]">{pg.url}</td>
                        <td className="py-2.5 px-3 tabular-nums">
                          <span
                            className={`text-[11px] font-mono px-2 py-0.5 rounded ${
                              pg.status < 400
                                ? 'text-[#4ade80] bg-[rgba(34,197,94,0.1)]'
                                : 'text-[#f87171] bg-[rgba(239,68,68,0.12)]'
                            }`}
                          >
                            {pg.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="text-[var(--text)] font-medium">{pg.title}</div>
                          <div className="text-[11px] text-[var(--muted-2)]">
                            {pg.metaDescription ?? 'Missing meta description'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-[11px] font-mono text-[#93c5fd]">
                          {pg.schemaTypes.length > 0 ? pg.schemaTypes.join(', ') : 'None'}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-[var(--muted)]">
                          {pg.wordCount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 02. SEO Intelligence Explorer */}
          {activeModule === 'seo-explorer' && (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-4 items-center p-4 rounded-xl border border-[var(--line)] bg-[var(--bg-2)]">
                <div className="flex items-center gap-4">
                  <ScoreRing value={simulatedSeoScore} label="SEO" size="large" />
                  <div>
                    <small className="text-[11px] text-[var(--muted)]">Simulated SEO Score</small>
                    <strong className="block text-[22px] font-semibold text-[var(--text)] tabular-nums">
                      {simulatedSeoScore}/100
                    </strong>
                    <span className="text-[11px] text-[#4ade80] tabular-nums">
                      +{simulatedSeoScore - scenario.baseTechnicalScore} pts from resolved fixes
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2">
                  {(['All', 'Critical', 'High', 'Medium', 'Low'] as const).map((sev) => (
                    <button
                      key={sev}
                      type="button"
                      onClick={() => setSeverityFilter(sev)}
                      className={`h-8 px-3 rounded-lg text-[12px] font-medium border transition-colors ${
                        severityFilter === sev
                          ? 'bg-[rgba(82,120,255,0.18)] border-[#5278ff] text-[var(--text)]'
                          : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {sev}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-3">
                {filteredFindings.map((finding) => {
                  const isResolved = resolvedFindingIds.includes(finding.id);
                  return (
                    <div
                      key={finding.id}
                      className="p-4 rounded-xl border border-[var(--line)] bg-[var(--bg-2)] flex flex-col md:flex-row md:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                          <span
                            className={
                              finding.severity === 'Critical'
                                ? 'text-[#f87171]'
                                : finding.severity === 'High'
                                ? 'text-[#fbbf24]'
                                : 'text-[#60a5fa]'
                            }
                          >
                            {finding.severity}
                          </span>
                          <span className="text-[var(--muted-2)]">• {finding.category}</span>
                          <span className="text-[var(--muted-2)]">• {finding.affectedUrl}</span>
                        </div>
                        <h3 className="mt-1 text-[14px] font-semibold text-[var(--text)]">{finding.title}</h3>
                        <p className="mt-1 text-[12.5px] text-[var(--muted)]">{finding.evidence}</p>
                        <p className="mt-1 text-[12px] text-[#93c5fd]">Fix: {finding.recommendedFix}</p>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setResolvedFindingIds((prev) =>
                            isResolved ? prev.filter((id) => id !== finding.id) : [...prev, finding.id]
                          )
                        }
                        className={`shrink-0 h-9 px-3.5 rounded-lg text-[12px] font-semibold border transition-colors ${
                          isResolved
                            ? 'border-[rgba(34,197,94,0.35)] bg-[rgba(34,197,94,0.14)] text-[#4ade80]'
                            : 'border-[var(--line-strong)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--glass-hover)]'
                        }`}
                      >
                        {isResolved ? `Resolved (+${finding.scoreDelta} pts)` : `Simulate Fix (+${finding.scoreDelta})`}
                      </button>
                    </div>
                  );
                })}
                {filteredFindings.length === 0 && (
                  <p className="text-[13px] text-[var(--muted)] py-6 text-center">
                    No findings in the selected severity filter for {scenario.domain}.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* 03. AI Visibility Explorer */}
          {activeModule === 'ai-visibility' && (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl border border-[var(--line)] bg-[var(--bg-2)]">
                  <h3 className="text-[13px] font-semibold text-[var(--text)]">
                    Competitor Share of Voice (Simulated Sample)
                  </h3>
                  <div className="mt-3 flex flex-col gap-3">
                    {scenario.competitorShareOfVoice.map((row) => (
                      <div key={row.domain} className="flex flex-col gap-1">
                        <div className="flex items-center justify-between text-[12px]">
                          <span className={row.isSelf ? 'font-semibold text-[#7c99ff]' : 'text-[var(--text)]'}>
                            {row.brand} {row.isSelf ? '(Selected)' : ''}
                          </span>
                          <span className="font-mono text-[11.5px] text-[var(--muted)] tabular-nums">
                            {row.mentionRate}% mention • {row.citationRate}% cited
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[var(--line)] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              row.isSelf ? 'bg-[#5278ff]' : 'bg-[#64748b]'
                            }`}
                            style={{ width: `${row.mentionRate}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="p-4 rounded-xl border border-[var(--line)] bg-[var(--bg-2)] flex flex-col justify-between gap-3">
                  <div className="flex flex-wrap gap-2">
                    <select
                      aria-label="Filter AI engine"
                      value={engineFilter}
                      onChange={(e) =>
                        setEngineFilter(e.target.value as typeof engineFilter)
                      }
                      className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[12px] text-[var(--text)]"
                    >
                      <option value="All">All AI Engines</option>
                      <option value="ChatGPT">ChatGPT</option>
                      <option value="Gemini">Gemini</option>
                      <option value="Perplexity">Perplexity</option>
                      <option value="Claude">Claude</option>
                    </select>
                    <select
                      aria-label="Filter prompt intent"
                      value={intentFilter}
                      onChange={(e) =>
                        setIntentFilter(e.target.value as typeof intentFilter)
                      }
                      className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[12px] text-[var(--text)]"
                    >
                      <option value="All">All Intents</option>
                      <option value="Commercial">Commercial</option>
                      <option value="Transactional">Transactional</option>
                      <option value="Informational">Informational</option>
                    </select>
                  </div>

                  {activePrompt ? (
                    <div className="p-3 rounded-lg border border-[var(--line)] bg-[var(--surface)]">
                      <div className="flex items-center justify-between text-[11px] font-mono text-[var(--muted)]">
                        <span>{activePrompt.engine} • {activePrompt.intent}</span>
                        <span className={activePrompt.brandMentioned ? 'text-[#4ade80]' : 'text-[#fbbf24]'}>
                          {activePrompt.brandMentioned
                            ? `Mentioned (Rank #${activePrompt.citationRank})`
                            : 'Not Mentioned'}
                        </span>
                      </div>
                      <p className="mt-1.5 text-[12.5px] font-medium text-[var(--text)]">
                        &ldquo;{activePrompt.prompt}&rdquo;
                      </p>
                      <p className="mt-1.5 text-[12px] text-[var(--muted)] leading-relaxed">
                        {activePrompt.excerpt}
                      </p>
                    </div>
                  ) : (
                    <p className="text-[12.5px] text-[var(--muted)]">
                      No prompts match the selected engine and intent filter.
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-2">
                {filteredPrompts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedPromptId(p.id)}
                    className={`w-full p-3 rounded-xl border text-left transition-colors flex flex-wrap items-center justify-between gap-2 ${
                      activePrompt?.id === p.id
                        ? 'border-[#5278ff] bg-[rgba(82,120,255,0.1)]'
                        : 'border-[var(--line)] bg-[var(--bg-2)] hover:bg-[var(--glass)]'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="text-[11px] font-mono text-[#7c99ff] mr-2">{p.engine}</span>
                      <span className="text-[13px] font-medium text-[var(--text)]">{p.prompt}</span>
                    </div>
                    <span
                      className={`text-[11px] font-mono ${
                        p.brandMentioned ? 'text-[#4ade80]' : 'text-[#fbbf24]'
                      }`}
                    >
                      {p.brandMentioned ? `Cited #${p.citationRank}` : 'Gap Opportunity'}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 04. Citation Intelligence Map */}
          {activeModule === 'citation-map' && (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-xl border border-[var(--line)] bg-[var(--bg-2)]">
                  <small className="text-[11px] text-[var(--muted)]">Tracked Citation Sources</small>
                  <strong className="mt-1 block text-[22px] font-semibold tabular-nums">
                    {scenario.citationSources.length}
                  </strong>
                </div>
                <div className="p-3.5 rounded-xl border border-[var(--line)] bg-[var(--bg-2)]">
                  <small className="text-[11px] text-[var(--muted)]">Competitor-Only Gaps</small>
                  <strong className="mt-1 block text-[22px] font-semibold text-[#fbbf24] tabular-nums">
                    {scenario.citationSources.filter((c) => !c.citesSelf).length}
                  </strong>
                </div>
                <div className="p-3.5 rounded-xl border border-[var(--line)] bg-[var(--bg-2)]">
                  <small className="text-[11px] text-[var(--muted)]">Self-Cited Sources</small>
                  <strong className="mt-1 block text-[22px] font-semibold text-[#4ade80] tabular-nums">
                    {scenario.citationSources.filter((c) => c.citesSelf).length}
                  </strong>
                </div>
              </div>

              <div className="flex flex-col gap-2.5">
                {scenario.citationSources.map((src) => (
                  <div
                    key={src.id}
                    className="p-4 rounded-xl border border-[var(--line)] bg-[var(--bg-2)] flex flex-col md:flex-row md:items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                        <span className="text-[var(--text)] font-semibold">{src.sourceDomain}</span>
                        <span className="text-[var(--muted-2)]">• {src.authorityTier} Authority</span>
                        <span className="text-[#7c99ff]">• {src.citedByEngines.join(', ')}</span>
                      </div>
                      <p className="mt-1 text-[13px] font-medium text-[var(--text)]">
                        Topic: {src.targetTopic}
                      </p>
                      <p className="mt-0.5 text-[12px] text-[var(--muted)]">
                        {src.citesSelf
                          ? `Directly cites ${scenario.domain}`
                          : `Cites competitor "${src.citesCompetitor}" instead of ${scenario.domain}`}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setDraftTitle(src.targetTopic);
                        setTargetKeyword(src.targetTopic.toLowerCase());
                        setDraftBody(
                          `# ${src.targetTopic}\n\nEvidence-backed comparison addressing citation gap observed on ${src.sourceDomain}.`
                        );
                        setStudioNotice(`Loaded citation gap "${src.targetTopic}" from Module 04.`);
                        setActiveModule('content-studio');
                      }}
                      className="rp-btn-secondary shrink-0 h-9 px-3.5 rounded-lg text-[12px] font-medium inline-flex items-center gap-1.5"
                    >
                      <span>Send to Content Studio</span>
                      <FigmaIcon name="arrow" size={13} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 05. Content Optimization Studio */}
          {activeModule === 'content-studio' && (
            <div className="grid grid-cols-1 lg:grid-cols-[1fr_290px] gap-4 items-start">
              <div className="flex flex-col gap-3">
                {studioNotice && (
                  <div className="px-3 py-2 rounded-lg border border-[rgba(82,120,255,0.3)] bg-[rgba(82,120,255,0.1)] text-[12px] text-[#bfd1ff]">
                    {studioNotice}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="flex flex-col gap-1 text-[11.5px] text-[var(--muted)]">
                    <span>Draft Title</span>
                    <input
                      type="text"
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--bg-2)] text-[13px] text-[var(--text)] focus:outline-none focus:border-[#5278ff]"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[11.5px] text-[var(--muted)]">
                    <span>Target Keyword</span>
                    <input
                      type="text"
                      value={targetKeyword}
                      onChange={(e) => setTargetKeyword(e.target.value)}
                      className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--bg-2)] text-[13px] text-[var(--text)] focus:outline-none focus:border-[#5278ff]"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (!draftBody.toLowerCase().includes('direct answer')) {
                        setDraftBody((b) => b + scenario.contentSample.aeoDirectAnswerBlock);
                      }
                    }}
                    className="rp-btn-secondary h-8 px-3 rounded-lg text-[11.5px] font-medium"
                  >
                    + Inject AEO Direct Answer
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!draftBody.toLowerCase().includes('frequently asked questions')) {
                        setDraftBody((b) => b + scenario.contentSample.faqSchemaBlock);
                      }
                    }}
                    className="rp-btn-secondary h-8 px-3 rounded-lg text-[11.5px] font-medium"
                  >
                    + Append FAQPage Block
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!/\[[^\]]+\]\(\//.test(draftBody)) {
                        setDraftBody((b) => b + scenario.contentSample.internalLinkBlock);
                      }
                    }}
                    className="rp-btn-secondary h-8 px-3 rounded-lg text-[11.5px] font-medium"
                  >
                    + Insert Internal Links
                  </button>
                </div>

                <textarea
                  aria-label="Simulated content draft markdown"
                  rows={11}
                  value={draftBody}
                  onChange={(e) => setDraftBody(e.target.value)}
                  className="w-full p-3.5 rounded-xl border border-[var(--line)] bg-[var(--bg-2)] text-[12.5px] font-mono leading-relaxed text-[var(--text)] focus:outline-none focus:border-[#5278ff]"
                />
              </div>

              <div className="p-4 rounded-xl border border-[var(--line)] bg-[var(--bg-2)] flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <div>
                    <small className="text-[11px] text-[var(--muted)]">Optimization Score</small>
                    <strong className="block text-[26px] font-semibold text-[var(--text)] tabular-nums">
                      {contentOptScore}/100
                    </strong>
                  </div>
                  <ScoreRing value={contentOptScore} label="OPT" size="small" />
                </div>

                <div className="border-t border-[var(--line)] pt-3 flex flex-col gap-2 text-[12px]">
                  {[
                    { label: 'Structured H1 heading', ok: contentChecks.hasH1 },
                    { label: 'Target keyword in title', ok: contentChecks.hasKeywordInTitle },
                    { label: 'AEO direct answer block', ok: contentChecks.hasDirectAnswer },
                    { label: 'FAQPage schema Q&As', ok: contentChecks.hasFaqSchema },
                    { label: 'Internal link anchors', ok: contentChecks.hasInternalLinks },
                  ].map((item) => (
                    <div key={item.label} className="flex items-center justify-between gap-2">
                      <span className="text-[var(--muted)]">{item.label}</span>
                      <span className={item.ok ? 'text-[#4ade80] font-medium' : 'text-[var(--muted-2)]'}>
                        {item.ok ? 'Passed' : 'Missing'}
                      </span>
                    </div>
                  ))}
                  <div className="pt-2 border-t border-[var(--line)] flex items-center justify-between text-[var(--muted)]">
                    <span>Word count</span>
                    <strong className="text-[var(--text)] tabular-nums">{contentChecks.wordCount}</strong>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 06. Automation Workflow Visualizer */}
          {activeModule === 'automation-workflow' && (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl border border-[var(--line)] bg-[var(--bg-2)]">
                  <span className="text-[11px] font-mono text-[#7c99ff]">ACTIVE RULE DEFINITION</span>
                  <h3 className="mt-1 text-[14px] font-semibold text-[var(--text)]">
                    {scenario.automationRuleSample.ruleName}
                  </h3>
                  <div className="mt-3 flex flex-col gap-1.5 text-[12px] font-mono">
                    {scenario.automationRuleSample.conditions.map((cond, idx) => (
                      <div key={cond.field} className="px-2.5 py-1.5 rounded bg-[var(--surface)] border border-[var(--line)]">
                        {idx > 0 ? <span className="text-[#8b5cf6] mr-1.5">{cond.logic}</span> : null}
                        <span className="text-[var(--text)]">{cond.field}</span>{' '}
                        <span className="text-[#22d3ee]">{cond.operator}</span>{' '}
                        <span className="text-[#fde68a]">&ldquo;{cond.expected}&rdquo;</span>
                      </div>
                    ))}
                  </div>
                  <label className="mt-3 flex items-center justify-between text-[12px] text-[var(--muted)]">
                    <span>Cooldown Window (minutes)</span>
                    <input
                      type="number"
                      min={15}
                      max={1440}
                      value={ruleCooldownMin}
                      onChange={(e) => setRuleCooldownMin(Number(e.target.value) || 60)}
                      className="w-24 h-8 px-2 rounded border border-[var(--line)] bg-[var(--surface)] text-right text-[var(--text)] tabular-nums"
                    />
                  </label>
                </div>

                <div className="p-4 rounded-xl border border-[var(--line)] bg-[var(--bg-2)] flex flex-col justify-between gap-3">
                  <div>
                    <span className="text-[11px] font-mono text-[#7c99ff]">SELECT MONITORING EVENT</span>
                    <div className="mt-2 flex flex-col gap-2">
                      {scenario.automationRuleSample.sampleEvents.map((ev) => (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={() => {
                            setSelectedEventId(ev.id);
                            setEvalStep('idle');
                          }}
                          className={`p-2.5 rounded-lg border text-left text-[12px] transition-colors ${
                            selectedEventId === ev.id
                              ? 'border-[#5278ff] bg-[rgba(82,120,255,0.12)] text-[var(--text)]'
                              : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)]'
                          }`}
                        >
                          {ev.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleEvaluateWorkflowEvent}
                    className="rp-btn-primary h-9 px-4 rounded-lg text-[12.5px] font-semibold"
                  >
                    Evaluate Event Against Rule
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                {[
                  { title: '1. Event Detected', active: evalStep !== 'idle' },
                  { title: '2. Conditions Evaluated', active: evalStep !== 'idle' },
                  { title: '3. Safety Policy Check', active: evalStep === 'matched' },
                  { title: '4. Action Staged', active: evalStep === 'matched' },
                ].map((step) => (
                  <div
                    key={step.title}
                    className={`p-3 rounded-lg border text-[12px] font-medium ${
                      step.active
                        ? 'border-[rgba(34,197,94,0.35)] bg-[rgba(34,197,94,0.1)] text-[#4ade80]'
                        : 'border-[var(--line)] bg-[var(--bg-2)] text-[var(--muted-2)]'
                    }`}
                  >
                    {step.title}
                  </div>
                ))}
              </div>

              {evalMessage && (
                <div
                  className={`p-3 rounded-lg border text-[12.5px] ${
                    evalStep === 'matched'
                      ? 'border-[rgba(34,197,94,0.35)] bg-[rgba(34,197,94,0.08)] text-[#86efac]'
                      : 'border-[rgba(245,158,11,0.35)] bg-[rgba(245,158,11,0.08)] text-[#fde68a]'
                  }`}
                >
                  {evalMessage}
                </div>
              )}
            </div>
          )}

          {/* 07. AutoPilot Approval Simulator */}
          {activeModule === 'autopilot-approval' && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl border border-[var(--line)] bg-[var(--bg-2)]">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-[12px] font-mono font-semibold text-[#7c99ff]">
                    {scenario.approvalCandidate.code}
                  </span>
                  <span className="text-[12.5px] font-medium text-[var(--text)]">
                    State: <strong className="font-mono">{approvalState}</strong>
                  </span>
                  <span className="text-[11px] font-mono text-[var(--muted-2)]">
                    {currentPayloadHash}
                  </span>
                </div>

                <label className="text-[12px] text-[var(--muted)] flex items-center gap-2">
                  <span>Simulate Role:</span>
                  <select
                    aria-label="Simulate RBAC role"
                    value={simRole}
                    onChange={(e) => setSimRole(e.target.value as SimRole)}
                    className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[12px] font-mono text-[var(--text)]"
                  >
                    <option value="viewer">viewer (Read-Only)</option>
                    <option value="editor">editor</option>
                    <option value="admin">admin</option>
                    <option value="owner">owner</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl border border-[var(--line)] bg-[var(--bg-2)]">
                  <span className="text-[11px] font-mono uppercase text-[var(--muted-2)]">Before Snapshot</span>
                  <div className="mt-2 text-[12.5px] font-medium text-[var(--text)]">
                    {scenario.approvalCandidate.beforeTitle}
                  </div>
                  <p className="mt-1 text-[12px] text-[var(--muted)]">
                    {scenario.approvalCandidate.beforeMeta}
                  </p>
                </div>

                <div className="p-3.5 rounded-xl border border-[rgba(82,120,255,0.3)] bg-[rgba(82,120,255,0.06)]">
                  <span className="text-[11px] font-mono uppercase text-[#7c99ff]">
                    Proposed Payload (Editable to Test Hash Guard)
                  </span>
                  <div className="mt-2 text-[12.5px] font-medium text-[var(--text)]">
                    {scenario.approvalCandidate.afterTitle}
                  </div>
                  <textarea
                    rows={2}
                    aria-label="Proposed meta description payload"
                    value={proposedMetaInput}
                    onChange={(e) => setProposedMetaInput(e.target.value)}
                    className="mt-1.5 w-full p-2 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[12px] text-[var(--text)] focus:outline-none focus:border-[#5278ff]"
                  />
                  {hashMismatchDetected && (
                    <p className="mt-1 text-[11px] text-[#fbbf24]">
                      Payload edited after approval ({approvedHash} != {currentPayloadHash}). Execution will invalidate stale approval.
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="Optional change-request comment..."
                  className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--bg-2)] text-[12.5px] text-[var(--text)]"
                />
                <button
                  type="button"
                  onClick={handleSimRequestChanges}
                  className="rp-btn-secondary h-9 px-3 rounded-lg text-[12px] font-medium"
                >
                  Request Changes
                </button>
                <button
                  type="button"
                  onClick={handleSimApprove}
                  className="rp-btn-primary h-9 px-3.5 rounded-lg text-[12px] font-semibold"
                >
                  Approve
                </button>
                <button
                  type="button"
                  onClick={handleSimReject}
                  className="rp-btn-secondary h-9 px-3 rounded-lg text-[12px] font-medium text-[#fca5a5]"
                >
                  Reject
                </button>
                <button
                  type="button"
                  onClick={handleSimExecuteAndVerify}
                  className="rp-btn-secondary h-9 px-3.5 rounded-lg text-[12px] font-semibold text-[#4ade80]"
                >
                  Execute &amp; Verify
                </button>
                <button
                  type="button"
                  onClick={handleSimRollback}
                  className="rp-btn-secondary h-9 px-3 rounded-lg text-[12px] font-medium"
                >
                  Rollback
                </button>
              </div>

              {approvalFeedback && (
                <div
                  className={`p-3 rounded-lg border text-[12.5px] ${
                    approvalFeedback.tone === 'ok'
                      ? 'border-[rgba(34,197,94,0.35)] bg-[rgba(34,197,94,0.1)] text-[#86efac]'
                      : approvalFeedback.tone === 'err'
                      ? 'border-[rgba(239,68,68,0.35)] bg-[rgba(239,68,68,0.1)] text-[#fca5a5]'
                      : 'border-[rgba(245,158,11,0.35)] bg-[rgba(245,158,11,0.1)] text-[#fde68a]'
                  }`}
                >
                  {approvalFeedback.text}
                </div>
              )}

              <div className="rounded-xl border border-[var(--line)] bg-[var(--bg-2)] p-3">
                <span className="text-[11px] font-mono uppercase text-[var(--muted-2)]">
                  Simulated Audit Event Trail
                </span>
                <ul className="mt-2 flex flex-col gap-1.5 text-[12px] font-mono">
                  {simAuditLog.map((entry, idx) => (
                    <li key={`${entry.time}-${idx}`} className="flex items-center justify-between gap-2 text-[var(--muted)]">
                      <span>[{entry.time}] {entry.event}</span>
                      <span className="text-[#7c99ff]">{entry.actor}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {/* 08. Kill Switch Demonstration */}
          {activeModule === 'kill-switch' && (
            <div className="flex flex-col gap-4">
              <label className="flex flex-col gap-1 text-[12px] text-[var(--muted)]">
                <span>Incident / Halt Reason</span>
                <input
                  type="text"
                  value={killSwitchReason}
                  onChange={(e) => setKillSwitchReason(e.target.value)}
                  className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--bg-2)] text-[13px] text-[var(--text)]"
                />
              </label>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl border border-[var(--line)] bg-[var(--bg-2)] flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-[14px] font-semibold text-[var(--text)]">
                      Organization Global Kill Switch
                    </h3>
                    <p className="mt-1 text-[12px] text-[var(--muted)]">
                      Halts all rules, scheduled sweeps, and CMS publishing across every website in the org.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleKillSwitch('org', !orgKillSwitch)}
                    className={`shrink-0 h-9 px-4 rounded-lg text-[12px] font-semibold border ${
                      orgKillSwitch
                        ? 'border-[rgba(239,68,68,0.45)] bg-[rgba(239,68,68,0.2)] text-[#fca5a5]'
                        : 'border-[var(--line-strong)] bg-[var(--surface)] text-[var(--text)]'
                    }`}
                  >
                    {orgKillSwitch ? 'ACTIVE — Resume' : 'Engage Global Halt'}
                  </button>
                </div>

                <div className="p-4 rounded-xl border border-[var(--line)] bg-[var(--bg-2)] flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-[14px] font-semibold text-[var(--text)]">
                      Website Emergency Stop ({scenario.domain})
                    </h3>
                    <p className="mt-1 text-[12px] text-[var(--muted)]">
                      Isolates emergency freeze to this single website safety policy.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleKillSwitch('site', !siteEmergencyStop)}
                    className={`shrink-0 h-9 px-4 rounded-lg text-[12px] font-semibold border ${
                      siteEmergencyStop
                        ? 'border-[rgba(239,68,68,0.45)] bg-[rgba(239,68,68,0.2)] text-[#fca5a5]'
                        : 'border-[var(--line-strong)] bg-[var(--surface)] text-[var(--text)]'
                    }`}
                  >
                    {siteEmergencyStop ? 'ACTIVE — Resume' : 'Stop Website'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-xl border border-[var(--line)] bg-[var(--bg-2)]">
                  <small className="text-[11px] text-[var(--muted)]">Automation Worker Gate</small>
                  <strong
                    className={`mt-1 block text-[16px] font-semibold ${
                      effectiveKillSwitch ? 'text-[#f87171]' : 'text-[#4ade80]'
                    }`}
                  >
                    {effectiveKillSwitch ? 'HALTED (HTTP 423 Locked)' : 'READY'}
                  </strong>
                </div>
                <div className="p-3.5 rounded-xl border border-[var(--line)] bg-[var(--bg-2)]">
                  <small className="text-[11px] text-[var(--muted)]">Queued Automation Jobs</small>
                  <strong className="mt-1 block text-[20px] font-semibold tabular-nums">
                    {queuedSimJobs}
                  </strong>
                </div>
                <div className="p-3.5 rounded-xl border border-[var(--line)] bg-[var(--bg-2)]">
                  <small className="text-[11px] text-[var(--muted)]">Cancelled by Kill Switch</small>
                  <strong className="mt-1 block text-[20px] font-semibold text-[#fbbf24] tabular-nums">
                    {cancelledSimJobs}
                  </strong>
                </div>
              </div>

              {!effectiveKillSwitch && queuedSimJobs === 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setQueuedSimJobs(4);
                    setCancelledSimJobs(0);
                  }}
                  className="self-start rp-btn-secondary h-8 px-3 rounded-lg text-[12px] font-medium"
                >
                  Re-seed 4 Simulated Queue Jobs
                </button>
              )}

              {effectiveKillSwitch && (
                <div className="p-3.5 rounded-xl border border-[rgba(239,68,68,0.35)] bg-[rgba(239,68,68,0.1)] text-[12.5px] text-[#fecaca]">
                  <strong>Simulated Error Notification Logged:</strong> AutoPilot paused ({killSwitchReason}). Try running Module 06 or executing Module 07 now to verify enforcement across the sandbox.
                </div>
              )}
            </div>
          )}

          {/* 09. Growth Analytics Explorer */}
          {activeModule === 'growth-analytics' && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  {(['7d', '30d', '90d'] as const).map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => setTimeframe(tf)}
                      className={`h-8 px-3 rounded-lg text-[12px] font-medium border ${
                        timeframe === tf
                          ? 'border-[#5278ff] bg-[rgba(82,120,255,0.18)] text-[var(--text)]'
                          : 'border-[var(--line)] bg-[var(--bg-2)] text-[var(--muted)]'
                      }`}
                    >
                      Last {tf}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] font-mono text-[var(--muted-2)]">
                  Timeframe comparison ({timeframe}) • Simulated Dataset
                </span>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl border border-[var(--line)] bg-[var(--bg-2)]">
                  <small className="text-[11px] text-[var(--muted)]">Technical SEO Score</small>
                  <strong className="mt-1 block text-[22px] font-semibold tabular-nums">
                    {latestPoint.seoScore}/100
                  </strong>
                  <span className="text-[11px] text-[#4ade80] tabular-nums">
                    +{latestPoint.seoScore - firstPoint.seoScore} pts in {timeframe}
                  </span>
                </div>
                <div className="p-3.5 rounded-xl border border-[var(--line)] bg-[var(--bg-2)]">
                  <small className="text-[11px] text-[var(--muted)]">AI Citation Share</small>
                  <strong className="mt-1 block text-[22px] font-semibold text-[#22d3ee] tabular-nums">
                    {latestPoint.aiCitationPct}%
                  </strong>
                  <span className="text-[11px] text-[#4ade80] tabular-nums">
                    +{latestPoint.aiCitationPct - firstPoint.aiCitationPct}% in {timeframe}
                  </span>
                </div>
                <div className="p-3.5 rounded-xl border border-[var(--line)] bg-[var(--bg-2)]">
                  <small className="text-[11px] text-[var(--muted)]">Verified Executions</small>
                  <strong className="mt-1 block text-[22px] font-semibold tabular-nums">
                    {latestPoint.verifiedExecutions}
                  </strong>
                  <span className="text-[11px] text-[var(--muted-2)]">Live HTML verified</span>
                </div>
                <div className="p-3.5 rounded-xl border border-[var(--line)] bg-[var(--bg-2)]">
                  <small className="text-[11px] text-[var(--muted)]">ESTIMATE: Prep Hours Saved</small>
                  <strong className="mt-1 block text-[22px] font-semibold text-[#c4b5fd] tabular-nums">
                    {((latestPoint.verifiedExecutions * 12) / 60).toFixed(1)} hrs
                  </strong>
                  <span className="text-[11px] text-[var(--muted-2)]">At 12 min / verified change</span>
                </div>
              </div>

              {/* Clean Responsive SVG Dual-Metric Growth Chart */}
              <div className="p-4 rounded-xl border border-[var(--line)] bg-[var(--bg-2)]">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-[12px]">
                  <span className="font-semibold text-[var(--text)]">
                    SEO Score vs AI Citation Rate ({timeframe})
                  </span>
                  <div className="flex items-center gap-4 text-[11px]">
                    <span className="flex items-center gap-1.5 text-[#7c99ff]">
                      <span className="w-2.5 h-0.5 bg-[#5278ff] inline-block" /> SEO Score
                    </span>
                    <span className="flex items-center gap-1.5 text-[#22d3ee]">
                      <span className="w-2.5 h-0.5 bg-[#22d3ee] inline-block" /> AI Citation %
                    </span>
                  </div>
                </div>

                {(() => {
                  const width = 620;
                  const height = 180;
                  const padX = 28;
                  const padY = 20;
                  const spanX = width - padX * 2;
                  const spanY = height - padY * 2;
                  const toPoint = (idx: number, val: number) => {
                    const x = padX + (currentSeries.length <= 1 ? 0 : (idx / (currentSeries.length - 1)) * spanX);
                    const y = padY + spanY - (Math.max(0, Math.min(100, val)) / 100) * spanY;
                    return `${x},${y}`;
                  };
                  const seoPts = currentSeries.map((pt, i) => toPoint(i, pt.seoScore)).join(' ');
                  const aiPts = currentSeries.map((pt, i) => toPoint(i, pt.aiCitationPct)).join(' ');

                  return (
                    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-[180px] overflow-visible">
                      {[25, 50, 75, 100].map((tick) => {
                        const y = padY + spanY - (tick / 100) * spanY;
                        return (
                          <g key={tick}>
                            <line
                              x1={padX}
                              y1={y}
                              x2={width - padX}
                              y2={y}
                              stroke="rgba(148,163,184,0.14)"
                              strokeDasharray="3 3"
                            />
                            <text x={0} y={y + 4} fill="#64748b" fontSize="10" fontFamily="monospace">
                              {tick}
                            </text>
                          </g>
                        );
                      })}
                      <polyline fill="none" stroke="#5278ff" strokeWidth="2.5" points={seoPts} />
                      <polyline fill="none" stroke="#22d3ee" strokeWidth="2.5" points={aiPts} />
                      {currentSeries.map((pt, i) => {
                        const x = padX + (currentSeries.length <= 1 ? 0 : (i / (currentSeries.length - 1)) * spanX);
                        return (
                          <text
                            key={pt.label}
                            x={x}
                            y={height - 2}
                            textAnchor="middle"
                            fill="#929cb3"
                            fontSize="10.5"
                            fontFamily="monospace"
                          >
                            {pt.label}
                          </text>
                        );
                      })}
                    </svg>
                  );
                })()}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
