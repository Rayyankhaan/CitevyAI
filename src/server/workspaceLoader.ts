import { BRAND } from '@/src/config/brand';
import type { User } from '@supabase/supabase-js';
import { INITIAL_ORGANIZATIONS, INITIAL_WEBSITES } from '@/src/data/mockData';
import { isSupabasePublicConfigured } from '@/src/lib/env';
import { createSupabaseServerClient, getAuthenticatedServerUser } from '@/src/lib/supabase/server';
import {
  CompetitorRow,
  FindingItem,
  GoogleConnectionRecord,
  GscDailyPoint,
  LiveCrawlJobSummary,
  Organization,
  OverviewAutopilotSummary,
  OverviewRecommendationSummary,
  PlanTierId,
  PlatformShare,
  TrendPoint,
  UserProfile,
  WebsiteCrawlConfig,
  WebsiteGoogleTelemetrySummary,
  WebsiteProfile,
  WebsiteVerificationMethod,
  WebsiteVerificationStatus,
} from '@/src/types/rankpilot';
import { isPlatformAdminUser } from './authContext';
import { serverLog } from './logger';

export interface WorkspaceLoadResult {
  mode: 'authenticated' | 'sample-preview';
  isReadOnlySample: boolean;
  supabaseConfigured: boolean;
  needsOnboarding: boolean;
  loadError?: string;
  user: UserProfile;
  organizations: Organization[];
  websites: WebsiteProfile[];
}

export interface DbOrgRow {
  id: string;
  name: string;
  slug: string;
  plan_id: string;
  prompts_limit: number;
  pages_limit: number;
}

export interface DbWebsiteRow {
  id: string;
  organization_id: string;
  domain: string;
  business_name: string;
  industry: string;
  region_label: string;
  data_mode: 'sample' | 'live';
  last_crawled_at: string | null;
  verification_token?: string | null;
  verification_method?: WebsiteVerificationMethod | null;
  verification_status?: WebsiteVerificationStatus | null;
  verified_at?: string | null;
  verification_error?: string | null;
  crawl_config_json?: Record<string, unknown> | null;
}

export interface DbRecommendationSummaryRow {
  id: string;
  website_id: string;
  title: string;
  severity: string;
  effort: string;
  status: string;
  estimated_impact: string | null;
  verification_status: string | null;
}

export interface DbAutopilotSummaryRow {
  id: string;
  website_id: string;
  action_code: string;
  title: string;
  lifecycle_state: string;
  category: string;
  target_url: string | null;
  updated_at: string;
}

export interface DbCompetitorRow {
  id?: string;
  website_id: string;
  domain: string;
  crawl_status?: 'not_crawled' | 'crawling' | 'completed' | 'failed' | null;
  last_crawled_at?: string | null;
  pages_crawled?: number | null;
  indexable_pages?: number | null;
  avg_response_time_ms?: number | null;
  title_coverage_pct?: number | null;
  meta_description_coverage_pct?: number | null;
  h1_coverage_pct?: number | null;
  avg_word_count?: number | null;
  schema_coverage?: number | null;
  schema_types?: string[] | null;
  robots_found?: boolean | null;
  sitemap_found?: boolean | null;
  last_error?: string | null;
}

export interface DbCrawlJobRow extends LiveCrawlJobSummary {
  website_id: string;
}

export interface DbFindingRow {
  id: string;
  website_id: string;
  severity: string;
  category: string;
  title: string;
  affected_url: string | null;
  status: string;
}

export interface DbAiRunRow {
  website_id: string;
  brand_mention_rate: number | null;
  completed_prompts: number | null;
  provider: string;
  status?: string;
  run_at?: string | null;
}

export interface DbOAuthConnRow {
  website_id: string;
  service: 'gsc' | 'ga4' | 'gbp';
  status: GoogleConnectionRecord['status'];
  eligibility_status: GoogleConnectionRecord['eligibilityStatus'];
  selected_property: string | null;
  last_synced_at: string | null;
}

export interface DbGoogleSnapshotRow {
  website_id: string;
  service: 'gsc' | 'ga4' | 'gbp';
  summary_json: Record<string, unknown> | null;
  retrieved_at: string;
}

function mapPlanMeta(planIdRaw: string): { planId: PlanTierId; planName: string; planPrice: string } {
  switch (planIdRaw) {
    case 'starter':
      return { planId: 'starter', planName: 'Starter Plan', planPrice: '₹499/mo' };
    case 'growth':
      return { planId: 'growth', planName: 'Growth Plan', planPrice: '₹1,499/mo' };
    case 'agency':
      return { planId: 'agency', planName: 'Agency Plan', planPrice: '₹3,999/mo' };
    case 'business_pro':
      return { planId: 'business-pro', planName: 'Business Pro Plan', planPrice: '₹7,999/mo' };
    default:
      return { planId: 'free', planName: 'Free Audit Plan', planPrice: '₹0' };
  }
}

