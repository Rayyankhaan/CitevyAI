import type { SupabaseClient } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as adminGet, PATCH as adminPatch } from '@/app/api/admin/route';
import { GET as agencyClientsGet } from '@/app/api/agency/clients/route';
import { GET as developerKeysGet } from '@/app/api/developer/keys/route';
import { GET as googleStatusGet } from '@/app/api/google/status/route';
import { GET as integrationsHealthGet } from '@/app/api/integrations/health/route';
import { POST as commercialWorkerPost } from '@/app/api/jobs/commercial-worker/route';
import { GET as locationsGet } from '@/app/api/locations/route';
import { GET as notificationsGet } from '@/app/api/notifications/route';
import { GET as reportsGet } from '@/app/api/reports/route';
import { GET as teamGet } from '@/app/api/team/route';
import { GET as usageGet } from '@/app/api/usage/route';
import { GET as v1AuditsGet } from '@/app/api/v1/audits/route';
import { GET as v1OpenApiGet } from '@/app/api/v1/openapi.json/route';
import { hashInviteToken } from '@/src/server/agency/teamService';
import { isPlatformAdminEmail } from '@/src/server/authContext';
import {
  buildGoogleOAuthUrl,
  checkGbpAccessAndAccounts,
  decryptGoogleTokens,
  encryptGoogleTokens,
  generateOAuthStatePair,
  hashOAuthState,
  validateOAuthStateRecord,
} from '@/src/server/google/googleOAuthAndApis';
import { analyzeLocationContentUniqueness } from '@/src/server/locations/locationService';
import {
  ALL_NOTIFICATION_CATEGORIES,
  sendTransactionalEmail,
} from '@/src/server/notifications/notificationService';
import {
  checkSlidingWindowRateLimit,
  generateApiKeyPair,
  hashApiKey,
  resetApiRateBucketsForTests,
} from '@/src/server/publicApi/apiKeyService';
import {
  sanitizeHexColor,
  sanitizeReportLogoUrl,
  signReportDownloadToken,
  verifyReportDownloadToken,
} from '@/src/server/reports/reportService';

