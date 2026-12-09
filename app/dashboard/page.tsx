import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { DashboardShell } from '@/src/components/DashboardShell';
import { loadDashboardWorkspace } from '@/src/server/workspaceLoader';
import type { NavSectionId } from '@/src/types/rankpilot';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Command Center',
  description: 'Monitor SEO, AEO, GEO, AIO, Local SEO, and governed AutoPilot in Citevy AI.',
};

const VALID_SECTIONS = new Set<NavSectionId>([
  'overview',
  'seo-engine',
  'seo-strategy',
  'search-intelligence',
  'landing-intelligence',
  'aeo-engine',
  'geo-engine',
  'aio-engine',
  'local-seo',
  'competitors',
  'content-studio',
  'autopilot',
  'citations',
  'crawler-auditor',
  'reports',
  'integrations',
  'agency',
  'developer-api',
  'notifications',
  'billing',
  'settings',
  'playground',
  'automation-map',
  'admin',
]);

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ preview?: string; section?: string; site?: string }>;
}) {
  const params = await searchParams;
  const allowSamplePreview = params.preview === 'sample';

  const workspace = await loadDashboardWorkspace({ allowSamplePreview });

  const initialSection: NavSectionId =
    params.section && VALID_SECTIONS.has(params.section as NavSectionId)
      ? (params.section as NavSectionId)
      : 'overview';

  if (!workspace) {
    const nextSearch = new URLSearchParams();
    if (params.section && VALID_SECTIONS.has(params.section as NavSectionId)) {
      nextSearch.set('section', params.section);
    }
    if (params.site) {
      nextSearch.set('site', params.site);
    }
    const nextPath = nextSearch.toString() ? `/dashboard?${nextSearch.toString()}` : '/dashboard';
    redirect(`/auth?next=${encodeURIComponent(nextPath)}`);
  }

  if (!workspace.loadError && workspace.needsOnboarding) {
    redirect('/onboarding');
  }

  return (
    <DashboardShell
      workspace={workspace}
      initialSection={initialSection}
      initialSiteId={params.site}
    />
  );
}
