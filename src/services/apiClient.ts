export interface ApiResponse<T> {
  ok: boolean;
  data?: T;
  error?: string;
  source: 'live-api' | 'sample-workspace';
  timestamp: string;
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/**
 * Modular HTTP / Backend integration boundary.
 * Currently executes typed local state transitions for Sample Data mode;
 * swap fetchImpl / endpoint calls here when connecting to Postgres/Firestore/Express APIs.
 */
export async function executeWorkspaceOperation<T>(
  operationName: string,
  handler: () => T | Promise<T>,
  options?: { simulatedLatencyMs?: number; simulateError?: boolean }
): Promise<ApiResponse<T>> {
  const latency = options?.simulatedLatencyMs ?? 280;
  await delay(latency);

  if (options?.simulateError) {
    return {
      ok: false,
      error: `Failed to complete "${operationName}". Verify connector credentials or retry.`,
      source: 'sample-workspace',
      timestamp: new Date().toISOString(),
    };
  }

  try {
    const data = await handler();
    return {
      ok: true,
      data,
      source: 'sample-workspace',
      timestamp: new Date().toISOString(),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : `Unexpected error in ${operationName}`,
      source: 'sample-workspace',
      timestamp: new Date().toISOString(),
    };
  }
}
