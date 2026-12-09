import http from 'node:http';
import https from 'node:https';
import { BRAND } from '@/src/config/brand';
import type {
  AutoPilotActionType,
  AutoPilotReadiness,
  IntegrationProviderId,
} from '@/src/types/rankpilot';
import {
  isBlockedIp,
  validateAndResolveUrl,
  type LookupFn,
} from '@/src/server/crawler/ssrfGuard';
import {
  decryptConnectorSecrets,
  signWebhookPayload,
  type EncryptedConnectorCredentials,
} from './cryptoAndHash';

export interface IntegrationDescriptor {
  provider: Exclude<IntegrationProviderId, 'manual_preview'>;
  name: string;
  category: string;
  supportedActionTypes: AutoPilotActionType[];
  description: string;
  requiresEndpointUrl: boolean;
}

export const INTEGRATION_CATALOG: IntegrationDescriptor[] = [
  {
    provider: 'wordpress',
    name: 'WordPress REST API',
    category: 'CMS Adapter',
    supportedActionTypes: [
      'seo_metadata',
      'title_description',
      'canonical_change',
      'json_ld_schema',
      'faq_content_update',
      'internal_linking',
      'cms_content_update',
      'landing_page_copy',
    ],
    description: 'Publishes page/post metadata, FAQ blocks, schema payloads, and content updates via WordPress REST API.',
    requiresEndpointUrl: true,
  },
  {
    provider: 'shopify',
    name: 'Shopify Admin API',
    category: 'CMS Adapter',
    supportedActionTypes: [
      'seo_metadata',
      'title_description',
      'json_ld_schema',
      'faq_content_update',
      'cms_content_update',
      'landing_page_copy',
    ],
    description: 'Updates Shopify page/product SEO metafields and storefront content via Admin REST API.',
    requiresEndpointUrl: true,
  },
  {
    provider: 'webflow',
    name: 'Webflow CMS & Pages',
    category: 'CMS Adapter',
    supportedActionTypes: [
      'seo_metadata',
      'title_description',
      'json_ld_schema',
      'faq_content_update',
      'cms_content_update',
      'landing_page_copy',
    ],
    description: 'Updates Webflow CMS collection items and page SEO metadata via Webflow Data API v2.',
    requiresEndpointUrl: true,
  },
  {
    provider: 'webhook',
    name: 'Signed AutoPilot Webhook',
    category: 'Automation Webhook',
    supportedActionTypes: [
      'seo_metadata',
      'title_description',
      'canonical_change',
      'robots_directive',
      'json_ld_schema',
      'faq_content_update',
      'internal_linking',
      'cms_content_update',
      'landing_page_copy',
    ],
    description: 'Dispatches HMAC-SHA256 signed change payloads to your deployment pipeline, edge worker, or CMS middleware.',
    requiresEndpointUrl: true,
  },
  {
    provider: 'custom_cms',
    name: 'Custom CMS HTTP Endpoint',
    category: 'CMS Adapter',
    supportedActionTypes: [
      'seo_metadata',
      'title_description',
      'canonical_change',
      'robots_directive',
      'json_ld_schema',
      'faq_content_update',
      'internal_linking',
      'cms_content_update',
      'landing_page_copy',
    ],
    description: 'Bearer-authenticated REST endpoint for custom Next.js/Headless CMS or edge KV deployments.',
    requiresEndpointUrl: true,
  },
  {
    provider: 'gsc',
    name: 'Google Search Console',
    category: 'Search Telemetry',
    supportedActionTypes: [],
    description: 'Stores Search Console property verification & inspection metadata for 14/30-day checkpoint tracking.',
    requiresEndpointUrl: false,
  },
  {
    provider: 'ga4',
    name: 'Google Analytics 4',
    category: 'Conversion Analytics',
    supportedActionTypes: [],
    description: 'Stores GA4 property configuration for landing page conversion measurement.',
    requiresEndpointUrl: false,
  },
  {
    provider: 'gbp',
    name: 'Google Business Profile',
    category: 'Local SEO',
    supportedActionTypes: [],
    description: 'Stores GBP location identifiers for local entity & NAP sync tracking.',
    requiresEndpointUrl: false,
  },
];

export function getIntegrationDescriptor(
  provider: IntegrationProviderId
): IntegrationDescriptor | null {
  return INTEGRATION_CATALOG.find((item) => item.provider === provider) ?? null;
}