function buildInitials(name: string, email: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  if (parts.length === 1 && parts[0].length >= 2) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return (email.slice(0, 2) || 'CV').toUpperCase();
}

function formatShortDateLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function toFiniteNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function buildRealTrends(
  completedCrawls: DbCrawlJobRow[],
  completedAiRuns: DbAiRunRow[]
): TrendPoint[] {
  const crawlsAsc = [...completedCrawls]
    .filter((c) => c.status === 'completed' && typeof c.technical_score === 'number')
    .sort((a, b) =>
      String(a.completed_at ?? a.created_at).localeCompare(String(b.completed_at ?? b.created_at))
    )
    .slice(-7);

  const aiAsc = [...completedAiRuns]
    .filter((r) => typeof r.brand_mention_rate === 'number')
    .sort((a, b) => String(a.run_at ?? '').localeCompare(String(b.run_at ?? '')))
    .slice(-7);

  if (crawlsAsc.length === 0 && aiAsc.length === 0) {
    return [];
  }

  const count = Math.max(crawlsAsc.length, aiAsc.length);
  const points: TrendPoint[] = [];
  for (let i = 0; i < count; i++) {
    const crawl = crawlsAsc[i] ?? crawlsAsc[crawlsAsc.length - 1];
    const ai = aiAsc[i] ?? aiAsc[aiAsc.length - 1];
    const ts =
      (crawlsAsc[i]?.completed_at ?? crawlsAsc[i]?.created_at) ||
      aiAsc[i]?.run_at ||
      new Date().toISOString();
    points.push({
      month: formatShortDateLabel(ts),
      google: crawl ? Number(crawl.technical_score ?? 0) : 0,
      ai: ai ? Number(ai.brand_mention_rate ?? 0) : 0,
      source: 'Measured',
    });
  }
  return points;
}

function mapFindingsToOverviewItems(
  site: DbWebsiteRow,
  latestJob: DbCrawlJobRow | null,
  siteFindings: DbFindingRow[]
): FindingItem[] {
  if (!latestJob) {
    return [
      {
        id: `pending-${site.id}`,
        icon: 'schedule',
        iconColorClass: 'text-light-primary',
        title: `Ready to run first live crawl for ${site.domain}`,
        subtitle: 'Open SEO Engine to run an SSRF-protected crawl & robots/sitemap audit',
        badgeText: 'Pending Crawl',
        badgeVariant: 'info',
      },
    ];
  }

  if (siteFindings.length === 0) {
    return [
      {
        id: `clean-${site.id}`,
        icon: 'check_circle',
        iconColorClass: 'text-success',
        title: `Latest crawl passed with 0 open findings (${latestJob.pages_crawled} pages)`,
        subtitle: `Technical score ${latestJob.technical_score ?? 100}/100`,
        badgeText: 'Clean Crawl',
        badgeVariant: 'success',
      },
    ];
  }

  return siteFindings.slice(0, 4).map((f) => ({
    id: f.id,
    icon: f.severity === 'Critical' || f.severity === 'High' ? 'warning' : 'schema',
    iconColorClass: f.severity === 'Critical' ? 'text-[#fca5a5]' : 'text-[#fbbf24]',
    title: f.title,
    subtitle: `${f.category} • ${f.affected_url ?? site.domain}`,
    badgeText: f.severity,
    badgeVariant: f.severity === 'Critical' || f.severity === 'High' ? 'warning' : 'info',
  }));
}

