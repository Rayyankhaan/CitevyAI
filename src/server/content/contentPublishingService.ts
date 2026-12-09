import type { SupabaseClient } from '@supabase/supabase-js';
import {
  INTEGRATION_CATALOG,
  publishEditorialContentToCmsAdapter,
  type AdapterTransportFn,
  type CmsPublishProvider,
} from '@/src/server/autopilot/adapters';
import type { LookupFn } from '@/src/server/crawler/ssrfGuard';

export const CMS_PUBLISHING_PROVIDERS: CmsPublishProvider[] = [
  'wordpress',
  'webflow',
  'shopify',
  'custom_cms',
  'webhook',
];

function slugFromDraft(title: string, targetUrl: string): string {
  const pathPart = targetUrl.replace(/^https?:\/\/[^/]+/, '').replace(/^\/+|\/+$/g, '');
  if (pathPart) return pathPart.split('/').pop() || 'post';
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'article'
  );
}

export async function listPublishingConnectionsAndJobs(
  supabase: SupabaseClient,
  websiteId: string
) {
  const [{ data: integrations }, { data: jobs }] = await Promise.all([
    supabase
      .from('integrations')
      .select('id, provider, status, account_detail, endpoint_url, adapter_metadata, last_synced_at, last_error')
      .eq('website_id', websiteId)
      .in('provider', CMS_PUBLISHING_PROVIDERS),
    supabase
      .from('content_publishing_jobs')
      .select('*')
      .eq('website_id', websiteId)
      .order('created_at', { ascending: false })
      .limit(40),
  ]);

  const byProvider = new Map<string, Record<string, unknown>>();
  for (const row of integrations ?? []) {
    byProvider.set(String(row.provider), row as Record<string, unknown>);
  }

  const connectors = CMS_PUBLISHING_PROVIDERS.map((provider) => {
    const desc = INTEGRATION_CATALOG.find((c) => c.provider === provider);
    const row = byProvider.get(provider);
    const meta = (row?.adapter_metadata ?? {}) as Record<string, unknown>;
    return {
      id: row?.id ? String(row.id) : null,
      provider,
      name: desc?.name ?? provider,
      description: desc?.description ?? '',
      status: String(row?.status ?? 'not_connected'),
      statusLabel: row?.status === 'connected' ? 'Connected' : row?.status === 'token_expired' ? 'Token Expired' : 'Not connected',
      accountDetail: row?.account_detail ? String(row.account_detail) : null,
      endpointUrl: row?.endpoint_url ? String(row.endpoint_url) : null,
      lastSyncedAt: row?.last_synced_at ? String(row.last_synced_at) : null,
      lastError: row?.last_error ? String(row.last_error) : null,
      hasCredentials: Boolean(meta.has_credentials),
    };
  });

  return { connectors, jobs: jobs ?? [] };
}