export function resolveAdapterReadiness(params: {
  actionType: AutoPilotActionType;
  provider: IntegrationProviderId;
  integrationRow?: {
    status: string;
    endpoint_url?: string | null;
    encrypted_credentials?: string | null;
  } | null;
}): {
  readiness: AutoPilotReadiness;
  supportedByIntegration: boolean;
  reason: string;
} {
  if (params.provider === 'manual_preview') {
    return {
      readiness: 'preview_only',
      supportedByIntegration: false,
      reason: 'Preview-only action: no automated CMS adapter attached. Export diff or connect a supported CMS/Webhook adapter.',
    };
  }

  const descriptor = getIntegrationDescriptor(params.provider);
  if (!descriptor || !descriptor.supportedActionTypes.includes(params.actionType)) {
    return {
      readiness: 'preview_only',
      supportedByIntegration: false,
      reason: `Adapter "${params.provider}" does not support automated execution for "${params.actionType}".`,
    };
  }

  if (!params.integrationRow || params.integrationRow.status !== 'connected') {
    return {
      readiness: 'ready_for_approval',
      supportedByIntegration: false,
      reason: `${descriptor.name} is not connected yet. Configure it in Integrations before automated execution.`,
    };
  }

  if (descriptor.requiresEndpointUrl && !params.integrationRow.endpoint_url) {
    return {
      readiness: 'ready_for_approval',
      supportedByIntegration: false,
      reason: `${descriptor.name} requires a verified endpoint URL.`,
    };
  }

  if (!params.integrationRow.encrypted_credentials) {
    return {
      readiness: 'ready_for_approval',
      supportedByIntegration: false,
      reason: `${descriptor.name} is missing encrypted server credentials.`,
    };
  }

  return {
    readiness: 'supported_by_integration',
    supportedByIntegration: true,
    reason: `Ready for automated execution via ${descriptor.name}.`,
  };
}

export interface AdapterTransportParams {
  url: string;
  method: 'POST' | 'PATCH' | 'PUT' | 'GET';
  headers: Record<string, string>;
  bodyJson: string;
  resolvedIp: string;
  family: 4 | 6;
  timeoutMs: number;
}

export interface AdapterTransportResult {
  status: number;
  body: string;
}

export type AdapterTransportFn = (
  params: AdapterTransportParams
) => Promise<AdapterTransportResult>;

async function defaultPinnedJsonTransport(
  params: AdapterTransportParams
): Promise<AdapterTransportResult> {
  const parsed = new URL(params.url);
  const isHttps = parsed.protocol === 'https:';
  const mod = isHttps ? https : http;
  const port = parsed.port ? Number(parsed.port) : isHttps ? 443 : 80;

  return new Promise((resolve, reject) => {
    const req = mod.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port,
        path: `${parsed.pathname}${parsed.search}`,
        method: params.method,
        headers: {
          ...params.headers,
          Host: parsed.host,
          ...(params.bodyJson
            ? { 'Content-Length': String(Buffer.byteLength(params.bodyJson, 'utf8')) }
            : {}),
        },
        lookup: (_host, _opts, cb) => {
          if (isBlockedIp(params.resolvedIp)) {
            cb(new Error('SSRF guard blocked private IP during adapter connection.'), '', 4);
            return;
          }
          cb(null, params.resolvedIp, params.family);
        },
        ...(isHttps ? { servername: parsed.hostname } : {}),
      },
      (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        const maxBytes = 512 * 1024;
        res.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total <= maxBytes) {
            chunks.push(chunk);
          }
        });
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf8').slice(0, 4000),
          });
        });
      }
    );

    req.setTimeout(params.timeoutMs, () => {
      req.destroy(new Error(`Adapter request timed out after ${params.timeoutMs}ms.`));
    });
    req.on('error', reject);

    if (params.bodyJson && params.method !== 'GET') {
      req.write(params.bodyJson);
    }
    req.end();
  });
}

export interface ExecuteAdapterWriteInput {
  mode: 'deploy' | 'rollback';
  actionId: string;
  actionCode: string;
  actionType: AutoPilotActionType;
  targetUrl: string;
  provider: IntegrationProviderId;
  idempotencyKey: string;
  changeHash: string;
  payload: Record<string, unknown>;
  integrationRow: {
    status: string;
    endpoint_url: string | null;
    encrypted_credentials: string | null;
    adapter_metadata?: Record<string, unknown> | null;
  } | null;
  lookupFn?: LookupFn;
  transportFn?: AdapterTransportFn;
  encryptionKeyOverride?: string;
}

