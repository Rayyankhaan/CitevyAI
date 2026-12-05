import { after, NextRequest, NextResponse } from 'next/server';
import { startVisibilityRunSchema } from '@/src/lib/validation/schemas';
import { aiErrorToResponse } from '@/src/server/ai/httpError';
import {
  assertOrgMonthlyAiQuota,
  checkAndConsumeOrgAiRateLimit,
} from '@/src/server/ai/pricingAndLimiter';
import { getAiProvider } from '@/src/server/ai/providerRegistry';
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
    allowedRoles: ['owner', 'admin', 'editor'],
  });
  if (!access.ok) return access.response;

  const { supabase, user, accessToken, website, organization } = access.ctx;
  if (!accessToken) {
    return NextResponse.json({ error: 'Session access token unavailable. Sign in again.' }, { status: 401 });
  }

  const provider = getAiProvider(parsed.data.provider);
  if (!provider.isConfigured()) {
    return NextResponse.json(
      {
        error: `${provider.displayName} is not configured on this server. Add GEMINI_API_KEY in server environment variables or choose an active provider.`,
        code: 'PROVIDER_NOT_CONFIGURED',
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

  // Load prompts to run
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
    promptsQuery.limit(25),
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

  try {
    await assertOrgMonthlyAiQuota({
      supabase,
      organizationId: organization.id,
      planId: organization.plan_id,
      promptsLimit: organization.prompts_limit,
      metric: 'ai_prompts',
      requestedUnits: activePrompts.length,
      provider: provider.id,
    });
  } catch (err) {
    return aiErrorToResponse(err);
  }

  const defaultCompetitors = (competitors ?? []).map((c) => String(c.domain));
  const modelId = parsed.data.modelId || provider.getDefaultModel();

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

  const { data: runRow, error: runErr } = await supabase
    .from('ai_visibility_runs')
    .insert({
      organization_id: organization.id,
      website_id: website.id,
      prompt_id: activePrompts[0].id,
      provider: provider.id === 'openai' ? 'chatgpt' : provider.id === 'anthropic' ? 'claude' : 'gemini',
      model_id: modelId,
      status: 'queued',
      country: parsed.data.country,
      language: parsed.data.language,
      grounding_enabled: parsed.data.enableGrounding,
      total_prompts: activePrompts.length,
      completed_prompts: 0,
      failed_prompts: 0,
      mention_status: 'Not Cited',
      sentiment: 'Neutral',
      methodology_version: VISIBILITY_METHODOLOGY_VERSION,
      triggered_by: user.id,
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
        provider: provider.id,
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
      providerId: provider.id,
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
    provider: provider.id,
  });

  return NextResponse.json(
    {
      ok: true,
      runId: runRow.id,
      status: 'queued',
      totalPrompts: activePrompts.length,
      methodologyVersion: VISIBILITY_METHODOLOGY_VERSION,
    },
    { status: 202 }
  );
}