export function buildWebsiteDto(params: {
  site: DbWebsiteRow;
  competitors: DbCompetitorRow[];
  crawlJobs: DbCrawlJobRow[];
  siteFindings: DbFindingRow[];
  aiRuns: DbAiRunRow[];
  citationsCount: number;
  oauthConns?: DbOAuthConnRow[];
  googleSnapshots?: DbGoogleSnapshotRow[];
  competitorAiMentionRates?: Map<string, string>;
  locationsCount?: number;
  topRecommendations?: DbRecommendationSummaryRow[];
  recentAutopilotActions?: DbAutopilotSummaryRow[];
}): WebsiteProfile {
  const {
    site,
    competitors,
    crawlJobs,
    siteFindings,
    aiRuns,
    citationsCount,
    oauthConns = [],
    googleSnapshots = [],
    competitorAiMentionRates,
    locationsCount = 0,
    topRecommendations = [],
    recentAutopilotActions = [],
  } = params;

  const latestJob = crawlJobs[0] ?? null;
  const latestAiRun = aiRuns[0] ?? null;
  const hasCompletedCrawl = Boolean(latestJob && latestJob.status === 'completed');
  const hasAiRun = Boolean(latestAiRun && (latestAiRun.completed_prompts ?? 0) > 0);
  const techScore = latestJob?.technical_score;
  const aiMentionPct =
    latestAiRun && typeof latestAiRun.brand_mention_rate === 'number'
      ? Number(latestAiRun.brand_mention_rate)
      : null;

  const gscConn = oauthConns.find((c) => c.service === 'gsc');
  const ga4Conn = oauthConns.find((c) => c.service === 'ga4');
  const gbpConn = oauthConns.find((c) => c.service === 'gbp');

  const gscSnap = googleSnapshots.find((s) => s.service === 'gsc');
  const ga4Snap = googleSnapshots.find((s) => s.service === 'ga4');

  const gscSummary = (gscSnap?.summary_json ?? {}) as Record<string, unknown>;
  const ga4Summary = (ga4Snap?.summary_json ?? {}) as Record<string, unknown>;

  const rawDailySeries = Array.isArray(gscSummary.dailySeries) ? gscSummary.dailySeries : [];
  const gscDailySeries: GscDailyPoint[] = rawDailySeries
    .map((row) => {
      const r = (row ?? {}) as Record<string, unknown>;
      const date = typeof r.date === 'string' ? r.date : '';
      if (!date) return null;
      return {
        date,
        clicks: Number(r.clicks ?? 0),
        impressions: Number(r.impressions ?? 0),
        ctr: Number(r.ctr ?? 0),
        position: Number(r.position ?? 0),
      };
    })
    .filter((pt): pt is GscDailyPoint => Boolean(pt));

  const googleTelemetry: WebsiteGoogleTelemetrySummary = {
    gscConnected: gscConn?.status === 'connected',
    gscStatus: gscConn?.status ?? 'not_connected',
    gscProperty: gscConn?.selected_property ?? null,
    gscClicks: toFiniteNumber(gscSummary.clicks),
    gscImpressions: toFiniteNumber(gscSummary.impressions),
    gscCtr: toFiniteNumber(gscSummary.ctr),
    gscAvgPosition: toFiniteNumber(gscSummary.avgPosition ?? gscSummary.position),
    gscLastSyncedAt: gscConn?.last_synced_at ?? gscSnap?.retrieved_at ?? null,
    gscDailySeries,
    ga4Connected: ga4Conn?.status === 'connected',
    ga4Status: ga4Conn?.status ?? 'not_connected',
    ga4Property: ga4Conn?.selected_property ?? null,
    ga4Sessions: toFiniteNumber(ga4Summary.sessions),
    ga4OrganicSessions: toFiniteNumber(ga4Summary.organicSessions),
    ga4Conversions: toFiniteNumber(ga4Summary.conversions),
    ga4LastSyncedAt: ga4Conn?.last_synced_at ?? ga4Snap?.retrieved_at ?? null,
    gbpStatus: gbpConn?.status ?? 'not_connected',
    gbpEligibility: gbpConn?.eligibility_status ?? 'unknown',
    gbpLastSyncedAt: gbpConn?.last_synced_at ?? null,
  };

  const isLive =
    site.data_mode === 'live' ||
    hasCompletedCrawl ||
    hasAiRun ||
    googleTelemetry.gscConnected ||
    googleTelemetry.ga4Connected;

  const hasGscNumbers =
    googleTelemetry.gscConnected &&
    googleTelemetry.gscClicks !== null &&
    googleTelemetry.gscImpressions !== null;

  const overallVisibility = hasGscNumbers
    ? {
        value: `${googleTelemetry.gscClicks!.toLocaleString()} clicks`,
        delta: `${googleTelemetry.gscImpressions!.toLocaleString()} impr`,
        subtitle: `GSC (${googleTelemetry.gscProperty ?? site.domain})${
          googleTelemetry.gscAvgPosition !== null ? ` · Pos ${googleTelemetry.gscAvgPosition}` : ''
        }`,
      }
    : techScore !== null && techScore !== undefined
    ? {
        value: `${techScore}/100`,
        delta: 'Tech SEO',
        subtitle:
          googleTelemetry.gscStatus === 'pending_property'
            ? 'Technical SEO score · Select GSC property'
            : 'Technical SEO score · GSC not connected',
      }
    : {
        value: 'Not measured',
        delta: 'Awaiting Crawl',
        subtitle: 'Run live crawl or connect GSC',
      };

  const localVisibility =
    googleTelemetry.gbpStatus === 'connected'
      ? {
          value: locationsCount > 0 ? `${locationsCount} loc` : 'Connected',
          delta: 'GBP Linked',
          subtitle: 'Google Business Profile connected',
        }
      : googleTelemetry.gbpStatus === 'pending_property'
      ? {
          value: 'Pending',
          delta: 'Select Location',
          subtitle: 'Choose GBP location in Integrations',
        }
      : googleTelemetry.gbpEligibility === 'approval_required'
      ? {
          value: 'Approval Req',
          delta: 'GBP Gated',
          subtitle: 'GBP API quota approval required',
        }
      : locationsCount > 0
      ? {
          value: `${locationsCount} tracked`,
          delta: 'GBP Unlinked',
          subtitle: 'Local URLs audited · GBP not connected',
        }
      : {
          value: 'Not connected',
          delta: 'Unlinked',
          subtitle: 'Connect Google Business Profile',
        };

  const platforms: PlatformShare[] = [
    {
      name: aiMentionPct !== null ? 'Gemini (Measured)' : 'Gemini',
      percent: aiMentionPct ?? 0,
      barColorClass: 'bg-[#19c37d]',
      measured: aiMentionPct !== null,
      statusLabel: aiMentionPct !== null ? 'Measured' : 'Not run',
      lastRunAt: latestAiRun?.run_at ?? null,
    },
    {
      name: 'ChatGPT',
      percent: 0,
      barColorClass: 'bg-[#4f8cff]',
      measured: false,
      statusLabel: 'Not configured',
      lastRunAt: null,
    },
    {
      name: 'Perplexity',
      percent: 0,
      barColorClass: 'bg-[#b17bfa]',
      measured: false,
      statusLabel: 'Not configured',
      lastRunAt: null,
    },
    {
      name: 'Claude',
      percent: 0,
      barColorClass: 'bg-[#d4a35b]',
      measured: false,
      statusLabel: 'Not configured',
      lastRunAt: null,
    },
  ];

  const competitorRows: CompetitorRow[] = [
    {
      domain: `${site.domain} (You)`,
      isSelf: true,
      google: hasGscNumbers
        ? `${googleTelemetry.gscClicks!.toLocaleString()} clicks`
        : hasCompletedCrawl
        ? `${latestJob!.pages_crawled} pages`
        : 'Not crawled',
      aiRate: aiMentionPct !== null ? `${aiMentionPct}%` : 'Not measured',
      local:
        googleTelemetry.gbpStatus === 'connected'
          ? 'Connected'
          : locationsCount > 0
          ? `${locationsCount} loc`
          : 'Not connected',
      schemaCoverage: hasCompletedCrawl ? 'Audited' : 'Not crawled',
      domainAuthority: 0,
      crawlStatus: hasCompletedCrawl ? 'completed' : 'not_crawled',
      lastCrawledAt: site.last_crawled_at,
      pagesCrawled: latestJob?.pages_crawled ?? 0,
    },
    ...competitors.map((c) => {
      const domainName = String(c.domain ?? '');
      const cleanDomain = domainName.toLowerCase().replace(/^www\./, '');
      const crawlStatus = (c.crawl_status ?? 'not_crawled') as CompetitorRow['crawlStatus'];
      const schemaCov =
        c.schema_coverage !== null && c.schema_coverage !== undefined
          ? `${Number(c.schema_coverage).toFixed(0)}%`
          : crawlStatus === 'completed'
          ? '0%'
          : 'Not crawled';

      return {
        id: c.id,
        domain: domainName,
        google:
          crawlStatus === 'completed'
            ? `${Number(c.pages_crawled ?? 0)} pages`
            : crawlStatus === 'failed'
            ? 'Failed'
            : 'Not crawled',
        aiRate: competitorAiMentionRates?.get(cleanDomain) ?? 'Not measured',
        local: 'Not measured',
        schemaCoverage: schemaCov,
        domainAuthority: 0,
        crawlStatus,
        lastCrawledAt: c.last_crawled_at ?? null,
        pagesCrawled: Number(c.pages_crawled ?? 0),
        indexablePages: Number(c.indexable_pages ?? 0),
        avgWordCount: c.avg_word_count ?? null,
        avgResponseTimeMs: c.avg_response_time_ms ?? null,
        titleCoveragePct: c.title_coverage_pct ?? null,
        metaDescriptionCoveragePct: c.meta_description_coverage_pct ?? null,
        h1CoveragePct: c.h1_coverage_pct ?? null,
        schemaTypes: Array.isArray(c.schema_types) ? c.schema_types : [],
        robotsFound: typeof c.robots_found === 'boolean' ? c.robots_found : null,
        sitemapFound: typeof c.sitemap_found === 'boolean' ? c.sitemap_found : null,
        lastError: c.last_error ?? null,
      };
    }),
  ];

  const rawCrawlCfg = (site.crawl_config_json ?? {}) as Record<string, unknown>;
  const crawlConfig: WebsiteCrawlConfig = {
    maxPages: Number(rawCrawlCfg.maxPages ?? 25),
    maxDepth: Number(rawCrawlCfg.maxDepth ?? 3),
    crawlFrequency:
      rawCrawlCfg.crawlFrequency === 'daily' || rawCrawlCfg.crawlFrequency === 'weekly'
        ? rawCrawlCfg.crawlFrequency
        : 'manual',
    respectRobotsTxt: rawCrawlCfg.respectRobotsTxt !== false,
    checkExternalLinks: rawCrawlCfg.checkExternalLinks !== false,
  };

  const mappedRecommendations: OverviewRecommendationSummary[] = topRecommendations.slice(0, 6).map((r) => ({
    id: r.id,
    title: r.title,
    severity: r.severity,
    effort: r.effort,
    status: r.status,
    estimatedImpact: r.estimated_impact,
    verificationStatus: r.verification_status,
  }));

  const mappedAutopilot: OverviewAutopilotSummary[] = recentAutopilotActions.slice(0, 5).map((a) => ({
    id: a.id,
    code: a.action_code,
    title: a.title,
    lifecycleState: a.lifecycle_state,
    category: a.category,
    targetUrl: a.target_url,
    updatedAt: a.updated_at,
  }));

  const safeDomain = String(site.domain ?? '');

  return {
    id: site.id,
    orgId: site.organization_id,
    domain: safeDomain,
    businessName: String(site.business_name ?? (safeDomain || 'Workspace')),
    industry: String(site.industry ?? 'General'),
    regionLabel: String(site.region_label ?? 'Global'),
    isLiveConnected: isLive,
    verificationStatus: site.verification_status ?? 'unverified',
    verificationMethod: site.verification_method ?? 'dns_txt',
    verificationToken: site.verification_token ?? null,
    verifiedAt: site.verified_at ?? null,
    verificationError: site.verification_error ?? null,
    crawlConfig,
    lastCrawledAt: site.last_crawled_at ?? null,
    latestCrawlJob: latestJob,
    crawlHistory: crawlJobs.slice(0, 12),
    lastAiRunAt: latestAiRun?.run_at ?? null,
    googleTelemetry,
    topRecommendations: mappedRecommendations,
    recentAutopilotActions: mappedAutopilot,
    kpis: {
      overallVisibility,
      technicalHealth: {
        value: techScore !== null && techScore !== undefined ? `${techScore}/100` : latestJob ? 'Not enough data' : 'Not Crawled',
        delta: latestJob ? `${latestJob.pages_crawled} crawled` : '0 crawled',
        subtitle: latestJob
          ? `${latestJob.critical_count} Critical · ${latestJob.high_count} High`
          : 'Run live crawl in SEO Engine',
      },
      aiMentionRate: {
        value: aiMentionPct !== null ? `${aiMentionPct}%` : 'Not measured',
        delta: latestAiRun ? `${latestAiRun.completed_prompts ?? 0} sampled` : '0 runs',
        subtitle: latestAiRun
          ? `Sampled via ${latestAiRun.provider} (GEO Engine)`
          : 'Run visibility sampling in GEO Engine',
      },
      citationCoverage: {
        value: citationsCount > 0 ? `${citationsCount}` : '0',
        delta: citationsCount > 0 ? 'Discovered URLs' : 'Not measured',
        subtitle:
          citationsCount > 0 ? 'Grounded & extracted AI citations' : 'Run AI sampling for citations',
      },
      localVisibility,
    },
    trends: buildRealTrends(crawlJobs, aiRuns),
    platforms,
    competitors: competitorRows,
    recentFindings: mapFindingsToOverviewItems(site, latestJob, siteFindings),
  };
}

