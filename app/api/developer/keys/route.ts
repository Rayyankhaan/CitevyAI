import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireOrgAccess } from '@/src/server/authContext';
import {
  checkPlanEntitlement,
  loadPlanCatalog,
  resolvePlanFromCatalog,
} from '@/src/server/billing/plansAndEntitlements';
import {
  AVAILABLE_API_SCOPES,
  generateApiKeyPair,
} from '@/src/server/publicApi/apiKeyService';

const keyActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create'),
    organizationId: z.string().uuid(),
    name: z.string().trim().min(2).max(80),
    scopes: z.array(z.enum(AVAILABLE_API_SCOPES)).min(1),
    rateLimitPerMin: z.number().int().min(5).max(1000).optional().default(60),
  }),
  z.object({
    action: z.literal('rotate'),
    organizationId: z.string().uuid(),
    keyId: z.string().uuid(),
  }),
]);

export async function GET(request: NextRequest) {
  const orgId = request.nextUrl.searchParams.get('organizationId') ?? '';
  if (!z.string().uuid().safeParse(orgId).success) {
    return NextResponse.json({ error: 'Valid organizationId query parameter is required.' }, { status: 400 });
  }

  const access = await requireOrgAccess({
    organizationId: orgId,
    allowedRoles: ['owner', 'admin'],
  });
  if (!access.ok) return access.response;

  const [{ data: keys }, { data: logs }, plans] = await Promise.all([
    access.ctx.supabase
      .from('api_keys')
      .select('id, name, key_prefix, scopes, rate_limit_per_min, last_used_at, expires_at, revoked_at, created_at')
      .eq('organization_id', orgId)
      .order('created_at', { ascending: false }),
    access.ctx.supabase
      .from('api_request_logs')
      .select('id, api_key_id, method, endpoint, status_code, latency_ms, error_code, created_at')
      .eq('organization_id', orgId)
      .order('created_at', { ascending: false })
      .limit(30),
    loadPlanCatalog(access.ctx.supabase),
  ]);

  const plan = resolvePlanFromCatalog(plans, access.ctx.organization.plan_id);
  const entitlement = checkPlanEntitlement(plan, 'developerApi');

  return NextResponse.json(
    {
      keys: keys ?? [],
      logs: logs ?? [],
      entitled: entitlement.allowed,
      entitlementReason: entitlement.reason ?? null,
      monthlyApiQuota: plan.quotas.api_requests,
      availableScopes: AVAILABLE_API_SCOPES,
    },
    { status: 200 }
  );
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = keyActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid API key payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const access = await requireOrgAccess({
    organizationId: d.organizationId,
    allowedRoles: ['owner', 'admin'],
  });
  if (!access.ok) return access.response;

  const plans = await loadPlanCatalog(access.ctx.supabase);
  const plan = resolvePlanFromCatalog(plans, access.ctx.organization.plan_id);
  const ent = checkPlanEntitlement(plan, 'developerApi');
  if (!ent.allowed) {
    return NextResponse.json({ error: ent.reason ?? 'Developer API requires Growth+ plan.' }, { status: 403 });
  }

  if (d.action === 'create') {
    const pair = generateApiKeyPair();
    const { data: created, error } = await access.ctx.supabase
      .from('api_keys')
      .insert({
        organization_id: d.organizationId,
        name: d.name,
        key_prefix: pair.keyPrefix,
        key_hash: pair.keyHash,
        scopes: d.scopes,
        rate_limit_per_min: d.rateLimitPerMin,
        created_by: access.ctx.user.id,
      })
      .select('id, name, key_prefix, scopes, rate_limit_per_min, created_at')
      .single();

    if (error || !created) {
      return NextResponse.json({ error: error?.message ?? 'Failed to create API key.' }, { status: 500 });
    }

    // Plaintext rawKey is returned ONCE ONLY on creation and never stored
    return NextResponse.json({ ok: true, key: created, secretKeyOnce: pair.rawKey }, { status: 201 });
  }

  const { data: existing } = await access.ctx.supabase
    .from('api_keys')
    .select('id, name, scopes, rate_limit_per_min')
    .eq('id', d.keyId)
    .eq('organization_id', d.organizationId)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: 'API key not found.' }, { status: 404 });
  }

  await access.ctx.supabase
    .from('api_keys')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', d.keyId)
    .eq('organization_id', d.organizationId);

  const pair = generateApiKeyPair();
  const { data: rotated, error } = await access.ctx.supabase
    .from('api_keys')
    .insert({
      organization_id: d.organizationId,
      name: `${existing.name} (Rotated)`,
      key_prefix: pair.keyPrefix,
      key_hash: pair.keyHash,
      scopes: existing.scopes,
      rate_limit_per_min: existing.rate_limit_per_min,
      created_by: access.ctx.user.id,
    })
    .select('id, name, key_prefix, scopes, rate_limit_per_min, created_at')
    .single();

  if (error || !rotated) {
    return NextResponse.json({ error: error?.message ?? 'Failed rotating API key.' }, { status: 500 });
  }

  return NextResponse.json({ ok: true, key: rotated, secretKeyOnce: pair.rawKey }, { status: 200 });
}

export async function DELETE(request: NextRequest) {
  const orgId = request.nextUrl.searchParams.get('organizationId') ?? '';
  const keyId = request.nextUrl.searchParams.get('keyId') ?? '';
  if (!z.string().uuid().safeParse(orgId).success || !z.string().uuid().safeParse(keyId).success) {
    return NextResponse.json({ error: 'Valid organizationId and keyId query params required.' }, { status: 400 });
  }

  const access = await requireOrgAccess({
    organizationId: orgId,
    allowedRoles: ['owner', 'admin'],
  });
  if (!access.ok) return access.response;

  await access.ctx.supabase
    .from('api_keys')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', keyId)
    .eq('organization_id', orgId);

  return NextResponse.json({ ok: true }, { status: 200 });
}
