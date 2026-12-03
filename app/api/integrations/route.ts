import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { configureIntegrationSchema } from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import {
  getIntegrationDescriptor,
  INTEGRATION_CATALOG,
  testIntegrationConnection,
} from '@/src/server/autopilot/adapters';
import {
  encryptConnectorSecrets,
  type EncryptedConnectorCredentials,
} from '@/src/server/autopilot/cryptoAndHash';
import { validateAndResolveUrl } from '@/src/server/crawler/ssrfGuard';

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  // Explicitly exclude encrypted_credentials from projection so secrets never leave the server
  const { data: rows, error } = await access.ctx.supabase
    .from('integrations')
    .select('id, provider, status, account_detail, endpoint_url, capabilities, adapter_metadata, last_synced_at, last_error')
    .eq('website_id', websiteId);

  if (error) {
    return NextResponse.json({ error: 'Failed loading integrations.' }, { status: 500 });
  }

  const byProvider = new Map<string, Record<string, unknown>>();
  for (const r of rows ?? []) {
    byProvider.set(String(r.provider), r as Record<string, unknown>);
  }

  const integrations = INTEGRATION_CATALOG.map((desc) => {
    const row = byProvider.get(desc.provider);
    const meta = ((row?.adapter_metadata ?? {}) as Record<string, unknown>) || {};
    return {
      id: row?.id ? String(row.id) : undefined,
      provider: desc.provider,
      name: desc.name,
      category: desc.category,
      description: desc.description,
      requiresEndpointUrl: desc.requiresEndpointUrl,
      status: ((row?.status as string) ?? 'not_connected') as 'connected' | 'token_expired' | 'not_connected',
      account_detail: row?.account_detail ? String(row.account_detail) : null,
      endpoint_url: row?.endpoint_url ? String(row.endpoint_url) : null,
      capabilities: desc.supportedActionTypes,
      adapter_metadata: meta,
      last_synced_at: row?.last_synced_at ? String(row.last_synced_at) : null,
      last_error: row?.last_error ? String(row.last_error) : null,
      has_credentials: Boolean(meta.has_credentials),
    };
  });

  return NextResponse.json({ integrations }, { status: 200 });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = configureIntegrationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid integration configuration payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const access = await requireWebsiteAccess({
    websiteId: d.websiteId,
    allowedRoles: ['owner', 'admin'],
  });
  if (!access.ok) return access.response;

  const descriptor = getIntegrationDescriptor(d.provider);
  if (!descriptor) {
    return NextResponse.json({ error: 'Unsupported integration provider.' }, { status: 400 });
  }

  const endpointUrl = d.endpointUrl?.trim() ?? '';
  if (descriptor.requiresEndpointUrl && !endpointUrl) {
    return NextResponse.json(
      { error: `${descriptor.name} requires a valid public HTTPS endpoint URL.` },
      { status: 400 }
    );
  }

  if (endpointUrl) {
    const ssrfCheck = await validateAndResolveUrl(endpointUrl);
    if (!ssrfCheck.ok) {
      return NextResponse.json(
        { error: `Endpoint URL failed security validation: ${ssrfCheck.reason}` },
        { status: 400 }
      );
    }
  }

  // Load existing credentials if updating metadata without rotating secret
  const { data: existingRow } = await access.ctx.supabase
    .from('integrations')
    .select('id, encrypted_credentials, adapter_metadata')
    .eq('website_id', d.websiteId)
    .eq('provider', d.provider)
    .maybeSingle();

  let encryptedCredentials = existingRow?.encrypted_credentials ?? null;
  const credentialsObj: EncryptedConnectorCredentials = {
    authMode: d.authMode,
    ...(d.username ? { username: d.username } : {}),
    ...(d.secretToken ? { secretToken: d.secretToken } : {}),
    ...(d.webhookSecret ? { webhookSecret: d.webhookSecret } : {}),
  };

  if (d.secretToken || d.webhookSecret) {
    try {
      encryptedCredentials = encryptConnectorSecrets(credentialsObj);
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? err.message
              : 'Server encryption key (INTEGRATION_ENCRYPTION_KEY) is not configured.',
        },
        { status: 503 }
      );
    }
  }

  if (!encryptedCredentials) {
    return NextResponse.json(
      { error: 'Provide an API token, application password, or webhook signing secret to connect.' },
      { status: 400 }
    );
  }

  let testResult: { ok: boolean; httpStatus: number; message: string } | null = null;
  if (d.testConnection && endpointUrl) {
    testResult = await testIntegrationConnection({
      provider: d.provider,
      endpointUrl,
      credentials: credentialsObj,
    });
  }

  const nowIso = new Date().toISOString();
  const status = testResult && !testResult.ok ? 'token_expired' : 'connected';

  const { data: saved, error: upsertErr } = await access.ctx.supabase
    .from('integrations')
    .upsert(
      {
        organization_id: access.ctx.organization.id,
        website_id: d.websiteId,
        provider: d.provider,
        status,
        account_detail: d.accountDetail,
        endpoint_url: endpointUrl || null,
        capabilities: descriptor.supportedActionTypes,
        encrypted_credentials: encryptedCredentials,
        adapter_metadata: {
          auth_mode: d.authMode,
          has_credentials: true,
          last_test_http_status: testResult?.httpStatus ?? null,
          last_test_message: testResult?.message ?? null,
        },
        last_synced_at: status === 'connected' ? nowIso : null,
        last_error: testResult && !testResult.ok ? testResult.message : null,
      },
      { onConflict: 'organization_id,website_id,provider' }
    )
    .select('id, provider, status, account_detail, endpoint_url, capabilities, adapter_metadata, last_synced_at, last_error')
    .single();

  if (upsertErr || !saved) {
    return NextResponse.json(
      { error: upsertErr?.message ?? 'Failed saving integration configuration.' },
      { status: 500 }
    );
  }

  await access.ctx.supabase.from('audit_logs').insert({
    organization_id: access.ctx.organization.id,
    actor_user_id: access.ctx.user.id,
    event_type: 'integration.configured',
    resource_type: 'integration',
    resource_id: saved.id,
    metadata: {
      provider: d.provider,
      status: saved.status,
      tested: d.testConnection,
    },
  });

  return NextResponse.json(
    {
      integration: {
        ...saved,
        name: descriptor.name,
        category: descriptor.category,
        has_credentials: true,
      },
      testResult,
    },
    { status: 200 }
  );
}

export async function DELETE(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  const provider = request.nextUrl.searchParams.get('provider') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success || !provider) {
    return NextResponse.json({ error: 'Valid websiteId and provider query params are required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({
    websiteId,
    allowedRoles: ['owner', 'admin'],
  });
  if (!access.ok) return access.response;

  await access.ctx.supabase
    .from('integrations')
    .update({
      status: 'not_connected',
      encrypted_credentials: null,
      adapter_metadata: { has_credentials: false },
      last_error: null,
    })
    .eq('website_id', websiteId)
    .eq('provider', provider);

  await access.ctx.supabase.from('audit_logs').insert({
    organization_id: access.ctx.organization.id,
    actor_user_id: access.ctx.user.id,
    event_type: 'integration.disconnected',
    resource_type: 'integration',
    metadata: { website_id: websiteId, provider },
  });

  return NextResponse.json({ ok: true }, { status: 200 });
}