describe('Phase 5: OAuth Security, Multi-Location, Public API, Reports, Notifications & Admin', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    resetApiRateBucketsForTests();
  });

  it('generates and strictly validates single-use Google OAuth CSRF state tokens', () => {
    const pair = generateOAuthStatePair();
    expect(pair.rawState.length).toBeGreaterThan(20);
    expect(hashOAuthState(pair.rawState)).toBe(pair.stateHash);

    const url = buildGoogleOAuthUrl({
      clientId: 'client-123',
      redirectUri: 'https://citevy.ai/api/google/oauth/callback',
      service: 'gsc',
      rawState: pair.rawState,
    });
    expect(url).toContain('webmasters.readonly');
    expect(url).toContain(encodeURIComponent(pair.rawState));

    const now = 1760000000000;
    const valid = validateOAuthStateRecord({
      record: {
        user_id: 'user-1',
        expires_at: new Date(now + 60_000).toISOString(),
        consumed_at: null,
      },
      currentUserId: 'user-1',
      nowMs: now,
    });
    expect(valid.valid).toBe(true);

    // Rejects unknown, replayed, wrong-user, and expired states
    expect(validateOAuthStateRecord({ record: null, currentUserId: 'user-1' }).valid).toBe(false);
    expect(
      validateOAuthStateRecord({
        record: { user_id: 'user-1', expires_at: new Date(now + 60_000).toISOString(), consumed_at: new Date(now).toISOString() },
        currentUserId: 'user-1',
        nowMs: now,
      }).valid
    ).toBe(false);
    expect(
      validateOAuthStateRecord({
        record: { user_id: 'user-2', expires_at: new Date(now + 60_000).toISOString(), consumed_at: null },
        currentUserId: 'user-1',
        nowMs: now,
      }).valid
    ).toBe(false);
    expect(
      validateOAuthStateRecord({
        record: { user_id: 'user-1', expires_at: new Date(now - 1000).toISOString(), consumed_at: null },
        currentUserId: 'user-1',
        nowMs: now,
      }).valid
    ).toBe(false);
  });

  it('encrypts/decrypts Google OAuth tokens with AES-256-GCM and reports GBP 403 honestly', async () => {
    vi.stubEnv('INTEGRATION_ENCRYPTION_KEY', '0123456789abcdef0123456789abcdef');
    const cipher = encryptGoogleTokens({
      access_token: 'ya29.secret_access_token',
      refresh_token: '1//0g_secret_refresh',
      expires_at: Date.now() + 3600_000,
    });
    expect(cipher).not.toContain('ya29.secret_access_token');

    const decoded = decryptGoogleTokens(cipher);
    expect(decoded.access_token).toBe('ya29.secret_access_token');
    expect(decoded.refresh_token).toBe('1//0g_secret_refresh');

    const gbpForbidden = await checkGbpAccessAndAccounts('token', async () => new Response('Forbidden', { status: 403 }));
    expect(gbpForbidden.eligibilityStatus).toBe('approval_required');
    expect(gbpForbidden.accounts).toEqual([]);

    const gbpMissingScope = await checkGbpAccessAndAccounts('token', async () => new Response('Unauthorized', { status: 401 }));
    expect(gbpMissingScope.eligibilityStatus).toBe('missing_scope');
  });

  it('detects thin local pages and cookie-cutter city clones in Multi-Location SEO', () => {
    const boiler =
      'Our clinic provides premier dental implants, teeth whitening, emergency tooth care, modern digital x-rays, gentle root canal treatment, invisible aligners, friendly staff, affordable monthly payment plans, and Saturday family appointments for busy residents seeking reliable preventive oral healthcare.';

    const analysis = analyzeLocationContentUniqueness([
      {
        id: 'loc-1',
        location_name: 'Clinic Indiranagar',
        city: 'Bengaluru',
        location_url: 'https://clinic.in/locations/indiranagar',
        local_content_summary: boiler,
      },
      {
        id: 'loc-2',
        location_name: 'Clinic Koramangala',
        city: 'Koramangala',
        location_url: null,
        local_content_summary: boiler,
      },
      {
        id: 'loc-3',
        location_name: 'Clinic Mumbai',
        city: 'Mumbai',
        location_url: 'https://clinic.in/locations/bandra',
        local_content_summary: 'Short blurb.',
      },
    ]);

    expect(analysis.get('loc-1')?.duplicateContentFlag).toBe(true);
    expect(analysis.get('loc-2')?.duplicateContentFlag).toBe(true);
    expect(analysis.get('loc-2')?.recommendations.some((r) => r.title.includes('landing page URL'))).toBe(true);
    expect(analysis.get('loc-3')?.thinContentFlag).toBe(true);
    expect(analysis.get('loc-3')?.duplicateContentFlag).toBe(false);
  });

  it('hashes Developer API keys, hashes team invites, and enforces sliding-window rate limits', () => {
    const pair = generateApiKeyPair();
    expect(pair.rawKey.startsWith('cvy_live_')).toBe(true);
    expect(pair.keyHash).not.toBe(pair.rawKey);
    expect(hashApiKey(pair.rawKey)).toBe(pair.keyHash);

    const inviteHash = hashInviteToken('raw-invite-secret');
    expect(inviteHash).not.toBe('raw-invite-secret');
    expect(inviteHash).toHaveLength(64);

    expect(checkSlidingWindowRateLimit('key-1', 2, 1000).allowed).toBe(true);
    expect(checkSlidingWindowRateLimit('key-1', 2, 1100).allowed).toBe(true);
    const blocked = checkSlidingWindowRateLimit('key-1', 2, 1200);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    // After 60 seconds window slides
    expect(checkSlidingWindowRateLimit('key-1', 2, 62_000).allowed).toBe(true);
  });

  it('sanitizes white-label logos/colors against XSS and validates signed report tokens', () => {
    expect(sanitizeReportLogoUrl('https://cdn.example.com/logo.png')).toBe('https://cdn.example.com/logo.png');
    expect(sanitizeReportLogoUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(
      'data:image/png;base64,iVBORw0KGgo='
    );
    expect(sanitizeReportLogoUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeReportLogoUrl('http://insecure.example.com/logo.png')).toBeNull();
    expect(sanitizeReportLogoUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull();

    expect(sanitizeHexColor('#1A2B3C')).toBe('#1A2B3C');
    expect(sanitizeHexColor('red; background:url(x)')).toBe('#5278FF');

    const secret = 'signing_secret_minimum_16_chars';
    const token = signReportDownloadToken(
      { reportId: 'rep-1', organizationId: 'org-1', expiresAtEpochSec: 2000000000 },
      secret
    );
    expect(
      verifyReportDownloadToken(
        { reportId: 'rep-1', organizationId: 'org-1', token, nowEpochSec: 1999999000 },
        secret
      ).valid
    ).toBe(true);
    expect(
      verifyReportDownloadToken(
        { reportId: 'rep-1', organizationId: 'org-1', token, nowEpochSec: 2000000100 },
        secret
      ).valid
    ).toBe(false);
    expect(
      verifyReportDownloadToken(
        { reportId: 'rep-1', organizationId: 'org-2', token, nowEpochSec: 1999999000 },
        secret
      ).valid
    ).toBe(false);
  });

  it('supports all 13 notification categories and honest unconfigured email delivery logs', async () => {
    expect(ALL_NOTIFICATION_CATEGORIES).toHaveLength(13);
    vi.stubEnv('EMAIL_PROVIDER', 'none');

    const logged: Array<Record<string, unknown>> = [];
    const mockDb = {
      from() {
        return {
          async insert(row: Record<string, unknown>) {
            logged.push(row);
            return { error: null };
          },
        };
      },
    } as unknown as SupabaseClient;

    const res = await sendTransactionalEmail({
      supabase: mockDb,
      organizationId: 'org-1',
      to: 'founder@example.com',
      subject: 'Test Digest',
      category: 'scheduled_report',
      textBody: 'Body',
    });

    expect(res.status).toBe('skipped_unconfigured');
    expect(logged[0]?.status).toBe('skipped_unconfigured');
  });

  it('enforces Platform Admin allowlist and fail-closed auth on commercial API routes', async () => {
    expect(isPlatformAdminEmail('Admin@Citevy.ai', 'admin@citevy.ai,ops@citevy.ai')).toBe(true);
    expect(isPlatformAdminEmail('customer@company.com', 'admin@citevy.ai')).toBe(false);

    const openApiRes = await v1OpenApiGet();
    expect(openApiRes.status).toBe(200);
    const openApiJson = await openApiRes.json();
    expect(openApiJson.openapi).toBe('3.1.0');

    const v1Unauth = await v1AuditsGet(new NextRequest('http://localhost:3000/api/v1/audits'));
    expect(v1Unauth.status).toBe(401);

    vi.stubEnv('CRON_SECRET', 'cron_secret_at_least_16_chars');
    const workerUnauth = await commercialWorkerPost(
      new NextRequest('http://localhost:3000/api/jobs/commercial-worker', {
        method: 'POST',
        headers: { Authorization: 'Bearer wrong' },
      })
    );
    expect(workerUnauth.status).toBe(401);

    const orgParam = 'organizationId=11111111-1111-4111-8111-111111111111';
    const siteParam = 'websiteId=11111111-1111-4111-8111-111111111111';
    const guardedResponses = await Promise.all([
      usageGet(new NextRequest(`http://localhost:3000/api/usage?${orgParam}`)),
      googleStatusGet(new NextRequest(`http://localhost:3000/api/google/status?${siteParam}`)),
      integrationsHealthGet(new NextRequest(`http://localhost:3000/api/integrations/health?${siteParam}`)),
      agencyClientsGet(new NextRequest(`http://localhost:3000/api/agency/clients?${orgParam}`)),
      teamGet(new NextRequest(`http://localhost:3000/api/team?${orgParam}`)),
      reportsGet(new NextRequest(`http://localhost:3000/api/reports?${siteParam}`)),
      locationsGet(new NextRequest(`http://localhost:3000/api/locations?${siteParam}`)),
      developerKeysGet(new NextRequest(`http://localhost:3000/api/developer/keys?${orgParam}`)),
      notificationsGet(new NextRequest(`http://localhost:3000/api/notifications?${orgParam}`)),
      adminGet(),
      adminPatch(
        new NextRequest('http://localhost:3000/api/admin', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'override_org_plan', organizationId: '11111111-1111-4111-8111-111111111111', planId: 'agency' }),
        })
      ),
    ]);

    for (const res of guardedResponses) {
      expect([401, 403, 503]).toContain(res.status);
    }
  });
});
