import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import {
  resolvePostAuthDestination,
  resolveServerAppOrigin,
  sanitizeNextPath,
} from '@/src/lib/appUrl';
import { getUserOnboardingStatus } from '@/src/server/onboardingStatus';
import { getPublicEnv, isSupabasePublicConfigured } from '../env';

function redirectWithCookies(
  targetPathAndQuery: string,
  appOrigin: string,
  sourceResponse: NextResponse
): NextResponse {
  const redirectUrl = new URL(targetPathAndQuery, appOrigin);
  const redirectResponse = NextResponse.redirect(redirectUrl);
  sourceResponse.cookies.getAll().forEach((cookie) => {
    redirectResponse.cookies.set(cookie);
  });
  return redirectResponse;
}

export async function updateSessionAndProtectRoutes(request: NextRequest) {
  let response = NextResponse.next({ request });

  const pathname = request.nextUrl.pathname;
  const search = request.nextUrl.search;

  // Never intercept API endpoints or the OAuth callback endpoint with page redirects
  if (pathname.startsWith('/api/') || pathname.startsWith('/auth/callback')) {
    return response;
  }

  const isDashboardRoute = pathname === '/dashboard' || pathname.startsWith('/dashboard/');
  const isOnboardingRoute = pathname === '/onboarding' || pathname.startsWith('/onboarding/');
  const isAuthRoute = pathname === '/auth';
  const isSamplePreview = request.nextUrl.searchParams.get('preview') === 'sample';
  const appOrigin = resolveServerAppOrigin(request);

  if (!isSupabasePublicConfigured()) {
    if ((isDashboardRoute || isOnboardingRoute) && !isSamplePreview) {
      const nextTarget = sanitizeNextPath(
        `${pathname}${search}`,
        isOnboardingRoute ? '/onboarding' : '/dashboard'
      );
      const authUrl = new URL('/auth', appOrigin);
      if (isOnboardingRoute) {
        authUrl.searchParams.set('mode', 'signup');
      }
      authUrl.searchParams.set('next', nextTarget);
      return redirectWithCookies(`${authUrl.pathname}${authUrl.search}`, appOrigin, response);
    }
    return response;
  }

  const env = getPublicEnv();
  const supabase = createServerClient(
    env.NEXT_PUBLIC_SUPABASE_URL!,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: Array<{ name: string; value: string; options?: CookieOptions }>) {
          cookiesToSet.forEach(({ name, value }) => {
            request.cookies.set(name, value);
          });
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, options);
          });
        },
      },
    }
  );

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  const isAuthenticated = Boolean(user && !authError);

  if (!isAuthenticated) {
    if ((isDashboardRoute || isOnboardingRoute) && !isSamplePreview) {
      const nextTarget = sanitizeNextPath(
        `${pathname}${search}`,
        isOnboardingRoute ? '/onboarding' : '/dashboard'
      );
      const authUrl = new URL('/auth', appOrigin);
      if (isOnboardingRoute) {
        authUrl.searchParams.set('mode', 'signup');
      }
      authUrl.searchParams.set('next', nextTarget);
      return redirectWithCookies(`${authUrl.pathname}${authUrl.search}`, appOrigin, response);
    }
    return response;
  }

  // Authenticated user routing guards (avoid DB checks on unrelated public routes)
  if (isAuthRoute || (isDashboardRoute && !isSamplePreview) || (isOnboardingRoute && !isSamplePreview)) {
    const onboardingStatus = await getUserOnboardingStatus(supabase, user!.id);

    if (isAuthRoute) {
      const rawNext = request.nextUrl.searchParams.get('next');
      const destination = onboardingStatus.checked
        ? resolvePostAuthDestination({
            rawNext,
            onboardingComplete: onboardingStatus.onboardingComplete,
            allowExplicitAddMode: true,
          })
        : sanitizeNextPath(rawNext, '/dashboard');
      return redirectWithCookies(destination, appOrigin, response);
    }

    if (isDashboardRoute && onboardingStatus.checked && !onboardingStatus.onboardingComplete) {
      return redirectWithCookies('/onboarding', appOrigin, response);
    }

    if (isOnboardingRoute && onboardingStatus.checked && onboardingStatus.onboardingComplete) {
      const hasExplicitAdd =
        request.nextUrl.searchParams.get('add') === '1' ||
        request.nextUrl.searchParams.has('domain');
      if (!hasExplicitAdd) {
        return redirectWithCookies('/dashboard', appOrigin, response);
      }
    }
  }

  return response;
}
