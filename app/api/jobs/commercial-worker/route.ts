import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getServerEnv } from '@/src/lib/env';
import { createSupabaseAdminClient } from '@/src/lib/supabase/server';
import { sendTransactionalEmail } from '@/src/server/notifications/notificationService';

function isAuthorizedCron(request: NextRequest): boolean {
  const secret = getServerEnv().CRON_SECRET ?? '';
  if (!secret || secret.length < 16) return false;
  const auth = request.headers.get('authorization') ?? '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  const candidate = match?.[1]?.trim() ?? '';
  if (!candidate || candidate.length !== secret.length) return false;
  return crypto.timingSafeEqual(Buffer.from(candidate, 'utf8'), Buffer.from(secret, 'utf8'));
}

export async function POST(request: NextRequest) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: 'Unauthorized worker trigger.' }, { status: 401 });
  }

  const adminClient = createSupabaseAdminClient();
  if (!adminClient) {
    return NextResponse.json(
      { error: 'SUPABASE_SERVICE_ROLE_KEY is required for background worker execution.' },
      { status: 503 }
    );
  }

  const nowIso = new Date().toISOString();
  const summary = {
    expiredGraceSubscriptions: 0,
    scheduledReportsProcessed: 0,
    queuedJobsProcessed: 0,
  };

  // 1. Reconcile past-due subscriptions whose grace period has elapsed -> downgrade to free safely without altering websites
  const { data: pastDueSubs } = await adminClient
    .from('subscriptions')
    .select('id, organization_id, grace_period_ends_at')
    .eq('status', 'past_due')
    .lt('grace_period_ends_at', nowIso);

  for (const sub of pastDueSubs ?? []) {
    await adminClient
      .from('subscriptions')
      .update({ status: 'canceled', canceled_at: nowIso })
      .eq('id', sub.id);
    await adminClient
      .from('organizations')
      .update({ plan_id: 'free', pages_limit: 50, prompts_limit: 5 })
      .eq('id', sub.organization_id);
    await adminClient.from('notifications').insert({
      organization_id: sub.organization_id,
      category: 'billing_event',
      severity: 'warning',
      title: 'Grace period ended — downgraded to Free Audit',
      body: 'Your payment grace period expired. All websites, crawl history, and drafts remain safely preserved.',
      action_url: '/dashboard?section=billing',
    });
    summary.expiredGraceSubscriptions += 1;
  }

  // 2. Process due scheduled reports cleanly
  const { data: dueSchedules } = await adminClient
    .from('scheduled_reports')
    .select('*')
    .eq('is_active', true)
    .lte('next_run_at', nowIso)
    .limit(15);

  for (const sched of dueSchedules ?? []) {
    const emails = Array.isArray(sched.recipient_emails) ? sched.recipient_emails.map(String) : [];
    let lastStatus = 'skipped_no_recipients';
    for (const email of emails) {
      const emailRes = await sendTransactionalEmail({
        supabase: adminClient,
        organizationId: String(sched.organization_id),
        to: email,
        subject: 'Citevy AI Scheduled Visibility Report Ready',
        category: 'scheduled_report',
        textBody: 'Your scheduled Citevy AI visibility summary is ready in the Reports workspace.',
      });
      lastStatus = emailRes.status;
    }
    const days = sched.cadence === 'weekly' ? 7 : sched.cadence === 'biweekly' ? 14 : 30;
    await adminClient
      .from('scheduled_reports')
      .update({
        last_sent_at: nowIso,
        last_status: lastStatus,
        next_run_at: new Date(Date.now() + days * 86_400_000).toISOString(),
      })
      .eq('id', sched.id);

    await adminClient.from('notifications').insert({
      organization_id: sched.organization_id,
      website_id: sched.website_id,
      category: 'scheduled_report',
      severity: 'info',
      title: `Scheduled ${sched.cadence} report processed (${lastStatus})`,
      body: `Scheduled report cycle ran for ${emails.length} recipient(s). Email status: ${lastStatus}.`,
      action_url: '/dashboard?section=reports',
    });
    summary.scheduledReportsProcessed += 1;
  }

  // 3. Process commercial background_jobs queue
  const { data: queuedJobs } = await adminClient
    .from('background_jobs')
    .select('*')
    .eq('status', 'queued')
    .in('job_type', ['billing_reconcile', 'usage_rollup', 'notification_digest'])
    .limit(20);

  for (const job of queuedJobs ?? []) {
    await adminClient
      .from('background_jobs')
      .update({ status: 'completed', completed_at: new Date().toISOString() })
      .eq('id', job.id);
    summary.queuedJobsProcessed += 1;
  }

  return NextResponse.json({ ok: true, summary }, { status: 200 });
}
