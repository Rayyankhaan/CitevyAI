import type { SupabaseClient } from '@supabase/supabase-js';
import { AiProviderError } from '@/src/server/ai/types';

export interface CheckpointOverlapResult {
  overlapsCheckpointId: string | null;
  revertOrder: number;
  overlapWarning: string | null;
  windowDays: number;
}

export interface CheckpointEvaluationInput {
  phase: '14d' | '30d';
  gscConnected: boolean;
  googleUpdateDetected: boolean;
  baselineClicks14d?: number | null;
  measuredClicks?: number | null;
  measuredImpressions?: number | null;
  measuredAvgPosition?: number | null;
  indexed?: boolean | null;
  note?: string;
}

export interface CheckpointEvaluationResult {
  evaluationOutcome:
    | 'monitoring'
    | 'hold_google_update'
    | 'healthy_pass'
    | 'rollback_recommended';
  approvalStatus: 'deployed' | 'measured_pass' | 'rollback_recommended';
  rollbackRecommendationNote: string | null;
  measuredSnapshot: {
    clicks?: number;
    impressions?: number;
    avgPosition?: number;
    indexed?: boolean;
    source: string;
    note?: string;
    evaluatedAt: string;
  };
}

/**
 * Pure helper enforcing Section 9 & 10 discipline:
 * 1 change per page per 14 days, stacked in reverse revert_order if overlapped,
 * expanding observation window to 30 days.
 */
export function detectOverlappingCheckpoint(params: {
  affectedUrl: string;
  existingCheckpoints: Array<{
    id: string;
    affected_url: string;
    approval_status: string;
    deployed_at: string | null;
    checkpoint_14d_at: string | null;
    created_at: string;
    revert_order: number | null;
  }>;
  nowMs?: number;
}): CheckpointOverlapResult {
  const now = params.nowMs ?? Date.now();
  const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;
  const normalizedTarget = params.affectedUrl.trim().replace(/\/+$/, '') || '/';

  const activeSamePage = params.existingCheckpoints.filter((cp) => {
    const cpUrl = cp.affected_url.trim().replace(/\/+$/, '') || '/';
    if (cpUrl !== normalizedTarget) return false;
    if (!['approved', 'deployed', 'rollback_recommended'].includes(cp.approval_status)) {
      return false;
    }
    const refIso = cp.deployed_at || cp.created_at;
    const refMs = Date.parse(refIso);
    if (!Number.isFinite(refMs)) return false;
    const within14d = now - refMs < fourteenDaysMs;
    const checkpointFuture = cp.checkpoint_14d_at ? Date.parse(cp.checkpoint_14d_at) > now : false;
    return within14d || checkpointFuture;
  });

  if (activeSamePage.length === 0) {
    return {
      overlapsCheckpointId: null,
      revertOrder: 1,
      overlapWarning: null,
      windowDays: 14,
    };
  }

  const sorted = [...activeSamePage].sort(
    (a, b) => (b.revert_order ?? 1) - (a.revert_order ?? 1)
  );
  const newest = sorted[0];
  const nextRevertOrder = Math.max(1, newest.revert_order ?? 1) + 1;

  return {
    overlapsCheckpointId: newest.id,
    revertOrder: nextRevertOrder,
    overlapWarning: `Another change on ${params.affectedUrl} is already within its 14-day measurement window. Revert order set to #${nextRevertOrder} (newest change must be reverted first) and review cadence expanded to 30 days.`,
    windowDays: 30,
  };
}

/**
 * Pure helper evaluating 14-day & 30-day checkpoint outcomes without fabricating GSC telemetry.
 */
