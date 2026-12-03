import { NextRequest, NextResponse } from 'next/server';
import { isSupabasePublicConfigured } from '@/src/lib/env';
import { createSupabaseServerClient } from '@/src/lib/supabase/server';
import { serverLog } from '@/src/server/logger';

function sanitizeNextPath(rawNext: string | null): string {
  if (!rawNext) return '/dashboard';
  const trimmed = rawNext.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('://')) {
    return '/dashboard';
  }
  return trimmed;
}

export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get('code');
  const nextPath = sanitizeNextPath(searchParams.get('next'));

  if (!isSupabasePublicConfigured()) {
    return NextResponse.redirect(`${origin}/auth?error=supabase_not_configured`);
  }

  if (!code) {
    return NextResponse.redirect(`${origin}/auth?error=missing_oauth_code`);
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.redirect(`${origin}/auth?error=supabase_unavailable`);
  }

  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) {
    serverLog('warn', 'auth.oauth_callback_failed', {
      message: error?.message ?? 'No user returned from exchangeCodeForSession',
    });
    return NextResponse.redirect(`${origin}/auth?error=oauth_exchange_failed`);
  }

  // Send brand-new users without an organization directly to onboarding
  if (nextPath === '/dashboard') {
    const { data: memberships } = await supabase
      .from('organization_members')
      .select('id')
      .eq('user_id', data.user.id)
      .eq('status', 'active')
      .limit(1);

    if (!memberships || memberships.length === 0) {
      return NextResponse.redirect(`${origin}/onboarding`);
    }
  }

  return NextResponse.redirect(`${origin}${nextPath}`);
}
