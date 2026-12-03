import crypto from 'node:crypto';
import { getServerEnv } from '@/src/lib/env';
import type { AutoPilotActionType, IntegrationProviderId } from '@/src/types/rankpilot';

export function canonicalizeJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeJson(item));
  }
  if (value !== null && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      const val = obj[key];
      if (val !== undefined) {
        sorted[key] = canonicalizeJson(val);
      }
    }
    return sorted;
  }
  return value;
}

export function computeChangeHash(params: {
  websiteId: string;
  targetUrl: string;
  actionType: AutoPilotActionType;
  adapterProvider: IntegrationProviderId;
  proposedPayload: Record<string, unknown> | null;
}): string {
  const canonical = canonicalizeJson({
    websiteId: params.websiteId,
    targetUrl: params.targetUrl.trim(),
    actionType: params.actionType,
    adapterProvider: params.adapterProvider,
    proposedPayload: params.proposedPayload ?? {},
  });
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export function buildStructuredDiff(
  previousSnapshot: Record<string, unknown> | null | undefined,
  proposedPayload: Record<string, unknown> | null | undefined
): string[] {
  const prev = previousSnapshot ?? {};
  const next = proposedPayload ?? {};
  const keys = Array.from(new Set([...Object.keys(prev), ...Object.keys(next)])).sort();
  const lines: string[] = [];

  for (const key of keys) {
    const oldVal = prev[key];
    const newVal = next[key];
    const oldStr = oldVal === undefined || oldVal === null ? '' : typeof oldVal === 'string' ? oldVal : JSON.stringify(oldVal);
    const newStr = newVal === undefined || newVal === null ? '' : typeof newVal === 'string' ? newVal : JSON.stringify(newVal);
    if (oldStr === newStr) continue;
    if (oldStr) {
      lines.push(`- ${key}: ${oldStr.slice(0, 220)}`);
    }
    if (newStr) {
      lines.push(`+ ${key}: ${newStr.slice(0, 220)}`);
    }
  }

  return lines.length > 0 ? lines : ['~ No field-level diff detected'];
}

function resolveAesKey(explicitSecret?: string): Buffer {
  const secret = (explicitSecret ?? getServerEnv().INTEGRATION_ENCRYPTION_KEY ?? '').trim();
  if (!secret || secret.length < 32) {
    throw new Error(
      'INTEGRATION_ENCRYPTION_KEY (minimum 32 characters) must be configured on the server before storing or reading integration credentials.'
    );
  }
  return crypto.createHash('sha256').update(secret, 'utf8').digest();
}

export interface EncryptedConnectorCredentials {
  authMode: 'basic_app_password' | 'bearer_token' | 'hmac_webhook' | 'oauth_token' | 'api_key';
  username?: string;
  secretToken?: string;
  webhookSecret?: string;
}

export function encryptConnectorSecrets(
  payload: EncryptedConnectorCredentials,
  explicitKey?: string
): string {
  const key = resolveAesKey(explicitKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = JSON.stringify(payload);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${authTag.toString('base64')}:${ciphertext.toString('base64')}`;
}

export function decryptConnectorSecrets(
  encoded: string,
  explicitKey?: string
): EncryptedConnectorCredentials {
  const parts = encoded.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Unsupported or corrupted integration credential envelope.');
  }
  const key = resolveAesKey(explicitKey);
  const iv = Buffer.from(parts[1], 'base64');
  const authTag = Buffer.from(parts[2], 'base64');
  const ciphertext = Buffer.from(parts[3], 'base64');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  return JSON.parse(decrypted) as EncryptedConnectorCredentials;
}

export function signWebhookPayload(bodyJson: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(bodyJson, 'utf8').digest('hex');
}
