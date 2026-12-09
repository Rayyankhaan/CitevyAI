import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { createServerClientMock } = vi.hoisted(() => ({
  createServerClientMock: vi.fn(),
}));

vi.mock('@supabase/ssr', () => ({
  createServerClient: createServerClientMock,
}));

import { GET as oauthCallbackGet } from '@/app/auth/callback/route';
import {
  PRODUCTION_APP_URL,
  SUPABASE_OAUTH_CALLBACK_URL,
  buildClientOAuthCallbackUrl,
  resolveClientAppOrigin,
  resolvePostAuthDestination,
  resolveServerAppOrigin,
  sanitizeNextPath,
} from '@/src/lib/appUrl';
import { updateSessionAndProtectRoutes } from '@/src/lib/supabase/middleware';

function stubSupabaseEnv(appUrl = PRODUCTION_APP_URL) {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://epiobgacfncksxaaszjh.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'sb_publishable_abcdefghijklmnopqrstuvwxyz12345');
  vi.stubEnv('NEXT_PUBLIC_APP_URL', appUrl);
  vi.stubEnv('APP_URL', appUrl);
}

type FakeSupabaseOptions = {
  user?: { id: string; email?: string } | null;
  authError?: { message: string } | null;
  exchangeError?: { message: string } | null;
  memberships?: Array<{ organization_id: string }>;
  websites?: Array<{ id: string }>;
  cookiesToSetOnExchange?: Array<{ name: string; value: string; options?: Record<string, unknown> }>;
  cookiesToRefreshOnGetUser?: Array<{ name: string; value: string; options?: Record<string, unknown> }>;
};

function setupMockSsrClient(opts: FakeSupabaseOptions) {
  createServerClientMock.mockImplementation((_url: string, _key: string, config: {
    cookies: {
      setAll?: (cookies: Array<{ name: string; value: string; options?: Record<string, unknown> }>) => void;
    };
  }) => {
    const makeQuery = (table: string) => {
      const rows =
        table === 'organization_members'
          ? opts.memberships ?? []
          : table === 'websites'
          ? opts.websites ?? []
          : [];

      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: () => builder,
        in: () => builder,
        limit: () => Promise.resolve({ data: rows, error: null }),
      };
      return builder;
    };

    return {
      auth: {
        async exchangeCodeForSession() {
          if (opts.cookiesToSetOnExchange && config.cookies.setAll) {
            config.cookies.setAll(opts.cookiesToSetOnExchange);
          }
          if (opts.exchangeError) {
            return { data: { user: null, session: null }, error: opts.exchangeError };
          }
          return {
            data: {
              user: opts.user ?? { id: 'user-1', email: 'founder@citevy.ai' },
              session: { access_token: 'access-tok', refresh_token: 'refresh-tok' },
            },
            error: null,
          };
        },
        async getUser() {
          if (opts.cookiesToRefreshOnGetUser && config.cookies.setAll) {
            config.cookies.setAll(opts.cookiesToRefreshOnGetUser);
          }
          if (opts.authError) {
            return { data: { user: null }, error: opts.authError };
          }
          return { data: { user: opts.user ?? null }, error: null };
        },
      },
      from: (table: string) => makeQuery(table),
    };
  });
}

