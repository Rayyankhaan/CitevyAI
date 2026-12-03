import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getEnvDiagnostics } from '@/src/lib/env';
import { createSupabaseAdminClient } from '@/src/lib/supabase/server';
import { requireWebsiteAccess } from '@/src/server/authContext';
import {
  checkGbpAccessAndAccounts,
  ensureFreshGoogleAccessToken,
  loadGoogleConnectionsSummary,
  queryGa4Traffic,
  queryGscAnalytics,
} from '@/src/server/google/googleOAuthAndApis';

const actionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('select_property'),
    websiteId: z.string().uuid(),
    service: z.enum(['gsc', 'ga4', 'gbp']),
    propertyId: z.string().min(1),
    propertyLabel: z.string().min(1),
  }),
  z.object({
    action: z.literal('sync_telemetry'),
    websiteId: z.string().uuid(),
    service: z.enum(['gsc', 'ga4', 'gbp']),
    days: z.number().int().min(7).max(90).optional().default(28),
  }),
]);

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  const connections = await loadGoogleConnectionsSummary({
    supabase: access.ctx.supabase,
    websiteId,
  });

  const diag = getEnvDiagnostics();
  return NextResponse.json(
    {
      connections,
      googleOAuthConfigured: diag.googleOAuthConfigured,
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

  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid Google telemetry action.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'analyst', 'editor'],
  });
  if (!access.ok) return access.response;

  const adminClient = createSupabaseAdminClient();
  if (!adminClient) {
    return NextResponse.json(
      { error: 'SUPABASE_SERVICE_ROLE_KEY is required for Google OAuth token access.' },
      { status: 503 }
    );
  }

  if (parsed.data.action === 'select_property') {
    await adminClient
      .from('oauth_connections')
      .update({
        selected_property: parsed.data.propertyId,
        selected_property_label: parsed.data.propertyLabel,
        status: 'connected',
      })
      .eq('website_id', parsed.data.websiteId)
      .eq('service', parsed.data.service);

    return NextResponse.json({ ok: true }, { status: 200 });
  }

  const { data: conn } = await adminClient
    .from('oauth_connections')
    .select('*')
    .eq('website_id', parsed.data.websiteId)
    .eq('service', parsed.data.service)
    .maybeSingle();

  if (!conn || !conn.encrypted_tokens) {
    return NextResponse.json(
      { error: `${parsed.data.service.toUpperCase()} is not connected for this website yet.` },
      { status: 400 }
    );
  }

  try {
    const accessToken = await ensureFreshGoogleAccessToken({
      adminClient,
      connectionId: String(conn.id),
      encryptedTokens: String(conn.encrypted_tokens),
    });

    const end = new Date();
    const start = new Date(end.getTime() - parsed.data.days * 86_400_000);
    const startDate = start.toISOString().slice(0, 10);
    const endDate = end.toISOString().slice(0, 10);
    const prop = String(conn.selected_property ?? '');

    if (parsed.data.service === 'gsc') {
      if (!prop) {
        return NextResponse.json({ error: 'Select a verified GSC property before syncing.' }, { status: 400 });
      }
      const gsc = await queryGscAnalytics({ accessToken, siteUrl: prop, startDate, endDate });
      await adminClient.from('google_telemetry_snapshots').insert({
        organization_id: access.ctx.organization.id,
        website_id: access.ctx.website.id,
        service: 'gsc',
        property_identifier: prop,
        date_range_start: startDate,
        date_range_end: endDate,
        summary_json: gsc.summary,
        rows_json: gsc.rows,
      });
      await adminClient
        .from('oauth_connections')
        .update({ last_synced_at: new Date().toISOString(), status: 'connected', last_error: null })
        .eq('id', conn.id);

      return NextResponse.json({ ok: true, service: 'gsc', snapshot: gsc }, { status: 200 });
    }

    if (parsed.data.service === 'ga4') {
      if (!prop) {
        return NextResponse.json({ error: 'Select a GA4 property before syncing.' }, { status: 400 });
      }
      const ga4 = await queryGa4Traffic({ accessToken, propertyId: prop, startDate, endDate });
      await adminClient.from('google_telemetry_snapshots').insert({
        organization_id: access.ctx.organization.id,
        website_id: access.ctx.website.id,
        service: 'ga4',
        property_identifier: prop,
        date_range_start: startDate,
        date_range_end: endDate,
        summary_json: ga4.summary,
        rows_json: ga4.rows,
      });
      await adminClient
        .from('oauth_connections')
        .update({ last_synced_at: new Date().toISOString(), status: 'connected', last_error: null })
        .eq('id', conn.id);

      return NextResponse.json({ ok: true, service: 'ga4', snapshot: ga4 }, { status: 200 });
    }

    const gbp = await checkGbpAccessAndAccounts(accessToken);
    if (gbp.eligibilityStatus !== 'eligible') {
      await adminClient
        .from('oauth_connections')
        .update({
          eligibility_status: gbp.eligibilityStatus,
          status: 'insufficient_permissions',
          last_error: gbp.error ?? 'GBP approval required',
        })
        .eq('id', conn.id);
      return NextResponse.json({ ok: false, eligibilityStatus: gbp.eligibilityStatus, error: gbp.error }, { status: 403 });
    }

    await adminClient.from('google_telemetry_snapshots').insert({
      organization_id: access.ctx.organization.id,
      website_id: access.ctx.website.id,
      service: 'gbp',
      property_identifier: prop || gbp.accounts[0]?.name || 'accounts',
      date_range_start: startDate,
      date_range_end: endDate,
      summary_json: { accountsCount: gbp.accounts.length },
      rows_json: gbp.accounts,
    });
    await adminClient
      .from('oauth_connections')
      .update({
        eligibility_status: 'eligible',
        status: 'connected',
        last_synced_at: new Date().toISOString(),
        last_error: null,
      })
      .eq('id', conn.id);

    return NextResponse.json({ ok: true, service: 'gbp', accounts: gbp.accounts }, { status: 200 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Google telemetry sync failed.';
    await adminClient
      .from('oauth_connections')
      .update({ last_error: msg, status: 'error' })
      .eq('id', conn.id);
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}

export async function DELETE(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  const service = request.nextUrl.searchParams.get('service') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success || !['gsc', 'ga4', 'gbp'].includes(service)) {
    return NextResponse.json({ error: 'Valid websiteId and service query params required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({
    websiteId,
    allowedRoles: ['owner', 'admin', 'manager'],
  });
  if (!access.ok) return access.response;

  const adminClient = createSupabaseAdminClient();
  if (!adminClient) {
    return NextResponse.json({ error: 'Service role client unavailable.' }, { status: 503 });
  }

  await adminClient
    .from('oauth_connections')
    .delete()
    .eq('website_id', websiteId)
    .eq('service', service);

  return NextResponse.json({ ok: true }, { status: 200 });
}
