import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { testIntegrationConnection } from '@/src/server/autopilot/adapters';
import {
  decryptConnectorSecrets,
  encryptConnectorSecrets,
} from '@/src/server/autopilot/cryptoAndHash';
import type { IntegrationProviderId } from '@/src/types/rankpilot';

const healthActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('check_health'),
    websiteId: z.string().uuid(),
    provider: z.enum(['wordpress', 'shopify', 'webflow', 'webhook', 'custom_cms']),
  }),
  z.object({
    action: z.literal('rotate_credentials'),
    websiteId: z.string().uuid(),
    provider: z.enum(['wordpress', 'shopify', 'webflow', 'webhook', 'custom_cms']),
    secretToken: z.string().min(6).optional(),
    webhookSecret: z.string().min(8).optional(),
  }),
]);

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query param is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  const { data: logs } = await access.ctx.supabase
    .from('audit_logs')
    .select('id, event_type, metadata, created_at')
    .eq('organization_id', access.ctx.organization.id)
    .in('event_type', [
      'integration.configured',
      'integration.disconnected',
      'integration.health_checked',
      'integration.credentials_rotated',
    ])
    .order('created_at', { ascending: false })
    .limit(20);

  return NextResponse.json({ logs: logs ?? [] }, { status: 200 });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = healthActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid integration health request.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'manager'],
  });
  if (!access.ok) return access.response;

  const { data: row } = await access.ctx.supabase
    .from('integrations')
    .select('*')
    .eq('website_id', parsed.data.websiteId)
    .eq('provider', parsed.data.provider)
    .maybeSingle();

  if (!row || !row.encrypted_credentials) {
    return NextResponse.json(
      { error: `${parsed.data.provider} is not configured with credentials yet.` },
      { status: 400 }
    );
  }

  let creds;
  try {
    creds = decryptConnectorSecrets(String(row.encrypted_credentials));
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to decrypt stored credentials.' },
      { status: 503 }
    );
  }

  if (parsed.data.action === 'rotate_credentials') {
    if (!parsed.data.secretToken && !parsed.data.webhookSecret) {
      return NextResponse.json({ error: 'Provide a new token or webhook secret to rotate.' }, { status: 400 });
    }
    const updatedCreds = {
      ...creds,
      ...(parsed.data.secretToken ? { secretToken: parsed.data.secretToken } : {}),
      ...(parsed.data.webhookSecret ? { webhookSecret: parsed.data.webhookSecret } : {}),
    };
    const encrypted = encryptConnectorSecrets(updatedCreds);
    await access.ctx.supabase
      .from('integrations')
      .update({
        encrypted_credentials: encrypted,
        last_error: null,
      })
      .eq('id', row.id);

    await access.ctx.supabase.from('audit_logs').insert({
      organization_id: access.ctx.organization.id,
      actor_user_id: access.ctx.user.id,
      event_type: 'integration.credentials_rotated',
      resource_type: 'integration',
      resource_id: row.id,
      metadata: { provider: parsed.data.provider, website_id: parsed.data.websiteId },
    });

    return NextResponse.json({ ok: true, message: 'Credentials rotated and encrypted.' }, { status: 200 });
  }

  if (!row.endpoint_url) {
    return NextResponse.json(
      { error: 'Endpoint URL is required before running a live connectivity health check.' },
      { status: 400 }
    );
  }

  const check = await testIntegrationConnection({
    provider: parsed.data.provider as Exclude<IntegrationProviderId, 'manual_preview'>,
    endpointUrl: String(row.endpoint_url),
    credentials: creds,
  });

  await access.ctx.supabase
    .from('integrations')
    .update({
      status: check.ok ? 'connected' : 'token_expired',
      last_synced_at: check.ok ? new Date().toISOString() : row.last_synced_at,
      last_error: check.ok ? null : check.message,
    })
    .eq('id', row.id);

  await access.ctx.supabase.from('audit_logs').insert({
    organization_id: access.ctx.organization.id,
    actor_user_id: access.ctx.user.id,
    event_type: 'integration.health_checked',
    resource_type: 'integration',
    resource_id: row.id,
    metadata: { provider: parsed.data.provider, ok: check.ok, httpStatus: check.httpStatus },
  });

  if (!check.ok) {
    const { createSupabaseAdminClient } = await import('@/src/lib/supabase/server');
    const notifDb = createSupabaseAdminClient() ?? access.ctx.supabase;
    await notifDb.from('notifications').insert({
      organization_id: access.ctx.organization.id,
      category: 'integration_failure',
      severity: 'warning',
      title: `${parsed.data.provider} integration health check failed`,
      subtitle: check.message,
      target_section: '/dashboard?section=integrations',
    });
  }

  return NextResponse.json({ ok: check.ok, testResult: check }, { status: 200 });
}
