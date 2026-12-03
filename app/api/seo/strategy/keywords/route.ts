import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { keywordResearchCreateSchema } from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { computeCommercialPriorityScore, normalizeKeywordQuery } from '@/src/server/strategy/keywordPlanner';

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  const { data, error } = await access.ctx.supabase
    .from('keyword_research_records')
    .select('*')
    .eq('website_id', websiteId)
    .order('priority_score', { ascending: false });

  if (error) {
    return NextResponse.json({ error: 'Failed loading keyword research records.' }, { status: 500 });
  }

  return NextResponse.json({ keywords: data ?? [] }, { status: 200 });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = keywordResearchCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid keyword research payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const access = await requireWebsiteAccess({
    websiteId: d.websiteId,
    allowedRoles: ['owner', 'admin', 'editor'],
  });
  if (!access.ok) return access.response;

  const { supabase, organization, website, user } = access.ctx;
  const normalizedKeyword = normalizeKeywordQuery(d.keyword);
  const retrievedAtIso = d.retrievedAt ?? new Date().toISOString();
  const priorityScore = computeCommercialPriorityScore({
    searchIntent: d.searchIntent,
    monthlyVolume: d.monthlyVolume ?? null,
    keywordDifficulty: d.keywordDifficulty ?? null,
    cpcUsd: d.cpcUsd ?? null,
  });

  const { data: saved, error } = await supabase
    .from('keyword_research_records')
    .upsert(
      {
        organization_id: organization.id,
        website_id: website.id,
        keyword: d.keyword.trim(),
        normalized_keyword: normalizedKeyword,
        search_intent: d.searchIntent,
        monthly_volume: d.monthlyVolume ?? null,
        keyword_difficulty: d.keywordDifficulty ?? null,
        cpc_usd: d.cpcUsd ?? null,
        research_source: d.researchSource.trim(),
        country_database: d.countryDatabase.trim().toUpperCase(),
        retrieved_at: retrievedAtIso,
        is_stale: d.isStale,
        priority_score: priorityScore,
        notes: d.notes,
        created_by: user.id,
      },
      { onConflict: 'website_id,normalized_keyword,country_database' }
    )
    .select('*')
    .single();

  if (error || !saved) {
    return NextResponse.json(
      { error: `Failed storing keyword research record: ${error?.message ?? 'Unknown error'}` },
      { status: 500 }
    );
  }

  // Sync verified research metadata onto matching seo_page_maps entries
  await supabase
    .from('seo_page_maps')
    .update({
      primary_research_id: saved.id,
      search_intent: saved.search_intent,
      monthly_volume: saved.monthly_volume,
      keyword_difficulty: saved.keyword_difficulty,
      cpc_usd: saved.cpc_usd,
      research_source: saved.research_source,
      research_country: saved.country_database,
      research_retrieved_at: saved.retrieved_at,
      is_research_stale: saved.is_stale,
    })
    .eq('website_id', website.id)
    .eq('normalized_primary_query', normalizedKeyword);

  return NextResponse.json({ keyword: saved }, { status: 201 });
}
