import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AutomationInsightsSummary,
  AutomationMonitoringEventRecord,
} from '@/src/types/rankpilot';

export async function getAutomationInsights(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
}): Promise<AutomationInsightsSummary> {
  const [actionsRes, rulesRes, eventsRes, executionsRes, jobsRes] = await Promise.all([
    params.supabase
      .from('autopilot_actions')
      .select('id, category, lifecycle_state, approval_status, created_at')
      .eq('website_id', params.websiteId)
      .order('created_at', { ascending: false })
      .limit(300),
    params.supabase
      .from('autopilot_rules')
      .select('id, status, engine_scope, execution_count')
      .eq('organization_id', params.organizationId)
      .or(`website_id.eq.${params.websiteId},website_id.is.null`),
    params.supabase
      .from('automation_event_log')
      .select('*')
      .eq('website_id', params.websiteId)
      .order('detected_at', { ascending: false })
      .limit(200),
    params.supabase
      .from('autopilot_executions')
      .select('id, execution_type, succeeded, created_at')
      .eq('website_id', params.websiteId)
      .order('created_at', { ascending: false })
      .limit(300),
    params.supabase
      .from('background_jobs')
      .select('id, status')
      .eq('website_id', params.websiteId),
  ]);

  const actions = (actionsRes.data ?? []) as Array<{
    id: string;
    category?: string;
    lifecycle_state?: string;
    approval_status?: string;
    created_at?: string;
  }>;
  const rules = (rulesRes.data ?? []) as Array<{
    id: string;
    status?: string;
    engine_scope?: string;
  }>;
  const events = (eventsRes.data ?? []) as AutomationMonitoringEventRecord[];
  const executions = (executionsRes.data ?? []) as Array<{
    id: string;
    execution_type?: string;
    succeeded?: boolean;
    created_at?: string;
  }>;
  const jobs = (jobsRes.data ?? []) as Array<{ id: string; status?: string }>;

  const completedActions = actions.filter((a) => a.lifecycle_state === 'VERIFIED').length;
  const failedActions = actions.filter((a) => a.lifecycle_state === 'FAILED').length;
  const pendingApprovals = actions.filter((a) => a.lifecycle_state === 'AWAITING_APPROVAL').length;
  const activeRulesCount = rules.filter((r) => r.status === 'active').length;

  const queuedJobsCount = jobs.filter((j) => j.status === 'queued').length;
  const runningJobsCount = jobs.filter((j) => j.status === 'running').length;
  const deadLetterJobsCount = jobs.filter((j) => j.status === 'dead_letter').length;
  const failedJobsCount = jobs.filter((j) => j.status === 'failed').length;

  // Group actions by engine/category
  const engineMap = new Map<string, { engine: string; count: number; completed: number; failed: number }>();
  for (const a of actions) {
    const engine = String(a.category ?? 'SEO').toUpperCase();
    const bucket = engineMap.get(engine) ?? { engine, count: 0, completed: 0, failed: 0 };
    bucket.count += 1;
    if (a.lifecycle_state === 'VERIFIED') bucket.completed += 1;
    if (a.lifecycle_state === 'FAILED') bucket.failed += 1;
    engineMap.set(engine, bucket);
  }

  // Group executions over time (YYYY-MM-DD)
  const dayMap = new Map<string, { date: string; succeeded: number; failed: number }>();
  for (const ex of executions) {
    if (ex.execution_type !== 'execute' && ex.execution_type !== 'rule_trigger') continue;
    const date = String(ex.created_at ?? '').slice(0, 10) || new Date().toISOString().slice(0, 10);
    const bucket = dayMap.get(date) ?? { date, succeeded: 0, failed: 0 };
    if (ex.succeeded) bucket.succeeded += 1;
    else bucket.failed += 1;
    dayMap.set(date, bucket);
  }

  // Group common monitoring issues detected
  const issueMap = new Map<string, { title: string; engine: string; severity: string; count: number }>();
  for (const ev of events) {
    const key = `${ev.engine}:${ev.event_type}:${ev.title}`;
    const existing = issueMap.get(key) ?? {
      title: ev.title,
      engine: ev.engine,
      severity: ev.severity,
      count: 0,
    };
    existing.count += 1;
    issueMap.set(key, existing);
  }

  // Explicit conservative estimate strictly derived from measured completed actions
  const estimatedMinutesSaved = completedActions * 12;

  return {
    measuredMetrics: {
      totalActions: actions.length,
      completedActions,
      failedActions,
      pendingApprovals,
      activeRulesCount,
      totalRulesCount: rules.length,
      totalMonitoringEvents: events.length,
      queuedJobsCount,
      runningJobsCount,
      deadLetterJobsCount,
      failedJobsCount,
    },
    estimatedImpact: {
      estimatedMinutesSaved,
      isEstimate: true,
      methodologyNote:
        'Estimate: calculated solely from verified completed automation runs (12 min triage/staging estimate per completed run). Does not represent traffic or ranking uplift.',
    },
    actionsByEngine: Array.from(engineMap.values()).sort((a, b) => b.count - a.count),
    runsOverTime: Array.from(dayMap.values()).sort((a, b) => a.date.localeCompare(b.date)).slice(-14),
    commonIssuesDetected: Array.from(issueMap.values()).sort((a, b) => b.count - a.count).slice(0, 10),
    latestEvents: events.slice(0, 15),
  };
}
