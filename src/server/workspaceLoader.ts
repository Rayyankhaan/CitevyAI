import { BRAND } from '@/src/config/brand';
import type { User } from '@supabase/supabase-js';
import { INITIAL_ORGANIZATIONS, INITIAL_WEBSITES } from '@/src/data/mockData';
import { createSupabaseServerClient, getAuthenticatedServerUser } from '@/src/lib/supabase/server';
import {
  CompetitorRow,
  FindingItem,
  LiveCrawlJobSummary,
  Organization,
  PlanTierId,
  UserProfile,
  WebsiteProfile,
} from '@/src/types/rankpilot';
import { isPlatformAdminUser } from './authContext';
import { serverLog } from './logger';

export interface WorkspaceLoadResult {
  mode: 'authenticated' | 'sample-preview';
  isReadOnlySample: boolean;
  supabaseConfigured: boolean;
  needsOnboarding: boolean;
  user: UserProfile;
  organizations: Organization[];
  websites: WebsiteProfile[];
}

interface DbOrgRow {
  id: string;
  name: string;
  slug: string;
  plan_id: string;
  prompts_limit: number;
  pages_limit: number;
}

interface DbWebsiteRow {
  id: string;
  organization_id: string;
  domain: string;
  business_name: string;
  industry: string;
  region_label: string;
  data_mode: 'sample' | 'live';
  last_crawled_at: string | null;
}

interface DbCompetitorRow {
  website_id: string;
  domain: string;
}

interface DbCrawlJobRow extends LiveCrawlJobSummary {
  website_id: string;
}