export interface ExecuteAdapterWriteResult {
  ok: boolean;
  httpStatus: number;
  capability: string;
  summary: string;
  responsePayload: Record<string, unknown>;
  errorCode?: string;
}

export async function executeAdapterWrite(
  input: ExecuteAdapterWriteInput
): Promise<ExecuteAdapterWriteResult> {
  const readiness = resolveAdapterReadiness({
    actionType: input.actionType,
    provider: input.provider,
    integrationRow: input.integrationRow,
  });

  if (!readiness.supportedByIntegration || !input.integrationRow) {
    return {
      ok: false,
      httpStatus: 422,
      capability: readiness.readiness,
      summary: readiness.reason,
      responsePayload: { readiness: readiness.readiness },
      errorCode: input.provider === 'manual_preview' ? 'MANUAL_PREVIEW_ONLY' : 'ADAPTER_NOT_CONNECTED',
    };
  }

  let creds: EncryptedConnectorCredentials;
  try {
    creds = decryptConnectorSecrets(
      input.integrationRow.encrypted_credentials!,
      input.encryptionKeyOverride
    );
  } catch (err) {
    return {
      ok: false,
      httpStatus: 500,
      capability: input.provider,
      summary: err instanceof Error ? err.message : 'Failed decrypting adapter credentials.',
      responsePayload: {},
      errorCode: 'CREDENTIAL_DECRYPT_ERROR',
    };
  }

  const endpointUrl = input.integrationRow.endpoint_url?.trim() ?? '';
  const validated = await validateAndResolveUrl(endpointUrl, input.lookupFn);
  if (!validated.ok) {
    return {
      ok: false,
      httpStatus: 400,
      capability: input.provider,
      summary: `Blocked unsafe adapter endpoint URL: ${validated.reason}`,
      responsePayload: {},
      errorCode: 'SSRF_BLOCKED_ENDPOINT',
    };
  }

  const envelope = {
    source: 'citevy-autopilot',
    mode: input.mode,
    actionId: input.actionId,
    actionCode: input.actionCode,
    actionType: input.actionType,
    targetUrl: input.targetUrl,
    idempotencyKey: input.idempotencyKey,
    changeHash: input.changeHash,
    payload: input.payload,
    timestamp: new Date().toISOString(),
  };

  const bodyJson = JSON.stringify(envelope);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'User-Agent': BRAND.autopilotUserAgent,
    'X-Citevy-Action-Id': input.actionId,
    'X-Citevy-Idempotency-Key': input.idempotencyKey,
    'X-Citevy-Change-Hash': input.changeHash,
  };

  let method: 'POST' | 'PATCH' | 'PUT' = 'POST';

  if (input.provider === 'wordpress') {
    if (creds.authMode === 'basic_app_password' && creds.username && creds.secretToken) {
      const encoded = Buffer.from(`${creds.username}:${creds.secretToken}`, 'utf8').toString('base64');
      headers['Authorization'] = `Basic ${encoded}`;
    } else if (creds.secretToken) {
      headers['Authorization'] = `Bearer ${creds.secretToken}`;
    }
  } else if (input.provider === 'shopify') {
    method = 'PUT';
    if (creds.secretToken) {
      headers['X-Shopify-Access-Token'] = creds.secretToken;
    }
  } else if (input.provider === 'webflow') {
    method = 'PATCH';
    if (creds.secretToken) {
      headers['Authorization'] = `Bearer ${creds.secretToken}`;
    }
  } else if (input.provider === 'webhook' || input.provider === 'custom_cms') {
    if (creds.secretToken) {
      headers['Authorization'] = `Bearer ${creds.secretToken}`;
    }
    if (creds.webhookSecret) {
      headers['X-Citevy-Signature'] = `sha256=${signWebhookPayload(bodyJson, creds.webhookSecret)}`;
    }
  }

  const transport = input.transportFn ?? defaultPinnedJsonTransport;

  try {
    const res = await transport({
      url: validated.url.toString(),
      method,
      headers,
      bodyJson,
      resolvedIp: validated.pinnedAddress.address,
      family: validated.pinnedAddress.family,
      timeoutMs: 12000,
    });

    let parsedBody: Record<string, unknown> = {};
    if (res.body) {
      try {
        const json = JSON.parse(res.body);
        if (json && typeof json === 'object') {
          parsedBody = json as Record<string, unknown>;
        } else {
          parsedBody = { raw: res.body.slice(0, 500) };
        }
      } catch {
        parsedBody = { raw: res.body.slice(0, 500) };
      }
    }

    const ok = res.status >= 200 && res.status < 300;
    return {
      ok,
      httpStatus: res.status,
      capability: `${input.provider}:${input.actionType}`,
      summary: ok
        ? `${input.provider} adapter accepted ${input.mode} payload (HTTP ${res.status}).`
        : `${input.provider} adapter rejected ${input.mode} payload with HTTP ${res.status}.`,
      responsePayload: parsedBody,
      ...(ok ? {} : { errorCode: `ADAPTER_HTTP_${res.status}` }),
    };
  } catch (err) {
    return {
      ok: false,
      httpStatus: 0,
      capability: `${input.provider}:${input.actionType}`,
      summary: err instanceof Error ? err.message : 'Adapter network error.',
      responsePayload: {},
      errorCode: 'ADAPTER_NETWORK_ERROR',
    };
  }
}