export async function publishDraftToCms(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  userId: string;
  draftId: string;
  provider: CmsPublishProvider;
  targetStatus: 'draft' | 'scheduled' | 'publish';
  scheduledFor?: string;
  userConfirmedPublish: boolean;
  lookupFn?: LookupFn;
  transportFn?: AdapterTransportFn;
  encryptionKeyOverride?: string;
}): Promise<{ ok: boolean; statusCode: number; error?: string; job: Record<string, unknown> | null }> {
  if (!params.userConfirmedPublish) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Explicit user confirmation is required before publishing.',
      job: null,
    };
  }

  if (params.targetStatus === 'scheduled' && !params.scheduledFor) {
    return {
      ok: false,
      statusCode: 400,
      error: 'A future scheduledFor timestamp is required for scheduled CMS publishing.',
      job: null,
    };
  }

  const [{ data: draft }, { data: integrationRow }] = await Promise.all([
    params.supabase
      .from('content_drafts')
      .select('*')
      .eq('id', params.draftId)
      .eq('website_id', params.websiteId)
      .maybeSingle(),
    params.supabase
      .from('integrations')
      .select('id, status, endpoint_url, encrypted_credentials, adapter_metadata')
      .eq('website_id', params.websiteId)
      .eq('provider', params.provider)
      .maybeSingle(),
  ]);

  if (!draft) {
    return { ok: false, statusCode: 404, error: 'Content draft not found.', job: null };
  }

  if (!['approved', 'scheduled', 'published'].includes(String(draft.status))) {
    return {
      ok: false,
      statusCode: 403,
      error: `Draft status is "${draft.status}". Explicit approval is required before publishing to ${params.provider}.`,
      job: null,
    };
  }

  if (!integrationRow || integrationRow.status !== 'connected') {
    return {
      ok: false,
      statusCode: 422,
      error: `Not connected: ${params.provider} is not connected for this website. Configure it in Publishing Integrations or Integrations.`,
      job: null,
    };
  }

  const nowIso = new Date().toISOString();
  const metadata = (draft.metadata_json ?? {}) as Record<string, unknown>;
  const { data: createdJob, error: jobErr } = await params.supabase
    .from('content_publishing_jobs')
    .insert({
      organization_id: params.organizationId,
      website_id: params.websiteId,
      draft_id: params.draftId,
      integration_id: integrationRow.id,
      provider: params.provider,
      target_status: params.targetStatus,
      scheduled_for: params.scheduledFor ?? null,
      job_status: 'publishing',
      approved_by: params.userId,
      approved_at: nowIso,
      attempt_count: 1,
      max_attempts: 3,
      request_summary_json: {
        title: draft.title,
        target_url: draft.target_url,
        target_status: params.targetStatus,
      },
      created_by: params.userId,
    })
    .select('*')
    .single();

  if (jobErr || !createdJob) {
    return {
      ok: false,
      statusCode: 500,
      error: jobErr?.message ?? 'Failed creating publishing job record.',
      job: null,
    };
  }

  const adapterRes = await publishEditorialContentToCmsAdapter({
    provider: params.provider,
    draftId: params.draftId,
    title: String(draft.title),
    slug: slugFromDraft(String(draft.title), String(draft.target_url ?? '/')),
    targetUrl: String(draft.target_url ?? '/'),
    bodyMarkdown: String(draft.body ?? ''),
    metaTitle: metadata.metaTitle ? String(metadata.metaTitle) : undefined,
    metaDescription: metadata.metaDescription ? String(metadata.metaDescription) : undefined,
    targetStatus: params.targetStatus,
    scheduledFor: params.scheduledFor,
    remoteCmsId: draft.remote_cms_id ? String(draft.remote_cms_id) : null,
    integrationRow,
    lookupFn: params.lookupFn,
    transportFn: params.transportFn,
    encryptionKeyOverride: params.encryptionKeyOverride,
  });

  const finalJobStatus = !adapterRes.ok
    ? 'failed'
    : params.targetStatus === 'publish'
    ? 'published'
    : params.targetStatus === 'scheduled'
    ? 'scheduled'
    : 'draft_pushed';

  const { data: updatedJob } = await params.supabase
    .from('content_publishing_jobs')
    .update({
      job_status: finalJobStatus,
      http_status: adapterRes.httpStatus,
      remote_post_id: adapterRes.remotePostId,
      remote_url: adapterRes.remoteUrl,
      error_message: adapterRes.ok ? null : adapterRes.message,
      response_summary_json: adapterRes.responsePayload,
      published_at: adapterRes.ok && params.targetStatus === 'publish' ? nowIso : null,
    })
    .eq('id', createdJob.id)
    .select('*')
    .single();

  if (adapterRes.ok) {
    const nextDraftStatus =
      params.targetStatus === 'publish'
        ? 'published'
        : params.targetStatus === 'scheduled'
        ? 'scheduled'
        : String(draft.status);

    await params.supabase
      .from('content_drafts')
      .update({
        status: nextDraftStatus,
        published_at: params.targetStatus === 'publish' ? nowIso : draft.published_at,
        published_url: adapterRes.remoteUrl ?? draft.published_url,
        remote_cms_id: adapterRes.remotePostId ?? draft.remote_cms_id,
      })
      .eq('id', params.draftId);

    if (params.targetStatus === 'publish') {
      await params.supabase
        .from('content_calendar_items')
        .update({ workflow_state: 'published', published_at: nowIso })
        .eq('draft_id', params.draftId);
    }
  }

  return {
    ok: adapterRes.ok,
    statusCode: adapterRes.ok ? 200 : adapterRes.httpStatus || 502,
    ...(adapterRes.ok ? {} : { error: adapterRes.message }),
    job: (updatedJob ?? createdJob) as Record<string, unknown>,
  };
}