export function evaluateCheckpointPerformance(
  input: CheckpointEvaluationInput
): CheckpointEvaluationResult {
  const evaluatedAt = new Date().toISOString();
  const source = input.gscConnected
    ? 'gsc_connected'
    : input.measuredClicks !== undefined && input.measuredClicks !== null
    ? 'manual_verified_export'
    : 'gsc_disconnected';

  const measuredSnapshot: CheckpointEvaluationResult['measuredSnapshot'] = {
    source,
    evaluatedAt,
    ...(input.measuredClicks !== undefined && input.measuredClicks !== null
      ? { clicks: input.measuredClicks }
      : {}),
    ...(input.measuredImpressions !== undefined && input.measuredImpressions !== null
      ? { impressions: input.measuredImpressions }
      : {}),
    ...(input.measuredAvgPosition !== undefined && input.measuredAvgPosition !== null
      ? { avgPosition: input.measuredAvgPosition }
      : {}),
    ...(input.indexed !== undefined && input.indexed !== null ? { indexed: input.indexed } : {}),
    ...(input.note ? { note: input.note } : {}),
  };

  // Rule 1: Google update in progress -> hold and do not knee-jerk revert
  if (input.googleUpdateDetected) {
    return {
      evaluationOutcome: 'hold_google_update',
      approvalStatus: 'deployed',
      rollbackRecommendationNote:
        'Google core/algorithm update detected during measurement window. Hold changes and re-evaluate in 7–14 days before modifying or rolling back.',
      measuredSnapshot,
    };
  }

  // Rule 2: Technical de-indexation at 14-day check -> recommend immediate rollback
  if (input.indexed === false) {
    return {
      evaluationOutcome: 'rollback_recommended',
      approvalStatus: 'rollback_recommended',
      rollbackRecommendationNote:
        'Page failed indexation check after deployment. Revert the most recent change first and audit canonical/robots directives.',
      measuredSnapshot,
    };
  }

  // Rule 3: Click drop > 30% vs 14-day baseline -> recommend rollback
  if (
    input.baselineClicks14d !== undefined &&
    input.baselineClicks14d !== null &&
    input.baselineClicks14d > 0 &&
    input.measuredClicks !== undefined &&
    input.measuredClicks !== null
  ) {
    const dropRatio = (input.baselineClicks14d - input.measuredClicks) / input.baselineClicks14d;
    if (dropRatio > 0.3) {
      const pct = Math.round(dropRatio * 100);
      return {
        evaluationOutcome: 'rollback_recommended',
        approvalStatus: 'rollback_recommended',
        rollbackRecommendationNote: `Measured clicks dropped by ${pct}% (${input.measuredClicks} vs ${input.baselineClicks14d} 14d baseline), exceeding the 30% rollback threshold. Revert highest revert_order change first.`,
        measuredSnapshot,
      };
    }
  }

  // Rule 4: Never claim improvement without Search Console or explicitly entered verified measurements
  if (!input.gscConnected && (input.measuredClicks === undefined || input.measuredClicks === null)) {
    return {
      evaluationOutcome: 'monitoring',
      approvalStatus: 'deployed',
      rollbackRecommendationNote:
        'Google Search Console is not connected and no verified GSC export figures were entered. Remaining in monitoring state — ranking improvement cannot be claimed without Search Console evidence.',
      measuredSnapshot,
    };
  }

  return {
    evaluationOutcome: 'healthy_pass',
    approvalStatus: 'measured_pass',
    rollbackRecommendationNote: null,
    measuredSnapshot,
  };
}

export async function listCheckpoints(supabase: SupabaseClient, websiteId: string) {
  const [checkpointsRes, gscRes] = await Promise.all([
    supabase
      .from('seo_change_checkpoints')
      .select('*')
      .eq('website_id', websiteId)
      .order('created_at', { ascending: false }),
    supabase
      .from('integrations')
      .select('status, account_detail, last_synced_at')
      .eq('website_id', websiteId)
      .eq('provider', 'gsc')
      .maybeSingle(),
  ]);

  if (checkpointsRes.error) {
    throw new AiProviderError({
      message: `Failed loading SEO checkpoints: ${checkpointsRes.error.message}`,
      code: 'UPSTREAM_ERROR',
      statusCode: 500,
      provider: 'gemini',
    });
  }

  return {
    checkpoints: checkpointsRes.data ?? [],
    gscConnected: gscRes.data?.status === 'connected',
    gscDetail: gscRes.data?.account_detail ?? null,
  };
}

