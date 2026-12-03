import type {
  AutoPilotSafetyPolicy,
  LiveAutoPilotActionRecord,
  LiveIntegrationSummary,
} from '../types/rankpilot';

async function apiJson<T>(url: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false; error: string; code?: string; status: number }> {
  try {
    const res = await fetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        code: typeof json.code === 'string' ? json.code : undefined,
        error: typeof json.error === 'string' ? json.error : `Request failed (HTTP ${res.status})`,
      };
    }
    return { ok: true, data: json as T };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err instanceof Error ? err.message : 'Network request error.',
    };
  }
}

export async function fetchAutoPilotWorkspace(websiteId: string) {
  return apiJson<{
    actions: LiveAutoPilotActionRecord[];
    executions: Array<{
      id: string;
      autopilot_action_id: string;
      execution_type: string;
      adapter_provider: string | null;
      http_status: number | null;
      response_summary: string | null;
      succeeded: boolean;
      created_at: string;
    }>;
    verifications: Array<{
      id: string;
      autopilot_action_id: string;
      live_url: string;
      http_status: number;
      verified_matched: boolean;
      expected_snapshot: Record<string, unknown>;
      observed_snapshot: Record<string, unknown>;
      evidence: string[];
      mismatch_details: string | null;
      verified_at: string;
    }>;
    rollbacks: Array<{
      id: string;
      autopilot_action_id: string;
      third_party_conflict_detected: boolean;
      conflict_details: string | null;
      force_overwritten: boolean;
      status: string;
      error_message: string | null;
      rolled_back_at: string;
    }>;
    auditEvents: Array<{
      id: string;
      autopilot_action_id: string | null;
      event_type: string;
      from_state: string | null;
      to_state: string | null;
      change_hash: string | null;
      details: Record<string, unknown>;
      created_at: string;
    }>;
    integrations: LiveIntegrationSummary[];
    safetyPolicy: AutoPilotSafetyPolicy;
  }>(`/api/autopilot/actions?websiteId=${encodeURIComponent(websiteId)}`);
}

export async function runAutoPilotPlannerApi(websiteId: string) {
  return apiJson<{ createdCount: number; skippedDuplicates: number }>('/api/autopilot/plan', {
    method: 'POST',
    body: JSON.stringify({ websiteId }),
  });
}

export async function approveOrRejectAutoPilotAction(params: {
  actionId: string;
  decision: 'approve' | 'reject' | 'cancel' | 'request_approval';
  reason?: string;
  expectedChangeHash?: string;
}) {
  return apiJson<{ action: LiveAutoPilotActionRecord }>(
    `/api/autopilot/actions/${encodeURIComponent(params.actionId)}/approve`,
    {
      method: 'POST',
      body: JSON.stringify({
        decision: params.decision,
        reason: params.reason,
        expectedChangeHash: params.expectedChangeHash,
      }),
    }
  );
}

export async function executeAutoPilotActionApi(params: {
  actionId: string;
  idempotencyKey: string;
  expectedChangeHash?: string;
  queueOnly?: boolean;
  allowOverlap?: boolean;
}) {
  return apiJson<{ action: LiveAutoPilotActionRecord; queued?: boolean; idempotentReplay?: boolean }>(
    `/api/autopilot/actions/${encodeURIComponent(params.actionId)}/execute`,
    {
      method: 'POST',
      body: JSON.stringify({
        idempotencyKey: params.idempotencyKey,
        expectedChangeHash: params.expectedChangeHash,
        queueOnly: params.queueOnly,
        allowOverlap: params.allowOverlap,
      }),
    }
  );
}

export async function verifyAutoPilotActionApi(actionId: string) {
  return apiJson<{ action: LiveAutoPilotActionRecord }>(
    `/api/autopilot/actions/${encodeURIComponent(actionId)}/verify`,
    {
      method: 'POST',
      body: JSON.stringify({}),
    }
  );
}

export async function rollbackAutoPilotActionApi(params: {
  actionId: string;
  idempotencyKey: string;
  forceOverwriteConflict?: boolean;
  reason?: string;
}) {
  return apiJson<{ action: LiveAutoPilotActionRecord }>(
    `/api/autopilot/actions/${encodeURIComponent(params.actionId)}/rollback`,
    {
      method: 'POST',
      body: JSON.stringify({
        idempotencyKey: params.idempotencyKey,
        forceOverwriteConflict: params.forceOverwriteConflict,
        reason: params.reason,
      }),
    }
  );
}

export async function updateAutoPilotSafetyApi(payload: {
  websiteId: string;
  emergencyStopActive?: boolean;
  emergencyStopReason?: string;
  requireApproval?: boolean;
  minConfidence?: number;
  maxDailyExecutions?: number;
  blockOverlappingChanges?: boolean;
  allowedUrlPrefixes?: string[];
}) {
  return apiJson<{ safetyPolicy: AutoPilotSafetyPolicy }>('/api/autopilot/safety', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function fetchIntegrationsApi(websiteId: string) {
  return apiJson<{ integrations: LiveIntegrationSummary[] }>(
    `/api/integrations?websiteId=${encodeURIComponent(websiteId)}`
  );
}

export async function saveIntegrationApi(payload: {
  websiteId: string;
  provider: string;
  accountDetail: string;
  endpointUrl?: string;
  authMode: string;
  username?: string;
  secretToken?: string;
  webhookSecret?: string;
  testConnection?: boolean;
}) {
  return apiJson<{
    integration: LiveIntegrationSummary;
    testResult?: { ok: boolean; httpStatus: number; message: string } | null;
  }>('/api/integrations', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function disconnectIntegrationApi(websiteId: string, provider: string) {
  return apiJson<{ ok: boolean }>(
    `/api/integrations?websiteId=${encodeURIComponent(websiteId)}&provider=${encodeURIComponent(provider)}`,
    { method: 'DELETE' }
  );
}
