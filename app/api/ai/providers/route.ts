import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { listAiProviders } from '@/src/server/ai/providerRegistry';
import { requireAuthenticatedSession, requireWebsiteAccess } from '@/src/server/authContext';

const querySchema = z.object({
  websiteId: z.string().uuid().optional(),
});

export async function GET(request: NextRequest) {
  const parsed = querySchema.safeParse({
    websiteId: request.nextUrl.searchParams.get('websiteId') || undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid websiteId parameter.' }, { status: 400 });
  }

  let orgId: string | null = null;
  let supabase;

  if (parsed.data.websiteId) {
    const access = await requireWebsiteAccess({ websiteId: parsed.data.websiteId });
    if (!access.ok) return access.response;
    supabase = access.ctx.supabase;
    orgId = access.ctx.organization.id;
  } else {
    const session = await requireAuthenticatedSession();
    if (!session.ok) return session.response;
    supabase = session.ctx.supabase;
  }

  const providers = listAiProviders();
  let usageRows: Array<{
    provider: string;
    status: string;
    error_code: string | null;
    created_at: string;
  }> = [];

  if (orgId) {
    const { data } = await supabase
      .from('ai_provider_usage')
      .select('provider, status, error_code, created_at')
      .eq('organization_id', orgId)
      .order('created_at', { ascending: false })
      .limit(120);
    usageRows = (data ?? []) as typeof usageRows;
  }

  const enriched = providers.map((p) => {
    const pRows = usageRows.filter((u) => u.provider === p.id || u.provider === p.dbProvider);
    const lastSuccess = pRows.find((u) => u.status === 'success') ?? null;
    const lastError = pRows.find((u) => u.status !== 'success') ?? null;

    return {
      ...p,
      lastSuccessAt: lastSuccess?.created_at ?? null,
      lastErrorAt: lastError?.created_at ?? null,
      lastErrorCode: lastError?.error_code ?? null,
    };
  });

  return NextResponse.json(
    {
      providers: enriched,
      connectedCount: enriched.filter((p) => p.configured).length,
      totalProviders: enriched.length,
    },
    { status: 200 }
  );
}
