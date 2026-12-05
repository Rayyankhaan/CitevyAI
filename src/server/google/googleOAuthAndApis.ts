import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getServerEnv } from '@/src/lib/env';
import {
  decryptConnectorSecrets,
  encryptConnectorSecrets,
} from '@/src/server/autopilot/cryptoAndHash';
import type { GoogleConnectionRecord, GoogleServiceId } from '@/src/types/rankpilot';

export const GOOGLE_SERVICE_META: Record<
  GoogleServiceId,
  { name: string; scopes: string[]; description: string }
> = {
  gsc: {
    name: 'Google Search Console',
    scopes: [
      'openid',
      'email',
      'https://www.googleapis.com/auth/webmasters.readonly',
    ],
    description: 'Search performance clicks, impressions, CTR, average position, and query telemetry.',
  },
  ga4: {
    name: 'Google Analytics 4',
    scopes: [
      'openid',
      'email',
      'https://www.googleapis.com/auth/analytics.readonly',
    ],
    description: 'Organic search vs total sessions, engaged sessions, and conversion metrics.',
  },
  gbp: {
    name: 'Google Business Profile',
    scopes: [
      'openid',
      'email',
      'https://www.googleapis.com/auth/business.manage',
    ],
    description: 'Location profile verification, eligibility check, and customer review telemetry.',
  },
};

export interface StoredGoogleTokenBundle {
  access_token: string;
  refresh_token?: string;
  expires_at?: number;
  scope?: string;
  token_type?: string;
}

export function hashOAuthState(rawState: string): string {
  return crypto.createHash('sha256').update(rawState, 'utf8').digest('hex');
}

export function generateOAuthStatePair(): { rawState: string; stateHash: string } {
  const rawState = crypto.randomBytes(32).toString('base64url');
  return { rawState, stateHash: hashOAuthState(rawState) };
}

export function validateOAuthStateRecord(params: {
  record: {
    user_id: string;
    expires_at: string;
    consumed_at: string | null;
  } | null;
  currentUserId: string;
  nowMs?: number;
}): { valid: boolean; reason?: string } {
  if (!params.record) {
    return { valid: false, reason: 'OAuth state token is invalid or unrecognized.' };
  }
  if (params.record.consumed_at) {
    return { valid: false, reason: 'OAuth state token has already been used.' };
  }
  if (params.record.user_id !== params.currentUserId) {
    return { valid: false, reason: 'OAuth state token does not belong to the signed-in user.' };
  }
  const now = params.nowMs ?? Date.now();
  const expiresMs = Date.parse(params.record.expires_at);
  if (!Number.isFinite(expiresMs) || expiresMs <= now) {
    return { valid: false, reason: 'OAuth state token has expired. Start the connection again.' };
  }
  return { valid: true };
}

export function buildGoogleOAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  service: GoogleServiceId;
  rawState: string;
}): string {
  const meta = GOOGLE_SERVICE_META[params.service];
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', meta.scopes.join(' '));
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('state', params.rawState);
  return url.toString();
}

export async function exchangeGoogleCodeForTokens(
  params: {
    code: string;
    clientId: string;
    clientSecret: string;
    redirectUri: string;
  },
  fetchFn: typeof fetch = fetch
): Promise<StoredGoogleTokenBundle> {
  const res = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: params.code,
      client_id: params.clientId,
      client_secret: params.clientSecret,
      redirect_uri: params.redirectUri,
      grant_type: 'authorization_code',
    }).toString(),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google token exchange failed (${res.status}): ${errText.slice(0, 180)}`);
  }

  const data = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    token_type?: string;
  };

  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: Date.now() + Number(data.expires_in ?? 3600) * 1000,
    scope: data.scope,
    token_type: data.token_type,
  };
}

export async function refreshGoogleAccessToken(
  params: {
    refreshToken: string;
    clientId: string;
    clientSecret: string;
  },
  fetchFn: typeof fetch = fetch
): Promise<StoredGoogleTokenBundle> {
  const res = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: params.refreshToken,
      client_id: params.clientId,
      client_secret: params.clientSecret,
      grant_type: 'refresh_token',
    }).toString(),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google token refresh failed (${res.status}): ${errText.slice(0, 180)}`);
  }

  const data = (await res.json()) as {
    access_token: string;
    expires_in?: number;
    scope?: string;
    token_type?: string;
  };

  return {
    access_token: data.access_token,
    refresh_token: params.refreshToken,
    expires_at: Date.now() + Number(data.expires_in ?? 3600) * 1000,
    scope: data.scope,
    token_type: data.token_type,
  };
}

