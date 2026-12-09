import { NextRequest, NextResponse } from 'next/server';
import { resolveServerAppOrigin, sanitizeNextPath } from '@/src/lib/appUrl';
import { getServerEnv } from '@/src/lib/env';
import { createSupabaseAdminClient } from '@/src/lib/supabase/server';
import { requireAuthenticatedSession } from '@/src/server/authContext';
import {
  checkGbpAccessAndAccounts,
  encryptGoogleTokens,
  exchangeGoogleCodeForTokens,
  fetchGoogleUserEmail,
  hashOAuthState,
  listGa4Properties,
  listGscSites,
  validateOAuthStateRecord,
} from '@/src/server/google/googleOAuthAndApis';
import type { GoogleServiceId } from '@/src/types/rankpilot';

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code') ?? '';
  const rawState = request.nextUrl.searchParams.get('state') ?? '';
  const oauthErr = request.nextUrl.searchParams.get('error');

  const appOrigin = resolveServerAppOrigin(request);

  if (oauthErr) {
    return NextResponse.redirect(
      new URL(`/dashboard?section=integrations&oauth_error=${encodeURIComponent(oauthErr)}`, appOrigin)
    );
  }

  if (!code || !rawState) {
    return NextResponse.json({ error: 'Missing OAuth code or state parameter.' }, { status: 400 });
  }

  const session = await requireAuthenticatedSession();
  if (!session.ok) return session.response;

  const env = getServerEnv();
  const adminClient = createSupabaseAdminClient();
  if (!adminClient || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    return NextResponse.json(
      { error: 'Google OAuth callback server environment is not fully configured.' },
      { status: 503 }
    );
  }

  const stateHash = hashOAuthState(rawState);
  const { data: stateRow } = await adminClient
    .from('oauth_states')
    .select('*')
    .eq('state_hash', stateHash)
    .maybeSingle();

  const check = validateOAuthStateRecord({
    record: stateRow
      ? {
          user_id: String(stateRow.user_id),
          expires_at: String(stateRow.expires_at),
          consumed_at: stateRow.consumed_at ? String(stateRow.consumed_at) : null,
        }
      : null,
    currentUserId: session.ctx.user.id,
  });

  if (!check.valid || !stateRow) {
    return NextResponse.json({ error: check.reason ?? 'Invalid OAuth state.' }, { status: 403 });
  }

  // Mark state consumed immediately (single-use CSRF token)
  await adminClient
    .from('oauth_states')
    .update({ consumed_at: new Date().toISOString() })
    .eq('id', stateRow.id);

  const service = stateRow.service as GoogleServiceId;
  const redirectUri = `${appOrigin}/api/google/oauth/callback`;

  try {
    const tokens = await exchangeGoogleCodeForTokens({
      code,
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      redirectUri,
    });
    const accountEmail = await fetchGoogleUserEmail(tokens.access_token);
    const encryptedTokens = encryptGoogleTokens(tokens);

    let status: string = 'pending_property';
    let eligibilityStatus: string = 'eligible';
    let selectedProperty: string | null = null;
    let selectedPropertyLabel: string | null = null;
    let lastError: string | null = null;
    let availableProperties: Array<{ id: string; label: string }> = [];

    if (service === 'gsc') {
      const gsc = await listGscSites(tokens.access_token);
      if (!gsc.ok) {
        status = 'insufficient_permissions';
        eligibilityStatus = 'missing_scope';
        lastError = gsc.error ?? null;
      } else {
        availableProperties = gsc.sites.map((s) => ({ id: s.siteUrl, label: `${s.siteUrl} (${s.permissionLevel})` }));
        if (availableProperties[0]) {
          selectedProperty = availableProperties[0].id;
          selectedPropertyLabel = availableProperties[0].label;
          status = 'connected';
        }
      }
    } else if (service === 'ga4') {
      const ga4 = await listGa4Properties(tokens.access_token);
      if (!ga4.ok) {
        status = 'insufficient_permissions';
        eligibilityStatus = 'missing_scope';
        lastError = ga4.error ?? null;
      } else {
        availableProperties = ga4.properties.map((p) => ({ id: p.id, label: p.displayName }));
        if (availableProperties[0]) {
          selectedProperty = availableProperties[0].id;
          selectedPropertyLabel = availableProperties[0].label;
          status = 'connected';
        }
      }
    } else if (service === 'gbp') {
      const gbp = await checkGbpAccessAndAccounts(tokens.access_token);
      eligibilityStatus = gbp.eligibilityStatus;
      if (gbp.eligibilityStatus !== 'eligible') {
        status = 'insufficient_permissions';
        lastError = gbp.error ?? 'Google Business Profile approval required.';
      } else {
        availableProperties = gbp.accounts.map((a) => ({ id: a.name, label: a.accountName }));
        if (availableProperties[0]) {
          selectedProperty = availableProperties[0].id;
          selectedPropertyLabel = availableProperties[0].label;
          status = 'connected';
        }
      }
    }

    await adminClient.from('oauth_connections').upsert(
      {
        organization_id: stateRow.organization_id,
        website_id: stateRow.website_id,
        user_id: session.ctx.user.id,
        provider: 'google',
        service,
        status,
        eligibility_status: eligibilityStatus,
        account_email: accountEmail,
        selected_property: selectedProperty,
        selected_property_label: selectedPropertyLabel,
        scopes: (tokens.scope ?? '').split(/\s+/).filter(Boolean),
        encrypted_tokens: encryptedTokens,
        token_expires_at: tokens.expires_at ? new Date(tokens.expires_at).toISOString() : null,
        last_error: lastError,
        metadata_json: { availableProperties },
      },
      { onConflict: 'website_id,service' }
    );

    const rawPath = String(stateRow.return_path || '/dashboard?section=integrations');
    const safePath = rawPath.startsWith('/dashboard')
      ? sanitizeNextPath(rawPath, '/dashboard?section=integrations')
      : '/dashboard?section=integrations';
    const url = new URL(safePath, appOrigin);
    url.searchParams.set('google_connected', service);
    return NextResponse.redirect(url);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Google OAuth callback error';
    const url = new URL('/dashboard?section=integrations', appOrigin);
    url.searchParams.set('oauth_error', msg);
    return NextResponse.redirect(url);
  }
}
