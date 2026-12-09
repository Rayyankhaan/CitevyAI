import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { mapDbProviderToAdapterProvider } from '@/src/server/ai/providerRegistry';
import { requireWebsiteAccess } from '@/src/server/authContext';

const querySchema = z.object({
  websiteId: z.string().uuid('Valid websiteId is required.'),
  entityType: z.enum(['all', 'brand', 'competitor']).optional().default('all'),
  provider: z.string().trim().max(40).optional().default('all'),
  sentiment: z.enum(['all', 'Positive', 'Neutral', 'Negative']).optional().default('all'),
  dateFrom: z.string().trim().max(30).optional().default(''),
  dateTo: z.string().trim().max(30).optional().default(''),
  search: z.string().trim().max(150).optional().default(''),
});

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const parsed = querySchema.safeParse({
    websiteId: sp.get('websiteId') ?? '',
    entityType: sp.get('entityType') ?? 'all',
    provider: sp.get('provider') ?? 'all',
    sentiment: sp.get('sentiment') ?? 'all',
    dateFrom: sp.get('dateFrom') ?? '',
    dateTo: sp.get('dateTo') ?? '',
    search: sp.get('search') ?? '',
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid mentions query.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({ websiteId: parsed.data.websiteId });
  if (!access.ok) return access.response;

  const { supabase, website } = access.ctx;

  const [{ data: mentionRows, error: mErr }, { data: responseRows }] = await Promise.all([
    supabase
      .from('ai_brand_mentions')
      .select(
        'id, response_id, run_id, prompt_id, provider, entity_name, entity_type, mention_type, answer_position, sentiment_confidence, matched_alias, mention_count, sentiment, positioning_summary, evidence_snippet, created_at'
      )
      .eq('website_id', website.id)
      .order('created_at', { ascending: false })
      .limit(300),
    supabase
      .from('ai_visibility_responses')
      .select('id, prompt_id, prompt_text, topic, provider, model_id, sampled_at')
      .eq('website_id', website.id)
      .order('sampled_at', { ascending: false })
      .limit(200),
  ]);

  if (mErr) {
    return NextResponse.json({ error: 'Failed loading brand mentions.' }, { status: 500 });
  }

  const respMap = new Map<string, { promptText: string; topic: string; provider: string; modelId: string; sampledAt: string }>();
  for (const r of responseRows ?? []) {
    respMap.set(String(r.id), {
      promptText: String(r.prompt_text ?? ''),
      topic: String(r.topic ?? 'General'),
      provider: String(r.provider ?? 'gemini'),
      modelId: String(r.model_id ?? ''),
      sampledAt: String(r.sampled_at),
    });
  }

  const providerFilter = parsed.data.provider.toLowerCase();
  const searchLower = parsed.data.search.toLowerCase();

  const mentions = (mentionRows ?? [])
    .map((m) => {
      const resp = m.response_id ? respMap.get(String(m.response_id)) : undefined;
      const rawProv = String(m.provider || resp?.provider || 'gemini');
      return {
        ...m,
        adapter_provider: mapDbProviderToAdapterProvider(rawProv),
        prompt_text: resp?.promptText ?? null,
        topic: resp?.topic ?? null,
        model_id: resp?.modelId ?? null,
        sampled_at: resp?.sampledAt ?? m.created_at,
      };
    })
    .filter((m) => {
      if (parsed.data.entityType !== 'all' && m.entity_type !== parsed.data.entityType) {
        return false;
      }
      if (providerFilter !== 'all' && m.adapter_provider !== providerFilter) {
        return false;
      }
      if (parsed.data.sentiment !== 'all' && m.sentiment !== parsed.data.sentiment) {
        return false;
      }
      if (parsed.data.dateFrom && String(m.created_at) < parsed.data.dateFrom) {
        return false;
      }
      if (parsed.data.dateTo) {
        const bound = parsed.data.dateTo.length === 10 ? `${parsed.data.dateTo}T23:59:59.999Z` : parsed.data.dateTo;
        if (String(m.created_at) > bound) return false;
      }
      if (searchLower) {
        const hay = `${m.entity_name} ${m.evidence_snippet} ${m.prompt_text ?? ''}`.toLowerCase();
        if (!hay.includes(searchLower)) return false;
      }
      return true;
    });

  const brandMentionsCount = mentions.filter((m) => m.entity_type === 'brand').length;
  const competitorMentionsCount = mentions.filter((m) => m.entity_type === 'competitor').length;

  return NextResponse.json(
    {
      mentions,
      summary: {
        totalMentions: mentions.length,
        brandMentionsCount,
        competitorMentionsCount,
      },
    },
    { status: 200 }
  );
}