export async function retryContentPublishingJob(params: {
  supabase: SupabaseClient;
  jobId: string;
  userId: string;
  lookupFn?: LookupFn;
  transportFn?: AdapterTransportFn;
  encryptionKeyOverride?: string;
}) {
  const { data: job, error: jErr } = await params.supabase
    .from('content_publishing_jobs')
    .select('*')
    .eq('id', params.jobId)
    .maybeSingle();

  if (jErr || !job) {
    return { ok: false, statusCode: 404, error: 'Publishing job not found.', job: null };
  }

  if (Number(job.attempt_count) >= Number(job.max_attempts)) {
    return {
      ok: false,
      statusCode: 409,
      error: `Maximum retry attempts (${job.max_attempts}) reached for this publishing job.`,
      job: job as Record<string, unknown>,
    };
  }

  const [{ data: draft }, { data: integrationRow }] = await Promise.all([
    params.supabase.from('content_drafts').select('*').eq('id', job.draft_id).maybeSingle(),
    params.supabase
      .from('integrations')
      .select('id, status, endpoint_url, encrypted_credentials, adapter_metadata')
      .eq('website_id', job.website_id)
      .eq('provider', job.provider)
      .maybeSingle(),
  ]);

  if (!draft) {
    return { ok: false, statusCode: 404, error: 'Associated draft no longer exists.', job: null };
  }

  const metadata = (draft.metadata_json ?? {}) as Record<string, unknown>;
  const adapterRes = await publishEditorialContentToCmsAdapter({
    provider: job.provider as CmsPublishProvider,
    draftId: draft.id,
    title: String(draft.title),
    slug: slugFromDraft(String(draft.title), String(draft.target_url ?? '/')),
    targetUrl: String(draft.target_url ?? '/'),
    bodyMarkdown: String(draft.body ?? ''),
    metaTitle: metadata.metaTitle ? String(metadata.metaTitle) : undefined,
    metaDescription: metadata.metaDescription ? String(metadata.metaDescription) : undefined,
    targetStatus: job.target_status as 'draft' | 'scheduled' | 'publish',
    scheduledFor: job.scheduled_for ? String(job.scheduled_for) : undefined,
    remoteCmsId: draft.remote_cms_id ? String(draft.remote_cms_id) : null,
    integrationRow,
    lookupFn: params.lookupFn,
    transportFn: params.transportFn,
    encryptionKeyOverride: params.encryptionKeyOverride,
  });

  const nowIso = new Date().toISOString();
  const nextStatus = !adapterRes.ok
    ? 'failed'
    : job.target_status === 'publish'
    ? 'published'
    : job.target_status === 'scheduled'
    ? 'scheduled'
    : 'draft_pushed';

  const { data: updatedJob } = await params.supabase
    .from('content_publishing_jobs')
    .update({
      job_status: nextStatus,
      http_status: adapterRes.httpStatus,
      attempt_count: Number(job.attempt_count) + 1,
      remote_post_id: adapterRes.remotePostId ?? job.remote_post_id,
      remote_url: adapterRes.remoteUrl ?? job.remote_url,
      error_message: adapterRes.ok ? null : adapterRes.message,
      response_summary_json: adapterRes.responsePayload,
      published_at: adapterRes.ok && job.target_status === 'publish' ? nowIso : job.published_at,
    })
    .eq('id', params.jobId)
    .select('*')
    .single();

  if (adapterRes.ok && job.target_status === 'publish') {
    await params.supabase
      .from('content_drafts')
      .update({
        status: 'published',
        published_at: nowIso,
        published_url: adapterRes.remoteUrl ?? draft.published_url,
        remote_cms_id: adapterRes.remotePostId ?? draft.remote_cms_id,
        updated_by: params.userId,
      })
      .eq('id', draft.id);
  }

  return {
    ok: adapterRes.ok,
    statusCode: adapterRes.ok ? 200 : adapterRes.httpStatus || 502,
    ...(adapterRes.ok ? {} : { error: adapterRes.message }),
    job: (updatedJob ?? job) as Record<string, unknown>,
  };
}
