import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '@/src/lib/supabase/server';
import {
  checkPlanEntitlement,
  loadPlanCatalog,
  resolvePlanFromCatalog,
} from '@/src/server/billing/plansAndEntitlements';
import { consumeOrgQuota } from '@/src/server/usage/quotaService';

export const AVAILABLE_API_SCOPES = [
  'read:audits',
  'read:visibility',
  'read:citations',
  'read:content',
  'read:reports',
  'read:autopilot',
] as const;

export type ApiScope = (typeof AVAILABLE_API_SCOPES)[number];

const API_KEY_RATE_BUCKETS = new Map<string, number[]>();

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey.trim(), 'utf8').digest('hex');
}

export function generateApiKeyPair(): { rawKey: string; keyPrefix: string; keyHash: string } {
  const random = crypto.randomBytes(24).toString('base64url');
  const rawKey = `cvy_live_${random}`;
  const keyPrefix = rawKey.slice(0, 16);
  const keyHash = hashApiKey(rawKey);
  return { rawKey, keyPrefix, keyHash };
}

export function checkSlidingWindowRateLimit(
  bucketId: string,
  maxPerMinute: number,
  nowMs = Date.now()
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const cutoff = nowMs - 60_000;
  const active = (API_KEY_RATE_BUCKETS.get(bucketId) ?? []).filter((ts) => ts > cutoff);
  if (active.length >= maxPerMinute) {
    const oldest = active[0] ?? nowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + 60_000 - nowMs) / 1000));
    API_KEY_RATE_BUCKETS.set(bucketId, active);
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }
  active.push(nowMs);
  API_KEY_RATE_BUCKETS.set(bucketId, active);
  return {
    allowed: true,
    remaining: Math.max(0, maxPerMinute - active.length),
    retryAfterSeconds: 0,
  };
}

export function resetApiRateBucketsForTests() {
  API_KEY_RATE_BUCKETS.clear();
}

export function extractBearerToken(authHeader: string | null): string | null {
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

export interface AuthenticatedPublicApiContext {
  adminClient: SupabaseClient;
  organizationId: string;
  apiKeyId: string;
  planId: string;
  scopes: string[];
  startedAt: number;
}

export async function authenticatePublicApiRequest(
  request: NextRequest,
  requiredScope: ApiScope
): Promise<
  | { ok: true; ctx: AuthenticatedPublicApiContext }
  | { ok: false; response: NextResponse }
> {
  const startedAt = Date.now();
  const token = extractBearerToken(request.headers.get('authorization'));
  if (!token || !token.startsWith('cvy_live_')) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Missing or invalid Bearer API key (expected cvy_live_... token).' },
        { status: 401 }
      ),
    };
  }

  const adminClient = createSupabaseAdminClient();
  if (!adminClient) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Public API backend is unavailable (SUPABASE_SERVICE_ROLE_KEY not configured).' },
        { status: 503 }
      ),
    };
  }

  const keyHash = hashApiKey(token);
  const { data: keyRow } = await adminClient
    .from('api_keys')
    .select('id, organization_id, scopes, rate_limit_per_min, expires_at, revoked_at')
    .eq('key_hash', keyHash)
    .maybeSingle();

  if (!keyRow || keyRow.revoked_at) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'API key is invalid or revoked.' }, { status: 401 }),
    };
  }

  if (keyRow.expires_at && Date.parse(String(keyRow.expires_at)) <= Date.now()) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'API key has expired.' }, { status: 401 }),
    };
  }

  const scopes = Array.isArray(keyRow.scopes) ? keyRow.scopes.map(String) : [];
  if (!scopes.includes(requiredScope)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: `API key lacks required scope "${requiredScope}".` },
        { status: 403 }
      ),
    };
  }

  const { data: orgRow } = await adminClient
    .from('organizations')
    .select('id, plan_id')
    .eq('id', keyRow.organization_id)
    .maybeSingle();

  if (!orgRow) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Owning organization not found.' }, { status: 404 }),
    };
  }

  const plans = await loadPlanCatalog(adminClient);
  const plan = resolvePlanFromCatalog(plans, String(orgRow.plan_id));
  const ent = checkPlanEntitlement(plan, 'developerApi');
  if (!ent.allowed) {
    return {
      ok: false,
      response: NextResponse.json({ error: ent.reason ?? 'Developer API requires Growth+ plan.' }, { status: 403 }),
    };
  }

  const rate = checkSlidingWindowRateLimit(String(keyRow.id), Number(keyRow.rate_limit_per_min ?? 60));
  if (!rate.allowed) {
    await adminClient.from('api_request_logs').insert({
      organization_id: keyRow.organization_id,
      api_key_id: keyRow.id,
      method: request.method,
      endpoint: request.nextUrl.pathname,
      status_code: 429,
      latency_ms: Date.now() - startedAt,
      error_code: 'RATE_LIMITED',
    });
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'API key per-minute rate limit exceeded.' },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfterSeconds) } }
      ),
    };
  }

  const quota = await consumeOrgQuota({
    supabase: adminClient,
    organizationId: String(keyRow.organization_id),
    metric: 'api_requests',
    units: 1,
    planId: String(orgRow.plan_id),
    sourceRoute: request.nextUrl.pathname,
  });

  if (!quota.allowed) {
    await adminClient.from('api_request_logs').insert({
      organization_id: keyRow.organization_id,
      api_key_id: keyRow.id,
      method: request.method,
      endpoint: request.nextUrl.pathname,
      status_code: 429,
      latency_ms: Date.now() - startedAt,
      error_code: 'MONTHLY_API_QUOTA_EXCEEDED',
    });
    return {
      ok: false,
      response: NextResponse.json(
        { error: `Monthly Developer API quota reached (${quota.used}/${quota.limit}).` },
        { status: 429 }
      ),
    };
  }

  await adminClient
    .from('api_keys')
    .update({ last_used_at: new Date().toISOString() })
    .eq('id', keyRow.id);

  return {
    ok: true,
    ctx: {
      adminClient,
      organizationId: String(keyRow.organization_id),
      apiKeyId: String(keyRow.id),
      planId: String(orgRow.plan_id),
      scopes,
      startedAt,
    },
  };
}

export async function logPublicApiResponse(params: {
  ctx: AuthenticatedPublicApiContext;
  request: NextRequest;
  statusCode: number;
  errorCode?: string;
}) {
  await params.ctx.adminClient.from('api_request_logs').insert({
    organization_id: params.ctx.organizationId,
    api_key_id: params.ctx.apiKeyId,
    method: params.request.method,
    endpoint: params.request.nextUrl.pathname,
    status_code: params.statusCode,
    latency_ms: Date.now() - params.ctx.startedAt,
    error_code: params.errorCode ?? null,
  });
}
