import type { SupabaseClient } from '@supabase/supabase-js';
import {
  checkPlanEntitlement,
  loadPlanCatalog,
  resolvePlanFromCatalog,
} from '@/src/server/billing/plansAndEntitlements';
import { consumeOrgQuota } from '@/src/server/usage/quotaService';
import type { AgencyClientSummary } from '@/src/types/rankpilot';

export async function listAgencyClients(params: {
  supabase: SupabaseClient;
  organizationId: string;
}): Promise<{
  clients: AgencyClientSummary[];
  activity: Array<{
    id: string;
    agency_client_id: string;
    activity_type: string;
    message: string;
    created_at: string;
  }>;
  unassignedWebsites: Array<{ id: string; domain: string; business_name: string }>;
}> {
  const [{ data: clientRows }, { data: mapRows }, { data: siteRows }, { data: activityRows }] = await Promise.all([
    params.supabase
      .from('agency_clients')
      .select('*')
      .eq('organization_id', params.organizationId)
      .order('created_at', { ascending: false }),
    params.supabase
      .from('agency_client_websites')
      .select('agency_client_id, website_id')
      .eq('organization_id', params.organizationId),
    params.supabase
      .from('websites')
      .select('id, domain, business_name, last_crawled_at')
      .eq('organization_id', params.organizationId)
      .order('created_at', { ascending: false }),
    params.supabase
      .from('agency_client_activity')
      .select('id, agency_client_id, activity_type, message, created_at')
      .eq('organization_id', params.organizationId)
      .order('created_at', { ascending: false })
      .limit(30),
  ]);

  const sitesById = new Map<
    string,
    { id: string; domain: string; business_name: string; last_crawled_at: string | null }
  >();
  for (const s of siteRows ?? []) {
    sitesById.set(String(s.id), {
      id: String(s.id),
      domain: String(s.domain),
      business_name: String(s.business_name),
      last_crawled_at: s.last_crawled_at ? String(s.last_crawled_at) : null,
    });
  }

  const assignedSiteIds = new Set<string>();
  const websitesByClient = new Map<
    string,
    Array<{ id: string; domain: string; business_name: string; last_crawled_at: string | null }>
  >();

  for (const m of mapRows ?? []) {
    const cid = String(m.agency_client_id);
    const wid = String(m.website_id);
    assignedSiteIds.add(wid);
    const site = sitesById.get(wid);
    if (site) {
      const list = websitesByClient.get(cid) ?? [];
      list.push(site);
      websitesByClient.set(cid, list);
    }
  }

  const clients: AgencyClientSummary[] = (clientRows ?? []).map((c) => ({
    id: String(c.id),
    organization_id: String(c.organization_id),
    client_name: String(c.client_name),
    contact_name: String(c.contact_name ?? ''),
    contact_email: String(c.contact_email ?? ''),
    industry: String(c.industry ?? 'General'),
    status: (c.status as AgencyClientSummary['status']) ?? 'active',
    brand_color: String(c.brand_color ?? '#5278FF'),
    logo_url: c.logo_url ? String(c.logo_url) : null,
    notes: String(c.notes ?? ''),
    monthly_prompt_cap: c.monthly_prompt_cap !== null ? Number(c.monthly_prompt_cap) : null,
    monthly_page_cap: c.monthly_page_cap !== null ? Number(c.monthly_page_cap) : null,
    websites: websitesByClient.get(String(c.id)) ?? [],
    created_at: String(c.created_at),
  }));

  const unassignedWebsites = (siteRows ?? [])
    .filter((s) => !assignedSiteIds.has(String(s.id)))
    .map((s) => ({
      id: String(s.id),
      domain: String(s.domain),
      business_name: String(s.business_name),
    }));

  return {
    clients,
    activity: (activityRows ?? []) as Array<{
      id: string;
      agency_client_id: string;
      activity_type: string;
      message: string;
      created_at: string;
    }>,
    unassignedWebsites,
  };
}

export async function createAgencyClient(params: {
  supabase: SupabaseClient;
  organizationId: string;
  planId: string;
  userId: string;
  input: {
    clientName: string;
    contactName?: string;
    contactEmail?: string;
    industry?: string;
    brandColor?: string;
    notes?: string;
    monthlyPromptCap?: number | null;
    monthlyPageCap?: number | null;
    websiteIds?: string[];
  };
}): Promise<{ ok: true; clientId: string } | { ok: false; statusCode: number; error: string }> {
  const plans = await loadPlanCatalog(params.supabase);
  const plan = resolvePlanFromCatalog(plans, params.planId);

  const ent = checkPlanEntitlement(plan, 'agencyMode');
  if (!ent.allowed) {
    return { ok: false, statusCode: 403, error: ent.reason ?? 'Agency workspace requires Agency or Business Pro plan.' };
  }

  const quota = await consumeOrgQuota({
    supabase: params.supabase,
    organizationId: params.organizationId,
    metric: 'client_workspaces',
    units: 1,
    planId: params.planId,
    actorUserId: params.userId,
    sourceRoute: '/api/agency/clients',
    allowOverageOverride: false,
  });

  if (!quota.allowed) {
    return {
      ok: false,
      statusCode: 429,
      error: `Client workspace quota reached (${quota.used}/${quota.limit}). Upgrade your plan to onboard more clients.`,
    };
  }

  const { data: created, error } = await params.supabase
    .from('agency_clients')
    .insert({
      organization_id: params.organizationId,
      client_name: params.input.clientName.trim(),
      contact_name: params.input.contactName?.trim() ?? '',
      contact_email: params.input.contactEmail?.trim() ?? '',
      industry: params.input.industry?.trim() || 'General',
      status: 'active',
      brand_color: params.input.brandColor ?? '#5278FF',
      notes: params.input.notes?.trim() ?? '',
      monthly_prompt_cap: params.input.monthlyPromptCap ?? null,
      monthly_page_cap: params.input.monthlyPageCap ?? null,
      created_by: params.userId,
    })
    .select('id')
    .single();

  if (error || !created) {
    return { ok: false, statusCode: 500, error: error?.message ?? 'Failed to create agency client.' };
  }

  if (params.input.websiteIds && params.input.websiteIds.length > 0) {
    // Only link websites strictly belonging to the same organization
    const { data: validSites } = await params.supabase
      .from('websites')
      .select('id')
      .eq('organization_id', params.organizationId)
      .in('id', params.input.websiteIds);

    for (const s of validSites ?? []) {
      await params.supabase.from('agency_client_websites').upsert(
        {
          organization_id: params.organizationId,
          agency_client_id: created.id,
          website_id: s.id,
        },
        { onConflict: 'website_id' }
      );
    }
  }

  await params.supabase.from('agency_client_activity').insert({
    organization_id: params.organizationId,
    agency_client_id: created.id,
    actor_user_id: params.userId,
    activity_type: 'client_created',
    message: `Onboarded client workspace "${params.input.clientName.trim()}".`,
  });

  return { ok: true, clientId: String(created.id) };
}
