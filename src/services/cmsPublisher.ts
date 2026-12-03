import { AutoPilotAction, IntegrationItem } from '../types/rankpilot';
import { ApiResponse, executeWorkspaceOperation } from './apiClient';

/**
 * External CMS, Search Console, GA4, and GBP adapter boundary.
 * Live OAuth/CMS connections require backend integration setup (Phase 4).
 */
export async function publishAutoPilotChange(
  action: AutoPilotAction
): Promise<ApiResponse<{ publishedAt: string; verificationCode: number }>> {
  return executeWorkspaceOperation(
    `publish:${action.code}`,
    () => ({
      publishedAt: 'Just now',
      verificationCode: 200,
    }),
    { simulatedLatencyMs: 360 }
  );
}

export async function verifyLiveChange(
  action: AutoPilotAction
): Promise<ApiResponse<{ httpStatus: number; verifiedAt: string }>> {
  return executeWorkspaceOperation(
    `verify:${action.code}`,
    () => ({
      httpStatus: 200,
      verifiedAt: 'Verified live',
    }),
    { simulatedLatencyMs: 320 }
  );
}

export async function syncExternalConnector(
  integration: IntegrationItem
): Promise<ApiResponse<{ lastSynced: string }>> {
  return {
    ok: false,
    error: `${integration.name} live OAuth/API sync is not enabled yet. Real external connector OAuth flows will be activated in Phase 4 without simulated connections.`,
    source: 'sample-workspace',
    timestamp: new Date().toISOString(),
  };
}
