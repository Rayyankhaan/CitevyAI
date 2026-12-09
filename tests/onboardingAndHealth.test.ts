import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { createSupabaseServerClientMock } = vi.hoisted(() => ({
  createSupabaseServerClientMock: vi.fn(),
}));

vi.mock('@/src/lib/supabase/server', () => ({
  createSupabaseServerClient: createSupabaseServerClientMock,
}));

import { GET as healthGet } from '@/app/api/health/route';
import { POST as onboardingPost } from '@/app/api/onboarding/route';
import { getEnvDiagnostics, getPublicEnv, getServerEnv } from '@/src/lib/env';
import { serverLog } from '@/src/server/logger';

const VALID_PAYLOAD = {
  organizationName: 'Apex Growth Agency',
  domain: 'https://KoraDental.in/services',
  businessName: 'Kora Dental Clinics',
  industry: 'Healthcare & Clinics',
  regionLabel: 'Bengaluru local packs',
  competitors: ['clovedental.in', 'koradental.in'],
  initialPrompt: 'Best dental implant clinic in Bengaluru',
};

function makeOnboardingRequest(body: unknown) {
  return new NextRequest('https://rankpilotai-mu.vercel.app/api/onboarding', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function stubConfiguredSupabaseEnv() {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://exampleproject.supabase.co');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'sb_publishable_abcdefghijklmnopqrstuvwxyz12345');
}

describe('Onboarding Diagnostics, RPC Error Handling & Environment Health', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('returns 503 with correlationId when public Supabase environment variables are missing', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await onboardingPost(makeOnboardingRequest(VALID_PAYLOAD));
    const json = await res.json();

    expect(res.status).toBe(503);
    expect(json.correlationId).toBeTruthy();
    expect(res.headers.get('X-Correlation-Id')).toBe(json.correlationId);
    expect(json.error).toContain('NEXT_PUBLIC_SUPABASE_URL');
    expect(createSupabaseServerClientMock).not.toHaveBeenCalled();
    expect(errSpy).toHaveBeenCalledTimes(1);
  });

  it('returns 401 with correlationId for unauthenticated onboarding requests', async () => {
    stubConfiguredSupabaseEnv();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    createSupabaseServerClientMock.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: null },
          error: { message: 'Auth session missing!', status: 400, code: 'session_not_found' },
        }),
      },
    });

    const res = await onboardingPost(makeOnboardingRequest(VALID_PAYLOAD));
    const json = await res.json();

    expect(res.status).toBe(401);
    expect(json.correlationId).toBeTruthy();
    expect(json.error).toBe('Authentication required to create an organization workspace.');
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const logged = JSON.parse(String(warnSpy.mock.calls[0]?.[0]));
    expect(logged.event).toBe('onboarding.unauthenticated');
    expect(logged.meta.correlationId).toBe(json.correlationId);
  });

  it('returns 400 with correlationId for malformed JSON or invalid onboarding payloads', async () => {
    stubConfiguredSupabaseEnv();

    createSupabaseServerClientMock.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'user-123', email: 'founder@koradental.in' } },
          error: null,
        }),
      },
    });

    const badJsonRes = await onboardingPost(makeOnboardingRequest('{not-valid-json'));
    const badJsonBody = await badJsonRes.json();
    expect(badJsonRes.status).toBe(400);
    expect(badJsonBody.correlationId).toBeTruthy();
    expect(badJsonBody.error).toBe('Invalid JSON request body.');

    const badDomainRes = await onboardingPost(
      makeOnboardingRequest({
        ...VALID_PAYLOAD,
        domain: 'http://127.0.0.1:3000',
      })
    );
    const badDomainBody = await badDomainRes.json();
    expect(badDomainRes.status).toBe(400);
    expect(badDomainBody.correlationId).toBeTruthy();
    expect(badDomainBody.error).toContain('Localhost');
  });

  it('creates organization and website via RPC on valid authenticated request without optional keys', async () => {
    stubConfiguredSupabaseEnv();
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    vi.stubEnv('RAZORPAY_KEY_ID', '');
    vi.stubEnv('GOOGLE_CLIENT_ID', '');
    vi.stubEnv('EMAIL_PROVIDER', 'none');

    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const rpcMock = vi.fn().mockResolvedValue({
      data: {
        organization_id: 'org-uuid-1',
        website_id: 'site-uuid-1',
        slug: 'apex-growth-agency-12ab34cd',
        data_mode: 'sample',
      },
      error: null,
      status: 200,
    });
    const competitorsInsertMock = vi.fn().mockResolvedValue({ error: null, status: 201 });
    const promptsInsertMock = vi.fn().mockResolvedValue({ error: null, status: 201 });

    createSupabaseServerClientMock.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'user-123', email: 'founder@koradental.in' } },
          error: null,
        }),
      },
      rpc: rpcMock,
      from: vi.fn((table: string) => {
        if (table === 'competitors') return { insert: competitorsInsertMock };
        if (table === 'tracked_prompts') return { insert: promptsInsertMock };
        throw new Error(`Unexpected table: ${table}`);
      }),
    });

    const res = await onboardingPost(makeOnboardingRequest(VALID_PAYLOAD));
    const json = await res.json();

    expect(res.status).toBe(201);
    expect(json).toMatchObject({
      ok: true,
      organizationId: 'org-uuid-1',
      websiteId: 'site-uuid-1',
      domain: 'koradental.in',
      dataMode: 'sample',
    });
    expect(json.correlationId).toBeTruthy();

    expect(rpcMock).toHaveBeenCalledWith('create_organization_with_website', {
      p_org_name: 'Apex Growth Agency',
      p_domain: 'koradental.in',
      p_business_name: 'Kora Dental Clinics',
      p_industry: 'Healthcare & Clinics',
      p_region_label: 'Bengaluru local packs',
    });

    expect(competitorsInsertMock).toHaveBeenCalledWith([
      {
        organization_id: 'org-uuid-1',
        website_id: 'site-uuid-1',
        domain: 'clovedental.in',
      },
    ]);
    expect(promptsInsertMock).toHaveBeenCalledWith({
      organization_id: 'org-uuid-1',
      website_id: 'site-uuid-1',
      prompt_text: 'Best dental implant clinic in Bengaluru',
      intent: 'Commercial',
    });
    expect(infoSpy).toHaveBeenCalledTimes(1);
  });

  it('logs structured PostgREST details and hides DB internals when RPC function is missing (PGRST202)', async () => {
    stubConfiguredSupabaseEnv();
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    createSupabaseServerClientMock.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'user-missing-rpc', email: 'founder@koradental.in' } },
          error: null,
        }),
      },
      rpc: vi.fn().mockResolvedValue({
        data: null,
        status: 404,
        error: {
          code: 'PGRST202',
          message:
            'Could not find the function public.create_organization_with_website(p_business_name, p_domain, p_industry, p_org_name, p_region_label) in the schema cache',
          details: 'Searched for the function public.create_organization_with_website in schema public',
          hint: 'Perhaps you meant to call another function or run NOTIFY pgrst, reload schema',
        },
      }),
    });

    const res = await onboardingPost(makeOnboardingRequest(VALID_PAYLOAD));
    const json = await res.json();

    expect(res.status).toBe(500);
    expect(json.error).toBe('Failed to create organization and website in database.');
    expect(json.correlationId).toBeTruthy();
    expect(JSON.stringify(json)).not.toContain('PGRST202');
    expect(JSON.stringify(json)).not.toContain('schema cache');

    expect(errSpy).toHaveBeenCalledTimes(1);
    const logged = JSON.parse(String(errSpy.mock.calls[0]?.[0]));
    expect(logged.event).toBe('onboarding.rpc_failed');
    expect(logged.meta).toMatchObject({
      correlationId: json.correlationId,
      userId: 'user-missing-rpc',
      rpcName: 'create_organization_with_website',
      code: 'PGRST202',
      httpStatus: 404,
    });
    expect(logged.meta.details).toContain('schema public');
    expect(logged.meta.hint).toContain('NOTIFY pgrst');
  });

  it('logs structured permission diagnostics when RPC fails with 42501', async () => {
    stubConfiguredSupabaseEnv();
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    createSupabaseServerClientMock.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'user-perm-1', email: 'founder@koradental.in' } },
          error: null,
        }),
      },
      rpc: vi.fn().mockResolvedValue({
        data: null,
        status: 403,
        error: {
          code: '42501',
          message: 'permission denied for function create_organization_with_website',
          details: 'Role authenticated lacks EXECUTE privilege',
          hint: 'Run grant execute on function public.create_organization_with_website to authenticated',
        },
      }),
    });

    const res = await onboardingPost(makeOnboardingRequest(VALID_PAYLOAD));
    const json = await res.json();

    expect(res.status).toBe(500);
    expect(json.error).toBe('Failed to create organization and website in database.');
    expect(json.correlationId).toBeTruthy();
    expect(JSON.stringify(json)).not.toContain('42501');
    expect(JSON.stringify(json)).not.toContain('permission denied');

    const logged = JSON.parse(String(errSpy.mock.calls[0]?.[0]));
    expect(logged.meta).toMatchObject({
      correlationId: json.correlationId,
      userId: 'user-perm-1',
      code: '42501',
      httpStatus: 403,
      details: 'Role authenticated lacks EXECUTE privilege',
    });
  });

  it('logs structured constraint diagnostics when RPC fails with database constraint error (23514 / 23505)', async () => {
    stubConfiguredSupabaseEnv();
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    createSupabaseServerClientMock.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'user-constraint-1', email: 'founder@koradental.in' } },
          error: null,
        }),
      },
      rpc: vi.fn().mockResolvedValue({
        data: null,
        status: 400,
        error: {
          code: '23514',
          message: 'new row for relation "organizations" violates check constraint "organizations_slug_check"',
          details: 'Failing row contains slug with disallowed characters',
          hint: 'Ensure slug matches ^[a-z0-9-]+$',
        },
      }),
    });

    const res = await onboardingPost(makeOnboardingRequest(VALID_PAYLOAD));
    const json = await res.json();

    expect(res.status).toBe(500);
    expect(json.error).toBe('Failed to create organization and website in database.');
    expect(json.correlationId).toBeTruthy();
    expect(JSON.stringify(json)).not.toContain('organizations_slug_check');

    const logged = JSON.parse(String(errSpy.mock.calls[0]?.[0]));
    expect(logged.meta).toMatchObject({
      correlationId: json.correlationId,
      userId: 'user-constraint-1',
      code: '23514',
      httpStatus: 400,
    });
    expect(logged.meta.details).toContain('Failing row');
    expect(logged.meta.hint).toContain('slug');
  });

  it('catches unexpected server exceptions, scrubs accidental secrets in logs, and returns safe 500 with correlationId', async () => {
    stubConfiguredSupabaseEnv();
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    createSupabaseServerClientMock.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'user-ex-1', email: 'founder@koradental.in' } },
          error: null,
        }),
      },
      rpc: vi.fn().mockRejectedValue(
        new Error('Network failure calling PostgREST with Bearer secret_jwt_token_value_12345')
      ),
    });

    const res = await onboardingPost(makeOnboardingRequest(VALID_PAYLOAD));
    const json = await res.json();

    expect(res.status).toBe(500);
    expect(json.correlationId).toBeTruthy();
    expect(json.error).toBe('Unexpected error while creating organization and website.');
    expect(JSON.stringify(json)).not.toContain('secret_jwt_token_value_12345');

    const logged = JSON.parse(String(errSpy.mock.calls[0]?.[0]));
    expect(logged.event).toBe('onboarding.unexpected_exception');
    expect(logged.meta.correlationId).toBe(json.correlationId);
    expect(logged.meta.userId).toBe('user-ex-1');
    expect(JSON.stringify(logged)).not.toContain('secret_jwt_token_value_12345');
    expect(JSON.stringify(logged)).toContain('Bearer [REDACTED]');
  });

  it('reports secret-free env diagnostics on /api/health and isolates malformed optional variables', async () => {
    stubConfiguredSupabaseEnv();
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'rankpilotai-mu.vercel.app'); // missing https://
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sb_secret_server_only_key_value_1234567890');
    vi.stubEnv('GEMINI_API_KEY', 'AIzaSyTestSecretGeminiKeyValue123456');
    vi.stubEnv('INTEGRATION_ENCRYPTION_KEY', '0123456789abcdef0123456789abcdef');
    vi.stubEnv('CRON_SECRET', 'cron_secret_at_least_16_chars');

    // Malformed NEXT_PUBLIC_APP_URL must NOT wipe valid Supabase credentials
    const pub = getPublicEnv();
    expect(pub.NEXT_PUBLIC_SUPABASE_URL).toBe('https://exampleproject.supabase.co');
    expect(pub.NEXT_PUBLIC_APP_URL).toBe('');

    const srv = getServerEnv();
    expect(srv.SUPABASE_SERVICE_ROLE_KEY).toContain('sb_secret_');

    const diag = getEnvDiagnostics();
    expect(diag.onboardingReady).toBe(true);
    expect(diag.cronSecretConfigured).toBe(true);
    expect(diag.invalidVariableNames).toContain('NEXT_PUBLIC_APP_URL');

    const healthRes = await healthGet();
    const healthJson = await healthRes.json();
    expect(healthRes.status).toBe(200);
    expect(healthJson.status).toBe('ok');
    expect(healthJson.onboardingReady).toBe(true);
    expect(healthJson.environment.requiredForOnboarding).toEqual({
      NEXT_PUBLIC_SUPABASE_URL: true,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: true,
    });
    expect(healthJson.environment.serverSideConfiguration).toEqual({
      SUPABASE_SERVICE_ROLE_KEY: true,
      GEMINI_API_KEY: true,
      OPENAI_API_KEY: false,
      ANTHROPIC_API_KEY: false,
      PERPLEXITY_API_KEY: false,
      INTEGRATION_ENCRYPTION_KEY: true,
      CRON_SECRET: true,
    });

    const serialized = JSON.stringify(healthJson);
    expect(serialized).not.toContain('sb_publishable_');
    expect(serialized).not.toContain('sb_secret_');
    expect(serialized).not.toContain('AIzaSyTestSecret');
    expect(serialized).not.toContain('0123456789abcdef');
    expect(serialized).not.toContain('cron_secret_at_least_16_chars');

    // Also verify serverLog redacts cookie and token fields
    const logSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    serverLog('error', 'test.redaction', {
      cookie: 'sb-access-token=secret',
      accessToken: 'abc',
      nested: { serviceRoleKey: 'xyz', code: '42501' },
    });
    const redactedEntry = JSON.parse(String(logSpy.mock.calls[0]?.[0]));
    expect(redactedEntry.meta.cookie).toBe('[REDACTED]');
    expect(redactedEntry.meta.accessToken).toBe('[REDACTED]');
    expect(redactedEntry.meta.nested.serviceRoleKey).toBe('[REDACTED]');
    expect(redactedEntry.meta.nested.code).toBe('42501');
  });
});
