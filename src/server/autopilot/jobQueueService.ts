import type { SupabaseClient } from '@supabase/supabase-js';
import { BRAND } from '@/src/config/brand';
import type { OrgRole } from '@/src/server/authContext';
import { publishDraftToCms } from '@/src/server/content/contentPublishingService';
import { serverLog } from '@/src/server/logger';
import { generateWhiteLabelReport } from '@/src/server/reports/reportService';
import { runCrawlJobInBackground } from '@/src/server/seo/crawlRunner';
import type {
  AutomationEngineScope,
  BackgroundJobAttemptRecord,
  BackgroundJobRecord,
} from '@/src/types/rankpilot';
import { executeAutoPilotAction } from './executionService';
import { listMonitoringEvents, runWebsiteMonitoringScan } from './monitoringService';
import { evaluateRulesForEvents } from './rulesEngine';
import { getKillSwitchState } from './safetyService';
import { verifyAutoPilotAction } from './verificationAndRollbackService';

export const PHASE5_WORKER_JOB_TYPES = [
  'autopilot_execute',
  'autopilot_verify',
  'monitoring_scan',
  'rule_evaluation',
  'content_publish',
  'scheduled_crawl',
  'report_generate',
] as const;

export function computeExponentialBackoffSeconds(
  attempts: number,
  baseBackoffSeconds = 30,
  maxSeconds = 3600
): number {
  const exp = Math.max(0, attempts - 1);
  return Math.min(maxSeconds, baseBackoffSeconds * Math.pow(2, exp));
}

export async function enqueueBackgroundJob(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId?: string | null;
  ruleId?: string | null;
  jobType: string;
  priority?: number;
  maxAttempts?: number;
  backoffSeconds?: number;
  payload?: Record<string, unknown>;
  idempotencyKey?: string;
  actorUserId?: string;
}): Promise<{ ok: true; job: BackgroundJobRecord; deduplicated: boolean } | { ok: false; statusCode: number; error: string }> {
  const killSwitch = await getKillSwitchState(
    params.supabase,
    params.organizationId,
    params.websiteId ?? undefined
  );

  const automationProtected = [
    'autopilot_execute',
    'autopilot_verify',
    'monitoring_scan',
    'rule_evaluation',
    'content_publish',
  ].includes(params.jobType);

  if (automationProtected && killSwitch.effectiveKillSwitchActive) {
    return {
      ok: false,
      statusCode: 423,
      error: 'Cannot enqueue automation job while Global or Website Kill Switch is active.',
    };
  }

  if (params.idempotencyKey) {
    const { data: existing } = await params.supabase
      .from('background_jobs')
      .select('*')
      .eq('organization_id', params.organizationId)
      .eq('idempotency_key', params.idempotencyKey)
      .maybeSingle();

    if (existing) {
      return {
        ok: true,
        job: existing as BackgroundJobRecord,
        deduplicated: true,
      };
    }
  }

  const { data: created, error } = await params.supabase
    .from('background_jobs')
    .insert({
      organization_id: params.organizationId,
      website_id: params.websiteId ?? null,
      rule_id: params.ruleId ?? null,
      job_type: params.jobType,
      priority: params.priority ?? 50,
      max_attempts: params.maxAttempts ?? 3,
      backoff_seconds: params.backoffSeconds ?? 30,
      payload: {
        ...(params.payload ?? {}),
        ...(params.actorUserId ? { actor_user_id: params.actorUserId } : {}),
      },
      status: 'queued',
      idempotency_key: params.idempotencyKey ?? null,
    })
    .select('*')
    .single();

  if (error || !created) {
    return {
      ok: false,
      statusCode: 500,
      error: error?.message ?? 'Failed enqueuing background job.',
    };
  }

  return {
    ok: true,
    job: created as BackgroundJobRecord,
    deduplicated: false,
  };
}