interface DbFindingRow {
  id: string;
  website_id: string;
  severity: string;
  category: string;
  title: string;
  affected_url: string | null;
  status: string;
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
  return (email.slice(0, 2) || 'RP').toUpperCase();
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

function buildWebsiteDto(
  site: DbWebsiteRow,
  competitors: DbCompetitorRow[],
  latestJob: DbCrawlJobRow | null,
  siteFindings: DbFindingRow[],
  latestAiRun: {
    brand_mention_rate: number | null;
    completed_prompts: number | null;
    provider: string;
  } | null,
  citationsCount: number
): WebsiteProfile {
  const template = INITIAL_WEBSITES[0];
  const hasCompletedCrawl = Boolean(latestJob && latestJob.status === 'completed');
  const hasAiRun = Boolean(latestAiRun && (latestAiRun.completed_prompts ?? 0) > 0);
  const isLive = site.data_mode === 'live' || hasCompletedCrawl || hasAiRun;
  const techScore = latestJob?.technical_score;
  const aiMentionPct =
    latestAiRun && typeof latestAiRun.brand_mention_rate === 'number'
      ? Number(latestAiRun.brand_mention_rate)
      : null;

  const competitorRows: CompetitorRow[] = [
    {
      domain: `${site.domain} (You)`,
      isSelf: true,
      google: 'Pending',
      aiRate: aiMentionPct !== null ? `${aiMentionPct}%` : 'Pending',
      local: 'Pending',
      schemaCoverage: 'Pending',
      domainAuthority: 0,
    },
    ...competitors.map((c) => ({
      domain: c.domain,
      google: 'Pending',
      aiRate: 'Pending',
      local: 'Pending',
      schemaCoverage: 'Pending',
      domainAuthority: 0,
    })),
  ];

  return {
    id: site.id,
    orgId: site.organization_id,
    domain: site.domain,
    businessName: site.business_name,
    industry: site.industry,
    regionLabel: site.region_label,
    isLiveConnected: isLive,
    lastCrawledAt: site.last_crawled_at,
    latestCrawlJob: latestJob,
    kpis: {
      overallVisibility: {
        value: techScore !== null && techScore !== undefined ? `${techScore}/100` : 'Pending',
        delta: hasCompletedCrawl ? 'Tech SEO' : 'Awaiting Crawl',
        subtitle: hasCompletedCrawl
          ? 'Technical SEO score • Search Console pending'
          : 'Run crawl • GSC telemetry pending',
      },
      technicalHealth: {
        value: techScore !== null && techScore !== undefined ? `${techScore}/100` : 'Not Crawled',
        delta: latestJob
          ? `${latestJob.pages_crawled} crawled`
          : '0 crawled',
        subtitle: latestJob
          ? `${latestJob.critical_count} Critical · ${latestJob.high_count} High`
          : 'Run live crawl in SEO Engine',
      },
      aiMentionRate: {
        value: aiMentionPct !== null ? `${aiMentionPct}%` : 'Pending',
        delta: latestAiRun
          ? `${latestAiRun.completed_prompts ?? 0} sampled`
          : '0 runs',
        subtitle: latestAiRun
          ? `Sampled via ${latestAiRun.provider} (GEO Engine)`
          : 'Run visibility sampling in GEO Engine',
      },
      citationCoverage: {
        value: citationsCount > 0 ? `${citationsCount}` : '0',
        delta: citationsCount > 0 ? 'Discovered URLs' : 'Pending',
        subtitle: citationsCount > 0 ? 'Grounded & extracted AI citations' : 'Run AI sampling for citations',
      },
      localVisibility: {
        value: 'Pending',
        delta: 'Unlinked',
        subtitle: 'GBP OAuth Pending',
      },
    },
    trends: template.trends,
    platforms:
      aiMentionPct !== null
        ? [
            { name: 'Gemini (Sampled)', percent: aiMentionPct, barColorClass: 'bg-accent-primary' },
            { name: 'ChatGPT', percent: 0, barColorClass: 'bg-[#4f8cff]' },
            { name: 'Perplexity', percent: 0, barColorClass: 'bg-[#b17bfa]' },
            { name: 'Claude', percent: 0, barColorClass: 'bg-[#d4a35b]' },
          ]
        : template.platforms,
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

export async function loadDashboardWorkspace(options: {
  allowSamplePreview: boolean;
}): Promise<WorkspaceLoadResult | null> {
  const { user, supabaseConfigured } = await getAuthenticatedServerUser();

  if (!user) {
    if (!options.allowSamplePreview) {
      return null;
    }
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

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return null;
  }

  const { data: profileRow } = await supabase
    .from('profiles')
    .select('full_name, avatar_initials')
    .eq('id', user.id)
    .maybeSingle();

  const { data: memberships, error: memErr } = await supabase
    .from('organization_members')
    .select('role, organization_id, organizations(id, name, slug, plan_id, prompts_limit, pages_limit)')
    .eq('user_id', user.id)
    .eq('status', 'active');

  if (memErr) {
    serverLog('error', 'workspace.load_memberships_failed', { userId: user.id, message: memErr.message });
  }

  const orgs: Organization[] = [];
  let primaryRole = 'owner';

  if (memberships && memberships.length > 0) {
    primaryRole = String(memberships[0].role ?? 'owner');
    for (const m of memberships) {
      const orgRaw = Array.isArray(m.organizations) ? m.organizations[0] : m.organizations;
      const org = orgRaw as DbOrgRow | null;
      if (org) {
        const plan = mapPlanMeta(org.plan_id);
        orgs.push({
          id: org.id,
          name: org.name,
          slug: org.slug,
          planId: plan.planId,
          planName: plan.planName,
          planPrice: plan.planPrice,
          promptsUsed: 0,
          promptsLimit: org.prompts_limit,
          pagesCrawled: 0,
          pagesLimit: org.pages_limit,
        });
      }
    }
  }

  const orgIds = orgs.map((o) => o.id);
  let websiteRows: DbWebsiteRow[] = [];
  let competitorRows: DbCompetitorRow[] = [];
  let crawlJobRows: DbCrawlJobRow[] = [];
  let findingRows: DbFindingRow[] = [];
  let aiRunRows: Array<{
    website_id: string;
    brand_mention_rate: number | null;
    completed_prompts: number | null;
    provider: string;
  }> = [];
  let citationCountBySite = new Map<string, number>();

  if (orgIds.length > 0) {
    // Load monthly usage for pages_crawled & ai_prompts
    const currentPeriod = new Date().toISOString().slice(0, 7);
    const { data: usageData } = await supabase
      .from('usage_records')
      .select('organization_id, metric, quantity')
      .in('organization_id', orgIds)
      .in('metric', ['pages_crawled', 'ai_prompts'])
      .eq('period_month', currentPeriod);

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

    const { data: sitesData } = await supabase
      .from('websites')
      .select('id, organization_id, domain, business_name, industry, region_label, data_mode, last_crawled_at')
      .in('organization_id', orgIds)
      .order('created_at', { ascending: false });

    websiteRows = (sitesData ?? []) as DbWebsiteRow[];

    if (websiteRows.length > 0) {
      const siteIds = websiteRows.map((s) => s.id);
      const [{ data: compData }, { data: jobsData }, { data: findingsData }, { data: runsData }, { data: citationsData }] =
        await Promise.all([
          supabase.from('competitors').select('website_id, domain').in('website_id', siteIds),
          supabase
            .from('crawl_jobs')
            .select(
              'id, website_id, status, pages_discovered, pages_crawled, pages_queued, errors_count, technical_score, critical_count, high_count, medium_count, low_count, robots_summary, sitemap_summary, error_message, started_at, completed_at, created_at'
            )
            .in('website_id', siteIds)
            .order('created_at', { ascending: false })
            .limit(30),
          supabase
            .from('seo_findings')
            .select('id, website_id, severity, category, title, affected_url, status')
            .in('website_id', siteIds)
            .eq('status', 'open')
            .order('detected_at', { ascending: false })
            .limit(40),
          supabase
            .from('ai_visibility_runs')
            .select('website_id, brand_mention_rate, completed_prompts, provider, status')
            .in('website_id', siteIds)
            .eq('status', 'completed')
            .order('run_at', { ascending: false })
            .limit(30),
          supabase
            .from('ai_citation_sources')
            .select('website_id')
            .in('website_id', siteIds)
            .limit(500),
        ]);

      competitorRows = (compData ?? []) as DbCompetitorRow[];
      crawlJobRows = (jobsData ?? []) as DbCrawlJobRow[];
      findingRows = (findingsData ?? []) as DbFindingRow[];
      aiRunRows = (runsData ?? []) as typeof aiRunRows;
      for (const cit of citationsData ?? []) {
        const wid = String(cit.website_id);
        citationCountBySite.set(wid, (citationCountBySite.get(wid) ?? 0) + 1);
      }
    }
  }

  const websites: WebsiteProfile[] = websiteRows.map((site) => {
    const latestJob = crawlJobRows.find((j) => j.website_id === site.id) ?? null;
    const siteFindings = findingRows.filter((f) => f.website_id === site.id);
    const latestAiRun = aiRunRows.find((r) => r.website_id === site.id) ?? null;
    const citCount = citationCountBySite.get(site.id) ?? 0;
    return buildWebsiteDto(
      site,
      competitorRows.filter((c) => c.website_id === site.id),
      latestJob,
      siteFindings,
      latestAiRun,
      citCount
    );
  });

  const platformAdmin = await isPlatformAdminUser(supabase, user);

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
}
