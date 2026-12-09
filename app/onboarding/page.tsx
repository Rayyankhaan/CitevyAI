import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { OnboardingWizard } from '@/src/components/OnboardingWizard';
import { createSupabaseServerClient, getAuthenticatedServerUser } from '@/src/lib/supabase/server';
import { getUserOnboardingStatus } from '@/src/server/onboardingStatus';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Workspace Setup',
  description: 'Configure your Citevy AI workspace, domain, and search benchmarks.',
};

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ domain?: string; preview?: string; add?: string }>;
}) {
  const params = await searchParams;
  const initialDomain = typeof params.domain === 'string' ? params.domain : '';
  const allowSamplePreview = params.preview === 'sample';
  const isExplicitAddMode = params.add === '1' || Boolean(initialDomain);

  const { user } = await getAuthenticatedServerUser();

  if (!user && !allowSamplePreview) {
    const nextTarget = initialDomain
      ? `/onboarding?domain=${encodeURIComponent(initialDomain)}`
      : '/onboarding';
    redirect(`/auth?mode=signup&next=${encodeURIComponent(nextTarget)}`);
  }

  if (user && !allowSamplePreview && !isExplicitAddMode) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const onboardingStatus = await getUserOnboardingStatus(supabase, user.id);
      if (onboardingStatus.checked && onboardingStatus.onboardingComplete) {
        redirect('/dashboard');
      }
    }
  }

  return (
    <OnboardingWizard
      initialDomain={initialDomain}
      isSamplePreview={!user && allowSamplePreview}
      userEmail={user?.email ?? undefined}
    />
  );
}
