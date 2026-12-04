import { NextRequest, NextResponse } from 'next/server';
import { isSupabasePublicConfigured } from '@/src/lib/env';
import { createSupabaseServerClient } from '@/src/lib/supabase/server';
import { onboardingPayloadSchema } from '@/src/lib/validation/schemas';
import { serverLog } from '@/src/server/logger';

interface PostgrestErrorShape {
  code?: string | null;
  message?: string | null;
  details?: string | null;
  hint?: string | null;
  status?: number | null;
}

function jsonWithCorrelation(
  payload: Record<string, unknown>,
  status: number,
  correlationId: string
) {
  return NextResponse.json(
    { ...payload, correlationId },
    {
      status,
      headers: {
        'X-Correlation-Id': correlationId,
      },
    }
  );
}

function extractPostgrestErrorMeta(
  err: PostgrestErrorShape | null | undefined,
  responseStatus?: number | null
) {
  const errorStatus = typeof err?.status === 'number' ? err.status : null;
  const httpStatus = typeof responseStatus === 'number' && responseStatus > 0 ? responseStatus : errorStatus;

  return {
    code: err?.code ?? null,
    message: err?.message ?? 'Unknown RPC failure',
    details: err?.details ?? null,
    hint: err?.hint ?? null,
    httpStatus,
  };
}

export async function POST(request: NextRequest) {
  const correlationId = crypto.randomUUID();
  let authenticatedUserId: string | null = null;

  try {
    if (!isSupabasePublicConfigured()) {
      serverLog('error', 'onboarding.supabase_not_configured', { correlationId });
      return jsonWithCorrelation(
        {
          error:
            'Supabase public environment variables are not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.',
        },
        503,
        correlationId
      );
    }

    const supabase = await createSupabaseServerClient();
    if (!supabase) {
      serverLog('error', 'onboarding.client_init_failed', { correlationId });
      return jsonWithCorrelation(
        { error: 'Unable to initialize database client.' },
        503,
        correlationId
      );
    }

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      serverLog('warn', 'onboarding.unauthenticated', {
        correlationId,
        code: (authError as PostgrestErrorShape | null)?.code ?? null,
        message: authError?.message ?? 'No authenticated user session',
        httpStatus: (authError as PostgrestErrorShape | null)?.status ?? 401,
      });
      return jsonWithCorrelation(
        { error: 'Authentication required to create an organization workspace.' },
        401,
        correlationId
      );
    }

    authenticatedUserId = user.id;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonWithCorrelation({ error: 'Invalid JSON request body.' }, 400, correlationId);
    }

    const parsed = onboardingPayloadSchema.safeParse(body);
    if (!parsed.success) {
      return jsonWithCorrelation(
        { error: parsed.error.issues[0]?.message ?? 'Invalid onboarding details.' },
        400,
        correlationId
      );
    }

    const {
      organizationName,
      domain,
      businessName,
      industry,
      regionLabel,
      competitors,
      initialPrompt,
    } = parsed.data;

    const {
      data: rpcResult,
      error: rpcError,
      status: rpcHttpStatus,
    } = await supabase.rpc('create_organization_with_website', {
      p_org_name: organizationName,
      p_domain: domain,
      p_business_name: businessName,
      p_industry: industry,
      p_region_label: regionLabel,
    });

    if (rpcError || !rpcResult) {
      const errMeta = extractPostgrestErrorMeta(
        rpcError as PostgrestErrorShape | null,
        typeof rpcHttpStatus === 'number' ? rpcHttpStatus : null
      );
      serverLog('error', 'onboarding.rpc_failed', {
        correlationId,
        userId: user.id,
        rpcName: 'create_organization_with_website',
        code: errMeta.code,
        message: errMeta.message,
        details: errMeta.details,
        hint: errMeta.hint,
        httpStatus: errMeta.httpStatus,
      });
      return jsonWithCorrelation(
        { error: 'Failed to create organization and website in database.' },
        500,
        correlationId
      );
    }

    const normalizedRpc = (Array.isArray(rpcResult) ? rpcResult[0] : rpcResult) as
      | Record<string, unknown>
      | null
      | undefined;
    const organizationId = String(normalizedRpc?.organization_id ?? '');
    const websiteId = String(normalizedRpc?.website_id ?? '');

    if (!organizationId || !websiteId) {
      serverLog('error', 'onboarding.rpc_invalid_result', {
        correlationId,
        userId: user.id,
        rpcName: 'create_organization_with_website',
        code: null,
        message: 'RPC succeeded without returning organization_id and website_id',
        details: null,
        hint: null,
        httpStatus: typeof rpcHttpStatus === 'number' ? rpcHttpStatus : null,
      });
      return jsonWithCorrelation(
        { error: 'Failed to create organization and website in database.' },
        500,
        correlationId
      );
    }

    const uniqueCompetitors = Array.from(
      new Set(competitors.filter((comp) => comp !== domain))
    ).slice(0, 5);

    if (uniqueCompetitors.length > 0) {
      const { error: compError, status: compHttpStatus } = await supabase.from('competitors').insert(
        uniqueCompetitors.map((compDomain) => ({
          organization_id: organizationId,
          website_id: websiteId,
          domain: compDomain,
        }))
      );
      if (compError) {
        const compMeta = extractPostgrestErrorMeta(
          compError as PostgrestErrorShape,
          typeof compHttpStatus === 'number' ? compHttpStatus : null
        );
        serverLog('warn', 'onboarding.competitors_insert_failed', {
          correlationId,
          userId: user.id,
          websiteId,
          ...compMeta,
        });
      }
    }

    if (initialPrompt && initialPrompt.trim().length >= 3) {
      const { error: promptError, status: promptHttpStatus } = await supabase
        .from('tracked_prompts')
        .insert({
          organization_id: organizationId,
          website_id: websiteId,
          prompt_text: initialPrompt.trim(),
          intent: 'Commercial',
        });
      if (promptError) {
        const promptMeta = extractPostgrestErrorMeta(
          promptError as PostgrestErrorShape,
          typeof promptHttpStatus === 'number' ? promptHttpStatus : null
        );
        serverLog('warn', 'onboarding.prompt_insert_failed', {
          correlationId,
          userId: user.id,
          websiteId,
          ...promptMeta,
        });
      }
    }

    serverLog('info', 'onboarding.completed', {
      correlationId,
      userId: user.id,
      organizationId,
      websiteId,
      domain,
    });

    return jsonWithCorrelation(
      {
        ok: true,
        organizationId,
        websiteId,
        domain,
        dataMode: 'sample',
      },
      201,
      correlationId
    );
  } catch (err) {
    serverLog('error', 'onboarding.unexpected_exception', {
      correlationId,
      userId: authenticatedUserId,
      error: err instanceof Error ? err : { message: 'Unexpected non-Error throw' },
    });
    return jsonWithCorrelation(
      { error: 'Unexpected error while creating organization and website.' },
      500,
      correlationId
    );
  }
}
