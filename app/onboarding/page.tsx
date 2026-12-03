import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { OnboardingWizard } from '@/src/components/OnboardingWizard';
import { getAuthenticatedServerUser } from '@/src/lib/supabase/server';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Workspace Setup',
  description: 'Configure your Citevy AI workspace, domain, and search benchmarks.',
};

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ domain?: string; preview?: string }>;
}) {
  const params = await searchParams;
  const initialDomain = typeof params.domain === 'string' ? params.domain : '';
  const allowSamplePreview = params.preview === 'sample';

  const { user } = await getAuthenticatedServerUser();

  if (!user && !allowSamplePreview) {
    const nextTarget = initialDomain
      ? `/onboarding?domain=${encodeURIComponent(initialDomain)}`
      : '/onboarding';
    redirect(`/auth?mode=signup&next=${encodeURIComponent(nextTarget)}`);
  }

  return (
    <OnboardingWizard
      initialDomain={initialDomain}
      isSamplePreview={!user && allowSamplePreview}
      userEmail={user?.email ?? undefined}
    />
  );
}