function mapSupabaseUserToProfile(
  user: User,
  fullName?: string,
  initials?: string,
  role?: string,
  isPlatformAdmin = false
): UserProfile {
  const metaName =
    fullName ||
    (typeof user.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : '') ||
    user.email?.split('@')[0] ||
    'Citevy User';

  const normalizedRole =
    role === 'owner'
      ? 'Owner'
      : role === 'admin'
      ? 'Admin'
      : role === 'manager'
      ? 'Manager'
      : role === 'analyst'
      ? 'Analyst'
      : role === 'editor'
      ? 'Editor'
      : 'Viewer';

  return {
    id: user.id,
    name: metaName,
    email: user.email ?? '',
    initials: initials || buildInitials(metaName, user.email ?? ''),
    role: normalizedRole,
    isAuthenticated: true,
    authMode: user.app_metadata?.provider === 'google' ? 'oauth' : 'email',
    isPlatformAdmin,
  };
}

export function buildSamplePreviewWorkspace(supabaseConfigured: boolean): WorkspaceLoadResult {
  return {
    mode: 'sample-preview',
    isReadOnlySample: true,
    supabaseConfigured,
    needsOnboarding: false,
    user: {
      id: 'usr-sample-preview',
      name: 'Sample Preview',
      email: BRAND.previewUserEmail,
      initials: 'SP',
      role: 'Viewer',
      isAuthenticated: false,
      authMode: 'demo',
    },
    organizations: INITIAL_ORGANIZATIONS,
    websites: INITIAL_WEBSITES,
  };
}