export async function listBackgroundJobsAndAttempts(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId?: string;
  status?: string;
  limit?: number;
}): Promise<BackgroundJobRecord[]> {
  let query = params.supabase
    .from('background_jobs')
    .select('*')
    .eq('organization_id', params.organizationId)
    .order('created_at', { ascending: false })
    .limit(params.limit ?? 60);

  if (params.websiteId) {
    query = query.eq('website_id', params.websiteId);
  }
  if (params.status && params.status !== 'all') {
    query = query.eq('status', params.status);
  }

  const { data: jobs } = await query;
  const jobRows = (jobs ?? []) as BackgroundJobRecord[];
  if (jobRows.length === 0) return [];

  const jobIds = jobRows.map((j) => j.id);
  const { data: attempts } = await params.supabase
    .from('background_job_attempts')
    .select('*')
    .in('job_id', jobIds)
    .order('attempt_number', { ascending: false });

  const attemptsByJob = new Map<string, BackgroundJobAttemptRecord[]>();
  for (const row of (attempts ?? []) as BackgroundJobAttemptRecord[]) {
    const list = attemptsByJob.get(row.job_id) ?? [];
    list.push(row);
    attemptsByJob.set(row.job_id, list);
  }

  return jobRows.map((job) => ({
    ...job,
    recent_attempts: attemptsByJob.get(job.id) ?? [],
  }));
}

export async function manageBackgroundJob(params: {
  supabase: SupabaseClient;
  organizationId: string;
  jobId: string;
  actorUserId: string;
  action: 'cancel' | 'retry';
  reason?: string;
}): Promise<{ ok: true; job: BackgroundJobRecord } | { ok: false; statusCode: number; error: string }> {
  const { data: job, error } = await params.supabase
    .from('background_jobs')
    .select('*')
    .eq('id', params.jobId)
    .eq('organization_id', params.organizationId)
    .maybeSingle();

  if (error || !job) {
    return { ok: false, statusCode: 404, error: 'Background job not found.' };
  }

  const typed = job as BackgroundJobRecord;
  const nowIso = new Date().toISOString();

  if (params.action === 'cancel') {
    if (typed.status === 'completed' || typed.status === 'cancelled') {
      return { ok: false, statusCode: 409, error: `Job is already in terminal state "${typed.status}".` };
    }

    const { data: updated, error: updateErr } = await params.supabase
      .from('background_jobs')
      .update({
        status: 'cancelled',
        cancelled_at: nowIso,
        cancelled_by: params.actorUserId,
        locked_by: null,
        locked_at: null,
        lease_expires_at: null,
        last_error: params.reason?.trim() || 'Cancelled by workspace user.',
      })
      .eq('id', typed.id)
      .select('*')
      .single();

    if (updateErr || !updated) {
      return { ok: false, statusCode: 500, error: 'Failed cancelling background job.' };
    }

    await params.supabase.from('audit_logs').insert({
      organization_id: params.organizationId,
      actor_user_id: params.actorUserId,
      event_type: 'background_job.cancelled',
      resource_type: 'background_job',
      resource_id: typed.id,
      metadata: { job_type: typed.job_type, reason: params.reason ?? null },
    });

    return { ok: true, job: updated as BackgroundJobRecord };
  }

  // retry action
  if (typed.status !== 'failed' && typed.status !== 'dead_letter' && typed.status !== 'cancelled') {
    return {
      ok: false,
      statusCode: 409,
      error: `Only failed, dead_letter, or cancelled jobs can be retried (current status: ${typed.status}).`,
    };
  }

  const nextMaxAttempts = Math.max(Number(typed.max_attempts ?? 3), Number(typed.attempts ?? 0) + 1);
  const { data: retried, error: retryErr } = await params.supabase
    .from('background_jobs')
    .update({
      status: 'queued',
      run_after: nowIso,
      max_attempts: nextMaxAttempts,
      locked_by: null,
      locked_at: null,
      lease_expires_at: null,
      dead_lettered_at: null,
      cancelled_at: null,
      cancelled_by: null,
      last_error: null,
    })
    .eq('id', typed.id)
    .select('*')
    .single();

  if (retryErr || !retried) {
    return { ok: false, statusCode: 500, error: 'Failed retrying background job.' };
  }

  await params.supabase.from('audit_logs').insert({
    organization_id: params.organizationId,
    actor_user_id: params.actorUserId,
    event_type: 'background_job.retried',
    resource_type: 'background_job',
    resource_id: typed.id,
    metadata: { job_type: typed.job_type, previous_status: typed.status },
  });

  return { ok: true, job: retried as BackgroundJobRecord };
}

