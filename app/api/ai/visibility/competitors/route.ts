import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { mapDbProviderToAdapterProvider } from '@/src/server/ai/providerRegistry';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { MIN_SAMPLE_OBSERVATIONS } from '@/src/server/geo/visibilityScoring';

const querySchema = z.object({
  websiteId: z.string().uuid('Valid websiteId is required.'),
});

export async function GET(request: NextRequest) {
  const parsed = querySchema.safeParse({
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

  const { supabase, website } = access.ctx;
  const [{ data: competitors }, { data: responses }, { data: citations }] = await Promise.all([
    supabase.from('competitors').select('id, domain').eq('website_id', website.id),
    supabase
      .from('ai_visibility_responses')
      .select('id, prompt_id, prompt_text, topic, provider, analysis_status, brand_mentioned, competitor_mentions_json, sampled_at')
      .eq('website_id', website.id)
      .neq('analysis_status', 'failed')
      .order('sampled_at', { ascending: false })
      .limit(200),
    supabase
      .from('ai_citation_sources')
      .select('response_id, domain, is_user_site, cited_for_brand, cited_competitors')
      .eq('website_id', website.id)
      .limit(400),
  ]);

  const validResponses = responses ?? [];
  const validCount = validResponses.length;
  const sampleSizeStatus =
    validCount >= MIN_SAMPLE_OBSERVATIONS ? 'sufficient' : 'insufficient_data';

  const trackedDomains = (competitors ?? []).map((c) => String(c.domain));
  const compStatsMap = new Map<
    string,
    {
      domain: string;
      mentionsCount: number;
      citationsCount: number;
      sharedPromptIds: Set<string>;
      competitorOnlyPromptIds: Set<string>;
    }
  >();

  for (const domain of trackedDomains) {
    compStatsMap.set(domain, {
      domain,
      mentionsCount: 0,
      citationsCount: 0,
      sharedPromptIds: new Set(),
      competitorOnlyPromptIds: new Set(),
    });
  }

  const citByResponse = new Map<string, typeof citations>();
  for (const c of citations ?? []) {
    if (!c.response_id) continue;
    const arr = citByResponse.get(String(c.response_id)) ?? [];
    arr.push(c);
    citByResponse.set(String(c.response_id), arr);
  }

  const promptComparisons: Array<{
    promptId: string;
    promptText: string;
    topic: string;
    provider: string;
    brandMentioned: boolean;
    competitorsMentioned: string[];
    userSiteCited: boolean;
    observationId: string;
    sampledAt: string;
  }> = [];

  for (const r of validResponses) {
    const respCits = citByResponse.get(String(r.id)) ?? [];
    const userSiteCited = respCits.some((c) => Boolean(c.is_user_site || c.cited_for_brand));
    const mentionedComps = Array.isArray(r.competitor_mentions_json)
      ? (r.competitor_mentions_json as Array<{ domain?: string }>)
          .map((c) => String(c.domain ?? ''))
          .filter(Boolean)
      : [];

    for (const compDomain of mentionedComps) {
      const stat = compStatsMap.get(compDomain) ?? {
        domain: compDomain,
        mentionsCount: 0,
        citationsCount: 0,
        sharedPromptIds: new Set<string>(),
        competitorOnlyPromptIds: new Set<string>(),
      };
      stat.mentionsCount += 1;
      if (r.brand_mentioned) {
        stat.sharedPromptIds.add(String(r.prompt_id));
      } else {
        stat.competitorOnlyPromptIds.add(String(r.prompt_id));
      }
      compStatsMap.set(compDomain, stat);
    }

    for (const cit of respCits) {
      for (const compDomain of cit.cited_competitors ?? []) {
        const stat = compStatsMap.get(String(compDomain));
        if (stat) stat.citationsCount += 1;
      }
    }

    promptComparisons.push({
      promptId: String(r.prompt_id),
      promptText: String(r.prompt_text),
      topic: String(r.topic ?? 'General'),
      provider: mapDbProviderToAdapterProvider(String(r.provider)),
      brandMentioned: Boolean(r.brand_mentioned),
      competitorsMentioned: mentionedComps,
      userSiteCited,
      observationId: String(r.id),
      sampledAt: String(r.sampled_at),
    });
  }

  const brandMentionsTotal = validResponses.filter((r) => r.brand_mentioned).length;
  const competitorLeaderboard = Array.from(compStatsMap.values()).map((c) => ({
    domain: c.domain,
    mentionsCount: c.mentionsCount,
    citationsCount: c.citationsCount,
    mentionRate: validCount > 0 ? Number(((c.mentionsCount / validCount) * 100).toFixed(1)) : 0,
    sharedPromptsCount: c.sharedPromptIds.size,
    competitorOnlyPromptsCount: c.competitorOnlyPromptIds.size,
  }));

  return NextResponse.json(
    {
      sampleSizeStatus,
      validObservationsCount: validCount,
      minSampleThreshold: MIN_SAMPLE_OBSERVATIONS,
      brandSummary: {
        domain: website.domain,
        businessName: website.business_name,
        mentionsCount: brandMentionsTotal,
        mentionRate: validCount > 0 ? Number(((brandMentionsTotal / validCount) * 100).toFixed(1)) : null,
      },
      competitorLeaderboard,
      promptComparisons: promptComparisons.slice(0, 50),
    },
    { status: 200 }
  );
}
