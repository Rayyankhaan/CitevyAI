import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { listAiProviders } from '@/src/server/ai/providerRegistry';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { buildGeoOverview } from '@/src/server/geo/geoAnalyzer';

const websiteQuerySchema = z.object({
  websiteId: z.string().uuid('Valid websiteId query parameter is required.'),
});

export async function GET(request: NextRequest) {
  const parsed = websiteQuerySchema.safeParse({
    websiteId: request.nextUrl.searchParams.get('websiteId') ?? '',
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid websiteId.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({ websiteId: parsed.data.websiteId });
  if (!access.ok) return access.response;

  try {
    const overview = await buildGeoOverview(access.ctx.supabase, parsed.data.websiteId);
    return NextResponse.json(
      {
        providers: listAiProviders(),
        ...overview,
      },
      { status: 200 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed loading AI visibility telemetry.' },
      { status: 500 }
    );
  }
}
