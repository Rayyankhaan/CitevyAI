import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getServerEnv } from '@/src/lib/env';
import { createSupabaseAdminClient } from '@/src/lib/supabase/server';
import type { SupportedAiProviderId } from '@/src/server/ai/types';
import { executeVisibilitySamplingRun } from '@/src/server/geo/visibilityRunner';
import { serverLog } from '@/src/server/logger';

function isValidCronBearer(authHeader: string | null, expectedSecret: string): boolean {
  if (!authHeader || !expectedSecret) return false;
  const prefix = 'Bearer ';
  if (!authHeader.startsWith(prefix)) return false;
  const provided = authHeader.slice(prefix.length).trim();
  if (!provided || provided.length !== expectedSecret.length) return false;
  return crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expectedSecret));
}

export async function POST(request: NextRequest) {
  const srv = getServerEnv();
  if (!srv.CRON_SECRET) {
    return NextResponse.json({ error: 'CRON_SECRET is not configured on the server.' }, { status: 503 });
  }

  if (!isValidCronBearer(request.headers.get('authorization'), srv.CRON_SECRET)) {
    return NextResponse.json({ error: 'Unauthorized AI worker trigger.' }, { status: 401 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: 'SUPABASE_SERVICE_ROLE_KEY is required for background AI worker.' },
      { status: 503 }
    );
  }

  const staleIso = new Date(Date.now() - 15 * 60_000).toISOString();
  const { data: staleJobs } = await admin
    .from('background_jobs')
    .select('id, attempts')
    .eq('job_type', 'ai_visibility_batch')
    .eq('status', 'running')
    .lt('updated_at', staleIso)
    .limit(5);

  for (const stale of staleJobs ?? []) {
    const attempts = Number(stale.attempts ?? 1);
    if (attempts < 3) {
      await admin
        .from('background_jobs')
        .update({
          status: 'queued',
          run_after: new Date(Date.now() + attempts * 60_000).toISOString(),
          last_error: 'Recovered stale running AI batch job.',
        })
        .eq('id', stale.id);
    } else {
      await admin
        .from('background_jobs')
        .update({ status: 'failed', last_error: 'Exceeded maximum AI worker retry attempts (3).' })
        .eq('id', stale.id);
    }
  }

  const { data: queuedJobs, error } = await admin
    .from('background_jobs')
    .select('id, organization_id, website_id, payload, attempts')
    .eq('job_type', 'ai_visibility_batch')
    .eq('status', 'queued')
    .lte('run_after', new Date().toISOString())
    .order('created_at', { ascending: true })
    .limit(3);

  if (error) {
    return NextResponse.json({ error: 'Failed polling ai_visibility_batch jobs.' }, { status: 500 });
  }

  let processed = 0;
  for (const job of queuedJobs ?? []) {
    if (!job.organization_id || !job.website_id) continue;
    const payload = (job.payload ?? {}) as Record<string, unknown>;
    const runId = typeof payload.run_id === 'string' ? payload.run_id : '';
    if (!runId) continue;

    const [{ data: website }, { data: competitors }, { data: prompts }] = await Promise.all([
      admin.from('websites').select('domain, business_name').eq('id', job.website_id).maybeSingle(),
      admin.from('competitors').select('domain').eq('website_id', job.website_id),
      admin
        .from('tracked_prompts')
        .select('id, prompt_text, topic, country, language, target_brand, competitors_json')
        .eq('website_id', job.website_id)
        .eq('is_active', true)
        .limit(25),
    ]);

    if (!website || !prompts || prompts.length === 0) {
      await admin
        .from('background_jobs')
        .update({ status: 'failed', last_error: 'Missing website or active tracked prompts.' })
        .eq('id', job.id);
      continue;
    }

    const nextAttempts = Number(job.attempts ?? 0) + 1;
    try {
      await executeVisibilitySamplingRun({
        supabase: admin,
        runId,
        backgroundJobId: String(job.id),
        organizationId: String(job.organization_id),
        websiteId: String(job.website_id),
        brandName: String(website.business_name),
        brandDomain: String(website.domain),
        defaultCompetitors: (competitors ?? []).map((c) => String(c.domain)),
        prompts: prompts.map((p) => ({
          id: String(p.id),
          prompt_text: String(p.prompt_text),
          topic: String(p.topic ?? 'General'),
          country: String(p.country ?? payload.country ?? 'IN'),
          language: String(p.language ?? payload.language ?? 'en'),
          target_brand: p.target_brand ? String(p.target_brand) : null,
          competitors_json: Array.isArray(p.competitors_json) ? (p.competitors_json as string[]) : null,
        })),
        providerId: (typeof payload.provider === 'string' ? payload.provider : 'gemini') as SupportedAiProviderId,
        providers: Array.isArray(payload.providers)
          ? (payload.providers as SupportedAiProviderId[])
          : undefined,
        modelId: typeof payload.model_id === 'string' ? payload.model_id : undefined,
        enableGrounding: typeof payload.enable_grounding === 'boolean' ? payload.enable_grounding : true,
        country: typeof payload.country === 'string' ? payload.country : 'IN',
        language: typeof payload.language === 'string' ? payload.language : 'en',
      });
      processed += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI batch execution error';
      if (nextAttempts < 3) {
        await admin
          .from('background_jobs')
          .update({
            status: 'queued',
            attempts: nextAttempts,
            run_after: new Date(Date.now() + nextAttempts * 60_000).toISOString(),
            last_error: msg,
          })
          .eq('id', job.id);
      } else {
        await admin
          .from('background_jobs')
          .update({ status: 'failed', attempts: nextAttempts, last_error: msg })
          .eq('id', job.id);
      }
    }
  }

  serverLog('info', 'worker.ai_visibility_sweep_completed', { processed });
  return NextResponse.json({ ok: true, processed }, { status: 200 });
}
