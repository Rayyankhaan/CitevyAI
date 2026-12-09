import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthView } from '@/src/components/AuthView';
import { resolvePostAuthDestination, sanitizeNextPath } from '@/src/lib/appUrl';
import { createSupabaseServerClient, getAuthenticatedServerUser } from '@/src/lib/supabase/server';
import { getUserOnboardingStatus } from '@/src/server/onboardingStatus';
import type { PlanTierId } from '@/src/types/rankpilot';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Sign In',
  description: 'Sign in or create your Citevy AI workspace.',
};

const VALID_PLANS = new Set<PlanTierId>(['free', 'starter', 'growth', 'agency', 'business-pro']);

function mapErrorCode(err?: string): string {
  switch (err) {
    case 'oauth_exchange_failed':
      return 'Google sign-in could not be completed. Please try again.';
    case 'oauth_provider_error':
      return 'Google authentication was cancelled or denied. Please try again.';
    case 'missing_oauth_code':
      return 'OAuth callback did not receive an authorization code.';
    case 'supabase_not_configured':
    case 'supabase_unavailable':
      return 'Supabase environment variables are not configured yet.';
    default:
      return '';
  }
}

export default async function AuthPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; plan?: string; next?: string; error?: string }>;
}) {
  const params = await searchParams;
  const safeNext = sanitizeNextPath(params.next, '/dashboard');
  const { user } = await getAuthenticatedServerUser();

  if (user) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const onboardingStatus = await getUserOnboardingStatus(supabase, user.id);
      if (onboardingStatus.checked) {
        redirect(
          resolvePostAuthDestination({
            rawNext: safeNext,
            onboardingComplete: onboardingStatus.onboardingComplete,
            allowExplicitAddMode: true,
          })
        );
      }
    }
    redirect(safeNext);
  }

  const initialMode = params.mode === 'signup' ? 'signup' : 'signin';
  const selectedPlan =
    params.plan && VALID_PLANS.has(params.plan as PlanTierId)
      ? (params.plan as PlanTierId)
      : undefined;

  return (
    <AuthView
      initialMode={initialMode}
      selectedPlan={selectedPlan}
      nextPath={safeNext}
      initialError={mapErrorCode(params.error)}
    />
  );
}