describe('Google OAuth, Production URL Migration & Anti-Loop Route Guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.stubGlobal('window', undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.stubGlobal('window', undefined);
  });

  describe('URL normalization & open-redirect protection', () => {
    it('preserves Supabase project callback URL and sets canonical citevyai.vercel.app origin', () => {
      expect(PRODUCTION_APP_URL).toBe('https://citevyai.vercel.app');
      expect(SUPABASE_OAUTH_CALLBACK_URL).toBe(
        'https://epiobgacfncksxaaszjh.supabase.co/auth/v1/callback'
      );

      stubSupabaseEnv('https://rankpilotai-mu.vercel.app');
      expect(resolveServerAppOrigin()).toBe('https://citevyai.vercel.app');

      const legacyReq = new NextRequest('https://rankpilotai-mu.vercel.app/auth/callback?code=abc');
      expect(resolveServerAppOrigin(legacyReq)).toBe('https://citevyai.vercel.app');

      const localhostReq = new NextRequest('http://localhost:3000/auth/callback?code=abc');
      expect(resolveServerAppOrigin(localhostReq)).toBe('http://localhost:3000');
    });

    it('builds Google OAuth client redirectTo safely for production, legacy domain, and localhost', () => {
      stubSupabaseEnv('https://citevyai.vercel.app');
      vi.stubGlobal('window', {
        location: { hostname: 'citevyai.vercel.app', origin: 'https://citevyai.vercel.app' },
      });
      expect(resolveClientAppOrigin()).toBe('https://citevyai.vercel.app');
      expect(buildClientOAuthCallbackUrl('/dashboard?section=seo-engine')).toBe(
        'https://citevyai.vercel.app/auth/callback?next=%2Fdashboard%3Fsection%3Dseo-engine'
      );

      // Even if opened on legacy domain, client OAuth redirectTo routes cleanly to citevyai.vercel.app
      vi.stubEnv('NEXT_PUBLIC_APP_URL', '');
      vi.stubGlobal('window', {
        location: {
          hostname: 'rankpilotai-mu.vercel.app',
          origin: 'https://rankpilotai-mu.vercel.app',
        },
      });
      expect(buildClientOAuthCallbackUrl('/dashboard')).toBe(
        'https://citevyai.vercel.app/auth/callback?next=%2Fdashboard'
      );

      // Localhost remains preserved for local development
      vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://citevyai.vercel.app');
      vi.stubGlobal('window', {
        location: { hostname: 'localhost', origin: 'http://localhost:3000' },
      });
      expect(buildClientOAuthCallbackUrl('/onboarding')).toBe(
        'http://localhost:3000/auth/callback?next=%2Fonboarding'
      );
    });

    it('rejects external URLs, protocol-relative paths, backslashes, and /auth self-loops', () => {
      expect(sanitizeNextPath('https://evil.example/steal')).toBe('/dashboard');
      expect(sanitizeNextPath('http://evil.example/steal')).toBe('/dashboard');
      expect(sanitizeNextPath('//evil.example/steal')).toBe('/dashboard');
      expect(sanitizeNextPath('/\\evil.example/steal')).toBe('/dashboard');
      expect(sanitizeNextPath('javascript:alert(1)')).toBe('/dashboard');
      expect(sanitizeNextPath('/auth')).toBe('/dashboard');
      expect(sanitizeNextPath('/auth/callback?code=123')).toBe('/dashboard');
      expect(sanitizeNextPath('/api/billing')).toBe('/dashboard');
      expect(sanitizeNextPath('/dashboard?section=competitors&site=abc')).toBe(
        '/dashboard?section=competitors&site=abc'
      );
    });

    it('resolves post-auth destination deterministically based on onboarding completion', () => {
      expect(
        resolvePostAuthDestination({
          rawNext: '/dashboard?section=seo-engine',
          onboardingComplete: false,
        })
      ).toBe('/onboarding');

      expect(
        resolvePostAuthDestination({
          rawNext: '/onboarding?domain=acme.com',
          onboardingComplete: false,
        })
      ).toBe('/onboarding?domain=acme.com');

      expect(
        resolvePostAuthDestination({
          rawNext: '/onboarding',
          onboardingComplete: true,
        })
      ).toBe('/dashboard');

      expect(
        resolvePostAuthDestination({
          rawNext: '/onboarding?add=1',
          onboardingComplete: true,
          allowExplicitAddMode: true,
        })
      ).toBe('/onboarding?add=1');

      expect(
        resolvePostAuthDestination({
          rawNext: '/dashboard?section=ai-visibility',
          onboardingComplete: true,
        })
      ).toBe('/dashboard?section=ai-visibility');
    });
  });

  describe('/auth/callback route handler', () => {
    it('handles missing code, provider error, and failed session exchange safely', async () => {
      stubSupabaseEnv();

      const missingCodeRes = await oauthCallbackGet(
        new NextRequest('https://citevyai.vercel.app/auth/callback')
      );
      expect(missingCodeRes.status).toBe(307);
      expect(missingCodeRes.headers.get('location')).toBe(
        'https://citevyai.vercel.app/auth?error=missing_oauth_code'
      );

      const providerErrRes = await oauthCallbackGet(
        new NextRequest('https://citevyai.vercel.app/auth/callback?error=access_denied')
      );
      expect(providerErrRes.status).toBe(307);
      expect(providerErrRes.headers.get('location')).toBe(
        'https://citevyai.vercel.app/auth?error=oauth_provider_error'
      );

      setupMockSsrClient({ exchangeError: { message: 'Invalid authorization code' } });
      const failExchangeRes = await oauthCallbackGet(
        new NextRequest('https://citevyai.vercel.app/auth/callback?code=bad-code')
      );
      expect(failExchangeRes.status).toBe(307);
      expect(failExchangeRes.headers.get('location')).toBe(
        'https://citevyai.vercel.app/auth?error=oauth_exchange_failed'
      );
    });

    it('exchanges OAuth code, persists auth cookies onto redirect, and routes incomplete users to /onboarding', async () => {
      stubSupabaseEnv();
      setupMockSsrClient({
        user: { id: 'new-user-1', email: 'new@company.com' },
        memberships: [{ organization_id: 'org-partial' }],
        websites: [], // partial org with 0 websites MUST still go to /onboarding!
        cookiesToSetOnExchange: [
          { name: 'sb-epiobgacfncksxaaszjh-auth-token', value: 'jwt-session-value', options: { path: '/', httpOnly: true } },
        ],
      });

      const res = await oauthCallbackGet(
        new NextRequest('https://citevyai.vercel.app/auth/callback?code=valid-code&next=%2Fdashboard')
      );

      expect(res.status).toBe(307);
      expect(res.headers.get('location')).toBe('https://citevyai.vercel.app/onboarding');
      expect(res.cookies.get('sb-epiobgacfncksxaaszjh-auth-token')?.value).toBe('jwt-session-value');
    });

    it('routes completed users to /dashboard (even if next=/onboarding) or safe next while rejecting external redirects', async () => {
      stubSupabaseEnv();
      setupMockSsrClient({
        user: { id: 'ready-user-1', email: 'founder@company.com' },
        memberships: [{ organization_id: 'org-1' }],
        websites: [{ id: 'site-1' }],
        cookiesToSetOnExchange: [
          { name: 'sb-epiobgacfncksxaaszjh-auth-token', value: 'session-ok', options: { path: '/' } },
        ],
      });

      const fromSignupNext = await oauthCallbackGet(
        new NextRequest('https://citevyai.vercel.app/auth/callback?code=ok&next=%2Fonboarding')
      );
      expect(fromSignupNext.headers.get('location')).toBe('https://citevyai.vercel.app/dashboard');
      expect(fromSignupNext.cookies.get('sb-epiobgacfncksxaaszjh-auth-token')?.value).toBe('session-ok');

      const fromDeepLink = await oauthCallbackGet(
        new NextRequest(
          'https://citevyai.vercel.app/auth/callback?code=ok&next=%2Fdashboard%3Fsection%3Dseo-engine'
        )
      );
      expect(fromDeepLink.headers.get('location')).toBe(
        'https://citevyai.vercel.app/dashboard?section=seo-engine'
      );

      const fromOpenRedirect = await oauthCallbackGet(
        new NextRequest('https://citevyai.vercel.app/auth/callback?code=ok&next=https%3A%2F%2Fevil.com')
      );
      expect(fromOpenRedirect.headers.get('location')).toBe('https://citevyai.vercel.app/dashboard');
    });
  });

  describe('Middleware session refresh & loop-free guards', () => {
    it('protects /dashboard and /onboarding when logged out or session is expired, while allowing preview=sample', async () => {
      stubSupabaseEnv();
      setupMockSsrClient({
        user: null,
        authError: { message: 'JWT expired' },
        cookiesToRefreshOnGetUser: [{ name: 'sb-epiobgacfncksxaaszjh-auth-token', value: '', options: { path: '/', maxAge: 0 } }],
      });

      const dashRes = await updateSessionAndProtectRoutes(
        new NextRequest('https://citevyai.vercel.app/dashboard?section=seo-engine')
      );
      expect(dashRes.status).toBe(307);
      expect(dashRes.headers.get('location')).toBe(
        'https://citevyai.vercel.app/auth?next=%2Fdashboard%3Fsection%3Dseo-engine'
      );
      // Cleared/refreshed session cookie is propagated onto redirect response
      expect(dashRes.cookies.get('sb-epiobgacfncksxaaszjh-auth-token')?.value).toBe('');

      const onbRes = await updateSessionAndProtectRoutes(
        new NextRequest('https://citevyai.vercel.app/onboarding?domain=acme.com')
      );
      expect(onbRes.status).toBe(307);
      expect(onbRes.headers.get('location')).toBe(
        'https://citevyai.vercel.app/auth?mode=signup&next=%2Fonboarding%3Fdomain%3Dacme.com'
      );

      const sampleDash = await updateSessionAndProtectRoutes(
        new NextRequest('https://citevyai.vercel.app/dashboard?preview=sample')
      );
      expect(sampleDash.status).toBe(200);

      // /auth/callback must NEVER be intercepted by middleware redirects
      const callbackRes = await updateSessionAndProtectRoutes(
        new NextRequest('https://citevyai.vercel.app/auth/callback?code=123')
      );
      expect(callbackRes.status).toBe(200);
    });

    it('redirects authenticated incomplete-onboarding users between /auth, /dashboard, and /onboarding without loops', async () => {
      stubSupabaseEnv();
      setupMockSsrClient({
        user: { id: 'incomplete-user', email: 'new@acme.com' },
        memberships: [],
        websites: [],
        cookiesToRefreshOnGetUser: [
          { name: 'sb-epiobgacfncksxaaszjh-auth-token', value: 'refreshed-jwt', options: { path: '/' } },
        ],
      });

      const dashRes = await updateSessionAndProtectRoutes(
        new NextRequest('https://citevyai.vercel.app/dashboard')
      );
      expect(dashRes.status).toBe(307);
      expect(dashRes.headers.get('location')).toBe('https://citevyai.vercel.app/onboarding');
      expect(dashRes.cookies.get('sb-epiobgacfncksxaaszjh-auth-token')?.value).toBe('refreshed-jwt');

      const authRes = await updateSessionAndProtectRoutes(
        new NextRequest('https://citevyai.vercel.app/auth?next=%2Fdashboard')
      );
      expect(authRes.status).toBe(307);
      expect(authRes.headers.get('location')).toBe('https://citevyai.vercel.app/onboarding');

      // Following the redirect target (/onboarding) terminates cleanly (status 200, no loop!)
      const onbRes = await updateSessionAndProtectRoutes(
        new NextRequest('https://citevyai.vercel.app/onboarding')
      );
      expect(onbRes.status).toBe(200);
      expect(onbRes.cookies.get('sb-epiobgacfncksxaaszjh-auth-token')?.value).toBe('refreshed-jwt');
    });

    it('redirects authenticated completed-onboarding users to /dashboard and supports explicit ?add=1 site addition', async () => {
      stubSupabaseEnv();
      setupMockSsrClient({
        user: { id: 'complete-user', email: 'owner@acme.com' },
        memberships: [{ organization_id: 'org-1' }],
        websites: [{ id: 'site-1' }],
        cookiesToRefreshOnGetUser: [
          { name: 'sb-epiobgacfncksxaaszjh-auth-token', value: 'refreshed-complete', options: { path: '/' } },
        ],
      });

      const onbPlainRes = await updateSessionAndProtectRoutes(
        new NextRequest('https://citevyai.vercel.app/onboarding')
      );
      expect(onbPlainRes.status).toBe(307);
      expect(onbPlainRes.headers.get('location')).toBe('https://citevyai.vercel.app/dashboard');

      const authRes = await updateSessionAndProtectRoutes(
        new NextRequest('https://citevyai.vercel.app/auth?next=%2Fonboarding')
      );
      expect(authRes.status).toBe(307);
      expect(authRes.headers.get('location')).toBe('https://citevyai.vercel.app/dashboard');

      // Following redirect to /dashboard terminates cleanly (status 200, no loop!)
      const dashRes = await updateSessionAndProtectRoutes(
        new NextRequest('https://citevyai.vercel.app/dashboard')
      );
      expect(dashRes.status).toBe(200);
      expect(dashRes.cookies.get('sb-epiobgacfncksxaaszjh-auth-token')?.value).toBe(
        'refreshed-complete'
      );

      // Existing "+ Add Organization / Website" CTA with ?add=1 stays accessible
      const addSiteRes = await updateSessionAndProtectRoutes(
        new NextRequest('https://citevyai.vercel.app/onboarding?add=1')
      );
      expect(addSiteRes.status).toBe(200);
    });
  });
});