export async function testIntegrationConnection(params: {
  provider: Exclude<IntegrationProviderId, 'manual_preview'>;
  endpointUrl: string;
  credentials: EncryptedConnectorCredentials;
  lookupFn?: LookupFn;
  transportFn?: AdapterTransportFn;
}): Promise<{ ok: boolean; httpStatus: number; message: string }> {
  if (!params.endpointUrl) {
    return {
      ok: true,
      httpStatus: 0,
      message: 'Telemetry credentials saved server-side (no outbound HTTP test required for this provider).',
    };
  }

  const validated = await validateAndResolveUrl(params.endpointUrl, params.lookupFn);
  if (!validated.ok) {
    return {
      ok: false,
      httpStatus: 400,
      message: `Unsafe endpoint URL rejected: ${validated.reason}`,
    };
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': BRAND.integrationCheckUserAgent,
  };

  if (params.credentials.authMode === 'basic_app_password' && params.credentials.username && params.credentials.secretToken) {
    headers['Authorization'] = `Basic ${Buffer.from(
      `${params.credentials.username}:${params.credentials.secretToken}`,
      'utf8'
    ).toString('base64')}`;
  } else if (params.credentials.secretToken) {
    headers['Authorization'] = `Bearer ${params.credentials.secretToken}`;
    if (params.provider === 'shopify') {
      headers['X-Shopify-Access-Token'] = params.credentials.secretToken;
    }
  }

  const bodyJson =
    params.provider === 'webhook'
      ? JSON.stringify({ event: 'citevy.ping', timestamp: new Date().toISOString() })
      : '';

  if (params.provider === 'webhook' && params.credentials.webhookSecret && bodyJson) {
    headers['Content-Type'] = 'application/json';
    headers['X-Citevy-Signature'] = `sha256=${signWebhookPayload(bodyJson, params.credentials.webhookSecret)}`;
  }

  const transport = params.transportFn ?? defaultPinnedJsonTransport;
  try {
    const res = await transport({
      url: validated.url.toString(),
      method: params.provider === 'webhook' ? 'POST' : 'GET',
      headers,
      bodyJson,
      resolvedIp: validated.pinnedAddress.address,
      family: validated.pinnedAddress.family,
      timeoutMs: 8000,
    });
    const ok = res.status >= 200 && res.status < 400;
    return {
      ok,
      httpStatus: res.status,
      message: ok
        ? `Connectivity check succeeded (HTTP ${res.status}).`
        : `Connectivity check returned HTTP ${res.status}. Verify endpoint path and credentials.`,
    };
  } catch (err) {
    return {
      ok: false,
      httpStatus: 0,
      message: err instanceof Error ? err.message : 'Connection failed.',
    };
  }
}

export type CmsPublishProvider = 'wordpress' | 'webflow' | 'shopify' | 'custom_cms' | 'webhook';

export interface EditorialPublishInput {
  provider: CmsPublishProvider;
  draftId: string;
  title: string;
  slug: string;
  targetUrl: string;
  bodyMarkdown: string;
  metaTitle?: string;
  metaDescription?: string;
  targetStatus: 'draft' | 'scheduled' | 'publish';
  scheduledFor?: string;
  remoteCmsId?: string | null;
  integrationRow: {
    status: string;
    endpoint_url: string | null;
    encrypted_credentials: string | null;
    adapter_metadata?: Record<string, unknown> | null;
  } | null;
  lookupFn?: LookupFn;
  transportFn?: AdapterTransportFn;
  encryptionKeyOverride?: string;
}

