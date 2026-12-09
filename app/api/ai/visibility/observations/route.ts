import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { mapDbProviderToAdapterProvider } from '@/src/server/ai/providerRegistry';
import { requireWebsiteAccess } from '@/src/server/authContext';

const querySchema = z.object({
  websiteId: z.string().uuid('Valid websiteId is required.'),
  provider: z.string().trim().max(40).optional().default('all'),
  promptId: z.string().uuid().optional(),
  topic: z.string().trim().max(120).optional().default('all'),
  brandMentioned: z.enum(['all', 'true', 'false']).optional().default('all'),
  status: z.enum(['all', 'completed', 'failed', 'partial']).optional().default('all'),
  dateFrom: z.string().trim().max(30).optional().default(''),
  dateTo: z.string().trim().max(30).optional().default(''),
  search: z.string().trim().max(150).optional().default(''),
  page: z.coerce.number().int().min(1).max(200).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(25),
});

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const parsed = querySchema.safeParse({
    websiteId: sp.get('websiteId') ?? '',
    provider: sp.get('provider') ?? 'all',
    promptId: sp.get('promptId') || undefined,
    topic: sp.get('topic') ?? 'all',
    brandMentioned: sp.get('brandMentioned') ?? 'all',
    status: sp.get('status') ?? 'all',
    dateFrom: sp.get('dateFrom') ?? '',
    dateTo: sp.get('dateTo') ?? '',
    search: sp.get('search') ?? '',
    page: sp.get('page') ?? '1',
    pageSize: sp.get('pageSize') ?? '25',
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid observations query.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({ websiteId: parsed.data.websiteId });
  if (!access.ok) return access.response;

  const { supabase, website } = access.ctx;

  let query = supabase
    .from('ai_visibility_responses')
    .select(
      'id, run_id, prompt_id, prompt_text, topic, country, language, provider, model_id, grounding_used, raw_response, analysis_status, brand_mentioned, brand_position_rank, brand_context, sentiment, competitor_mentions_json, urls_extracted, cited_domains, citation_count, grounded_sources_json, evidence_snippets, request_id, latency_ms, extraction_method, score_eligible, error_message, methodology_version, sampled_at'
    )
    .eq('website_id', website.id)
    .order('sampled_at', { ascending: false })
    .limit(250);

  if (parsed.data.promptId) {
    query = query.eq('prompt_id', parsed.data.promptId);
  }
  if (parsed.data.status !== 'all') {
    query = query.eq('analysis_status', parsed.data.status);
  }
  if (parsed.data.brandMentioned !== 'all') {
    query = query.eq('brand_mentioned', parsed.data.brandMentioned === 'true');
  }
  if (parsed.data.dateFrom) {
    query = query.gte('sampled_at', parsed.data.dateFrom);
  }
  if (parsed.data.dateTo) {
    const endBound = parsed.data.dateTo.length === 10 ? `${parsed.data.dateTo}T23:59:59.999Z` : parsed.data.dateTo;
    query = query.lte('sampled_at', endBound);
  }

  const { data: rows, error } = await query;
  if (error) {
    return NextResponse.json({ error: 'Failed loading visibility observations.' }, { status: 500 });
  }

  const providerFilter = parsed.data.provider.toLowerCase();
  const topicFilter = parsed.data.topic.toLowerCase();
  const searchLower = parsed.data.search.toLowerCase();

  const filtered = (rows ?? [])
    .map((r) => ({
      ...r,
      adapter_provider: mapDbProviderToAdapterProvider(String(r.provider)),
    }))
    .filter((r) => {
      if (providerFilter !== 'all') {
        if (r.adapter_provider !== providerFilter && String(r.provider).toLowerCase() !== providerFilter) {
          return false;
        }
      }
      if (topicFilter !== 'all' && String(r.topic ?? '').toLowerCase() !== topicFilter) {
        return false;
      }
      if (searchLower) {
        const hay = `${r.prompt_text} ${r.topic} ${r.brand_context ?? ''} ${r.raw_response}`.toLowerCase();
        if (!hay.includes(searchLower)) return false;
      }
      return true;
    });

  const total = filtered.length;
  const start = (parsed.data.page - 1) * parsed.data.pageSize;
  const items = filtered.slice(start, start + parsed.data.pageSize);

  return NextResponse.json(
    {
      observations: items,
      total,
      page: parsed.data.page,
      pageSize: parsed.data.pageSize,
    },
    { status: 200 }
  );
}
