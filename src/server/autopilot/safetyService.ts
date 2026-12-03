import type { SupabaseClient } from '@supabase/supabase-js';
import type { AutoPilotActionType, AutoPilotSafetyPolicy } from '@/src/types/rankpilot';

const DEFAULT_ALLOWED_ACTION_TYPES: AutoPilotActionType[] = [
  'seo_metadata',
  'title_description',
  'canonical_change',
  'robots_directive',
  'json_ld_schema',
  'faq_content_update',
  'internal_linking',
  'cms_content_update',
  'landing_page_copy',
];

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
      updated_at: String(existing.updated_at),
    };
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

  // If emergency stop turned on, fail/cancel any queued AutoPilot background jobs immediately
  if (params.emergencyStopActive === true) {
    await params.supabase
      .from('background_jobs')
      .update({
        status: 'failed',
        last_error: 'Cancelled due to AutoPilot Emergency Stop.',
      })
      .eq('website_id', params.websiteId)
      .in('job_type', ['autopilot_execute', 'autopilot_verify', 'autopilot_rollback'])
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
