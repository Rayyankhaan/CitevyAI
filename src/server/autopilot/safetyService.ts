import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AutoPilotActionType,
  AutoPilotSafetyPolicy,
  AutomationEngineScope,
  GlobalKillSwitchState,
} from '@/src/types/rankpilot';

export const DEFAULT_ALLOWED_ACTION_TYPES: AutoPilotActionType[] = [
  'seo_metadata',
  'title_description',
  'canonical_change',
  'robots_directive',
  'json_ld_schema',
  'faq_content_update',
  'internal_linking',
  'cms_content_update',
  'landing_page_copy',
  'create_recommendation',
  'create_content_brief',
  'generate_content_draft',
  'create_citation_opportunity',
  'create_notification',
  'schedule_content',
  'publish_cms_content',
  'trigger_recrawl',
  'generate_report',
];

const DEFAULT_APPROVAL_POLICY = {
  require_for_cms_publish: true,
  require_for_content_edits: true,
  require_for_destructive: true,
  auto_run_monitoring: true,
};

function mapPolicyRow(existing: Record<string, unknown>): AutoPilotSafetyPolicy {
  const rawApprovalPolicy =
    existing.approval_policy_json && typeof existing.approval_policy_json === 'object'
      ? (existing.approval_policy_json as Record<string, unknown>)
      : {};

  return {
    id: String(existing.id),
    organization_id: String(existing.organization_id),
    website_id: String(existing.website_id),
    emergency_stop_active: Boolean(existing.emergency_stop_active),
    emergency_stop_reason: existing.emergency_stop_reason ? String(existing.emergency_stop_reason) : null,
    emergency_stop_triggered_by: existing.emergency_stop_triggered_by
      ? String(existing.emergency_stop_triggered_by)
      : null,
    emergency_stop_at: existing.emergency_stop_at ? String(existing.emergency_stop_at) : null,
    automation_enabled:
      existing.automation_enabled !== undefined ? Boolean(existing.automation_enabled) : true,
    monitored_engines: Array.isArray(existing.monitored_engines)
      ? (existing.monitored_engines as AutomationEngineScope[])
      : ['seo', 'keywords', 'ai_visibility', 'content'],
    monitoring_frequency: (existing.monitoring_frequency ?? 'daily') as
      | 'hourly'
      | 'daily'
      | 'weekly'
      | 'manual',
    auto_create_recommendations:
      existing.auto_create_recommendations !== undefined
        ? Boolean(existing.auto_create_recommendations)
        : true,
    auto_create_briefs:
      existing.auto_create_briefs !== undefined ? Boolean(existing.auto_create_briefs) : false,
    auto_schedule_approved_content:
      existing.auto_schedule_approved_content !== undefined
        ? Boolean(existing.auto_schedule_approved_content)
        : false,
    approval_policy_json: {
      require_for_cms_publish:
        rawApprovalPolicy.require_for_cms_publish !== undefined
          ? Boolean(rawApprovalPolicy.require_for_cms_publish)
          : true,
      require_for_content_edits:
        rawApprovalPolicy.require_for_content_edits !== undefined
          ? Boolean(rawApprovalPolicy.require_for_content_edits)
          : true,
      require_for_destructive:
        rawApprovalPolicy.require_for_destructive !== undefined
          ? Boolean(rawApprovalPolicy.require_for_destructive)
          : true,
      auto_run_monitoring:
        rawApprovalPolicy.auto_run_monitoring !== undefined
          ? Boolean(rawApprovalPolicy.auto_run_monitoring)
          : true,
    },
    require_approval: Boolean(existing.require_approval),
    min_approver_role: (existing.min_approver_role ?? 'editor') as 'owner' | 'admin' | 'editor',
    min_confidence: Number(existing.min_confidence ?? 75),
    max_daily_executions: Number(existing.max_daily_executions ?? 15),
    allowed_action_types: Array.isArray(existing.allowed_action_types)
      ? (existing.allowed_action_types as AutoPilotActionType[])
      : DEFAULT_ALLOWED_ACTION_TYPES,
    blocked_action_types: Array.isArray(existing.blocked_action_types)
      ? (existing.blocked_action_types as AutoPilotActionType[])
      : [],
    allowed_url_prefixes: Array.isArray(existing.allowed_url_prefixes)
      ? (existing.allowed_url_prefixes as string[])
      : [],
    block_overlapping_changes: Boolean(existing.block_overlapping_changes ?? true),
    require_safe_snapshot_for_rollback: Boolean(existing.require_safe_snapshot_for_rollback ?? true),
    updated_at: String(existing.updated_at ?? new Date().toISOString()),
  };
}

