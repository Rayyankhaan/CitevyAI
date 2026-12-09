import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { resolveServerAppOrigin } from '@/src/lib/appUrl';
import { getServerEnv } from '@/src/lib/env';
import { createSupabaseAdminClient } from '@/src/lib/supabase/server';
import { requireWebsiteAccess } from '@/src/server/authContext';
import {
  buildGoogleOAuthUrl,
  generateOAuthStatePair,
} from '@/src/server/google/googleOAuthAndApis';

const startSchema = z.object({
  websiteId: z.string().uuid(),
  service: z.enum(['gsc', 'ga4', 'gbp']),
  returnPath: z
    .string()
    .startsWith('/dashboard')
    .refine((val) => !val.startsWith('//'), 'Relative path cannot start with //.')
    .optional(),
});

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = startSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid Google OAuth start payload.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'manager'],
  });
  if (!access.ok) return access.response;

  const env = getServerEnv();
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    return NextResponse.json(
      {
        error:
          'Google OAuth is not configured on the server. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET environment variables.',
        configured: false,
      },
      { status: 503 }
    );
  }

  if (!env.INTEGRATION_ENCRYPTION_KEY || env.INTEGRATION_ENCRYPTION_KEY.length < 32) {
    return NextResponse.json(
      { error: 'INTEGRATION_ENCRYPTION_KEY (min 32 chars) is required before storing OAuth tokens.' },
      { status: 503 }
    );
  }

  const adminClient = createSupabaseAdminClient();
  if (!adminClient) {
    return NextResponse.json(
      { error: 'SUPABASE_SERVICE_ROLE_KEY is required for OAuth state persistence.' },
      { status: 503 }
    );
  }

  const { rawState, stateHash } = generateOAuthStatePair();
  const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();

  await adminClient.from('oauth_states').insert({
    state_hash: stateHash,
    organization_id: access.ctx.organization.id,
    website_id: access.ctx.website.id,
    user_id: access.ctx.user.id,
    service: parsed.data.service,
    return_path: parsed.data.returnPath ?? '/dashboard?section=integrations',
    expires_at: expiresAt,
  });

  const redirectUri = `${resolveServerAppOrigin(request)}/api/google/oauth/callback`;
  const authUrl = buildGoogleOAuthUrl({
    clientId: env.GOOGLE_CLIENT_ID,
    redirectUri,
    service: parsed.data.service,
    rawState,
  });

  return NextResponse.json({ ok: true, authUrl }, { status: 200 });
}
