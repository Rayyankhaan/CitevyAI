import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  getAuthenticatedServerUserMock,
  createSupabaseServerClientMock,
  isPlatformAdminUserMock,
  redirectMock,
} = vi.hoisted(() => ({
  getAuthenticatedServerUserMock: vi.fn(),
  createSupabaseServerClientMock: vi.fn(),
  isPlatformAdminUserMock: vi.fn(),
  redirectMock: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
}));

vi.mock('next/navigation', () => ({
  redirect: redirectMock,
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock('@/src/lib/supabase/server', () => ({
  getAuthenticatedServerUser: getAuthenticatedServerUserMock,
  createSupabaseServerClient: createSupabaseServerClientMock,
}));

vi.mock('@/src/server/authContext', async () => {
  const actual = await vi.importActual<typeof import('@/src/server/authContext')>(
    '@/src/server/authContext'
  );
  return {
    ...actual,
    isPlatformAdminUser: isPlatformAdminUserMock,
  };
});

import DashboardPage from '@/app/dashboard/page';
import { DashboardShell } from '@/src/components/DashboardShell';
import { OverviewView } from '@/src/components/OverviewView';
import { INITIAL_WEBSITES } from '@/src/data/mockData';
import { loadDashboardWorkspace, type WorkspaceLoadResult } from '@/src/server/workspaceLoader';

type QueryResult = { data: unknown; error: { message: string } | null };

function makeChain(resolver: (ctx: { table: string; columns: string }) => QueryResult, table: string) {
  let columns = '*';
  const chain: Record<string, unknown> = {
    select: (cols = '*') => {
      columns = cols;
      return chain;
    },
    eq: () => chain,
    in: () => chain,
    order: () => chain,
    limit: () => chain,
    maybeSingle: async () => resolver({ table, columns }),
    then: (onFulfilled: (value: QueryResult) => unknown, onRejected?: (reason: unknown) => unknown) =>
      Promise.resolve(resolver({ table, columns })).then(onFulfilled, onRejected),
  };
  return chain;
}

const TEST_USER = {
  id: 'user-test-1',
  email: 'founder@citevy.test',
  user_metadata: { full_name: 'Maya Rao' },
  app_metadata: { provider: 'google' },
};

describe('Dashboard Resilience & Blank-Page Prevention', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    isPlatformAdminUserMock.mockResolvedValue(false);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('always returns read-only Sample Preview when allowSamplePreview is true', async () => {
    const workspace = await loadDashboardWorkspace({ allowSamplePreview: true });
    expect(workspace).not.toBeNull();
    expect(workspace?.mode).toBe('sample-preview');
    expect(workspace?.isReadOnlySample).toBe(true);
    expect(workspace?.needsOnboarding).toBe(false);
    expect(workspace?.organizations.length).toBeGreaterThan(0);
    expect(workspace?.websites.length).toBeGreaterThan(0);
    expect(getAuthenticatedServerUserMock).not.toHaveBeenCalled();
  });

  it('returns null when unauthenticated and sample preview is disabled', async () => {
    getAuthenticatedServerUserMock.mockResolvedValue({ user: null, supabaseConfigured: true });
    const workspace = await loadDashboardWorkspace({ allowSamplePreview: false });
    expect(workspace).toBeNull();
  });

  it('recovers via core 0001 website query when extended 0010 columns fail (no onboarding loop)', async () => {
    getAuthenticatedServerUserMock.mockResolvedValue({ user: TEST_USER, supabaseConfigured: true });

    createSupabaseServerClientMock.mockResolvedValue({
      from: (table: string) =>
        makeChain(({ columns }) => {
          if (table === 'profiles') {
            return { data: { full_name: 'Maya Rao', avatar_initials: 'MR' }, error: null };
          }
          if (table === 'organization_members') {
            return {
              data: [
                {
                  role: 'owner',
                  organization_id: 'org-1',
                  organizations: {
                    id: 'org-1',
                    name: 'Citevy Test Org',
                    slug: 'citevy-test',
                    plan_id: 'growth',
                    prompts_limit: 250,
                    pages_limit: 2500,
                  },
                },
              ],
              error: null,
            };
          }
          if (table === 'websites') {
            if (columns.includes('verification_token')) {
              return {
                data: null,
                error: { message: 'column websites.verification_token does not exist' },
              };
            }
            return {
              data: [
                {
                  id: 'site-1',
                  organization_id: 'org-1',
                  domain: 'citevy.test',
                  business_name: 'Citevy Test',
                  industry: 'SaaS',
                  region_label: 'Global',
                  data_mode: 'live',
                  last_crawled_at: null,
                },
              ],
              error: null,
            };
          }
          return { data: [], error: null };
        }, table),
    });

    const workspace = await loadDashboardWorkspace({ allowSamplePreview: false });
    expect(workspace).not.toBeNull();
    expect(workspace?.loadError).toBeUndefined();
    expect(workspace?.needsOnboarding).toBe(false);
    expect(workspace?.organizations).toHaveLength(1);
    expect(workspace?.websites).toHaveLength(1);
    expect(workspace?.websites[0]?.domain).toBe('citevy.test');
  });

  it('recovers when nested organization_members -> organizations join returns null', async () => {
    getAuthenticatedServerUserMock.mockResolvedValue({ user: TEST_USER, supabaseConfigured: true });

    createSupabaseServerClientMock.mockResolvedValue({
      from: (table: string) =>
        makeChain(() => {
          if (table === 'organization_members') {
            return {
              data: [{ role: 'owner', organization_id: 'org-fallback', organizations: null }],
              error: null,
            };
          }
          if (table === 'organizations') {
            return {
              data: [
                {
                  id: 'org-fallback',
                  name: 'Recovered Org',
                  slug: 'recovered-org',
                  plan_id: 'free',
                  prompts_limit: 25,
                  pages_limit: 100,
                },
              ],
              error: null,
            };
          }
          if (table === 'websites') {
            return {
              data: [
                {
                  id: 'site-fb',
                  organization_id: 'org-fallback',
                  domain: 'recovered.test',
                  business_name: 'Recovered Brand',
                  industry: 'Software',
                  region_label: 'US',
                  data_mode: 'live',
                  last_crawled_at: null,
                },
              ],
              error: null,
            };
          }
          return { data: [], error: null };
        }, table),
    });

    const workspace = await loadDashboardWorkspace({ allowSamplePreview: false });
    expect(workspace?.needsOnboarding).toBe(false);
    expect(workspace?.organizations[0]?.name).toBe('Recovered Org');
    expect(workspace?.websites[0]?.domain).toBe('recovered.test');
  });

  it('returns loadError instead of throwing or bouncing to onboarding on membership query errors', async () => {
    getAuthenticatedServerUserMock.mockResolvedValue({ user: TEST_USER, supabaseConfigured: true });

    createSupabaseServerClientMock.mockResolvedValue({
      from: (table: string) =>
        makeChain(() => {
          if (table === 'organization_members') {
            return { data: null, error: { message: 'RLS policy recursion error' } };
          }
          return { data: [], error: null };
        }, table),
    });

    const workspace = await loadDashboardWorkspace({ allowSamplePreview: false });
    expect(workspace).not.toBeNull();
    expect(workspace?.needsOnboarding).toBe(false);
    expect(workspace?.loadError).toBeTruthy();
    expect(workspace?.loadError).not.toContain('RLS policy recursion error');
  });

  it('renders Workspace Recovery UI instead of returning null when organizations or websites are missing', () => {
    const emptyWorkspace: WorkspaceLoadResult = {
      mode: 'authenticated',
      isReadOnlySample: false,
      supabaseConfigured: true,
      needsOnboarding: false,
      loadError: 'Unable to load workspace records cleanly.',
      user: {
        id: 'user-test-1',
        name: 'Maya Rao',
        email: 'founder@citevy.test',
        initials: 'MR',
        role: 'Owner',
        isAuthenticated: true,
        authMode: 'oauth',
      },
      organizations: [],
      websites: [],
    };

    const html = renderToStaticMarkup(React.createElement(DashboardShell, { workspace: emptyWorkspace }));
    expect(html).toContain('Workspace Recovery');
    expect(html).toContain('Retry Dashboard');
    expect(html).toContain('Complete Workspace Setup');
    expect(html).toContain('Open Sample Preview');
  });

  it('renders OverviewView safely even when crawl JSONB or platform fields contain unexpected values', () => {
    const baseSite = structuredClone(INITIAL_WEBSITES[0]);
    baseSite.latestCrawlJob = {
      id: 'job-1',
      status: 'completed',
      pages_discovered: 12,
      pages_crawled: 12,
      pages_queued: 0,
      pages_failed: 0,
      errors_count: 0,
      duration_ms: 1200,
      technical_score: 84,
      previous_score: 80,
      category_scores_json: {
        indexability: 92,
        corrupted: { nested: 'object-not-a-number' },
      } as unknown as NonNullable<typeof baseSite.latestCrawlJob>['category_scores_json'],
      status_distribution_json: {
        status2xx: 12,
        status3xx: 0,
        status4xx: 0,
        status5xx: 0,
        transportError: 0,
        blockedByRobots: 0,
      },
      critical_count: 0,
      high_count: 1,
      medium_count: 2,
      low_count: 3,
      robots_summary: undefined,
      sitemap_summary: undefined,
      error_message: null,
      started_at: null,
      completed_at: null,
      created_at: '2026-12-01T10:00:00Z',
    };
    baseSite.recentAutopilotActions = [
      {
        id: 'ap-1',
        code: 'AP-01',
        title: 'Update meta description',
        lifecycleState: undefined as unknown as string,
        category: 'Meta',
        targetUrl: null,
        updatedAt: '2026-12-01T10:00:00Z',
      },
    ];

    const html = renderToStaticMarkup(
      React.createElement(OverviewView, {
        site: baseSite,
        userName: '',
        isReadOnlySample: false,
        awaitingApprovalCount: 1,
        searchQuery: '',
        onNavigate: () => {},
        onNotify: () => {},
      })
    );

    const normalizedHtml = html.replace(/<!--.*?-->/g, '');
    expect(normalizedHtml).toContain('SEO Growth Operating System');
    expect(normalizedHtml).toContain('Hello, there.');
    expect(normalizedHtml).toContain('AUTOPILOT EXECUTION');
    expect(normalizedHtml).toContain('Update meta description');
    expect(normalizedHtml).toContain('unknown');
    expect(normalizedHtml).toContain('Indexability');
  });

  it('renders Workspace Recovery directly from DashboardPage on database failure instead of bouncing to onboarding', async () => {
    getAuthenticatedServerUserMock.mockResolvedValue({ user: TEST_USER, supabaseConfigured: true });

    createSupabaseServerClientMock.mockResolvedValue({
      from: (table: string) =>
        makeChain(() => {
          if (table === 'organization_members') {
            return { data: null, error: { message: 'connection terminated unexpectedly' } };
          }
          return { data: [], error: null };
        }, table),
    });

    const pageElement = await DashboardPage({ searchParams: Promise.resolve({}) });
    expect(redirectMock).not.toHaveBeenCalled();

    const html = renderToStaticMarkup(pageElement);
    expect(html).toContain('Workspace Recovery');
    expect(html).toContain('Could not load your workspace records');
    expect(html).toContain('Retry Dashboard');
  });
});
