import { NextRequest, NextResponse } from 'next/server';
import { isSupabasePublicConfigured } from '@/src/lib/env';
import { createSupabaseServerClient } from '@/src/lib/supabase/server';
import { onboardingPayloadSchema } from '@/src/lib/validation/schemas';
import { serverLog } from '@/src/server/logger';

export async function POST(request: NextRequest) {
  if (!isSupabasePublicConfigured()) {
    return NextResponse.json(
      {
        error:
          'Supabase environment variables are not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to .env.local.',
      },
      { status: 503 }
    );
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: 'Unable to initialize database client.' }, { status: 503 });
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { error: 'Authentication required to create an organization workspace.' },
      { status: 401 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = onboardingPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid onboarding details.' },
      { status: 400 }
    );
  }

  const { organizationName, domain, businessName, industry, regionLabel, competitors, initialPrompt } =
    parsed.data;

  const { data: rpcResult, error: rpcError } = await supabase.rpc('create_organization_with_website', {
    p_org_name: organizationName,
    p_domain: domain,
    p_business_name: businessName,
    p_industry: industry,
    p_region_label: regionLabel,
  });

  if (rpcError || !rpcResult) {
    serverLog('error', 'onboarding.rpc_failed', {
      userId: user.id,
      message: rpcError?.message ?? 'Unknown RPC failure',
    });
    return NextResponse.json(
      { error: 'Failed to create organization and website in database.' },
      { status: 500 }
    );
  }

  const organizationId = String((rpcResult as Record<string, unknown>).organization_id ?? '');
  const websiteId = String((rpcResult as Record<string, unknown>).website_id ?? '');

  const uniqueCompetitors = Array.from(
    new Set(competitors.filter((comp) => comp !== domain))
  ).slice(0, 5);

  if (uniqueCompetitors.length > 0 && organizationId && websiteId) {
    const { error: compError } = await supabase.from('competitors').insert(
      uniqueCompetitors.map((compDomain) => ({
        organization_id: organizationId,
        website_id: websiteId,
        domain: compDomain,
      }))
    );
    if (compError) {
      serverLog('warn', 'onboarding.competitors_insert_failed', {
        userId: user.id,
        websiteId,
        message: compError.message,
      });
    }
  }

  if (initialPrompt && initialPrompt.trim().length >= 3 && organizationId && websiteId) {
    const { error: promptError } = await supabase.from('tracked_prompts').insert({
      organization_id: organizationId,
      website_id: websiteId,
      prompt_text: initialPrompt.trim(),
      intent: 'Commercial',
    });
    if (promptError) {
      serverLog('warn', 'onboarding.prompt_insert_failed', {
        userId: user.id,
        websiteId,
        message: promptError.message,
      });
    }
  }

  serverLog('info', 'onboarding.completed', {
    userId: user.id,
    organizationId,
    websiteId,
    domain,
  });

  return NextResponse.json(
    {
      ok: true,
      organizationId,
      websiteId,
      domain,
      dataMode: 'sample',
    },
    { status: 201 }
  );
}
