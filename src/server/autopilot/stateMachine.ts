import type { OrgRole } from '@/src/server/authContext';
import type {
  AutoPilotActionType,
  AutoPilotLifecycleState,
  AutoPilotSafetyPolicy,
  LiveAutoPilotActionRecord,
} from '@/src/types/rankpilot';

export const ALLOWED_LIFECYCLE_TRANSITIONS: Record<
  AutoPilotLifecycleState,
  AutoPilotLifecycleState[]
> = {
  DISCOVERED: ['PLANNED', 'AWAITING_APPROVAL', 'CANCELLED', 'EXPIRED'],
  PLANNED: ['AWAITING_APPROVAL', 'CANCELLED', 'EXPIRED'],
  AWAITING_APPROVAL: ['APPROVED', 'REJECTED', 'CANCELLED', 'EXPIRED'],
  APPROVED: ['EXECUTING', 'AWAITING_APPROVAL', 'CANCELLED', 'EXPIRED'],
  EXECUTING: ['VERIFYING', 'VERIFIED', 'FAILED'],
  VERIFYING: ['VERIFIED', 'FAILED', 'ROLLBACK_PENDING'],
  VERIFIED: ['ROLLBACK_PENDING'],
  REJECTED: ['AWAITING_APPROVAL'],
  FAILED: ['AWAITING_APPROVAL', 'APPROVED', 'EXECUTING', 'ROLLBACK_PENDING', 'CANCELLED'],
  ROLLBACK_PENDING: ['ROLLED_BACK', 'FAILED'],
  ROLLED_BACK: [],
  CANCELLED: [],
  EXPIRED: ['AWAITING_APPROVAL'],
};

const ROLE_WEIGHT: Record<OrgRole, number> = {
  viewer: 1,
  analyst: 2,
  editor: 3,
  manager: 4,
  admin: 5,
  owner: 6,
};

export function hasRequiredRole(actual: OrgRole, minimum: OrgRole): boolean {
  return ROLE_WEIGHT[actual] >= ROLE_WEIGHT[minimum];
}

export function canTransitionState(
  fromState: AutoPilotLifecycleState,
  toState: AutoPilotLifecycleState
): boolean {
  if (fromState === toState) return false;
  return ALLOWED_LIFECYCLE_TRANSITIONS[fromState]?.includes(toState) ?? false;
}

export function assertValidTransition(
  fromState: AutoPilotLifecycleState,
  toState: AutoPilotLifecycleState
): { ok: true } | { ok: false; error: string } {
  if (!canTransitionState(fromState, toState)) {
    return {
      ok: false,
      error: `Invalid AutoPilot state transition from ${fromState} to ${toState}.`,
    };
  }
  return { ok: true };
}

export function lifecycleToLegacyStatus(
  state: AutoPilotLifecycleState
): 'suggested' | 'awaiting_approval' | 'approved' | 'published' | 'verified' | 'failed' | 'rejected' | 'rolled_back' {
  switch (state) {
    case 'DISCOVERED':
    case 'PLANNED':
      return 'suggested';
    case 'AWAITING_APPROVAL':
    case 'EXPIRED':
      return 'awaiting_approval';
    case 'APPROVED':
    case 'EXECUTING':
      return 'approved';
    case 'VERIFYING':
      return 'published';
    case 'VERIFIED':
      return 'verified';
    case 'FAILED':
    case 'ROLLBACK_PENDING':
      return 'failed';
    case 'REJECTED':
    case 'CANCELLED':
      return 'rejected';
    case 'ROLLED_BACK':
      return 'rolled_back';
  }
}

export interface ExecutionSafetyGateResult {
  ok: true;
}

export interface ExecutionSafetyGateFailure {
  ok: false;
  code:
    | 'EMERGENCY_STOP_ACTIVE'
    | 'FORBIDDEN_ROLE'
    | 'NOT_APPROVED'
    | 'APPROVAL_HASH_MISMATCH'
    | 'EXPIRED'
    | 'LOW_CONFIDENCE'
    | 'ACTION_TYPE_BLOCKED'
    | 'URL_OUT_OF_SCOPE'
    | 'DAILY_LIMIT_EXCEEDED'
    | 'INVALID_STATE';
  statusCode: number;
  message: string;
  invalidateApproval?: boolean;
}