export async function getOrInitSafetyPolicy(
  supabase: SupabaseClient,
  organizationId: string,
  websiteId: string
): Promise<AutoPilotSafetyPolicy> {
  const { data: existing } = await supabase
    .from('autopilot_safety_policies')
    .select('*')
    .eq('website_id', websiteId)
    .maybeSingle();

  if (existing) {
    return mapPolicyRow(existing as Record<string, unknown>);
  }

  const { data: orgDefaults } = await supabase
    .from('organizations')
    .select('autopilot_require_approval, autopilot_min_confidence')
    .eq('id', organizationId)
    .maybeSingle();

  const { data: created } = await supabase
    .from('autopilot_safety_policies')
    .insert({
      organization_id: organizationId,
      website_id: websiteId,
      emergency_stop_active: false,
      automation_enabled: true,
      monitored_engines: ['seo', 'keywords', 'ai_visibility', 'content'],
      monitoring_frequency: 'daily',
      auto_create_recommendations: true,
      auto_create_briefs: false,
      auto_schedule_approved_content: false,
      approval_policy_json: DEFAULT_APPROVAL_POLICY,
      require_approval: orgDefaults?.autopilot_require_approval ?? true,
      min_confidence: orgDefaults?.autopilot_min_confidence ?? 75,
      max_daily_executions: 15,
      allowed_action_types: DEFAULT_ALLOWED_ACTION_TYPES,
      blocked_action_types: [],
      allowed_url_prefixes: [],
      block_overlapping_changes: true,
      require_safe_snapshot_for_rollback: true,
    })
    .select('*')
    .maybeSingle();

  if (created) {
    return getOrInitSafetyPolicy(supabase, organizationId, websiteId);
  }

  return {
    id: `fallback-${websiteId}`,
    organization_id: organizationId,
    website_id: websiteId,
    emergency_stop_active: false,
    emergency_stop_reason: null,
    emergency_stop_triggered_by: null,
    emergency_stop_at: null,
    automation_enabled: true,
    monitored_engines: ['seo', 'keywords', 'ai_visibility', 'content'],
    monitoring_frequency: 'daily',
    auto_create_recommendations: true,
    auto_create_briefs: false,
    auto_schedule_approved_content: false,
    approval_policy_json: DEFAULT_APPROVAL_POLICY,
    require_approval: true,
    min_approver_role: 'editor',
    min_confidence: 75,
    max_daily_executions: 15,
    allowed_action_types: DEFAULT_ALLOWED_ACTION_TYPES,
    blocked_action_types: [],
    allowed_url_prefixes: [],
    block_overlapping_changes: true,
    require_safe_snapshot_for_rollback: true,
    updated_at: new Date().toISOString(),
  };
}

