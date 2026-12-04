type LogLevel = 'info' | 'warn' | 'error';

const SECRET_KEY_PATTERN = /(key|token|secret|password|authorization|credential|cookie)/i;

function scrubSecretStrings(value: string): string {
  return value
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[REDACTED_JWT]')
    .replace(/\bsb_(?:secret|publishable)_[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_SUPABASE_KEY]')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED_API_KEY]')
    .replace(/\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{12,}\b/g, '[REDACTED_SECRET_KEY]')
    .replace(/\brzp_(?:live|test)_[0-9A-Za-z]{10,}\b/g, '[REDACTED_RAZORPAY_KEY]')
    .replace(/(postgres(?:ql)?:\/\/)([^:\s]+):([^@\s]+)@/gi, '$1[REDACTED]:[REDACTED]@');
}

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return scrubSecretStrings(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Error) {
    return {
      name: value.name,
      message: scrubSecretStrings(value.message),
    };
  }
  if (depth >= 5) return '[TRUNCATED]';
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const cleanObj: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY_PATTERN.test(k)) {
        cleanObj[k] = '[REDACTED]';
      } else {
        cleanObj[k] = sanitizeValue(v, depth + 1);
      }
    }
    return cleanObj;
  }
  return String(value);
}

function sanitizeMeta(meta?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  return sanitizeValue(meta, 0) as Record<string, unknown>;
}

export function serverLog(level: LogLevel, event: string, meta?: Record<string, unknown>) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...(meta ? { meta: sanitizeMeta(meta) } : {}),
  };
  const serialized = JSON.stringify(entry);
  if (level === 'error') {
    console.error(serialized);
  } else if (level === 'warn') {
    console.warn(serialized);
  } else {
    console.info(serialized);
  }
}
