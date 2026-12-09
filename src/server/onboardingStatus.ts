import type { SupabaseClient } from '@supabase/supabase-js';
import { serverLog } from './logger';

export interface UserOnboardingStatus {
  checked: boolean;
  hasOrganization: boolean;
  hasWebsite: boolean;
  onboardingComplete: boolean;
  error?: string;
}

/**
 * Checks whether an authenticated user belongs to at least one active organization
 * that has at least one website configured. Both must be present before dashboard access.
 */
export async function getUserOnboardingStatus(
  supabase: SupabaseClient,
  userId: string
): Promise<UserOnboardingStatus> {
  try {
    const { data: memberships, error: memErr } = await supabase
      .from('organization_members')
      .select('organization_id')
      .eq('user_id', userId)
      .eq('status', 'active')
      .limit(25);

    if (memErr) {
      serverLog('warn', 'auth.onboarding_membership_check_failed', {
        userId,
        message: memErr.message,
      });
      return {
        checked: false,
        hasOrganization: false,
        hasWebsite: false,
        onboardingComplete: false,
        error: memErr.message,
      };
    }

    const orgIds = (memberships ?? [])
      .map((row) => String(row.organization_id ?? ''))
      .filter(Boolean);

    if (orgIds.length === 0) {
      return {
        checked: true,
        hasOrganization: false,
        hasWebsite: false,
        onboardingComplete: false,
      };
    }

    const { data: websites, error: siteErr } = await supabase
      .from('websites')
      .select('id')
      .in('organization_id', orgIds)
      .limit(1);

    if (siteErr) {
      serverLog('warn', 'auth.onboarding_website_check_failed', {
        userId,
        message: siteErr.message,
      });
      return {
        checked: false,
        hasOrganization: true,
        hasWebsite: false,
        onboardingComplete: false,
        error: siteErr.message,
      };
    }

    const hasWebsite = Boolean(websites && websites.length > 0);
    return {
      checked: true,
      hasOrganization: true,
      hasWebsite,
      onboardingComplete: hasWebsite,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected onboarding status check error';
    serverLog('warn', 'auth.onboarding_status_exception', { userId, message });
    return {
      checked: false,
      hasOrganization: false,
      hasWebsite: false,
      onboardingComplete: false,
      error: message,
    };
  }
}
