import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { computeCommercialPriorityScore, normalizeKeywordQuery } from '@/src/server/strategy/keywordPlanner';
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
    const mappedQueries = new Set(
      workspace.pages
        .map((p) => normalizeKeywordQuery(p.primary_query as string | null))
        .filter(Boolean)
    );

    const unmappedKeywords = workspace.keywords
      .filter((kw) => !mappedQueries.has(String(kw.normalized_keyword)))
      .sort(
        (a, b) =>
          computeCommercialPriorityScore({
            searchIntent: b.search_intent,
            monthlyVolume: b.monthly_volume,
            keywordDifficulty: b.keyword_difficulty,
            cpcUsd: b.cpc_usd !== null ? Number(b.cpc_usd) : null,
          }) -
          computeCommercialPriorityScore({
            searchIntent: a.search_intent,
            monthlyVolume: a.monthly_volume,
            keywordDifficulty: a.keyword_difficulty,
            cpcUsd: a.cpc_usd !== null ? Number(a.cpc_usd) : null,
          })
      );

    return NextResponse.json(
      {
        plans: workspace.plans,
        unmappedKeywords,
        cannibalizationAlerts: workspace.cannibalizationAlerts,
        internalLinkRecommendations: workspace.internalLinkRecommendations,
        gscConnected: workspace.gscConnected,
      },
      { status: 200 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed loading SEO opportunities.' },
      { status: 500 }
    );
  }
}
