import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getServerEnv } from '@/src/lib/env';
import { createSupabaseAdminClient } from '@/src/lib/supabase/server';
import { claimAndProcessJobs, PHASE5_WORKER_JOB_TYPES } from '@/src/server/autopilot/jobQueueService';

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

  const workerId = `worker-${crypto.randomUUID().slice(0, 8)}`;
  const sweep = await claimAndProcessJobs({
    supabase: admin,
    workerId,
    jobTypes: [...PHASE5_WORKER_JOB_TYPES],
    limit: 10,
    leaseSeconds: 120,
  });

  return NextResponse.json(
    {
      ok: true,
      workerId,
      processed: sweep.processed,
      succeeded: sweep.succeeded,
      failed: sweep.failed,
      deadLettered: sweep.deadLettered,
      skippedEmergencyStop: sweep.skippedKillSwitch,
    },
    { status: 200 }
  );
}