export async function createCheckpoint(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  userId: string;
  pageMapId?: string;
  draftId?: string;
  affectedUrl: string;
  changeType:
    | 'title_meta'
    | 'copy_section'
    | 'internal_link'
    | 'new_page'
    | 'landing_optimization'
    | 'redirect'
    | 'schema';
  originalValue: string;
  proposedValue: string;
  reason: string;
  evidence: string[];
  expectedOutcome: string;
  redirectPlan?: string;
  measurementMetric: string;
  rollbackCondition: string;
  baselineClicks14d?: number;
  baselineImpressions14d?: number;
  baselineAvgPosition?: number;
  stageInAutopilot: boolean;
}) {
  const { data: existingCheckpoints } = await params.supabase
    .from('seo_change_checkpoints')
    .select('id, affected_url, approval_status, deployed_at, checkpoint_14d_at, created_at, revert_order')
    .eq('website_id', params.websiteId);

  const overlap = detectOverlappingCheckpoint({
    affectedUrl: params.affectedUrl,
    existingCheckpoints: existingCheckpoints ?? [],
  });

  let autopilotActionId: string | null = null;
  if (params.stageInAutopilot) {
    const actionCode = `RP-CHK-${Date.now().toString(36).toUpperCase().slice(-6)}`;
    const diffLines = [
      `- ORIGINAL (${params.affectedUrl}): ${params.originalValue.slice(0, 180)}`,
      `+ PROPOSED (${params.affectedUrl}): ${params.proposedValue.slice(0, 180)}`,
    ];
    if (params.redirectPlan) {
      diffLines.push(`! 301 REDIRECT PLAN: ${params.redirectPlan}`);
    }

    const { data: apRow } = await params.supabase
      .from('autopilot_actions')
      .insert({
        action_code: actionCode,
        organization_id: params.organizationId,
        website_id: params.websiteId,
        status: 'awaiting_approval',
        category: 'SEO Change Checkpoint',
        impact: params.changeType === 'redirect' || params.changeType === 'landing_optimization' ? 'High Impact' : 'Medium Impact',
        confidence: 84,
        title: `${params.changeType.replace('_', ' ')} on ${params.affectedUrl}`,
        inspector_title: `14/30d Checkpoint: ${params.affectedUrl}`,
        description: `${params.reason} — Expected outcome: ${params.expectedOutcome}`,
        target_connector: 'Manual / CMS Staged (Human Approval Required)',
        evidence: params.evidence,
        diff_lines: diffLines,
        previous_snapshot: {
          affectedUrl: params.affectedUrl,
          originalValue: params.originalValue,
        },
        proposed_payload: {
          proposedValue: params.proposedValue,
          measurementMetric: params.measurementMetric,
          rollbackCondition: params.rollbackCondition,
          redirectPlan: params.redirectPlan ?? null,
        },
      })
      .select('id')
      .maybeSingle();

    autopilotActionId = apRow?.id ?? null;
  }

  const hasBaseline =
    params.baselineClicks14d !== undefined ||
    params.baselineImpressions14d !== undefined ||
    params.baselineAvgPosition !== undefined;

  const baselineMetrics = hasBaseline
    ? {
        ...(params.baselineClicks14d !== undefined ? { clicks14d: params.baselineClicks14d } : {}),
        ...(params.baselineImpressions14d !== undefined
          ? { impressions14d: params.baselineImpressions14d }
          : {}),
        ...(params.baselineAvgPosition !== undefined
          ? { avgPosition: params.baselineAvgPosition }
          : {}),
        source: 'user_reported_gsc_baseline',
      }
    : null;

  const { data: created, error } = await params.supabase
    .from('seo_change_checkpoints')
    .insert({
      organization_id: params.organizationId,
      website_id: params.websiteId,
      page_map_id: params.pageMapId ?? null,
      draft_id: params.draftId ?? null,
      autopilot_action_id: autopilotActionId,
      affected_url: params.affectedUrl,
      change_type: params.changeType,
      original_value: params.originalValue,
      proposed_value: params.proposedValue,
      reason: params.reason,
      evidence: params.evidence,
      expected_outcome: params.expectedOutcome,
      redirect_plan: params.redirectPlan ?? null,
      approval_status: 'pending_approval',
      measurement_metric: params.measurementMetric,
      rollback_condition: params.rollbackCondition,
      revert_order: overlap.revertOrder,
      overlaps_checkpoint_id: overlap.overlapsCheckpointId,
      baseline_metrics_json: baselineMetrics,
      evaluation_outcome: 'awaiting_deploy',
      rollback_recommendation_note: overlap.overlapWarning,
      created_by: params.userId,
    })
    .select('*')
    .single();

  if (error || !created) {
    throw new AiProviderError({
      message: `Failed creating SEO checkpoint: ${error?.message ?? 'Unknown error'}`,
      code: 'UPSTREAM_ERROR',
      statusCode: 500,
      provider: 'gemini',
    });
  }

  await params.supabase.from('audit_logs').insert({
    organization_id: params.organizationId,
    actor_user_id: params.userId,
    event_type: 'seo_checkpoint.created',
    resource_type: 'seo_change_checkpoint',
    resource_id: created.id,
    metadata: {
      affected_url: params.affectedUrl,
      change_type: params.changeType,
      overlaps_checkpoint_id: overlap.overlapsCheckpointId,
      revert_order: overlap.revertOrder,
    },
  });

  return {
    checkpoint: created,
    overlap,
  };
}