async function claimJobsWithFallback(params: {
  supabase: SupabaseClient;
  workerId: string;
  jobTypes: string[];
  limit: number;
  leaseSeconds: number;
}): Promise<BackgroundJobRecord[]> {
  const clientWithRpc = params.supabase as unknown as {
    rpc?: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
  };

  if (typeof clientWithRpc.rpc === 'function') {
    const { data, error } = await clientWithRpc.rpc('claim_next_background_jobs', {
      p_worker_id: params.workerId,
      p_job_types: params.jobTypes,
      p_limit: params.limit,
      p_lease_seconds: params.leaseSeconds,
    });
    if (!error && Array.isArray(data)) {
      return data as BackgroundJobRecord[];
    }
  }

  // Fallback for test doubles / pre-RPC environments: select queued + lock optimistically
  const nowIso = new Date().toISOString();
  const leaseUntil = new Date(Date.now() + params.leaseSeconds * 1000).toISOString();
  const { data: candidates } = await params.supabase
    .from('background_jobs')
    .select('*')
    .in('job_type', params.jobTypes)
    .eq('status', 'queued')
    .order('priority', { ascending: false })
    .order('created_at', { ascending: true })
    .limit(params.limit);

  const claimed: BackgroundJobRecord[] = [];
  for (const job of (candidates ?? []) as BackgroundJobRecord[]) {
    if (job.run_after && job.run_after > nowIso) continue;
    const { data: locked } = await params.supabase
      .from('background_jobs')
      .update({
        status: 'running',
        locked_by: params.workerId,
        locked_at: nowIso,
        heartbeat_at: nowIso,
        lease_expires_at: leaseUntil,
        started_at: job.started_at ?? nowIso,
        attempts: Number(job.attempts ?? 0) + 1,
      })
      .eq('id', job.id)
      .eq('status', 'queued')
      .select('*')
      .maybeSingle();

    if (locked) {
      claimed.push(locked as BackgroundJobRecord);
    }
  }

  return claimed;
}