export function evaluateExecutionSafetyGate(params: {
  action: Pick<
    LiveAutoPilotActionRecord,
    | 'lifecycle_state'
    | 'action_type'
    | 'confidence'
    | 'target_url'
    | 'change_hash'
    | 'approved_change_hash'
    | 'approved_by'
    | 'approved_at'
    | 'expires_at'
  >;
  currentChangeHash: string;
  expectedChangeHash?: string;
  actorRole: OrgRole;
  safetyPolicy: Pick<
    AutoPilotSafetyPolicy,
    | 'emergency_stop_active'
    | 'emergency_stop_reason'
    | 'require_approval'
    | 'min_approver_role'
    | 'min_confidence'
    | 'max_daily_executions'
    | 'allowed_action_types'
    | 'blocked_action_types'
    | 'allowed_url_prefixes'
  >;
  executionsTodayCount: number;
  nowMs?: number;
}): ExecutionSafetyGateResult | ExecutionSafetyGateFailure {
  const now = params.nowMs ?? Date.now();
  const { action, safetyPolicy, actorRole } = params;

  // 1. Emergency stop overrides everything
  if (safetyPolicy.emergency_stop_active) {
    return {
      ok: false,
      code: 'EMERGENCY_STOP_ACTIVE',
      statusCode: 423,
      message: `AutoPilot Emergency Stop is active${
        safetyPolicy.emergency_stop_reason ? `: ${safetyPolicy.emergency_stop_reason}` : ''
      }. Clear Emergency Stop before executing actions.`,
    };
  }

  // 2. Role permission check (viewers can never execute)
  if (!hasRequiredRole(actorRole, 'editor')) {
    return {
      ok: false,
      code: 'FORBIDDEN_ROLE',
      statusCode: 403,
      message: 'Viewer role cannot execute AutoPilot changes. Editor, Admin, or Owner required.',
    };
  }

  // 3. Expiration check
  if (action.expires_at) {
    const expMs = Date.parse(action.expires_at);
    if (Number.isFinite(expMs) && expMs <= now) {
      return {
        ok: false,
        code: 'EXPIRED',
        statusCode: 409,
        message: 'Action approval window has expired. Re-plan and re-approve before execution.',
      };
    }
  }

  // 4. Lifecycle transition & approval checks
  if (safetyPolicy.require_approval && action.lifecycle_state !== 'APPROVED') {
    return {
      ok: false,
      code: 'NOT_APPROVED',
      statusCode: 409,
      message: `Execution blocked: action is in ${action.lifecycle_state} state. Explicit human approval (APPROVED) is required before execution.`,
    };
  }

  if (
    !safetyPolicy.require_approval &&
    action.lifecycle_state !== 'APPROVED' &&
    action.lifecycle_state !== 'AWAITING_APPROVAL'
  ) {
    return {
      ok: false,
      code: 'INVALID_STATE',
      statusCode: 409,
      message: `Cannot execute action from ${action.lifecycle_state} state.`,
    };
  }

  // 5. Approval metadata & cryptographic hash integrity check
  if (action.lifecycle_state === 'APPROVED' || safetyPolicy.require_approval) {
    if (!action.approved_by || !action.approved_at || !action.approved_change_hash) {
      return {
        ok: false,
        code: 'NOT_APPROVED',
        statusCode: 409,
        message: 'Missing verifiable approval record (approved_by / approved_change_hash).',
      };
    }

    if (action.approved_change_hash !== params.currentChangeHash) {
      return {
        ok: false,
        code: 'APPROVAL_HASH_MISMATCH',
        statusCode: 409,
        message:
          'Proposed payload changed after approval (change_hash mismatch). Approval has been invalidated and must be re-approved.',
        invalidateApproval: true,
      };
    }
  }

  if (params.expectedChangeHash && params.expectedChangeHash !== params.currentChangeHash) {
    return {
      ok: false,
      code: 'APPROVAL_HASH_MISMATCH',
      statusCode: 409,
      message: 'Client expectedChangeHash does not match the current server change_hash.',
    };
  }

  // 6. Confidence floor
  if (action.confidence < safetyPolicy.min_confidence) {
    return {
      ok: false,
      code: 'LOW_CONFIDENCE',
      statusCode: 422,
      message: `Action confidence (${action.confidence}%) is below safety policy minimum (${safetyPolicy.min_confidence}%).`,
    };
  }

  // 7. Action type allow/block check
  if (safetyPolicy.blocked_action_types.includes(action.action_type)) {
    return {
      ok: false,
      code: 'ACTION_TYPE_BLOCKED',
      statusCode: 403,
      message: `Action type "${action.action_type}" is blocked by workspace safety policy.`,
    };
  }
  if (
    safetyPolicy.allowed_action_types.length > 0 &&
    !safetyPolicy.allowed_action_types.includes(action.action_type as AutoPilotActionType)
  ) {
    return {
      ok: false,
      code: 'ACTION_TYPE_BLOCKED',
      statusCode: 403,
      message: `Action type "${action.action_type}" is not in allowed_action_types for this website.`,
    };
  }

  // 8. URL prefix allowlist (if configured)
  if (safetyPolicy.allowed_url_prefixes.length > 0 && action.target_url) {
    const targetLower = action.target_url.trim().toLowerCase();
    const matchesPrefix = safetyPolicy.allowed_url_prefixes.some((prefix) =>
      targetLower.startsWith(prefix.trim().toLowerCase())
    );
    if (!matchesPrefix) {
      return {
        ok: false,
        code: 'URL_OUT_OF_SCOPE',
        statusCode: 403,
        message: `Target URL "${action.target_url}" is outside allowed URL scopes (${safetyPolicy.allowed_url_prefixes.join(', ')}).`,
      };
    }
  }

  // 9. Daily execution cap
  if (params.executionsTodayCount >= safetyPolicy.max_daily_executions) {
    return {
      ok: false,
      code: 'DAILY_LIMIT_EXCEEDED',
      statusCode: 429,
      message: `Daily execution cap (${safetyPolicy.max_daily_executions}/day) reached for this website.`,
    };
  }

  return { ok: true };
}
