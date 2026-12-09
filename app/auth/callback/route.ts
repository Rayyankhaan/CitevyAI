import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextRequest, NextResponse } from 'next/server';
import {
  resolvePostAuthDestination,
  resolveServerAppOrigin,
  sanitizeNextPath,
} from '@/src/lib/appUrl';
import { getPublicEnv, isSupabasePublicConfigured } from '@/src/lib/env';
import { serverLog } from '@/src/server/logger';
import { getUserOnboardingStatus } from '@/src/server/onboardingStatus';

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const appOrigin = resolveServerAppOrigin(request);
  const code = searchParams.get('code');
  const oauthProviderError = searchParams.get('error');
  const rawNext = searchParams.get('next');

  if (oauthProviderError) {
    serverLog('warn', 'auth.oauth_provider_returned_error', {
      error: oauthProviderError,
      description: searchParams.get('error_description') ?? undefined,
    });
    return NextResponse.redirect(new URL('/auth?error=oauth_provider_error', appOrigin));
  }

  if (!isSupabasePublicConfigured()) {
    return NextResponse.redirect(new URL('/auth?error=supabase_not_configured', appOrigin));
  }

  if (!code) {
    return NextResponse.redirect(new URL('/auth?error=missing_oauth_code', appOrigin));
  }

  const pub = getPublicEnv();
  const cookieJar = new Map<string, string>(
    request.cookies.getAll().map((cookie) => [cookie.name, cookie.value])
  );
  const cookiesToApply: Array<{ name: string; value: string; options?: CookieOptions }> = [];

  const supabase = createServerClient(
    pub.NEXT_PUBLIC_SUPABASE_URL,
    pub.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return Array.from(cookieJar.entries()).map(([name, value]) => ({ name, value }));
        },
        setAll(cookiesToSet: Array<{ name: string; value: string; options?: CookieOptions }>) {
          cookiesToSet.forEach(({ name, value, options }) => {
            if (value === '') {
              cookieJar.delete(name);
            } else {
              cookieJar.set(name, value);
            }
            cookiesToApply.push({ name, value, options });
          });
        },
      },
    }
  );

  const applyPendingCookies = (res: NextResponse): NextResponse => {
    cookiesToApply.forEach(({ name, value, options }) => {
      res.cookies.set(name, value, options);
    });
    return res;
  };

  try {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error || !data.user) {
      serverLog('warn', 'auth.oauth_callback_failed', {
        message: error?.message ?? 'No user returned from exchangeCodeForSession',
      });
      return applyPendingCookies(
        NextResponse.redirect(new URL('/auth?error=oauth_exchange_failed', appOrigin))
      );
    }

    const onboardingStatus = await getUserOnboardingStatus(supabase, data.user.id);
    const destination = onboardingStatus.checked
      ? resolvePostAuthDestination({
          rawNext,
          onboardingComplete: onboardingStatus.onboardingComplete,
          allowExplicitAddMode: true,
        })
      : sanitizeNextPath(rawNext, '/dashboard');

    return applyPendingCookies(NextResponse.redirect(new URL(destination, appOrigin)));
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected OAuth callback error';
    serverLog('error', 'auth.oauth_callback_exception', { message });
    return applyPendingCookies(
      NextResponse.redirect(new URL('/auth?error=oauth_exchange_failed', appOrigin))
    );
  }
}
