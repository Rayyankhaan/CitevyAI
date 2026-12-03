import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getServerEnv } from '@/src/lib/env';
import { createSupabaseAdminClient } from '@/src/lib/supabase/server';
import type { OrgRole } from '@/src/server/authContext';
import { executeAutoPilotAction } from '@/src/server/autopilot/executionService';
import { getOrInitSafetyPolicy } from '@/src/server/autopilot/safetyService';
import { verifyAutoPilotAction } from '@/src/server/autopilot/verificationAndRollbackService';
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
    return NextResponse.json({ error: 'Unauthorized AutoPilot worker trigger.' }, { status: 401 });
  }

  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: 'SUPABASE_SERVICE_ROLE_KEY is required for AutoPilot background worker.' },
      { status: 503 }
    );
  }

  const { data: queuedJobs, error } = await admin
    .from('background_jobs')
    .select('id, organization_id, website_id, job_type, payload, attempts')
    .in('job_type', ['autopilot_execute', 'autopilot_verify'])
    .eq('status', 'queued')
    .lte('run_after', new Date().toISOString())
    .order('created_at', { ascending: true })
    .limit(5);

  if (error) {
    return NextResponse.json({ error: 'Failed polling AutoPilot background jobs.' }, { status: 500 });
  }

  let processed = 0;
  let skippedEmergencyStop = 0;

  for (const job of queuedJobs ?? []) {
    if (!job.organization_id || !job.website_id) continue;
    const payload = (job.payload ?? {}) as Record<string, unknown>;
    const actionId = typeof payload.action_id === 'string' ? payload.action_id : '';
    const actorUserId = typeof payload.actor_user_id === 'string' ? payload.actor_user_id : '';
    const actorRole = (typeof payload.actor_role === 'string' ? payload.actor_role : 'editor') as OrgRole;
    const idempotencyKey =
      typeof payload.idempotency_key === 'string' ? payload.idempotency_key : `worker-${job.id}`;

    if (!actionId || !actorUserId) {
      await admin
        .from('background_jobs')
        .update({ status: 'failed', last_error: 'Missing action_id or actor_user_id in payload.' })
        .eq('id', job.id);
      continue;
    }

    const safetyPolicy = await getOrInitSafetyPolicy(
      admin,
      String(job.organization_id),
      String(job.website_id)
    );

    if (safetyPolicy.emergency_stop_active) {
      skippedEmergencyStop += 1;
      await admin
        .from('background_jobs')
        .update({
          status: 'failed',
          last_error: 'Aborted by AutoPilot Emergency Stop.',
        })
        .eq('id', job.id);
      continue;
    }

    await admin
      .from('background_jobs')
      .update({ status: 'running', attempts: Number(job.attempts ?? 0) + 1 })
      .eq('id', job.id);

    if (job.job_type === 'autopilot_execute') {
      const execRes = await executeAutoPilotAction({
        supabase: admin,
        actionId,
        actorUserId,
        actorRole,
        idempotencyKey,
        allowOverlap: Boolean(payload.allow_overlap),
      });

      await admin
        .from('background_jobs')
        .update({
          status: execRes.ok ? 'completed' : 'failed',
          last_error: execRes.ok ? null : execRes.error,
        })
        .eq('id', job.id);
    } else if (job.job_type === 'autopilot_verify') {
      const verifyRes = await verifyAutoPilotAction({
        supabase: admin,
        actionId,
        actorUserId,
        actorRole,
      });

      await admin
        .from('background_jobs')
        .update({
          status: verifyRes.ok ? 'completed' : 'failed',
          last_error: verifyRes.ok ? null : verifyRes.error,
        })
        .eq('id', job.id);
    }

    processed += 1;
  }

  serverLog('info', 'worker.autopilot_sweep_completed', { processed, skippedEmergencyStop });
  return NextResponse.json({ ok: true, processed, skippedEmergencyStop }, { status: 200 });
}