export function encryptGoogleTokens(tokens: StoredGoogleTokenBundle): string {
  return encryptConnectorSecrets({
    authMode: 'oauth_token',
    secretToken: JSON.stringify(tokens),
  });
}

export function decryptGoogleTokens(encoded: string): StoredGoogleTokenBundle {
  const unwrapped = decryptConnectorSecrets(encoded);
  if (!unwrapped.secretToken) {
    throw new Error('Encrypted Google token payload missing access token.');
  }
  return JSON.parse(unwrapped.secretToken) as StoredGoogleTokenBundle;
}

export async function ensureFreshGoogleAccessToken(params: {
  adminClient: SupabaseClient;
  connectionId: string;
  encryptedTokens: string;
}): Promise<string> {
  const tokens = decryptGoogleTokens(params.encryptedTokens);
  const env = getServerEnv();
  const isExpiring = !tokens.expires_at || tokens.expires_at < Date.now() + 120_000;

  if (!isExpiring) {
    return tokens.access_token;
  }

  if (!tokens.refresh_token || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    throw new Error('Google OAuth access token expired and refresh credentials are unavailable.');
  }

  const refreshed = await refreshGoogleAccessToken({
    refreshToken: tokens.refresh_token,
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
  });

  await params.adminClient
    .from('oauth_connections')
    .update({
      encrypted_tokens: encryptGoogleTokens(refreshed),
      token_expires_at: refreshed.expires_at ? new Date(refreshed.expires_at).toISOString() : null,
      status: 'connected',
      last_error: null,
    })
    .eq('id', params.connectionId);

  return refreshed.access_token;
}