export async function updateSafetyPolicy(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  actorUserId: string;
  emergencyStopActive?: boolean;
  emergencyStopReason?: string;
  automationEnabled?: boolean;
  monitoredEngines?: AutomationEngineScope[];
  monitoringFrequency?: 'hourly' | 'daily' | 'weekly' | 'manual';
  autoCreateRecommendations?: boolean;
  autoCreateBriefs?: boolean;
  autoScheduleApprovedContent?: boolean;
  requireApproval?: boolean;
  minApproverRole?: 'owner' | 'admin' | 'editor';
  minConfidence?: number;
  maxDailyExecutions?: number;
  allowedActionTypes?: AutoPilotActionType[];
  blockedActionTypes?: AutoPilotActionType[];
  allowedUrlPrefixes?: string[];
  blockOverlappingChanges?: boolean;
  requireSafeSnapshotForRollback?: boolean;
}): Promise<AutoPilotSafetyPolicy> {
  const current = await getOrInitSafetyPolicy(
    params.supabase,
    params.organizationId,
    params.websiteId
  );
  const nowIso = new Date().toISOString();

  const updates: Record<string, unknown> = {
    updated_by: params.actorUserId,
  };

  if (params.emergencyStopActive !== undefined) {
    updates.emergency_stop_active = params.emergencyStopActive;
    if (params.emergencyStopActive) {
      updates.emergency_stop_reason =
        params.emergencyStopReason?.trim() || 'Manual Emergency Stop activated by workspace administrator.';
      updates.emergency_stop_triggered_by = params.actorUserId;
      updates.emergency_stop_at = nowIso;
    } else {
      updates.emergency_stop_reason = null;
      updates.emergency_stop_triggered_by = null;
      updates.emergency_stop_at = null;
    }
  }
  if (params.automationEnabled !== undefined) updates.automation_enabled = params.automationEnabled;
  if (params.monitoredEngines !== undefined) updates.monitored_engines = params.monitoredEngines;
  if (params.monitoringFrequency !== undefined) updates.monitoring_frequency = params.monitoringFrequency;
  if (params.autoCreateRecommendations !== undefined) {
    updates.auto_create_recommendations = params.autoCreateRecommendations;
  }
  if (params.autoCreateBriefs !== undefined) updates.auto_create_briefs = params.autoCreateBriefs;
  if (params.autoScheduleApprovedContent !== undefined) {
    updates.auto_schedule_approved_content = params.autoScheduleApprovedContent;
  }
  if (params.requireApproval !== undefined) updates.require_approval = params.requireApproval;
  if (params.minApproverRole !== undefined) updates.min_approver_role = params.minApproverRole;
  if (params.minConfidence !== undefined) updates.min_confidence = params.minConfidence;
  if (params.maxDailyExecutions !== undefined) updates.max_daily_executions = params.maxDailyExecutions;
  if (params.allowedActionTypes !== undefined) updates.allowed_action_types = params.allowedActionTypes;
  if (params.blockedActionTypes !== undefined) updates.blocked_action_types = params.blockedActionTypes;
  if (params.allowedUrlPrefixes !== undefined) updates.allowed_url_prefixes = params.allowedUrlPrefixes;
  if (params.blockOverlappingChanges !== undefined) {
    updates.block_overlapping_changes = params.blockOverlappingChanges;
  }
  if (params.requireSafeSnapshotForRollback !== undefined) {
    updates.require_safe_snapshot_for_rollback = params.requireSafeSnapshotForRollback;
  }

  await params.supabase
    .from('autopilot_safety_policies')
    .update(updates)
    .eq('website_id', params.websiteId);

  // If emergency stop turned on, abort queued AutoPilot background jobs immediately
  if (params.emergencyStopActive === true) {
    await params.supabase
      .from('background_jobs')
      .update({
        status: 'failed',
        cancelled_at: nowIso,
        cancelled_by: params.actorUserId,
        last_error: 'Cancelled due to AutoPilot Emergency Stop.',
      })
      .eq('website_id', params.websiteId)
      .in('job_type', [
        'autopilot_execute',
        'autopilot_verify',
        'autopilot_rollback',
        'monitoring_scan',
        'rule_evaluation',
        'content_publish',
      ])
      .eq('status', 'queued');
  }

  const eventType =
    params.emergencyStopActive === true && !current.emergency_stop_active
      ? 'autopilot.emergency_stop_enabled'
      : params.emergencyStopActive === false && current.emergency_stop_active
      ? 'autopilot.emergency_stop_cleared'
      : 'autopilot.safety_policy_updated';

  await Promise.all([
    params.supabase.from('autopilot_audit_events').insert({
      organization_id: params.organizationId,
      website_id: params.websiteId,
      actor_user_id: params.actorUserId,
      event_type: eventType,
      details: {
        emergency_stop_active: params.emergencyStopActive ?? current.emergency_stop_active,
        emergency_stop_reason: updates.emergency_stop_reason ?? null,
        automation_enabled: params.automationEnabled ?? current.automation_enabled,
        monitoring_frequency: params.monitoringFrequency ?? current.monitoring_frequency,
        require_approval: params.requireApproval ?? current.require_approval,
        max_daily_executions: params.maxDailyExecutions ?? current.max_daily_executions,
      },
    }),
    params.supabase.from('audit_logs').insert({
      organization_id: params.organizationId,
      actor_user_id: params.actorUserId,
      event_type: eventType,
      resource_type: 'autopilot_safety_policy',
      resource_id: current.id.startsWith('fallback-') ? null : current.id,
      metadata: {
        website_id: params.websiteId,
        emergency_stop_active: params.emergencyStopActive ?? current.emergency_stop_active,
      },
    }),
  ]);

  return getOrInitSafetyPolicy(params.supabase, params.organizationId, params.websiteId);
}

export async function getKillSwitchState(
  supabase: SupabaseClient,
  organizationId: string,
  websiteId?: string
): Promise<GlobalKillSwitchState> {
  const [{ data: org }, policy] = await Promise.all([
    supabase
      .from('organizations')
      .select(
        'autopilot_global_enabled, autopilot_kill_switch_active, autopilot_kill_switch_reason, autopilot_kill_switch_at'
      )
      .eq('id', organizationId)
      .maybeSingle(),
    websiteId ? getOrInitSafetyPolicy(supabase, organizationId, websiteId) : Promise.resolve(null),
  ]);

  const organizationKillSwitchActive = Boolean(org?.autopilot_kill_switch_active);
  const organizationGlobalEnabled =
    org?.autopilot_global_enabled !== undefined ? Boolean(org.autopilot_global_enabled) : true;
  const websiteEmergencyStopActive = Boolean(policy?.emergency_stop_active);

  return {
    organizationKillSwitchActive,
    organizationKillSwitchReason: org?.autopilot_kill_switch_reason
      ? String(org.autopilot_kill_switch_reason)
      : null,
    organizationKillSwitchAt: org?.autopilot_kill_switch_at
      ? String(org.autopilot_kill_switch_at)
      : null,
    organizationGlobalEnabled,
    websiteEmergencyStopActive,
    websiteEmergencyStopReason: policy?.emergency_stop_reason ?? null,
    websiteEmergencyStopAt: policy?.emergency_stop_at ?? null,
    effectiveKillSwitchActive:
      organizationKillSwitchActive || !organizationGlobalEnabled || websiteEmergencyStopActive,
  };
}