function buildLoadErrorWorkspace(
  user: User,
  supabaseConfigured: boolean,
  loadError: string
): WorkspaceLoadResult {
  return {
    mode: 'authenticated',
    isReadOnlySample: false,
    supabaseConfigured,
    needsOnboarding: false,
    loadError,
    user: mapSupabaseUserToProfile(user),
    organizations: [],
    websites: [],
  };
}

export async function loadDashboardWorkspace(options: {
  allowSamplePreview: boolean;
}): Promise<WorkspaceLoadResult | null> {
  if (options.allowSamplePreview) {
    return buildSamplePreviewWorkspace(isSupabasePublicConfigured());
  }

  const { user, supabaseConfigured } = await getAuthenticatedServerUser();

  if (!user) {
    return null;
  }

  try {
    const supabase = await createSupabaseServerClient();
    if (!supabase) {
      return buildLoadErrorWorkspace(
        user,
        supabaseConfigured,
        'Unable to initialize your workspace database client. Please retry in a moment.'
      );
    }

    const { data: profileRow, error: profileErr } = await supabase
      .from('profiles')
      .select('full_name, avatar_initials')
      .eq('id', user.id)
      .maybeSingle();

    if (profileErr) {
      serverLog('warn', 'workspace.load_profile_warning', {
        userId: user.id,
        message: profileErr.message,
      });
    }

    const { data: memberships, error: memErr } = await supabase
      .from('organization_members')
      .select('role, organization_id, organizations(id, name, slug, plan_id, prompts_limit, pages_limit)')
      .eq('user_id', user.id)
      .eq('status', 'active');

    if (memErr) {
      serverLog('error', 'workspace.load_memberships_failed', {
        userId: user.id,
        message: memErr.message,
      });
      return buildLoadErrorWorkspace(
        user,
        supabaseConfigured,
        'Unable to verify your organization membership right now. Please retry or check your connection.'
      );
    }

    const orgs: Organization[] = [];
    const seenOrgIds = new Set<string>();
    const missingOrgIds: string[] = [];
    let primaryRole = 'owner';

    const pushOrgRow = (org: DbOrgRow) => {
      if (!org?.id || seenOrgIds.has(org.id)) return;
      seenOrgIds.add(org.id);
      const plan = mapPlanMeta(org.plan_id ?? 'free');
      orgs.push({
        id: org.id,
        name: org.name || 'Workspace',
        slug: org.slug || 'workspace',
        planId: plan.planId,
        planName: plan.planName,
        planPrice: plan.planPrice,
        promptsUsed: 0,
        promptsLimit: Number(org.prompts_limit ?? 25),
        pagesCrawled: 0,
        pagesLimit: Number(org.pages_limit ?? 100),
      });
    };

    if (memberships && memberships.length > 0) {
      primaryRole = String(memberships[0].role ?? 'owner');
      for (const m of memberships) {
        const orgRaw = Array.isArray(m.organizations) ? m.organizations[0] : m.organizations;
        const org = orgRaw as DbOrgRow | null;
        if (org?.id) {
          pushOrgRow(org);
        } else if (m.organization_id) {
          missingOrgIds.push(String(m.organization_id));
        }
      }
    }

    if (missingOrgIds.length > 0) {
      const { data: fallbackOrgs, error: orgFallbackErr } = await supabase
        .from('organizations')
        .select('id, name, slug, plan_id, prompts_limit, pages_limit')
        .in('id', Array.from(new Set(missingOrgIds)));

      if (orgFallbackErr) {
        serverLog('warn', 'workspace.load_org_fallback_failed', {
          userId: user.id,
          message: orgFallbackErr.message,
        });
      }

      for (const row of (fallbackOrgs ?? []) as DbOrgRow[]) {
        pushOrgRow(row);
      }

      if (orgs.length === 0 && orgFallbackErr) {
        return buildLoadErrorWorkspace(
          user,
          supabaseConfigured,
          'Your organization records could not be loaded cleanly. Please retry.'
        );
      }
    }

    const orgIds = orgs.map((o) => o.id);
    let websiteRows: DbWebsiteRow[] = [];
    let competitorRows: DbCompetitorRow[] = [];
    let crawlJobRows: DbCrawlJobRow[] = [];
    let findingRows: DbFindingRow[] = [];
    let aiRunRows: DbAiRunRow[] = [];
    let oauthConnRows: DbOAuthConnRow[] = [];
    let googleSnapshotRows: DbGoogleSnapshotRow[] = [];
    const citationCountBySite = new Map<string, number>();
    const locationsCountBySite = new Map<string, number>();
    const compAiRatesBySite = new Map<string, Map<string, string>>();

    let recRows: DbRecommendationSummaryRow[] = [];
    let autopilotRows: DbAutopilotSummaryRow[] = [];

    if (orgIds.length > 0) {
      const currentPeriod = new Date().toISOString().slice(0, 7);
      const { data: usageData, error: usageErr } = await supabase
        .from('usage_records')
        .select('organization_id, metric, quantity')
        .in('organization_id', orgIds)
        .in('metric', ['pages_crawled', 'ai_prompts'])
        .eq('period_month', currentPeriod);

      if (usageErr) {
        serverLog('warn', 'workspace.load_usage_warning', {
          userId: user.id,
          message: usageErr.message,
        });
      }

      if (usageData) {
        const pagesSumByOrg = new Map<string, number>();
        const promptsSumByOrg = new Map<string, number>();
        for (const row of usageData) {
          const oid = String(row.organization_id);
          const qty = Number(row.quantity ?? 0);
          if (row.metric === 'pages_crawled') {
            pagesSumByOrg.set(oid, (pagesSumByOrg.get(oid) ?? 0) + qty);
          } else if (row.metric === 'ai_prompts') {
            promptsSumByOrg.set(oid, (promptsSumByOrg.get(oid) ?? 0) + qty);
          }
        }
        for (const org of orgs) {
          org.pagesCrawled = pagesSumByOrg.get(org.id) ?? 0;
          org.promptsUsed = promptsSumByOrg.get(org.id) ?? 0;
        }
      }

      const { data: sitesData, error: sitesErr } = await supabase
        .from('websites')
        .select(
          'id, organization_id, domain, business_name, industry, region_label, data_mode, last_crawled_at, verification_token, verification_method, verification_status, verified_at, verification_error, crawl_config_json'
        )
        .in('organization_id', orgIds)
        .order('created_at', { ascending: false });

      if (sitesErr) {
        serverLog('warn', 'workspace.load_websites_extended_fallback', {
          userId: user.id,
          message: sitesErr.message,
        });
        const { data: fallbackSitesData, error: fallbackSitesErr } = await supabase
          .from('websites')
          .select('id, organization_id, domain, business_name, industry, region_label, data_mode, last_crawled_at')
          .in('organization_id', orgIds)
          .order('created_at', { ascending: false });

        if (fallbackSitesErr) {
          serverLog('error', 'workspace.load_websites_failed', {
            userId: user.id,
            message: fallbackSitesErr.message,
          });
          return buildLoadErrorWorkspace(
            user,
            supabaseConfigured,
            'Unable to load your workspace websites right now. Please retry.'
          );
        }

        websiteRows = (fallbackSitesData ?? []) as DbWebsiteRow[];
      } else {
        websiteRows = (sitesData ?? []) as DbWebsiteRow[];
      }

      if (websiteRows.length > 0) {
        const siteIds = websiteRows.map((s) => s.id);
        const [
          compRes,
          jobsRes,
          findingsRes,
          runsRes,
          citationsRes,
          oauthRes,
          snapshotsRes,
          aiRespRes,
          locationsRes,
          recsRes,
          apRes,
        ] = await Promise.all([
          supabase.from('competitors').select('*').in('website_id', siteIds),
          supabase
            .from('crawl_jobs')
            .select(
              'id, website_id, status, pages_discovered, pages_crawled, pages_queued, pages_failed, errors_count, duration_ms, technical_score, previous_score, category_scores_json, status_distribution_json, critical_count, high_count, medium_count, low_count, robots_summary, sitemap_summary, error_message, started_at, completed_at, created_at'
            )
            .in('website_id', siteIds)
            .order('created_at', { ascending: false })
            .limit(60),
          supabase
            .from('seo_findings')
            .select('id, website_id, severity, category, title, affected_url, status')
            .in('website_id', siteIds)
            .eq('status', 'open')
            .order('detected_at', { ascending: false })
            .limit(60),
          supabase
            .from('ai_visibility_runs')
            .select('website_id, brand_mention_rate, completed_prompts, provider, status, run_at')
            .in('website_id', siteIds)
            .eq('status', 'completed')
            .order('run_at', { ascending: false })
            .limit(60),
          supabase.from('ai_citation_sources').select('website_id').in('website_id', siteIds).limit(500),
          supabase
            .from('oauth_connections')
            .select('website_id, service, status, eligibility_status, selected_property, last_synced_at')
            .in('website_id', siteIds),
          supabase
            .from('google_telemetry_snapshots')
            .select('website_id, service, summary_json, retrieved_at')
            .in('website_id', siteIds)
            .order('retrieved_at', { ascending: false })
            .limit(60),
          supabase
            .from('ai_visibility_responses')
            .select('website_id, competitor_mentions_json')
            .in('website_id', siteIds)
            .eq('analysis_status', 'completed')
            .order('sampled_at', { ascending: false })
            .limit(200),
          supabase.from('business_locations').select('website_id').in('website_id', siteIds),
          supabase
            .from('recommendations')
            .select('id, website_id, title, severity, effort, status, estimated_impact, verification_status')
            .in('website_id', siteIds)
            .order('created_at', { ascending: false })
            .limit(40),
          supabase
            .from('autopilot_actions')
            .select('id, website_id, action_code, title, lifecycle_state, category, target_url, updated_at')
            .in('website_id', siteIds)
            .order('updated_at', { ascending: false })
            .limit(40),
        ]);

        const optionalQueries: Array<[string, { error?: { message: string } | null }]> = [
          ['competitors', compRes],
          ['crawl_jobs', jobsRes],
          ['seo_findings', findingsRes],
          ['ai_visibility_runs', runsRes],
          ['ai_citation_sources', citationsRes],
          ['oauth_connections', oauthRes],
          ['google_telemetry_snapshots', snapshotsRes],
          ['ai_visibility_responses', aiRespRes],
          ['business_locations', locationsRes],
          ['recommendations', recsRes],
          ['autopilot_actions', apRes],
        ];
        for (const [tableName, queryRes] of optionalQueries) {
          if (queryRes.error) {
            serverLog('warn', 'workspace.load_telemetry_warning', {
              userId: user.id,
              table: tableName,
              message: queryRes.error.message,
            });
          }
        }

        competitorRows = (compRes.data ?? []) as DbCompetitorRow[];
        crawlJobRows = (jobsRes.data ?? []) as DbCrawlJobRow[];
        findingRows = (findingsRes.data ?? []) as DbFindingRow[];
        aiRunRows = (runsRes.data ?? []) as DbAiRunRow[];
        oauthConnRows = (oauthRes.data ?? []) as DbOAuthConnRow[];
        googleSnapshotRows = (snapshotsRes.data ?? []) as DbGoogleSnapshotRow[];
        recRows = (recsRes.data ?? []) as DbRecommendationSummaryRow[];
        autopilotRows = (apRes.data ?? []) as DbAutopilotSummaryRow[];

        for (const cit of citationsRes.data ?? []) {
          const wid = String(cit.website_id);
          citationCountBySite.set(wid, (citationCountBySite.get(wid) ?? 0) + 1);
        }
        for (const loc of locationsRes.data ?? []) {
          const wid = String(loc.website_id);
          locationsCountBySite.set(wid, (locationsCountBySite.get(wid) ?? 0) + 1);
        }

        // Compute per-site AI mention rates for competitors
        const totalsBySite = new Map<string, number>();
        const mentionsBySiteDomain = new Map<string, Map<string, number>>();
        for (const resp of aiRespRes.data ?? []) {
          const wid = String(resp.website_id);
          totalsBySite.set(wid, (totalsBySite.get(wid) ?? 0) + 1);
          const list = Array.isArray(resp.competitor_mentions_json) ? resp.competitor_mentions_json : [];
          const seen = new Set<string>();
          let siteMap = mentionsBySiteDomain.get(wid);
          if (!siteMap) {
            siteMap = new Map<string, number>();
            mentionsBySiteDomain.set(wid, siteMap);
          }
          for (const item of list) {
            const dom = String((item as Record<string, unknown>)?.domain ?? '')
              .toLowerCase()
              .replace(/^www\./, '');
            const cnt = Number((item as Record<string, unknown>)?.mentionCount ?? 0);
            if (dom && cnt > 0 && !seen.has(dom)) {
              seen.add(dom);
              siteMap.set(dom, (siteMap.get(dom) ?? 0) + 1);
            }
          }
        }

        for (const [wid, total] of totalsBySite.entries()) {
          if (total <= 0) continue;
          const rateMap = new Map<string, string>();
          const siteMap = mentionsBySiteDomain.get(wid);
          if (siteMap) {
            for (const [dom, cnt] of siteMap.entries()) {
              rateMap.set(dom, `${Math.round((cnt / total) * 100)}%`);
            }
          }
          compAiRatesBySite.set(wid, rateMap);
        }
      }
    }

    const websites: WebsiteProfile[] = websiteRows.map((site) =>
      buildWebsiteDto({
        site,
        competitors: competitorRows.filter((c) => c.website_id === site.id),
        crawlJobs: crawlJobRows.filter((j) => j.website_id === site.id),
        siteFindings: findingRows.filter((f) => f.website_id === site.id),
        aiRuns: aiRunRows.filter((r) => r.website_id === site.id),
        citationsCount: citationCountBySite.get(site.id) ?? 0,
        oauthConns: oauthConnRows.filter((o) => o.website_id === site.id),
        googleSnapshots: googleSnapshotRows.filter((s) => s.website_id === site.id),
        competitorAiMentionRates: compAiRatesBySite.get(site.id),
        locationsCount: locationsCountBySite.get(site.id) ?? 0,
        topRecommendations: recRows.filter((r) => r.website_id === site.id),
        recentAutopilotActions: autopilotRows.filter((a) => a.website_id === site.id),
      })
    );

    let platformAdmin = false;
    try {
      platformAdmin = await isPlatformAdminUser(supabase, user);
    } catch (adminErr) {
      serverLog('warn', 'workspace.load_admin_flag_warning', {
        userId: user.id,
        message: adminErr instanceof Error ? adminErr.message : 'Unable to check admin status',
      });
    }

    return {
      mode: 'authenticated',
      isReadOnlySample: false,
      supabaseConfigured: true,
      needsOnboarding: orgs.length === 0 || websites.length === 0,
      user: mapSupabaseUserToProfile(
        user,
        profileRow?.full_name,
        profileRow?.avatar_initials,
        primaryRole,
        platformAdmin
      ),
      organizations: orgs,
      websites,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected workspace loader error';
    serverLog('error', 'workspace.load_unexpected_error', {
      userId: user.id,
      message,
    });
    return buildLoadErrorWorkspace(
      user,
      supabaseConfigured,
      'An unexpected error occurred while loading your workspace. Please retry.'
    );
  }
}