export interface EditorialPublishResult {
  ok: boolean;
  httpStatus: number;
  remotePostId: string | null;
  remoteUrl: string | null;
  message: string;
  responsePayload: Record<string, unknown>;
  errorCode?: string;
}

export function mapEditorialPublishingPayload(input: {
  provider: CmsPublishProvider;
  draftId: string;
  title: string;
  slug: string;
  targetUrl: string;
  bodyMarkdown: string;
  metaTitle?: string;
  metaDescription?: string;
  targetStatus: 'draft' | 'scheduled' | 'publish';
  scheduledFor?: string;
}): Record<string, unknown> {
  if (input.provider === 'wordpress') {
    const wpStatus =
      input.targetStatus === 'publish'
        ? 'publish'
        : input.targetStatus === 'scheduled' && input.scheduledFor
        ? 'future'
        : 'draft';
    return {
      title: input.title,
      slug: input.slug,
      content: input.bodyMarkdown,
      status: wpStatus,
      ...(wpStatus === 'future' && input.scheduledFor ? { date_gmt: input.scheduledFor } : {}),
      excerpt: input.metaDescription ?? '',
      meta: {
        citevy_draft_id: input.draftId,
        seo_title: input.metaTitle ?? input.title,
        seo_description: input.metaDescription ?? '',
      },
    };
  }

  if (input.provider === 'webflow') {
    return {
      isDraft: input.targetStatus !== 'publish',
      isArchived: false,
      fieldData: {
        name: input.title,
        slug: input.slug,
        'post-body': input.bodyMarkdown,
        'seo-title': input.metaTitle ?? input.title,
        'seo-description': input.metaDescription ?? '',
        ...(input.scheduledFor ? { 'scheduled-publish-at': input.scheduledFor } : {}),
      },
    };
  }

  if (input.provider === 'shopify') {
    return {
      article: {
        title: input.title,
        handle: input.slug,
        body_html: input.bodyMarkdown,
        published: input.targetStatus === 'publish',
        ...(input.targetStatus === 'scheduled' && input.scheduledFor
          ? { published_at: input.scheduledFor }
          : {}),
        metafields_global_title_tag: input.metaTitle ?? input.title,
        metafields_global_description_tag: input.metaDescription ?? '',
      },
    };
  }

  return {
    source: 'citevy-content-studio',
    draftId: input.draftId,
    title: input.title,
    slug: input.slug,
    targetUrl: input.targetUrl,
    status: input.targetStatus,
    scheduledFor: input.scheduledFor ?? null,
    metaTitle: input.metaTitle ?? input.title,
    metaDescription: input.metaDescription ?? '',
    bodyMarkdown: input.bodyMarkdown,
    timestamp: new Date().toISOString(),
  };
}

