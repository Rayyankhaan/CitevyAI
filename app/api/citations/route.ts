import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { getCitationIntelligenceOverview } from '@/src/server/citations/citationIntelligence';
import type { CitationProvenanceType, SourceCategoryType } from '@/src/server/geo/mentionAnalyzer';

const citationQuerySchema = z.object({
  websiteId: z.string().uuid('Valid websiteId is required.'),
  provenanceType: z
    .enum([
      'all',
      'grounded_provider_source',
      'model_response_url',
      'crawler_discovered_domain',
      'ai_inferred_suggestion',
    ])
    .optional()
    .default('all'),
  sourceType: z
    .enum(['all', 'official_site', 'editorial', 'directory', 'social_community', 'docs', 'news', 'unknown'])
    .optional()
    .default('all'),
  provider: z.string().trim().max(40).optional().default('all'),
  competitor: z.string().trim().max(120).optional().default('all'),
  topic: z.string().trim().max(120).optional().default('all'),
  dateFrom: z.string().trim().max(30).optional().default(''),
  dateTo: z.string().trim().max(30).optional().default(''),
  search: z.string().trim().max(150).optional().default(''),
});

export async function GET(request: NextRequest) {
  const parsed = citationQuerySchema.safeParse({
    websiteId: request.nextUrl.searchParams.get('websiteId') ?? '',
    provenanceType: request.nextUrl.searchParams.get('provenanceType') ?? 'all',
    sourceType: request.nextUrl.searchParams.get('sourceType') ?? 'all',
    provider: request.nextUrl.searchParams.get('provider') ?? 'all',
    competitor: request.nextUrl.searchParams.get('competitor') ?? 'all',
    topic: request.nextUrl.searchParams.get('topic') ?? 'all',
    dateFrom: request.nextUrl.searchParams.get('dateFrom') ?? '',
    dateTo: request.nextUrl.searchParams.get('dateTo') ?? '',
    search: request.nextUrl.searchParams.get('search') ?? '',
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid citation query.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({ websiteId: parsed.data.websiteId });
  if (!access.ok) return access.response;

  try {
    const overview = await getCitationIntelligenceOverview({
      supabase: access.ctx.supabase,
      websiteId: parsed.data.websiteId,
      provenanceFilter: parsed.data.provenanceType as CitationProvenanceType | 'all',
      sourceTypeFilter: parsed.data.sourceType as SourceCategoryType | 'all',
      providerFilter: parsed.data.provider,
      competitorFilter: parsed.data.competitor,
      topicFilter: parsed.data.topic,
      dateFrom: parsed.data.dateFrom || undefined,
      dateTo: parsed.data.dateTo || undefined,
      search: parsed.data.search,
    });
    return NextResponse.json(overview, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed loading citation intelligence.' },
      { status: 500 }
    );
  }
}