export async function transitionCheckpoint(params: {
  supabase: SupabaseClient;
  userId: string;
  checkpointId: string;
  action: 'approve' | 'reject' | 'mark_deployed' | 'evaluate_14d' | 'evaluate_30d' | 'rollback';
  measuredClicks?: number;
  measuredImpressions?: number;
  measuredAvgPosition?: number;
  indexed?: boolean;
  googleUpdateDetected?: boolean;
  note?: string;
}) {
  const { data: cp, error: fetchErr } = await params.supabase
    .from('seo_change_checkpoints')
    .select('*')
    .eq('id', params.checkpointId)
    .maybeSingle();

  if (fetchErr || !cp) {
    return { notFound: true as const };
  }

  const { data: member } = await params.supabase
    .from('organization_members')
    .select('role')
    .eq('organization_id', cp.organization_id)
    .eq('user_id', params.userId)
    .eq('status', 'active')
    .maybeSingle();

  if (!member || !['owner', 'admin', 'editor'].includes(String(member.role))) {
    return { forbidden: true as const };
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const updates: Record<string, unknown> = {};

  if (params.action === 'approve') {
    updates.approval_status = 'approved';
    updates.approved_by = params.userId;
    updates.approved_at = nowIso;
    if (cp.autopilot_action_id) {
      await params.supabase
        .from('autopilot_actions')
        .update({ status: 'approved', approved_by: params.userId, approved_at: nowIso })
        .eq('id', cp.autopilot_action_id);
    }
  } else if (params.action === 'reject') {
    updates.approval_status = 'rejected';
    if (cp.autopilot_action_id) {
      await params.supabase
        .from('autopilot_actions')
        .update({ status: 'rejected', error_note: params.note ?? 'Rejected in SEO Change Checkpoint' })
        .eq('id', cp.autopilot_action_id);
    }
  } else if (params.action === 'mark_deployed') {
    const windowDays = cp.overlaps_checkpoint_id ? 30 : 14;
    const d14 = new Date(now.getTime() + windowDays * 24 * 60 * 60 * 1000).toISOString();
    const d30 = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
    updates.approval_status = 'deployed';
    updates.deployed_at = nowIso;
    updates.checkpoint_14d_at = d14;
    updates.checkpoint_30d_at = d30;
    updates.evaluation_outcome = 'monitoring';

    if (cp.page_map_id) {
      await params.supabase
        .from('seo_page_maps')
        .update({
          status: 'Shipped',
          shipped_at: nowIso,
          last_change_at: nowIso,
          next_review_date: d14,
        })
        .eq('id', cp.page_map_id);
    }
    if (cp.autopilot_action_id) {
      await params.supabase
        .from('autopilot_actions')
        .update({ status: 'published', published_at: nowIso })
        .eq('id', cp.autopilot_action_id);
    }
  } else if (params.action === 'evaluate_14d' || params.action === 'evaluate_30d') {
    const { data: gscRow } = await params.supabase
      .from('integrations')
      .select('status')
      .eq('website_id', cp.website_id)
      .eq('provider', 'gsc')
      .maybeSingle();

    const gscConnected = gscRow?.status === 'connected';
    const baseline = (cp.baseline_metrics_json ?? {}) as { clicks14d?: number };
    const evalRes = evaluateCheckpointPerformance({
      phase: params.action === 'evaluate_14d' ? '14d' : '30d',
      gscConnected,
      googleUpdateDetected: Boolean(params.googleUpdateDetected),
      baselineClicks14d: baseline.clicks14d ?? null,
      measuredClicks: params.measuredClicks ?? null,
      measuredImpressions: params.measuredImpressions ?? null,
      measuredAvgPosition: params.measuredAvgPosition ?? null,
      indexed: params.indexed ?? null,
      note: params.note,
    });

    updates.evaluation_outcome = evalRes.evaluationOutcome;
    updates.approval_status = evalRes.approvalStatus;
    updates.gsc_connected_at_measure = gscConnected;
    updates.google_update_detected = Boolean(params.googleUpdateDetected);
    updates.rollback_recommendation_note = evalRes.rollbackRecommendationNote;

    if (params.action === 'evaluate_14d') {
      updates.measured_14d_json = evalRes.measuredSnapshot;
    } else {
      updates.measured_30d_json = evalRes.measuredSnapshot;
    }

    if (cp.page_map_id && evalRes.evaluationOutcome === 'healthy_pass' && params.action === 'evaluate_30d') {
      await params.supabase
        .from('seo_page_maps')
        .update({ status: 'Done' })
        .eq('id', cp.page_map_id);
    }
  } else if (params.action === 'rollback') {
    updates.approval_status = 'rolled_back';
    updates.evaluation_outcome = 'rolled_back';
    updates.rollback_recommendation_note =
      params.note ||
      `Rolled back to original value (revert_order #${cp.revert_order ?? 1}) on ${nowIso}.`;

    if (cp.page_map_id) {
      await params.supabase
        .from('seo_page_maps')
        .update({ status: 'Hold' })
        .eq('id', cp.page_map_id);
    }
  }

  const { data: updated, error: updateErr } = await params.supabase
    .from('seo_change_checkpoints')
    .update(updates)
    .eq('id', params.checkpointId)
    .select('*')
    .single();

  if (updateErr || !updated) {
    throw new AiProviderError({
      message: `Failed updating SEO checkpoint: ${updateErr?.message ?? 'Unknown error'}`,
      code: 'UPSTREAM_ERROR',
      statusCode: 500,
      provider: 'gemini',
    });
  }

  await params.supabase.from('audit_logs').insert({
    organization_id: cp.organization_id,
    actor_user_id: params.userId,
    event_type: `seo_checkpoint.${params.action}`,
    resource_type: 'seo_change_checkpoint',
    resource_id: updated.id,
    metadata: {
      affected_url: cp.affected_url,
      approval_status: updated.approval_status,
      evaluation_outcome: updated.evaluation_outcome,
    },
  });

  return { checkpoint: updated };
}
