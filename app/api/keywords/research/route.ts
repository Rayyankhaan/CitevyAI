import { NextRequest, NextResponse } from 'next/server';
import {
  overrideKeywordIntentSchema,
  runKeywordDiscoverySchema,
} from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import {
  getSearchIntelligenceOverview,
  overrideKeywordIntent,
  runKeywordDiscovery,
} from '@/src/server/keywords/keywordResearchService';

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = runKeywordDiscoverySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid keyword discovery request.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const access = await requireWebsiteAccess({
    websiteId: d.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  const { supabase, organization, website, user } = access.ctx;

  const result = await runKeywordDiscovery({
    supabase,
    organizationId: organization.id,
    websiteId: website.id,
    userId: user.id,
    domain: website.domain,
    businessName: website.business_name,
    industry: website.industry,
    seedKeyword: d.seedKeyword,
    country: d.country,
    language: d.language,
    targetIntent: d.targetIntent,
    competitorDomains: d.competitorDomains,
    preferredProvider: d.provider,
    limit: d.limit,
    useAi: d.useAi,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error, runId: result.runId }, { status: 502 });
  }

  const overview = await getSearchIntelligenceOverview({
    supabase,
    websiteId: website.id,
  });

  return NextResponse.json(
    {
      ok: true,
      runSummary: result,
      ...overview,
    },
    { status: 201 }
  );
}

export async function PATCH(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = overrideKeywordIntentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid intent override request.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  const res = await overrideKeywordIntent({
    supabase: access.ctx.supabase,
    websiteId: access.ctx.website.id,
    keywordId: parsed.data.keywordId,
    intent: parsed.data.intent,
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: 404 });
  }

  return NextResponse.json({ ok: true, keyword: res.keyword }, { status: 200 });
}
