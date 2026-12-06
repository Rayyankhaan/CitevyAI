import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { addCompetitorSchema, analyzeCompetitorSchema } from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import {
  DEFAULT_PLAN_CATALOG,
  loadPlanCatalog,
  resolvePlanFromCatalog,
} from '@/src/server/billing/plansAndEntitlements';
import {
  crawlAndCompareCompetitor,
  listCompetitorCrawledPages,
  listCompetitorIntelligence,
} from '@/src/server/competitors/competitorService';

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  const [data, competitorPages] = await Promise.all([
    listCompetitorIntelligence({
      supabase: access.ctx.supabase,
      websiteId,
    }),
    listCompetitorCrawledPages({
      supabase: access.ctx.supabase,
      websiteId,
    }),
  ]);

  return NextResponse.json({ ...data, competitorPages }, { status: 200 });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = addCompetitorSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid competitor payload.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  const { supabase, organization, website } = access.ctx;
  const ownClean = website.domain.toLowerCase().replace(/^www\./, '');
  const targetClean = parsed.data.domain.toLowerCase().replace(/^www\./, '');
  if (ownClean === targetClean) {
    return NextResponse.json(
      { error: 'Cannot add your own website domain as a competitor.' },
      { status: 400 }
    );
  }

  // Enforce plan competitors quota against actual tracked competitors count
  const plans = await loadPlanCatalog(supabase).catch(() => DEFAULT_PLAN_CATALOG);
  const plan = resolvePlanFromCatalog(plans, organization.plan_id);
  const maxCompetitors = plan.quotas.competitors ?? 2;

  const { count: existingCount } = await supabase
    .from('competitors')
    .select('id', { count: 'exact', head: true })
    .eq('organization_id', organization.id);

  const { data: existingDup } = await supabase
    .from('competitors')
    .select('id, domain')
    .eq('website_id', website.id)
    .eq('domain', parsed.data.domain)
    .maybeSingle();

  if (!existingDup && (existingCount ?? 0) >= maxCompetitors) {
    return NextResponse.json(
      {
        error: `Competitor limit reached (${existingCount}/${maxCompetitors} on ${plan.name} plan). Upgrade your plan to track more domains.`,
      },
      { status: 402 }
    );
  }

  let competitorId = existingDup?.id ? String(existingDup.id) : '';
  if (!competitorId) {
    const { data: inserted, error: insertErr } = await supabase
      .from('competitors')
      .insert({
        organization_id: organization.id,
        website_id: website.id,
        domain: parsed.data.domain,
        crawl_status: 'not_crawled',
      })
      .select('id')
      .single();

    if (insertErr || !inserted) {
      return NextResponse.json(
        { error: insertErr?.message ?? 'Failed adding competitor domain.' },
        { status: 500 }
      );
    }
    competitorId = String(inserted.id);
  }

  let crawlResultSummary: Awaited<ReturnType<typeof crawlAndCompareCompetitor>> | null = null;
  if (parsed.data.runCrawlNow) {
    crawlResultSummary = await crawlAndCompareCompetitor({
      supabase,
      organizationId: organization.id,
      websiteId: website.id,
      ownDomain: website.domain,
      competitorId,
      competitorDomain: parsed.data.domain,
      maxPages: parsed.data.maxPages,
    });
  }

  const updated = await listCompetitorIntelligence({ supabase, websiteId: website.id });
  return NextResponse.json(
    {
      ok: true,
      competitorId,
      crawlResultSummary,
      ...updated,
    },
    { status: existingDup ? 200 : 201 }
  );
}

export async function PATCH(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = analyzeCompetitorSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid competitor analysis request.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  const { data: comp } = await access.ctx.supabase
    .from('competitors')
    .select('id, domain')
    .eq('id', parsed.data.competitorId)
    .eq('website_id', access.ctx.website.id)
    .maybeSingle();

  if (!comp) {
    return NextResponse.json({ error: 'Competitor not found for this website.' }, { status: 404 });
  }

  const crawlRes = await crawlAndCompareCompetitor({
    supabase: access.ctx.supabase,
    organizationId: access.ctx.organization.id,
    websiteId: access.ctx.website.id,
    ownDomain: access.ctx.website.domain,
    competitorId: String(comp.id),
    competitorDomain: String(comp.domain),
    maxPages: parsed.data.maxPages,
  });

  const updated = await listCompetitorIntelligence({
    supabase: access.ctx.supabase,
    websiteId: access.ctx.website.id,
  });

  return NextResponse.json(
    {
      ok: crawlRes.ok,
      ...(crawlRes.ok ? {} : { error: crawlRes.error }),
      ...updated,
    },
    { status: crawlRes.ok ? 200 : 502 }
  );
}

export async function DELETE(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  const competitorId = request.nextUrl.searchParams.get('competitorId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success || !z.string().uuid().safeParse(competitorId).success) {
    return NextResponse.json(
      { error: 'Valid websiteId and competitorId query parameters are required.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId,
    allowedRoles: ['owner', 'admin'],
  });
  if (!access.ok) return access.response;

  await access.ctx.supabase
    .from('competitors')
    .delete()
    .eq('id', competitorId)
    .eq('website_id', websiteId);

  const updated = await listCompetitorIntelligence({
    supabase: access.ctx.supabase,
    websiteId,
  });

  return NextResponse.json({ ok: true, ...updated }, { status: 200 });
}