export async function fetchGoogleUserEmail(accessToken: string, fetchFn: typeof fetch = fetch): Promise<string | null> {
  const res = await fetchFn('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { email?: string };
  return data.email ?? null;
}

export async function listGscSites(
  accessToken: string,
  fetchFn: typeof fetch = fetch
): Promise<{ ok: boolean; sites: Array<{ siteUrl: string; permissionLevel: string }>; error?: string }> {
  const res = await fetchFn('https://www.googleapis.com/webmasters/v3/sites', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    return { ok: false, sites: [], error: `GSC sites request returned ${res.status}.` };
  }
  const data = (await res.json()) as { siteEntry?: Array<{ siteUrl: string; permissionLevel: string }> };
  return { ok: true, sites: data.siteEntry ?? [] };
}

export async function queryGscAnalytics(
  params: { accessToken: string; siteUrl: string; startDate: string; endDate: string },
  fetchFn: typeof fetch = fetch
) {
  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(
    params.siteUrl
  )}/searchAnalytics/query`;

  const [res, dailyRes] = await Promise.all([
    fetchFn(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        startDate: params.startDate,
        endDate: params.endDate,
        dimensions: ['query', 'page'],
        rowLimit: 50,
      }),
    }),
    fetchFn(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        startDate: params.startDate,
        endDate: params.endDate,
        dimensions: ['date'],
        rowLimit: 90,
      }),
    }).catch(() => null),
  ]);

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`GSC analytics query failed (${res.status}): ${errText.slice(0, 180)}`);
  }

  const json = (await res.json()) as {
    rows?: Array<{
      keys?: string[];
      clicks?: number;
      impressions?: number;
      ctr?: number;
      position?: number;
    }>;
  };

  let dailySeries: Array<{
    date: string;
    clicks: number;
    impressions: number;
    ctr: number;
    position: number;
  }> = [];

  if (dailyRes && dailyRes.ok) {
    const dailyJson = (await dailyRes.json().catch(() => ({}))) as {
      rows?: Array<{
        keys?: string[];
        clicks?: number;
        impressions?: number;
        ctr?: number;
        position?: number;
      }>;
    };
    dailySeries = (dailyJson.rows ?? [])
      .map((r) => ({
        date: String(r.keys?.[0] ?? ''),
        clicks: Number(r.clicks ?? 0),
        impressions: Number(r.impressions ?? 0),
        ctr: Number(((r.ctr ?? 0) * 100).toFixed(2)),
        position: Number((r.position ?? 0).toFixed(1)),
      }))
      .filter((d) => Boolean(d.date))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  const rows = (json.rows ?? []).map((r) => ({
    query: r.keys?.[0] ?? '',
    page: r.keys?.[1] ?? '',
    clicks: Number(r.clicks ?? 0),
    impressions: Number(r.impressions ?? 0),
    ctr: Number(((r.ctr ?? 0) * 100).toFixed(2)),
    position: Number((r.position ?? 0).toFixed(1)),
  }));

  const totalClicks =
    dailySeries.length > 0
      ? dailySeries.reduce((s, d) => s + d.clicks, 0)
      : rows.reduce((s, r) => s + r.clicks, 0);
  const totalImpressions =
    dailySeries.length > 0
      ? dailySeries.reduce((s, d) => s + d.impressions, 0)
      : rows.reduce((s, r) => s + r.impressions, 0);
  const avgPosition =
    dailySeries.length > 0
      ? Number((dailySeries.reduce((s, d) => s + d.position, 0) / dailySeries.length).toFixed(1))
      : rows.length > 0
      ? Number((rows.reduce((s, r) => s + r.position, 0) / rows.length).toFixed(1))
      : 0;

  return {
    summary: {
      clicks: totalClicks,
      impressions: totalImpressions,
      ctr: totalImpressions > 0 ? Number(((totalClicks / totalImpressions) * 100).toFixed(2)) : 0,
      avgPosition,
      queryCount: rows.length,
      dailySeries,
    },
    rows,
  };
}

export async function listGa4Properties(
  accessToken: string,
  fetchFn: typeof fetch = fetch
): Promise<{ ok: boolean; properties: Array<{ id: string; displayName: string }>; error?: string }> {
  const res = await fetchFn('https://analyticsadmin.googleapis.com/v1beta/accountSummaries', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    return { ok: false, properties: [], error: `GA4 Admin API returned ${res.status}.` };
  }
  const data = (await res.json()) as {
    accountSummaries?: Array<{ propertySummaries?: Array<{ property: string; displayName: string }> }>;
  };
  const props: Array<{ id: string; displayName: string }> = [];
  for (const acc of data.accountSummaries ?? []) {
    for (const p of acc.propertySummaries ?? []) {
      props.push({ id: p.property, displayName: p.displayName });
    }
  }
  return { ok: true, properties: props };
}

export async function queryGa4Traffic(
  params: { accessToken: string; propertyId: string; startDate: string; endDate: string },
  fetchFn: typeof fetch = fetch
) {
  const cleanProp = params.propertyId.startsWith('properties/')
    ? params.propertyId
    : `properties/${params.propertyId}`;

  const res = await fetchFn(`https://analyticsdata.googleapis.com/v1beta/${cleanProp}:runReport`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      dateRanges: [{ startDate: params.startDate, endDate: params.endDate }],
      dimensions: [{ name: 'sessionDefaultChannelGroup' }],
      metrics: [
        { name: 'sessions' },
        { name: 'engagedSessions' },
        { name: 'conversions' },
      ],
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`GA4 Data API failed (${res.status}): ${text.slice(0, 180)}`);
  }

  const json = (await res.json()) as {
    rows?: Array<{
      dimensionValues?: Array<{ value: string }>;
      metricValues?: Array<{ value: string }>;
    }>;
  };

  const rows = (json.rows ?? []).map((r) => ({
    channel: r.dimensionValues?.[0]?.value ?? 'Other',
    sessions: Number(r.metricValues?.[0]?.value ?? 0),
    engagedSessions: Number(r.metricValues?.[1]?.value ?? 0),
    conversions: Number(r.metricValues?.[2]?.value ?? 0),
  }));

  const totalSessions = rows.reduce((s, r) => s + r.sessions, 0);
  const organicRow = rows.find((r) => r.channel.toLowerCase().includes('organic search'));
  const totalConversions = rows.reduce((s, r) => s + r.conversions, 0);

  return {
    summary: {
      totalSessions,
      organicSessions: organicRow?.sessions ?? 0,
      organicConversions: organicRow?.conversions ?? 0,
      totalConversions,
    },
    rows,
  };
}

