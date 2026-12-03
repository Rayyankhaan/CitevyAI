import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { getPublicEnv, isSupabasePublicConfigured } from '../env';

export async function updateSessionAndProtectRoutes(request: NextRequest) {
  const response = NextResponse.next({ request });

  if (!isSupabasePublicConfigured()) {
    // Even without Supabase configured, require explicit ?preview=sample for unauthenticated dashboard preview
    const pathname = request.nextUrl.pathname;
    const isSamplePreview = request.nextUrl.searchParams.get('preview') === 'sample';
    if (pathname.startsWith('/dashboard') && !isSamplePreview) {
      const authUrl = new URL('/auth', request.url);
      authUrl.searchParams.set('next', pathname);
      return NextResponse.redirect(authUrl);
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
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;
  const isSamplePreview = request.nextUrl.searchParams.get('preview') === 'sample';

  if (pathname.startsWith('/dashboard') && !user && !isSamplePreview) {
    const authUrl = new URL('/auth', request.url);
    authUrl.searchParams.set('next', pathname);
    return NextResponse.redirect(authUrl);
  }

  if (pathname.startsWith('/onboarding') && !user && !isSamplePreview) {
    const authUrl = new URL('/auth', request.url);
    authUrl.searchParams.set('next', pathname);
    return NextResponse.redirect(authUrl);
  }

  return response;
}
