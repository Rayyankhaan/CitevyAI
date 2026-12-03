import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { upsertPageMapSchema } from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { evaluateOnPageChecklist, normalizeKeywordQuery } from '@/src/server/strategy/keywordPlanner';
import { loadSeoStrategyWorkspace } from '@/src/server/strategy/strategyService';

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  try {
    const workspace = await loadSeoStrategyWorkspace(access.ctx.supabase, websiteId);
    return NextResponse.json(workspace, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed loading SEO strategy workspace.' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = upsertPageMapSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid SEO page mapping payload.' },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const access = await requireWebsiteAccess({
    websiteId: data.websiteId,
    allowedRoles: ['owner', 'admin', 'editor'],
  });
  if (!access.ok) return access.response;

  const { supabase, organization, website, user } = access.ctx;
  const normPrimary = normalizeKeywordQuery(data.primaryQuery ?? null);

  let linkedResearch: Record<string, unknown> | null = null;
  if (normPrimary) {
    const { data: kwRow } = await supabase
      .from('keyword_research_records')
      .select('*')
      .eq('website_id', website.id)
      .eq('normalized_keyword', normPrimary)
      .order('retrieved_at', { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();
    linkedResearch = kwRow ?? null;
  }

  const { data: existingRow } = await supabase
    .from('seo_page_maps')
    .select('*')
    .eq('website_id', website.id)
    .eq('page_url', data.pageUrl)
    .maybeSingle();

  const { data: crawledPage } = await supabase
    .from('crawled_pages')
    .select('id, title, meta_description, h1_texts, headings_json, internal_links_count, incoming_internal_links, images_total, images_missing_alt, word_count')
    .eq('website_id', website.id)
    .eq('url', data.pageUrl)
    .limit(1)
    .maybeSingle();

  const commodityEvidence =
    data.commodityEvidence ??
    (Array.isArray(existingRow?.commodity_evidence_json)
      ? (existingRow.commodity_evidence_json as string[])
      : []);

  const primaryQueryValue =
    data.primaryQuery !== undefined ? data.primaryQuery : (existingRow?.primary_query ?? null);

  const checklist = evaluateOnPageChecklist({
    pageUrl: data.pageUrl,
    title: crawledPage?.title ?? null,
    metaDescription: crawledPage?.meta_description ?? null,
    h1Texts: Array.isArray(crawledPage?.h1_texts) ? crawledPage.h1_texts : [],
    headings: Array.isArray(crawledPage?.headings_json) ? crawledPage.headings_json : [],
    internalLinksCount: Number(crawledPage?.internal_links_count ?? 0),
    incomingInternalLinks: Number(crawledPage?.incoming_internal_links ?? 0),
    imagesTotal: Number(crawledPage?.images_total ?? 0),
    imagesMissingAlt: Number(crawledPage?.images_missing_alt ?? 0),
    wordCount: Number(crawledPage?.word_count ?? 0),
    primaryQuery: primaryQueryValue,
    hasCannibalization: false,
    commodityEvidenceCount: commodityEvidence.length,
  });

  const nowIso = new Date().toISOString();
  const nextStatus = data.status ?? existingRow?.status ?? 'Proposed';
  const payload: Record<string, unknown> = {
    organization_id: organization.id,
    website_id: website.id,
    crawled_page_id: crawledPage?.id ?? existingRow?.crawled_page_id ?? null,
    page_url: data.pageUrl,
    page_type: data.pageType ?? existingRow?.page_type ?? 'landing',
    primary_query: primaryQueryValue,
    normalized_primary_query: normalizeKeywordQuery(primaryQueryValue) || null,
    primary_research_id: linkedResearch?.id ?? existingRow?.primary_research_id ?? null,
    supporting_queries_json:
      data.supportingQueries ?? existingRow?.supporting_queries_json ?? [],
    search_intent:
      data.searchIntent ??
      (linkedResearch?.search_intent as string | undefined) ??
      existingRow?.search_intent ??
      'None',
    monthly_volume: linkedResearch ? linkedResearch.monthly_volume ?? null : existingRow?.monthly_volume ?? null,
    keyword_difficulty: linkedResearch ? linkedResearch.keyword_difficulty ?? null : existingRow?.keyword_difficulty ?? null,
    cpc_usd: linkedResearch ? linkedResearch.cpc_usd ?? null : existingRow?.cpc_usd ?? null,
    research_source:
      (linkedResearch?.research_source as string | undefined) ??
      existingRow?.research_source ??
      'None yet',
    research_country:
      (linkedResearch?.country_database as string | undefined) ??
      existingRow?.research_country ??
      'US',
    research_retrieved_at:
      (linkedResearch?.retrieved_at as string | undefined) ??
      existingRow?.research_retrieved_at ??
      null,
    is_research_stale: Boolean(linkedResearch?.is_stale ?? existingRow?.is_research_stale ?? false),
    first_change: data.firstChange ?? existingRow?.first_change ?? 'None',
    status: nextStatus,
    redirect_plan: data.redirectPlan ?? existingRow?.redirect_plan ?? null,
    internal_link_targets_json:
      data.internalLinkTargets ?? existingRow?.internal_link_targets_json ?? [],
    commodity_evidence_json: commodityEvidence,
    checklist_json: checklist,
    notes: data.notes ?? existingRow?.notes ?? '',
  };

  if (nextStatus === 'Shipped' && existingRow?.status !== 'Shipped') {
    payload.shipped_at = nowIso;
    payload.last_change_at = nowIso;
    payload.next_review_date = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
  }

  const { error: upsertErr } = await supabase
    .from('seo_page_maps')
    .upsert(payload, { onConflict: 'website_id,page_url' });

  if (upsertErr) {
    return NextResponse.json(
      { error: `Failed saving SEO page map: ${upsertErr.message}` },
      { status: 500 }
    );
  }

  await supabase.from('audit_logs').insert({
    organization_id: organization.id,
    actor_user_id: user.id,
    event_type: 'seo_page_map.upserted',
    resource_type: 'seo_page_map',
    metadata: {
      page_url: data.pageUrl,
      primary_query: primaryQueryValue,
      status: nextStatus,
      redirect_plan: data.redirectPlan ?? null,
    },
  });

  const workspace = await loadSeoStrategyWorkspace(supabase, website.id);
  return NextResponse.json(workspace, { status: 200 });
}