export async function checkGbpAccessAndAccounts(
  accessToken: string,
  fetchFn: typeof fetch = fetch
): Promise<{
  eligibilityStatus: GoogleConnectionRecord['eligibilityStatus'];
  accounts: Array<{ name: string; accountName: string }>;
  error?: string;
}> {
  const res = await fetchFn('https://mybusinessaccountmanagement.googleapis.com/v1/accounts', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (res.status === 403) {
    return {
      eligibilityStatus: 'approval_required',
      accounts: [],
      error:
        'Google Business Profile API returned 403 Forbidden. Google Cloud GBP API quota approval is required before reading/writing live GBP locations.',
    };
  }
  if (res.status === 401) {
    return {
      eligibilityStatus: 'missing_scope',
      accounts: [],
      error: 'Google Business Profile OAuth token is missing business.manage scope or expired.',
    };
  }
  if (!res.ok) {
    return {
      eligibilityStatus: 'unknown',
      accounts: [],
      error: `Google Business Profile API returned status ${res.status}.`,
    };
  }

  const json = (await res.json()) as {
    accounts?: Array<{ name: string; accountName?: string }>;
  };

  return {
    eligibilityStatus: 'eligible',
    accounts: (json.accounts ?? []).map((a) => ({
      name: a.name,
      accountName: a.accountName ?? a.name,
    })),
  };
}

export async function loadGoogleConnectionsSummary(params: {
  supabase: SupabaseClient;
  websiteId: string;
}): Promise<GoogleConnectionRecord[]> {
  const [{ data: connRows }, { data: snapRows }] = await Promise.all([
    params.supabase
      .from('oauth_connections')
      .select(
        'id, service, status, eligibility_status, account_email, selected_property, selected_property_label, scopes, last_synced_at, last_error, metadata_json'
      )
      .eq('website_id', params.websiteId),
    params.supabase
      .from('google_telemetry_snapshots')
      .select('service, property_identifier, date_range_start, date_range_end, summary_json, rows_json, retrieved_at')
      .eq('website_id', params.websiteId)
      .order('retrieved_at', { ascending: false })
      .limit(15),
  ]);

  const services: GoogleServiceId[] = ['gsc', 'ga4', 'gbp'];
  return services.map((service) => {
    const conn = (connRows ?? []).find((c) => c.service === service);
    const snap = (snapRows ?? []).find((s) => s.service === service);
    const meta = (conn?.metadata_json ?? {}) as { availableProperties?: Array<{ id: string; label: string }> };
    const availableProperties = Array.isArray(meta.availableProperties) ? meta.availableProperties : [];

    return {
      id: conn?.id ? String(conn.id) : undefined,
      service,
      name: GOOGLE_SERVICE_META[service].name,
      status: ((conn?.status as string) ?? 'not_connected') as GoogleConnectionRecord['status'],
      eligibilityStatus: ((conn?.eligibility_status as string) ??
        'unknown') as GoogleConnectionRecord['eligibilityStatus'],
      accountEmail: conn?.account_email ? String(conn.account_email) : null,
      selectedProperty: conn?.selected_property ? String(conn.selected_property) : null,
      selectedPropertyLabel: conn?.selected_property_label ? String(conn.selected_property_label) : null,
      scopes: Array.isArray(conn?.scopes) ? conn.scopes.map(String) : GOOGLE_SERVICE_META[service].scopes,
      lastSyncedAt: conn?.last_synced_at ? String(conn.last_synced_at) : null,
      lastError: conn?.last_error ? String(conn.last_error) : null,
      availableProperties,
      latestSnapshot: snap
        ? {
            propertyIdentifier: String(snap.property_identifier),
            dateRangeStart: String(snap.date_range_start),
            dateRangeEnd: String(snap.date_range_end),
            summary: (snap.summary_json as Record<string, unknown>) ?? {},
            rows: Array.isArray(snap.rows_json)
              ? (snap.rows_json as Array<Record<string, unknown>>)
              : [],
            retrievedAt: String(snap.retrieved_at),
          }
        : null,
    };
  });
}
