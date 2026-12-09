import { after, NextRequest, NextResponse } from 'next/server';
import { startVisibilityRunSchema } from '@/src/lib/validation/schemas';
import { aiErrorToResponse } from '@/src/server/ai/httpError';
import {
  assertOrgMonthlyAiQuota,
  checkAndConsumeOrgAiRateLimit,
  MAX_PROMPTS_PER_VISIBILITY_RUN,
} from '@/src/server/ai/pricingAndLimiter';
import {
  getAiProvider,
  mapAdapterProviderToDbProvider,
} from '@/src/server/ai/providerRegistry';
import type { SupportedAiProviderId } from '@/src/server/ai/types';
import { createUserScopedTokenClient, requireWebsiteAccess } from '@/src/server/authContext';
import { VISIBILITY_METHODOLOGY_VERSION } from '@/src/server/geo/mentionAnalyzer';
import { executeVisibilitySamplingRun } from '@/src/server/geo/visibilityRunner';
import { serverLog } from '@/src/server/logger';

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = startVisibilityRunSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid visibility run parameters.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  const { supabase, user, accessToken, website, organization } = access.ctx;
  if (!accessToken) {
    return NextResponse.json({ error: 'Session access token unavailable. Sign in again.' }, { status: 401 });
  }

  const requestedProviders: SupportedAiProviderId[] = Array.from(
    new Set(
      parsed.data.providers && parsed.data.providers.length > 0
        ? parsed.data.providers
        : [parsed.data.provider]
    )
  );

  const configuredProviders = requestedProviders.filter((id) => getAiProvider(id).isConfigured());
  const unconfiguredProviders = requestedProviders.filter((id) => !getAiProvider(id).isConfigured());

  if (configuredProviders.length === 0) {
    const first = getAiProvider(requestedProviders[0]);
    return NextResponse.json(
      {
        error: `${first.displayName} is not configured on this server. Add its server API key in environment variables or connect an available provider.`,
        code: 'PROVIDER_NOT_CONFIGURED',
        unconfiguredProviders,
      },
      { status: 503 }
    );
  }

  const rateCheck = checkAndConsumeOrgAiRateLimit(organization.id);
  if (!rateCheck.allowed) {
    return NextResponse.json(
      { error: 'AI rate limit reached for this workspace. Retry shortly.' },
      { status: 429, headers: { 'Retry-After': String(Math.ceil(rateCheck.retryAfterMs / 1000)) } }
    );
  }

  let promptsQuery = supabase
    .from('tracked_prompts')
    .select('id, prompt_text, topic, country, language, target_brand, competitors_json')
    .eq('website_id', website.id)
    .eq('is_active', true)
    .order('created_at', { ascending: false });

  if (parsed.data.promptIds && parsed.data.promptIds.length > 0) {
    promptsQuery = promptsQuery.in('id', parsed.data.promptIds);
  }

  const [{ data: prompts, error: promptsErr }, { data: competitors }] = await Promise.all([
    promptsQuery.limit(MAX_PROMPTS_PER_VISIBILITY_RUN),
    supabase.from('competitors').select('domain').eq('website_id', website.id),
  ]);

  if (promptsErr) {
    return NextResponse.json({ error: 'Failed loading tracked prompts.' }, { status: 500 });
  }

  const activePrompts = prompts ?? [];
  if (activePrompts.length === 0) {
    return NextResponse.json(
      { error: 'Add at least one active tracked prompt before running AI Visibility sampling.' },
      { status: 400 }
    );
  }

  const totalPlannedExecutions = activePrompts.length * configuredProviders.length;

  try {
    await assertOrgMonthlyAiQuota({
      supabase,
      organizationId: organization.id,
      planId: organization.plan_id,
      promptsLimit: organization.prompts_limit,
      metric: 'ai_prompts',
      requestedUnits: totalPlannedExecutions,
      provider: configuredProviders[0],
    });
  } catch (err) {
    return aiErrorToResponse(err);
  }

  const defaultCompetitors = (competitors ?? []).map((c) => String(c.domain));
  const primaryProvider = getAiProvider(configuredProviders[0]);
  const modelId =
    configuredProviders.length === 1 && parsed.data.modelId
      ? parsed.data.modelId
      : primaryProvider.getDefaultModel();

  // Prevent duplicate active AI visibility runs on the same website
  const { data: activeRuns } = await supabase
    .from('ai_visibility_runs')
    .select('id, status, started_at, run_at')
    .eq('website_id', website.id)
    .in('status', ['queued', 'running']);

  const staleCutoffMs = Date.now() - 15 * 60_000;
  for (const activeRun of activeRuns ?? []) {
    const ts = Date.parse(String(activeRun.started_at ?? activeRun.run_at));
    if (Number.isFinite(ts) && ts < staleCutoffMs) {
      await supabase
        .from('ai_visibility_runs')
        .update({
          status: 'failed',
          completed_at: new Date().toISOString(),
          error_message: 'Previous AI visibility run timed out after 15 minutes.',
        })
        .eq('id', activeRun.id);
    } else {
      return NextResponse.json(
        {
          error: 'An AI visibility sampling run is already active for this website.',
          activeRunId: activeRun.id,
        },
        { status: 409 }
      );
    }
  }

  const dbProviderLabel =
    configuredProviders.length > 1
      ? 'multi'
      : mapAdapterProviderToDbProvider(configuredProviders[0]);

  const { data: runRow, error: runErr } = await supabase
    .from('ai_visibility_runs')
    .insert({
      organization_id: organization.id,
      website_id: website.id,
      prompt_id: activePrompts[0].id,
      provider: dbProviderLabel,
      providers_json: configuredProviders,
      model_id: configuredProviders.length > 1 ? 'multi-provider' : modelId,
      status: 'queued',
      country: parsed.data.country,
      language: parsed.data.language,
      grounding_enabled: parsed.data.enableGrounding,
      total_prompts: totalPlannedExecutions,
      completed_prompts: 0,
      failed_prompts: 0,
      mention_status: 'Not Cited',
      sentiment: 'Neutral',
      methodology_version: VISIBILITY_METHODOLOGY_VERSION,
      triggered_by: user.id,
      request_metadata_json: {
        requestedProviders,
        configuredProviders,
        skippedUnconfiguredProviders: unconfiguredProviders,
      },
    })
    .select('id, status, total_prompts, run_at')
    .single();

  if (runErr?.code === '23505') {
    return NextResponse.json(
      { error: 'An AI visibility sampling run is already active for this website.' },
      { status: 409 }
    );
  }

  if (runErr || !runRow) {
    serverLog('error', 'visibility.create_run_failed', {
      websiteId: website.id,
      message: runErr?.message ?? 'unknown',
    });
    return NextResponse.json({ error: 'Failed creating AI visibility run.' }, { status: 500 });
  }

  const { data: bgJob } = await supabase
    .from('background_jobs')
    .insert({
      organization_id: organization.id,
      website_id: website.id,
      job_type: 'ai_visibility_batch',
      status: 'queued',
      payload: {
        run_id: runRow.id,
        provider: configuredProviders[0],
        providers: configuredProviders,
        model_id: modelId,
        enable_grounding: parsed.data.enableGrounding,
        country: parsed.data.country,
        language: parsed.data.language,
        prompt_ids: activePrompts.map((p) => p.id),
      },
    })
    .select('id')
    .single();

  const scopedClient = createUserScopedTokenClient(accessToken);
  if (!scopedClient) {
    return NextResponse.json({ error: 'Unable to initialize scoped background client.' }, { status: 500 });
  }

  after(async () => {
    await executeVisibilitySamplingRun({
      supabase: scopedClient,
      runId: runRow.id,
      backgroundJobId: bgJob?.id ?? null,
      organizationId: organization.id,
      websiteId: website.id,
      brandName: website.business_name,
      brandDomain: website.domain,
      defaultCompetitors,
      prompts: activePrompts.map((p) => ({
        id: String(p.id),
        prompt_text: String(p.prompt_text),
        topic: String(p.topic ?? 'General'),
        country: String(p.country ?? parsed.data.country),
        language: String(p.language ?? parsed.data.language),
        target_brand: p.target_brand ? String(p.target_brand) : null,
        competitors_json: Array.isArray(p.competitors_json)
          ? (p.competitors_json as string[])
          : null,
      })),
      providerId: configuredProviders[0],
      providers: configuredProviders,
      modelId,
      enableGrounding: parsed.data.enableGrounding,
      country: parsed.data.country,
      language: parsed.data.language,
    });
  });

  serverLog('info', 'visibility.run_queued', {
    runId: runRow.id,
    websiteId: website.id,
    promptCount: activePrompts.length,
    providers: configuredProviders,
  });

  return NextResponse.json(
    {
      ok: true,
      runId: runRow.id,
      status: 'queued',
      totalPrompts: totalPlannedExecutions,
      providers: configuredProviders,
      skippedUnconfiguredProviders: unconfiguredProviders,
      methodologyVersion: VISIBILITY_METHODOLOGY_VERSION,
    },
    { status: 202 }
  );
}