export async function setKillSwitchState(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId?: string;
  actorUserId: string;
  scope: 'organization' | 'website' | 'both';
  active: boolean;
  reason?: string;
}): Promise<{ killSwitchState: GlobalKillSwitchState; cancelledJobsCount: number }> {
  const nowIso = new Date().toISOString();
  const reasonText =
    params.reason?.trim() ||
    (params.active
      ? 'Global AutoPilot Kill Switch engaged by workspace administrator.'
      : 'Global AutoPilot Kill Switch deactivated.');

  if (params.scope === 'organization' || params.scope === 'both') {
    await params.supabase
      .from('organizations')
      .update({
        autopilot_kill_switch_active: params.active,
        autopilot_global_enabled: !params.active,
        autopilot_kill_switch_reason: params.active ? reasonText : null,
        autopilot_kill_switch_triggered_by: params.active ? params.actorUserId : null,
        autopilot_kill_switch_at: params.active ? nowIso : null,
        autopilot_paused_at: params.active ? nowIso : null,
      })
      .eq('id', params.organizationId);
  }

  if ((params.scope === 'website' || params.scope === 'both') && params.websiteId) {
    await getOrInitSafetyPolicy(params.supabase, params.organizationId, params.websiteId);
    await params.supabase
      .from('autopilot_safety_policies')
      .update({
        emergency_stop_active: params.active,
        emergency_stop_reason: params.active ? reasonText : null,
        emergency_stop_triggered_by: params.active ? params.actorUserId : null,
        emergency_stop_at: params.active ? nowIso : null,
        updated_by: params.actorUserId,
      })
      .eq('website_id', params.websiteId);
  }

  let cancelledJobsCount = 0;
  if (params.active) {
    const cancelJobTypes = [
      'autopilot_execute',
      'autopilot_verify',
      'autopilot_rollback',
      'monitoring_scan',
      'rule_evaluation',
      'content_publish',
      'content_schedule',
    ];

    let jobQuery = params.supabase
      .from('background_jobs')
      .update({
        status: 'cancelled',
        cancelled_at: nowIso,
        cancelled_by: params.actorUserId,
        last_error: `Cancelled by Kill Switch: ${reasonText}`,
      })
      .eq('organization_id', params.organizationId)
      .in('job_type', cancelJobTypes)
      .in('status', ['queued']);

    if (params.scope === 'website' && params.websiteId) {
      jobQuery = jobQuery.eq('website_id', params.websiteId);
    }

    const { data: cancelled } = await jobQuery.select('id');
    cancelledJobsCount = Array.isArray(cancelled) ? cancelled.length : 0;
  }

  const eventType = params.active ? 'autopilot.kill_switch_engaged' : 'autopilot.kill_switch_cleared';

  await Promise.all([
    params.supabase.from('audit_logs').insert({
      organization_id: params.organizationId,
      actor_user_id: params.actorUserId,
      event_type: eventType,
      resource_type: params.scope === 'website' ? 'website' : 'organization',
      resource_id: params.websiteId ?? params.organizationId,
      metadata: {
        scope: params.scope,
        active: params.active,
        reason: reasonText,
        cancelled_jobs_count: cancelledJobsCount,
      },
    }),
    params.websiteId
      ? params.supabase.from('autopilot_audit_events').insert({
          organization_id: params.organizationId,
          website_id: params.websiteId,
          actor_user_id: params.actorUserId,
          event_type: eventType,
          details: {
            scope: params.scope,
            active: params.active,
            reason: reasonText,
            cancelled_jobs_count: cancelledJobsCount,
          },
        })
      : Promise.resolve(),
    params.supabase.from('notifications').insert({
      organization_id: params.organizationId,
      category: 'autopilot_execution',
      severity: params.active ? 'error' : 'info',
      title: params.active
        ? `AutoPilot Kill Switch Engaged (${params.scope})`
        : `AutoPilot Automation Resumed (${params.scope})`,
      subtitle: `${reasonText}${cancelledJobsCount > 0 ? ` Cancelled ${cancelledJobsCount} queued automation job(s).` : ''}`,
      target_section: '/dashboard?section=autopilot',
    }),
  ]);

  const killSwitchState = await getKillSwitchState(
    params.supabase,
    params.organizationId,
    params.websiteId
  );

  return { killSwitchState, cancelledJobsCount };
}
