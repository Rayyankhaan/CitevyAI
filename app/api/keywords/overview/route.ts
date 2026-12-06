import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { listCompetitorIntelligence } from '@/src/server/competitors/competitorService';
import { getSearchIntelligenceOverview } from '@/src/server/keywords/keywordResearchService';

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  try {
    const [overview, compIntel] = await Promise.all([
      getSearchIntelligenceOverview({
        supabase: access.ctx.supabase,
        websiteId,
      }),
      listCompetitorIntelligence({
        supabase: access.ctx.supabase,
        websiteId,
      }),
    ]);

    return NextResponse.json(
      {
        ...overview,
        competitors: compIntel.competitors,
      },
      { status: 200 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed loading Search Intelligence overview.' },
      { status: 500 }
    );
  }
}