export async function claimAndProcessJobs(params: {
  supabase: SupabaseClient;
  workerId: string;
  jobTypes?: string[];
  limit?: number;
  leaseSeconds?: number;
  nowMs?: number;
}) {
  const jobTypes = params.jobTypes ?? [...PHASE5_WORKER_JOB_TYPES];
  const claimedJobs = await claimJobsWithFallback({
    supabase: params.supabase,
    workerId: params.workerId,
    jobTypes,
    limit: params.limit ?? 5,
    leaseSeconds: params.leaseSeconds ?? 120,
  });

  let processed = 0;
  let succeeded = 0;
  let failed = 0;
  let deadLettered = 0;
  let skippedKillSwitch = 0;

  for (const job of claimedJobs) {
    processed += 1;
    const attemptNumber = Number(job.attempts ?? 1);
    const startMs = Date.now();
    const startIso = new Date(startMs).toISOString();

    const { data: attemptRow } = await params.supabase
      .from('background_job_attempts')
      .insert({
        job_id: job.id,
        organization_id: job.organization_id,
        attempt_number: attemptNumber,
        worker_id: params.workerId,
        status: 'started',
        started_at: startIso,
      })
      .select('id')
      .maybeSingle();

    const finishAttempt = async (
      status: 'completed' | 'failed' | 'cancelled',
      errorMessage: string | null
    ) => {
      if (!attemptRow?.id) return;
      const fin = Date.now();
      await params.supabase
        .from('background_job_attempts')
        .update({
          status,
          error_message: errorMessage,
          finished_at: new Date(fin).toISOString(),
          duration_ms: fin - startMs,
        })
        .eq('id', attemptRow.id);
    };

    if (!job.organization_id || !job.website_id) {
      await params.supabase
        .from('background_jobs')
        .update({
          status: 'dead_letter',
          dead_lettered_at: new Date().toISOString(),
          locked_by: null,
          lease_expires_at: null,
          last_error: 'Missing organization_id or website_id on job.',
        })
        .eq('id', job.id);
      await finishAttempt('failed', 'Missing organization_id or website_id.');
      deadLettered += 1;
      continue;
    }

    const killSwitch = await getKillSwitchState(
      params.supabase,
      job.organization_id,
      job.website_id
    );

    if (killSwitch.effectiveKillSwitchActive) {
      skippedKillSwitch += 1;
      await params.supabase
        .from('background_jobs')
        .update({
          status: 'cancelled',
          cancelled_at: new Date().toISOString(),
          locked_by: null,
          lease_expires_at: null,
          last_error: 'Aborted by AutoPilot Kill Switch / Emergency Stop.',
        })
        .eq('id', job.id);
      await finishAttempt('cancelled', 'Aborted by AutoPilot Kill Switch.');
      continue;
    }

    const payload = (job.payload ?? {}) as Record<string, unknown>;
    const actorUserId = typeof payload.actor_user_id === 'string' ? payload.actor_user_id : '';
    const actorRole = (typeof payload.actor_role === 'string' ? payload.actor_role : 'editor') as OrgRole;

    let jobOk = false;
    let jobError = 'Unknown job execution error.';

    try {
      const { data: site } = await params.supabase
        .from('websites')
        .select('id, domain')
        .eq('id', job.website_id)
        .maybeSingle();
      const domain = String(site?.domain ?? '');

      if (job.job_type === 'autopilot_execute') {
        const actionId = typeof payload.action_id === 'string' ? payload.action_id : '';
        const idempotencyKey =
          typeof payload.idempotency_key === 'string' ? payload.idempotency_key : `worker-${job.id}`;
        if (!actionId || !actorUserId) {
          jobError = 'Missing action_id or actor_user_id in job payload.';
        } else {
          const res = await executeAutoPilotAction({
            supabase: params.supabase,
            actionId,
            actorUserId,
            actorRole,
            idempotencyKey,
            allowOverlap: Boolean(payload.allow_overlap),
            workerId: params.workerId,
          });
          jobOk = res.ok;
          if (!res.ok) jobError = res.error ?? 'AutoPilot action execution failed.';
        }
      } else if (job.job_type === 'autopilot_verify') {
        const actionId = typeof payload.action_id === 'string' ? payload.action_id : '';
        if (!actionId || !actorUserId) {
          jobError = 'Missing action_id or actor_user_id in verify payload.';
        } else {
          const res = await verifyAutoPilotAction({
            supabase: params.supabase,
            actionId,
            actorUserId,
            actorRole,
          });
          jobOk = res.ok;
          if (!res.ok) jobError = res.error ?? 'AutoPilot verification failed.';
        }
      } else if (job.job_type === 'monitoring_scan') {
        const engines = Array.isArray(payload.engines)
          ? (payload.engines as AutomationEngineScope[])
          : undefined;
        const scanRes = await runWebsiteMonitoringScan({
          supabase: params.supabase,
          organizationId: job.organization_id,
          websiteId: job.website_id,
          domain,
          engines,
          evaluateRules: payload.evaluateRules !== false,
          actorUserId: actorUserId || 'system-worker',
          actorRole,
          nowMs: params.nowMs,
        });
        jobOk = !scanRes.blockedByKillSwitch;
        if (!jobOk) jobError = 'Monitoring scan blocked by Kill Switch.';
      } else if (job.job_type === 'rule_evaluation') {
        const events = await listMonitoringEvents({
          supabase: params.supabase,
          organizationId: job.organization_id,
          websiteId: job.website_id,
          limit: 30,
        });
        const evalRes = await evaluateRulesForEvents({
          supabase: params.supabase,
          organizationId: job.organization_id,
          websiteId: job.website_id,
          domain,
          events,
          actorUserId: actorUserId || 'system-worker',
          actorRole,
          nowMs: params.nowMs,
        });
        jobOk = !evalRes.blockedByKillSwitch;
        if (!jobOk) jobError = 'Rule evaluation blocked by Kill Switch.';
      } else if (job.job_type === 'content_publish') {
        const draftId = typeof payload.draft_id === 'string' ? payload.draft_id : '';
        const provider = (typeof payload.provider === 'string' ? payload.provider : 'webhook') as
          | 'wordpress'
          | 'webflow'
          | 'shopify'
          | 'custom_cms'
          | 'webhook';
        const res = await publishDraftToCms({
          supabase: params.supabase,
          organizationId: job.organization_id,
          websiteId: job.website_id,
          userId: actorUserId,
          draftId,
          provider,
          targetStatus:
            payload.target_status === 'publish' || payload.target_status === 'scheduled'
              ? payload.target_status
              : 'draft',
          userConfirmedPublish: true,
        });
        jobOk = res.ok;
        if (!res.ok) jobError = res.error ?? 'CMS publishing job failed.';
      } else if (job.job_type === 'scheduled_crawl') {
        const crawlConfig = {
          maxPages: 10,
          maxDepth: 2,
          concurrency: 2,
          timeoutMs: 12000,
          userAgent: BRAND.crawlerUserAgent,
          respectRobotsTxt: true,
          checkExternalLinks: false,
        };
        let crawlJobId = typeof payload.crawl_job_id === 'string' ? payload.crawl_job_id : '';
        let crawlInitError: string | null = null;
        if (!crawlJobId) {
          const { data: crawlJob, error: crawlErr } = await params.supabase
            .from('crawl_jobs')
            .insert({
              organization_id: job.organization_id,
              website_id: job.website_id,
              status: 'queued',
              config_json: crawlConfig,
              pages_discovered: 1,
              pages_crawled: 0,
              pages_queued: 1,
            })
            .select('id')
            .single();
          if (crawlErr || !crawlJob) {
            crawlInitError = crawlErr?.message ?? 'Failed initializing crawl job.';
          } else {
            crawlJobId = String(crawlJob.id);
          }
        }

        if (crawlInitError || !crawlJobId) {
          jobError = crawlInitError ?? 'Failed initializing crawl job.';
        } else {
          await runCrawlJobInBackground({
            supabase: params.supabase,
            organizationId: job.organization_id,
            websiteId: job.website_id,
            domain,
            crawlJobId,
            actorUserId: actorUserId || undefined,
            config: crawlConfig,
          });
          jobOk = true;
        }
      } else if (job.job_type === 'report_generate') {
        const { data: orgRow } = await params.supabase
          .from('organizations')
          .select('name, plan_id')
          .eq('id', job.organization_id)
          .maybeSingle();
        const nowDate = new Date();
        const startDate = new Date(nowDate.getTime() - 30 * 24 * 60 * 60 * 1000)
          .toISOString()
          .slice(0, 10);
        const endDate = nowDate.toISOString().slice(0, 10);

        const repRes = await generateWhiteLabelReport({
          supabase: params.supabase,
          organizationId: job.organization_id,
          organizationName: String(orgRow?.name ?? 'Workspace'),
          planId: String(orgRow?.plan_id ?? 'starter'),
          websiteId: job.website_id,
          userId: actorUserId || 'system-worker',
          input: {
            title:
              typeof payload.title === 'string'
                ? payload.title
                : `Automated SEO & AI Visibility Report (${domain})`,
            dateRangeStart: startDate,
            dateRangeEnd: endDate,
            sections: ['executive_summary', 'technical_seo', 'keywords', 'ai_visibility'],
          },
        });
        jobOk = repRes.ok;
        if (!repRes.ok) jobError = repRes.error ?? 'Report generation failed.';
      } else {
        jobError = `Unsupported job_type: ${job.job_type}`;
      }
    } catch (err) {
      jobOk = false;
      jobError = err instanceof Error ? err.message : 'Unexpected worker execution failure.';
    }

    const finIso = new Date().toISOString();
    if (jobOk) {
      succeeded += 1;
      await params.supabase
        .from('background_jobs')
        .update({
          status: 'completed',
          completed_at: finIso,
          locked_by: null,
          locked_at: null,
          lease_expires_at: null,
          last_error: null,
        })
        .eq('id', job.id);
      await finishAttempt('completed', null);
    } else {
      const maxAttempts = Number(job.max_attempts ?? 3);
      const reachedDeadLetter = attemptNumber >= maxAttempts;

      if (reachedDeadLetter) {
        deadLettered += 1;
        await Promise.all([
          params.supabase
            .from('background_jobs')
            .update({
              status: 'dead_letter',
              dead_lettered_at: finIso,
              locked_by: null,
              locked_at: null,
              lease_expires_at: null,
              last_error: jobError,
            })
            .eq('id', job.id),
          params.supabase.from('notifications').insert({
            organization_id: job.organization_id,
            website_id: job.website_id,
            category: 'autopilot_execution',
            severity: 'critical',
            title: `Background Job Dead-Lettered (${job.job_type})`,
            body: `Job exhausted ${maxAttempts} attempt(s). Last error: ${jobError}`,
            action_url: '/autopilot',
          }),
        ]);
      } else {
        failed += 1;
        const backoffSec = computeExponentialBackoffSeconds(
          attemptNumber,
          Number((job as unknown as { backoff_seconds?: number }).backoff_seconds ?? 30)
        );
        const nextRunAt = new Date((params.nowMs ?? Date.now()) + backoffSec * 1000).toISOString();

        await params.supabase
          .from('background_jobs')
          .update({
            status: 'queued',
            run_after: nextRunAt,
            locked_by: null,
            locked_at: null,
            lease_expires_at: null,
            last_error: jobError,
          })
          .eq('id', job.id);
      }

      await finishAttempt('failed', jobError);
    }
  }

  serverLog('info', 'worker.phase5_sweep_completed', {
    workerId: params.workerId,
    processed,
    succeeded,
    failed,
    deadLettered,
    skippedKillSwitch,
  });

  return {
    processed,
    succeeded,
    failed,
    deadLettered,
    skippedKillSwitch,
  };
}
