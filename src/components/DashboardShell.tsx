'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  INITIAL_AIO_OPPORTUNITIES,
  INITIAL_AI_PROMPTS,
  INITIAL_AUTOPILOT_ACTIONS,
  INITIAL_CRAWLERS,
  INITIAL_INTEGRATIONS,
} from '../data/mockData';
import { getSupabaseBrowserClient } from '../lib/supabase/client';
import type { WorkspaceLoadResult } from '../server/workspaceLoader';
import {
  AiPromptRow,
  AioOpportunity,
  AutoPilotAction,
  AutoPilotStatus,
  CrawlerPolicy,
  IntegrationItem,
  LiveCrawlJobSummary,
  NavSectionId,
  Organization,
  PlanTier,
  WebsiteProfile,
} from '../types/rankpilot';
import { AutoPilotView } from './AutoPilotView';
import { CommandPalette } from './CommandPalette';
import { DashboardErrorBoundary } from './DashboardErrorBoundary';
import { OverviewView } from './OverviewView';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { FigmaIcon, FigmaIconName } from './ui/FigmaPrimitives';
import { AeoEngineView } from './engines/AeoEngineView';
import { AioEngineView } from './engines/AioEngineView';
import { CitationsView } from './engines/CitationsView';
import { CompetitorsView } from './engines/CompetitorsView';
import { ContentStudioView } from './engines/ContentStudioView';
import { CrawlerAuditorView } from './engines/CrawlerAuditorView';
import { GeoEngineView } from './engines/GeoEngineView';
import { IntegrationsView } from './engines/IntegrationsView';
import { LandingIntelligenceView } from './engines/LandingIntelligenceView';
import { LocalSeoView } from './engines/LocalSeoView';
import { ReportsView } from './engines/ReportsView';
import { SearchIntelligenceView } from './engines/SearchIntelligenceView';
import { SeoEngineView } from './engines/SeoEngineView';
import { SeoStrategyPlannerView } from './engines/SeoStrategyPlannerView';
import { AdminView } from './workspace/AdminView';
import { AgencyView } from './workspace/AgencyView';
import { BillingView } from './workspace/BillingView';
import { DeveloperApiView } from './workspace/DeveloperApiView';
import { NotificationsView } from './workspace/NotificationsView';
import { SettingsView } from './workspace/SettingsView';
import { InteractivePlaygroundView } from './playground/InteractivePlaygroundView';
import { VisualAutomationMapView } from './playground/VisualAutomationMapView';
import type { PlaygroundModuleId } from './playground/playgroundData';

interface DashboardShellProps {
  workspace: WorkspaceLoadResult;
  initialSection?: NavSectionId;
  initialSiteId?: string;
}

const MOBILE_BOTTOM_ITEMS: { id: NavSectionId; label: string; icon: FigmaIconName }[] = [
  { id: 'overview', label: 'Overview', icon: 'grid' },
  { id: 'seo-engine', label: 'SEO', icon: 'chart' },
  { id: 'geo-engine', label: 'GEO', icon: 'globe' },
  { id: 'autopilot', label: 'AutoPilot', icon: 'bolt' },
];