export async function publishEditorialContentToCmsAdapter(
  input: EditorialPublishInput
): Promise<EditorialPublishResult> {
  if (!input.integrationRow || input.integrationRow.status !== 'connected') {
    return {
      ok: false,
      httpStatus: 422,
      remotePostId: null,
      remoteUrl: null,
      message: `Not connected: ${input.provider} integration is not connected.`,
      responsePayload: {},
      errorCode: 'CMS_NOT_CONNECTED',
    };
  }

  const endpointUrl = input.integrationRow.endpoint_url?.trim() ?? '';
  if (!endpointUrl || !input.integrationRow.encrypted_credentials) {
    return {
      ok: false,
      httpStatus: 422,
      remotePostId: null,
      remoteUrl: null,
      message: `${input.provider} integration is missing endpoint URL or encrypted credentials.`,
      responsePayload: {},
      errorCode: 'CMS_MISCONFIGURED',
    };
  }

  let creds: EncryptedConnectorCredentials;
  try {
    creds = decryptConnectorSecrets(
      input.integrationRow.encrypted_credentials,
      input.encryptionKeyOverride
    );
  } catch (err) {
    return {
      ok: false,
      httpStatus: 500,
      remotePostId: null,
      remoteUrl: null,
      message: err instanceof Error ? err.message : 'Failed decrypting CMS credentials.',
      responsePayload: {},
      errorCode: 'CREDENTIAL_DECRYPT_ERROR',
    };
  }

  const validated = await validateAndResolveUrl(endpointUrl, input.lookupFn);
  if (!validated.ok) {
    return {
      ok: false,
      httpStatus: 400,
      remotePostId: null,
      remoteUrl: null,
      message: `Blocked unsafe CMS endpoint URL: ${validated.reason}`,
      responsePayload: {},
      errorCode: 'SSRF_BLOCKED_ENDPOINT',
    };
  }

  const payloadObj = mapEditorialPublishingPayload({
    provider: input.provider,
    draftId: input.draftId,
    title: input.title,
    slug: input.slug,
    targetUrl: input.targetUrl,
    bodyMarkdown: input.bodyMarkdown,
    metaTitle: input.metaTitle,
    metaDescription: input.metaDescription,
    targetStatus: input.targetStatus,
    scheduledFor: input.scheduledFor,
  });

  const bodyJson = JSON.stringify(payloadObj);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'User-Agent': BRAND.autopilotUserAgent,
    'X-Citevy-Draft-Id': input.draftId,
    'X-Citevy-Target-Status': input.targetStatus,
  };

  let method: 'POST' | 'PATCH' | 'PUT' = 'POST';
  if (input.provider === 'wordpress') {
    if (creds.authMode === 'basic_app_password' && creds.username && creds.secretToken) {
      headers['Authorization'] = `Basic ${Buffer.from(`${creds.username}:${creds.secretToken}`, 'utf8').toString('base64')}`;
    } else if (creds.secretToken) {
      headers['Authorization'] = `Bearer ${creds.secretToken}`;
    }
  } else if (input.provider === 'shopify') {
    method = input.remoteCmsId ? 'PUT' : 'POST';
    if (creds.secretToken) headers['X-Shopify-Access-Token'] = creds.secretToken;
  } else if (input.provider === 'webflow') {
    method = input.remoteCmsId ? 'PATCH' : 'POST';
    if (creds.secretToken) headers['Authorization'] = `Bearer ${creds.secretToken}`;
  } else {
    if (creds.secretToken) headers['Authorization'] = `Bearer ${creds.secretToken}`;
    if (creds.webhookSecret) {
      headers['X-Citevy-Signature'] = `sha256=${signWebhookPayload(bodyJson, creds.webhookSecret)}`;
    }
  }

  const transport = input.transportFn ?? defaultPinnedJsonTransport;
  try {
    const res = await transport({
      url: validated.url.toString(),
      method,
      headers,
      bodyJson,
      resolvedIp: validated.pinnedAddress.address,
      family: validated.pinnedAddress.family,
      timeoutMs: 12000,
    });

    let parsedBody: Record<string, unknown> = {};
    if (res.body) {
      try {
        const json = JSON.parse(res.body);
        if (json && typeof json === 'object') {
          parsedBody = json as Record<string, unknown>;
        }
      } catch {
        parsedBody = { raw: res.body.slice(0, 500) };
      }
    }

    const ok = res.status >= 200 && res.status < 300;
    const remotePostId =
      parsedBody.id != null
        ? String(parsedBody.id)
        : (parsedBody.article as Record<string, unknown> | undefined)?.id != null
        ? String((parsedBody.article as Record<string, unknown>).id)
        : input.remoteCmsId ?? null;
    const remoteUrl =
      typeof parsedBody.link === 'string'
        ? parsedBody.link
        : typeof parsedBody.url === 'string'
        ? parsedBody.url
        : typeof (parsedBody.article as Record<string, unknown> | undefined)?.url === 'string'
        ? String((parsedBody.article as Record<string, unknown>).url)
        : null;

    return {
      ok,
      httpStatus: res.status,
      remotePostId,
      remoteUrl,
      message: ok
        ? `${input.provider} accepted ${input.targetStatus} payload (HTTP ${res.status}).`
        : `${input.provider} returned HTTP ${res.status}. Check endpoint permissions and payload format.`,
      responsePayload: parsedBody,
      ...(ok ? {} : { errorCode: `CMS_HTTP_${res.status}` }),
    };
  } catch (err) {
    return {
      ok: false,
      httpStatus: 0,
      remotePostId: null,
      remoteUrl: null,
      message: err instanceof Error ? err.message : 'CMS publishing network failure.',
      responsePayload: {},
      errorCode: 'CMS_NETWORK_ERROR',
    };
  }
}