export const DashboardShell: React.FC<DashboardShellProps> = ({
  workspace,
  initialSection = 'overview',
  initialSiteId,
}) => {
  const router = useRouter();
  const isReadOnlySample = workspace.isReadOnlySample;

  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [commandOpen, setCommandOpen] = useState(false);

  const [activeSection, setActiveSection] = useState<NavSectionId>(initialSection);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [organizations, setOrganizations] = useState<Organization[]>(workspace.organizations);
  const [websites, setWebsites] = useState<WebsiteProfile[]>(workspace.websites);

  useEffect(() => {
    setActiveSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    setOrganizations(workspace.organizations);
    setWebsites(workspace.websites);
  }, [workspace.organizations, workspace.websites]);

  const defaultSite =
    (initialSiteId ? workspace.websites.find((w) => w.id === initialSiteId) : undefined) ??
    workspace.websites[0];

  const [selectedOrgId, setSelectedOrgId] = useState<string>(
    defaultSite?.orgId ?? workspace.organizations[0]?.id ?? ''
  );
  const [selectedSiteId, setSelectedSiteId] = useState<string>(defaultSite?.id ?? '');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (organizations.length > 0 && !organizations.some((o) => o.id === selectedOrgId)) {
      setSelectedOrgId(organizations[0].id);
    }
    if (websites.length > 0 && !websites.some((w) => w.id === selectedSiteId)) {
      const nextSite =
        (initialSiteId ? websites.find((w) => w.id === initialSiteId) : undefined) ?? websites[0];
      if (nextSite) {
        setSelectedSiteId(nextSite.id);
      }
    }
  }, [organizations, websites, selectedOrgId, selectedSiteId, initialSiteId]);

  const [actions, setActions] = useState<AutoPilotAction[]>(
    isReadOnlySample ? INITIAL_AUTOPILOT_ACTIONS : []
  );
  const [selectedActionId, setSelectedActionId] = useState<string>(
    isReadOnlySample ? INITIAL_AUTOPILOT_ACTIONS[0].id : ''
  );
  const [aiPrompts, setAiPrompts] = useState<AiPromptRow[]>(
    isReadOnlySample ? INITIAL_AI_PROMPTS : []
  );
  const [aioOpportunities, setAioOpportunities] = useState<AioOpportunity[]>(
    isReadOnlySample ? INITIAL_AIO_OPPORTUNITIES : []
  );
  const [crawlers, setCrawlers] = useState<CrawlerPolicy[]>(
    isReadOnlySample ? INITIAL_CRAWLERS : []
  );
  const [crawlerAuditRefreshKey, setCrawlerAuditRefreshKey] = useState(0);
  const [integrations] = useState<IntegrationItem[]>(
    isReadOnlySample ? INITIAL_INTEGRATIONS : []
  );
  const [studioTopic, setStudioTopic] = useState<string | undefined>(undefined);
  const [studioDraftId, setStudioDraftId] = useState<string | undefined>(undefined);
  const [playgroundInitialModule, setPlaygroundInitialModule] =
    useState<PlaygroundModuleId>('website-audit');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((current) => (current === msg ? null : current));
    }, 3600);
  };

  const guardSampleMutation = (): boolean => {
    if (!isReadOnlySample) return false;
    showToast('Read-Only Sample Preview: Sign in to create and save workspace changes.');
    return true;
  };

  const selectedOrg = useMemo(
    () => organizations.find((o) => o.id === selectedOrgId) ?? organizations[0],
    [organizations, selectedOrgId]
  );

  const orgWebsites = useMemo(() => {
    const filtered = websites.filter((w) => w.orgId === selectedOrgId);
    return filtered.length > 0 ? filtered : websites;
  }, [websites, selectedOrgId]);

  const selectedSite = useMemo(
    () => orgWebsites.find((w) => w.id === selectedSiteId) ?? orgWebsites[0] ?? websites[0],
    [orgWebsites, websites, selectedSiteId]
  );

  const [awaitingApprovalOverride, setAwaitingApprovalOverride] = useState<number | null>(null);

  const awaitingApprovalCount = useMemo(
    () =>
      !isReadOnlySample && awaitingApprovalOverride !== null
        ? awaitingApprovalOverride
        : actions.filter((a) => a.status === 'Awaiting Approval').length,
    [actions, awaitingApprovalOverride, isReadOnlySample]
  );

  const handleNavigate = (section: NavSectionId, actionId?: string) => {
    setActiveSection(section);
    if (actionId) {
      setSelectedActionId(actionId);
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleSelectOrg = (orgId: string) => {
    setSelectedOrgId(orgId);
    const matchingSite = websites.find((w) => w.orgId === orgId);
    if (matchingSite) {
      setSelectedSiteId(matchingSite.id);
    }
  };

  const handleCompetitorsUpdated = useCallback(
    (updatedRivals: WebsiteProfile['competitors']) => {
      setWebsites((prev) =>
        prev.map((w) =>
          w.id === selectedSiteId
            ? {
                ...w,
                competitors: [
                  ...w.competitors.filter((c) => c.isSelf),
                  ...updatedRivals.filter((c) => !c.isSelf),
                ],
              }
            : w
        )
      );
    },
    [selectedSiteId]
  );

  const handleSignOut = async () => {
    if (isReadOnlySample) {
      router.push('/auth?mode=signin');
      return;
    }
    const supabase = getSupabaseBrowserClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
    router.replace('/auth');
    router.refresh();
  };

  const handleUpdateActionStatus = (id: string, status: AutoPilotStatus) => {
    if (guardSampleMutation()) return;
    setActions((prev) => prev.map((a) => (a.id === id ? { ...a, status } : a)));
    const target = actions.find((a) => a.id === id);
    if (target) {
      showToast(`${target.code} marked as ${status}.`);
    }
  };

  const handlePublishAllApproved = () => {
    if (guardSampleMutation()) return;
    const approvedCount = actions.filter((a) => a.status === 'Approved').length;
    if (approvedCount === 0) return;
    setActions((prev) =>
      prev.map((a) => (a.status === 'Approved' ? { ...a, status: 'Published', publishedAgo: 'Just now' } : a))
    );
    showToast(`Dispatched ${approvedCount} approved action(s).`);
  };

  const handleVerifyAllPublished = () => {
    if (guardSampleMutation()) return;
    const publishedCount = actions.filter((a) => a.status === 'Published').length;
    if (publishedCount === 0) {
      showToast('All published changes are already verified.');
      return;
    }
    setActions((prev) => prev.map((a) => (a.status === 'Published' ? { ...a, status: 'Verified' } : a)));
    showToast(`Verified ${publishedCount} published change(s).`);
  };

  const handleAddAutoPilotAction = async (newAction: AutoPilotAction, navigate = true) => {
    if (guardSampleMutation()) return;
    if (!selectedSite?.id) {
      showToast('Select a website before staging an AutoPilot change.');
      return;
    }
    try {
      const res = await fetch('/api/autopilot/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: selectedSite.id,
          actionType: 'seo_metadata',
          title: newAction.title,
          inspectorTitle: newAction.inspectorTitle,
          description: newAction.description,
          category: newAction.category,
          impact: newAction.impact,
          confidence: newAction.confidence ?? 82,
          targetUrl: `https://${selectedSite.domain}/`,
          adapterProvider: 'manual_preview',
          evidence: newAction.evidence.length > 0 ? newAction.evidence : [newAction.description],
          previousSnapshot: { summary: newAction.target },
          proposedPayload: { diff: newAction.diff, target: newAction.target },
          diffLines: newAction.diff,
          initialState: 'AWAITING_APPROVAL',
        }),
      });
      if (res.ok) {
        if (navigate) setActiveSection('autopilot');
        showToast(`Staged ${newAction.title} in AutoPilot Approval Center.`);
        return;
      }
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      showToast(errData.error ?? 'Failed staging action in AutoPilot.');
    } catch {
      showToast('Network error while staging AutoPilot change.');
    }
  };

  const handleToggleCrawler = (bot: string) => {
    if (guardSampleMutation()) return;
    setCrawlers((prev) =>
      prev.map((c) =>
        c.bot === bot
          ? { ...c, allowed: !c.allowed, lastCrawled: !c.allowed ? 'Allowed just now' : 'Blocked' }
          : c
      )
    );
    showToast(`Updated robots.txt directive for ${bot}`);
  };

  const handleAddPrompt = (promptText: string, intent: AiPromptRow['intent']) => {
    if (guardSampleMutation()) return;
    const newRow: AiPromptRow = {
      id: `pr-${Date.now()}`,
      prompt: promptText,
      intent,
      chatgpt: 'Not Cited',
      gemini: 'Not Cited',
      perplexity: 'Not Cited',
      claude: 'Not Cited',
      sentiment: 'Absent',
      topCompetitor: selectedSite?.competitors[1]?.domain ?? 'Not measured',
      excerpt: `Prompt added for ${selectedSite?.domain ?? 'website'}.`,
    };
    setAiPrompts((prev) => [newRow, ...prev]);
  };

  const handleAddCompetitor = (domain: string) => {
    if (guardSampleMutation()) return;
    setWebsites((prev) =>
      prev.map((w) => {
        if (w.id !== selectedSiteId) return w;
        if (w.competitors.some((c) => c.domain.toLowerCase() === domain.toLowerCase())) return w;
        return {
          ...w,
          competitors: [
            ...w.competitors,
            {
              domain,
              google: 'Pending',
              aiRate: 'Pending',
              local: 'Pending',
              schemaCoverage: 'Pending',
              domainAuthority: 0,
            },
          ],
        };
      })
    );
    showToast(`Added ${domain} to Competitor Intelligence.`);
  };

  const handleChangePlan = (plan: PlanTier) => {
    if (guardSampleMutation()) return;
    setOrganizations((prev) =>
      prev.map((o) =>
        o.id === selectedOrgId
          ? {
              ...o,
              planId: plan.id,
              planName: `${plan.name} Plan`,
              planPrice: plan.priceNumeric === 0 ? '₹0' : `${plan.priceMonthly}/mo`,
              promptsLimit: plan.limits.aiPrompts,
            }
          : o
      )
    );
    showToast(`Selected ${plan.name}. Use Billing Overview checkout to activate paid plans.`);
  };

  const handleUpdateOrgName = (name: string) => {
    if (guardSampleMutation()) return;
    setOrganizations((prev) => prev.map((o) => (o.id === selectedOrgId ? { ...o, name } : o)));
  };

  const openContentStudioWithTopic = (topic: string, draftId?: string) => {
    setStudioTopic(topic);
    setStudioDraftId(draftId);
    setActiveSection('content-studio');
  };

  const handleCrawlCompleted = (job: LiveCrawlJobSummary) => {
    setWebsites((prev) =>
      prev.map((w) => {
        if (w.id !== selectedSiteId) return w;
        const score = job.technical_score ?? 0;
        return {
          ...w,
          isLiveConnected: true,
          lastCrawledAt: job.completed_at ?? new Date().toISOString(),
          latestCrawlJob: job,
          kpis: {
            ...w.kpis,
            overallVisibility: {
              value: `${score}/100`,
              delta: 'Tech SEO',
              subtitle: 'Technical SEO score • Search Console pending',
            },
            technicalHealth: {
              value: `${score}/100`,
              delta: `${job.pages_crawled} crawled`,
              subtitle: `${job.critical_count} Critical · ${job.high_count} High`,
            },
          },
        };
      })
    );
    setOrganizations((prev) =>
      prev.map((o) =>
        o.id === selectedOrgId
          ? { ...o, pagesCrawled: o.pagesCrawled + job.pages_crawled }
          : o
      )
    );
    setCrawlerAuditRefreshKey((k) => k + 1);
  };

  if (!selectedOrg || !selectedSite) {
    return (
      <div className="min-h-screen bg-[#080b16] text-[#f5f7ff] flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-[560px] rounded-2xl border border-[rgba(148,163,184,0.2)] bg-[#101629] p-6 sm:p-8 shadow-2xl">
          <span className="inline-block px-2.5 py-1 rounded-full bg-[rgba(245,158,11,0.14)] text-[#fbbf24] text-[11px] font-semibold uppercase tracking-[0.08em]">
            Workspace Recovery
          </span>
          <h1 className="mt-3 text-[21px] font-semibold tracking-[-0.03em] text-white">
            {workspace.loadError
              ? 'Could not load your workspace records'
              : 'No active organization or website found'}
          </h1>
          <p className="mt-2 text-[13px] leading-relaxed text-[#929cb3]">
            {workspace.loadError
              ? workspace.loadError
              : 'Your account session is active, but no accessible organization and website were returned for this workspace.'}
          </p>
          <div className="mt-6 flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => router.refresh()}
              className="h-10 px-4 rounded-lg rp-btn-primary text-[13px] font-semibold"
            >
              Retry Dashboard
            </button>
            <button
              type="button"
              onClick={() => router.push('/onboarding?add=1')}
              className="h-10 px-4 rounded-lg rp-btn-secondary text-[13px] font-semibold"
            >
              Complete Workspace Setup
            </button>
            <button
              type="button"
              onClick={() => router.push('/dashboard?preview=sample')}
              className="h-10 px-4 rounded-lg rp-btn-secondary text-[13px] font-semibold"
            >
              Open Sample Preview
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="h-10 px-4 rounded-lg border border-[rgba(148,163,184,0.18)] text-[#929cb3] hover:text-white text-[13px] font-medium"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`app-shell ${
        theme === 'light' ? 'light' : ''
      } min-h-screen flex bg-[var(--bg)] text-[var(--text)] font-sans antialiased transition-colors duration-200`}
    >
      <Sidebar
        activeSection={activeSection}
        onSelectSection={(sec) => handleNavigate(sec)}
        onBackToLanding={() => router.push('/')}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        awaitingApprovalCount={awaitingApprovalCount}
        organization={selectedOrg}
        user={workspace.user}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar
          organizations={organizations}
          selectedOrgId={selectedOrgId}
          onSelectOrg={handleSelectOrg}
          websites={orgWebsites}
          selectedSite={selectedSite}
          onSelectSite={(id) => setSelectedSiteId(id)}
          onStartOnboarding={() => {
            if (isReadOnlySample) {
              router.push('/auth?mode=signup&next=/onboarding');
              return;
            }
            router.push('/onboarding?add=1');
          }}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          activeSection={activeSection}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onBackToLanding={() => router.push('/')}
          onNavigate={(sec) => handleNavigate(sec)}
          onOpenCommandPalette={() => setCommandOpen(true)}
          theme={theme}
          onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          user={workspace.user}
          onSignOut={handleSignOut}
          isReadOnlySample={isReadOnlySample}
        />

        {/* Sample vs Persisted Baseline Bar */}
        {isReadOnlySample ? (
          <div className="border-b border-[rgba(245,158,11,0.22)] bg-[rgba(245,158,11,0.08)] px-4 lg:px-7 py-2 flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <span className="text-[var(--text)]">
              <strong className="text-[#fbbf24]">Read-Only Sample Preview:</strong> Exploring representative sample metrics. Sign in to create your organization and track your own domain.
            </span>
            <button
              type="button"
              onClick={() => router.push('/auth?mode=signup')}
              className="px-3 py-1 rounded-lg rp-btn-primary text-[11px] font-semibold whitespace-nowrap"
            >
              Sign in / Create Account
            </button>
          </div>
        ) : (
          !selectedSite.isLiveConnected && (
            <div className="border-b border-[rgba(82,120,255,0.2)] bg-[rgba(82,120,255,0.06)] px-4 lg:px-7 py-2 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--muted)]">
              <span>
                <strong className="text-[#8da6ff]">Workspace Ready:</strong> Organization{' '}
                <strong className="text-[var(--text)]">{selectedOrg.name}</strong> and domain{' '}
                <span className="font-mono text-[var(--text)]">{selectedSite.domain}</span> are persisted in PostgreSQL. Run a live crawl in SEO Engine to populate real site diagnostics.
              </span>
              <button
                type="button"
                onClick={() => handleNavigate('seo-engine')}
                className="px-3 py-1 rounded-lg rp-btn-primary text-[11px] font-semibold whitespace-nowrap"
              >
                Open SEO Engine
              </button>
            </div>
          )
        )}

        <main className="flex-1 pb-20 md:pb-12">
          <DashboardErrorBoundary
            section={activeSection}
            onNavigateOverview={() => handleNavigate('overview')}
            onReset={() => router.refresh()}
          >
          {activeSection === 'overview' && (
            <OverviewView
              site={selectedSite}
              userName={workspace.user.name}
              isReadOnlySample={isReadOnlySample}
              awaitingApprovalCount={awaitingApprovalCount}
              searchQuery={searchQuery}
              onNavigate={handleNavigate}
              onNotify={showToast}
            />
          )}

          {activeSection === 'seo-engine' && (
            <SeoEngineView
              site={selectedSite}
              searchQuery={searchQuery}
              isReadOnlySample={isReadOnlySample}
              organizationPagesLimit={selectedOrg.pagesLimit}
              onQueueFix={(action) => handleAddAutoPilotAction(action, true)}
              onOpenAutoPilot={() => handleNavigate('autopilot')}
              onCrawlCompleted={handleCrawlCompleted}
              onNotify={showToast}
            />
          )}

          {activeSection === 'seo-strategy' && (
            <SeoStrategyPlannerView
              site={selectedSite}
              searchQuery={searchQuery}
              isReadOnlySample={isReadOnlySample}
              onOpenContentStudio={openContentStudioWithTopic}
              onNotify={showToast}
            />
          )}

          {activeSection === 'search-intelligence' && (
            <SearchIntelligenceView
              site={selectedSite}
              isReadOnlySample={isReadOnlySample}
              onOpenContentStudioDraft={openContentStudioWithTopic}
              onNotify={showToast}
            />
          )}

          {activeSection === 'landing-intelligence' && (
            <LandingIntelligenceView
              site={selectedSite}
              isReadOnlySample={isReadOnlySample}
              onNotify={showToast}
            />
          )}

          {activeSection === 'aeo-engine' && (
            <AeoEngineView
              site={selectedSite}
              prompts={aiPrompts}
              isReadOnlySample={isReadOnlySample}
              searchQuery={searchQuery}
              onOpenContentStudio={openContentStudioWithTopic}
              onNotify={showToast}
            />
          )}

          {activeSection === 'geo-engine' && (
            <GeoEngineView
              site={selectedSite}
              prompts={aiPrompts}
              isReadOnlySample={isReadOnlySample}
              onAddPrompt={handleAddPrompt}
              onOpenContentStudio={openContentStudioWithTopic}
              onVisibilityUpdated={(mentionRate, completedPrompts) => {
                const nowIso = new Date().toISOString();
                setWebsites((prev) =>
                  prev.map((w) =>
                    w.id === selectedSiteId
                      ? {
                          ...w,
                          isLiveConnected: true,
                          lastAiRunAt: nowIso,
                          kpis: {
                            ...w.kpis,
                            aiMentionRate: {
                              value: `${mentionRate}%`,
                              delta: `${completedPrompts} sampled`,
                              subtitle: 'Sampled via Gemini (GEO Engine)',
                            },
                          },
                          platforms: w.platforms.map((p) =>
                            p.name.toLowerCase().includes('gemini')
                              ? {
                                  ...p,
                                  name: 'Gemini (Measured)',
                                  percent: mentionRate,
                                  measured: true,
                                  statusLabel: 'Measured',
                                  lastRunAt: nowIso,
                                }
                              : p
                          ),
                        }
                      : w
                  )
                );
              }}
              onNotify={showToast}
            />
          )}

          {activeSection === 'aio-engine' && (
            <AioEngineView
              site={selectedSite}
              opportunities={aioOpportunities}
              isReadOnlySample={isReadOnlySample}
              onQueueOpportunity={(opp, action) => {
                if (guardSampleMutation()) return;
                setAioOpportunities((prev) =>
                  prev.map((o) => (o.id === opp.id ? { ...o, status: 'Queued' } : o))
                );
                handleAddAutoPilotAction(action, true);
              }}
              onDismissOpportunity={(id) => {
                if (guardSampleMutation()) return;
                setAioOpportunities((prev) =>
                  prev.map((o) => (o.id === id ? { ...o, status: 'Dismissed' } : o))
                );
                showToast('Opportunity dismissed.');
              }}
              onNotify={showToast}
            />
          )}

          {activeSection === 'local-seo' && (
            <LocalSeoView
              site={selectedSite}
              isReadOnlySample={isReadOnlySample}
              onSyncViaAutoPilot={() => handleNavigate('autopilot')}
              onNotify={showToast}
            />
          )}

          {activeSection === 'competitors' && (
            <CompetitorsView
              site={selectedSite}
              isReadOnlySample={isReadOnlySample}
              onAddCompetitor={handleAddCompetitor}
              onCompetitorsUpdated={handleCompetitorsUpdated}
              onOpenContentStudio={openContentStudioWithTopic}
              onNotify={showToast}
            />
          )}

          {activeSection === 'content-studio' && (
            <ContentStudioView
              site={selectedSite}
              isReadOnlySample={isReadOnlySample}
              initialTopic={studioTopic}
              initialDraftId={studioDraftId}
              onSendToAutoPilot={(action) => handleAddAutoPilotAction(action, true)}
              onNotify={showToast}
            />
          )}

          {activeSection === 'autopilot' && (
            <AutoPilotView
              site={selectedSite}
              isReadOnlySample={isReadOnlySample}
              actions={actions}
              selectedActionId={selectedActionId}
              onSelectAction={setSelectedActionId}
              onUpdateStatus={handleUpdateActionStatus}
              onPublishAllApproved={handlePublishAllApproved}
              onVerifyAllPublished={handleVerifyAllPublished}
              onNavigateToIntegrations={() => handleNavigate('integrations')}
              onAwaitingCountChange={setAwaitingApprovalOverride}
              onNotify={showToast}
              searchQuery={searchQuery}
            />
          )}

          {activeSection === 'citations' && (
            <CitationsView
              site={selectedSite}
              isReadOnlySample={isReadOnlySample}
              onQueueFix={(action) => handleAddAutoPilotAction(action, true)}
              onOpenGeoEngine={() => handleNavigate('geo-engine')}
            />
          )}

          {activeSection === 'crawler-auditor' && (
            <CrawlerAuditorView
              site={selectedSite}
              crawlers={crawlers}
              isReadOnlySample={isReadOnlySample}
              refreshTrigger={crawlerAuditRefreshKey}
              onToggleCrawler={handleToggleCrawler}
              onPublishRobotsViaAutoPilot={(action) => handleAddAutoPilotAction(action, true)}
              onOpenSeoEngine={() => handleNavigate('seo-engine')}
            />
          )}

          {activeSection === 'reports' && (
            <ReportsView
              site={selectedSite}
              organization={selectedOrg}
              isReadOnlySample={isReadOnlySample}
              onNotify={showToast}
            />
          )}

          {activeSection === 'integrations' && (
            <IntegrationsView
              site={selectedSite}
              isReadOnlySample={isReadOnlySample}
              integrations={integrations}
              onSyncedIntegration={() => {}}
              onNotify={showToast}
            />
          )}

          {activeSection === 'agency' && (
            <AgencyView
              organization={selectedOrg}
              isReadOnlySample={isReadOnlySample}
              onNotify={showToast}
            />
          )}

          {activeSection === 'developer-api' && (
            <DeveloperApiView
              organization={selectedOrg}
              isReadOnlySample={isReadOnlySample}
              onNotify={showToast}
            />
          )}

          {activeSection === 'notifications' && (
            <NotificationsView
              organization={selectedOrg}
              isReadOnlySample={isReadOnlySample}
              onNotify={showToast}
            />
          )}

          {activeSection === 'billing' && (
            <BillingView
              organization={selectedOrg}
              websiteCount={websites.length}
              isReadOnlySample={isReadOnlySample}
              onChangePlan={handleChangePlan}
              onNotify={showToast}
            />
          )}

          {activeSection === 'admin' && (
            <AdminView
              isPlatformAdmin={Boolean(workspace.user.isPlatformAdmin)}
              onNotify={showToast}
            />
          )}

          {activeSection === 'settings' && (
            <SettingsView
              organization={selectedOrg}
              selectedSiteId={selectedSite.id}
              isReadOnlySample={isReadOnlySample}
              onUpdateOrgName={handleUpdateOrgName}
              websites={websites}
              onStartOnboarding={() => {
                if (isReadOnlySample) {
                  router.push('/auth?mode=signup&next=/onboarding');
                  return;
                }
                router.push('/onboarding?add=1');
              }}
              onNotify={showToast}
            />
          )}

          {activeSection === 'playground' && (
            <InteractivePlaygroundView
              initialModule={playgroundInitialModule}
              onOpenAutomationMap={() => handleNavigate('automation-map')}
              onOpenLiveWorkspace={() => handleNavigate('overview')}
            />
          )}

          {activeSection === 'automation-map' && (
            <VisualAutomationMapView
              websiteId={isReadOnlySample ? undefined : selectedSite?.id}
              websiteDomain={selectedSite?.domain}
              onOpenPlaygroundModule={(modId) => {
                setPlaygroundInitialModule(modId);
                handleNavigate('playground');
              }}
              onOpenDashboardSection={(sec) => handleNavigate(sec)}
            />
          )}
          </DashboardErrorBoundary>
        </main>

        {/* Mobile Bottom Navigation (Figma Make bottom-nav) */}
        <nav
          aria-label="Mobile quick navigation"
          className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-14 px-2 border-t border-[var(--line)] bg-[var(--surface)] grid grid-cols-5 items-center"
        >
          {MOBILE_BOTTOM_ITEMS.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                  isActive ? 'text-[#7894ff]' : 'text-[var(--muted)]'
                }`}
              >
                <FigmaIcon name={item.icon} size={17} />
                <span>{item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-[var(--muted)]"
          >
            <FigmaIcon name="menu" size={17} />
            <span>More</span>
          </button>
        </nav>
      </div>

      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        onSelect={(sec) => handleNavigate(sec)}
        isPlatformAdmin={Boolean(workspace.user.isPlatformAdmin)}
      />

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-16 md:bottom-5 right-5 z-50 w-[310px] flex items-center gap-2.5 p-3 rounded-xl border border-[rgba(34,197,94,0.28)] bg-[var(--elevated)] shadow-2xl page-enter"
        >
          <span className="w-7 h-7 rounded-full bg-[rgba(34,197,94,0.12)] text-[#4bd27c] grid place-items-center shrink-0">
            <FigmaIcon name="check" size={15} />
          </span>
          <div className="flex-1 min-w-0">
            <b className="block text-[12px] font-semibold text-[var(--text)]">Action update</b>
            <small className="block text-[11px] text-[var(--muted)] leading-snug">{toastMessage}</small>
          </div>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setToastMessage(null)}
            className="text-[var(--muted)] hover:text-[var(--text)] shrink-0"
          >
            <FigmaIcon name="close" size={14} />
          </button>
        </div>
      )}
    </div>
  );
};
