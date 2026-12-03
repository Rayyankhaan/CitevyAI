import { Type, type Schema } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { getAiProvider } from '@/src/server/ai/providerRegistry';
import { recordAiUsageAndQuota } from '@/src/server/ai/pricingAndLimiter';
import type { SupportedAiProviderId } from '@/src/server/ai/types';
import { computeBrandMentionRate } from './mentionAnalyzer';

const geoInsightsSchema = z.object({
  brandPositioningSummary: z.string().min(10).max(1200),
  missingBusinessInfo: z.array(z.string().min(4).max(300)).max(8),
  contentGaps: z.array(z.string().min(4).max(300)).max(8),
  actionableNextSteps: z.array(z.string().min(4).max(300)).max(6),
});

const geoInsightsResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    brandPositioningSummary: { type: Type.STRING },
    missingBusinessInfo: { type: Type.ARRAY, items: { type: Type.STRING } },
    contentGaps: { type: Type.ARRAY, items: { type: Type.STRING } },
    actionableNextSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ['brandPositioningSummary', 'missingBusinessInfo', 'contentGaps', 'actionableNextSteps'],
};

export type GeoDiagnosticInsights = z.infer<typeof geoInsightsSchema>;

export async function buildGeoOverview(supabase: SupabaseClient, websiteId: string) {
  const [runsRes, responsesRes, citationsRes, promptsRes, competitorsRes] = await Promise.all([
    supabase
      .from('ai_visibility_runs')
      .select(
        'id, provider, model_id, status, country, language, grounding_enabled, total_prompts, completed_prompts, failed_prompts, brand_mention_rate, methodology_version, summary_json, error_message, started_at, completed_at, run_at'
      )
      .eq('website_id', websiteId)
      .order('run_at', { ascending: false })
      .limit(20),
    supabase
      .from('ai_visibility_responses')
      .select(
        'id, run_id, prompt_id, prompt_text, topic, country, language, provider, model_id, grounding_used, raw_response, analysis_status, brand_mentioned, brand_position_rank, brand_context, sentiment, competitor_mentions_json, urls_extracted, grounded_sources_json, evidence_snippets, error_message, methodology_version, sampled_at'
      )
      .eq('website_id', websiteId)
      .order('sampled_at', { ascending: false })
      .limit(80),
    supabase
      .from('ai_citation_sources')
      .select('id, domain, provenance_type, source_type, citation_count, cited_for_brand, cited_competitors')
      .eq('website_id', websiteId)
      .limit(200),
    supabase
      .from('tracked_prompts')
      .select('id, prompt_text, topic, intent, country, language, is_active, group_id')
      .eq('website_id', websiteId)
      .order('created_at', { ascending: false }),
    supabase
      .from('competitors')
      .select('domain')
      .eq('website_id', websiteId),
  ]);

  const runs = runsRes.data ?? [];
  const responses = responsesRes.data ?? [];
  const citations = citationsRes.data ?? [];
  const prompts = promptsRes.data ?? [];
  const trackedCompetitors = (competitorsRes.data ?? []).map((c) => String(c.domain));

  const latestRun = runs[0] ?? null;
  const latestRunResponses = latestRun
    ? responses.filter((r) => r.run_id === latestRun.id)
    : [];

  const activeResponses = latestRunResponses.length > 0 ? latestRunResponses : responses;
  const brandMentionRate =
    latestRun && typeof latestRun.brand_mention_rate === 'number'
      ? Number(latestRun.brand_mention_rate)
      : computeBrandMentionRate(
          activeResponses.map((r) => ({
            analysis_status: String(r.analysis_status ?? 'completed'),
            brand_mentioned: Boolean(r.brand_mentioned),
          }))
        );

  // Topic-level visibility
  const topicBuckets = new Map<
    string,
    { topic: string; total: number; mentioned: number; absent: number }
  >();
  for (const resp of activeResponses) {
    if (resp.analysis_status === 'failed') continue;
    const topic = String(resp.topic || 'General');
    const bucket = topicBuckets.get(topic) ?? { topic, total: 0, mentioned: 0, absent: 0 };
    bucket.total += 1;
    if (resp.brand_mentioned) bucket.mentioned += 1;
    else bucket.absent += 1;
    topicBuckets.set(topic, bucket);
  }

  const topicVisibility = Array.from(topicBuckets.values()).map((t) => ({
    topic: t.topic,
    sampledResponses: t.total,
    brandMentions: t.mentioned,
    mentionRate: t.total > 0 ? Number(((t.mentioned / t.total) * 100).toFixed(1)) : 0,
  }));

  // Competitor comparison across sampled responses
  const compMap = new Map<string, { domain: string; mentions: number; responseCount: number }>();
  for (const domain of trackedCompetitors) {
    compMap.set(domain, { domain, mentions: 0, responseCount: activeResponses.length });
  }
  for (const resp of activeResponses) {
    const comps = Array.isArray(resp.competitor_mentions_json)
      ? (resp.competitor_mentions_json as Array<{ domain?: string; mentionCount?: number }>)
      : [];
    for (const c of comps) {
      if (!c.domain) continue;
      const cur = compMap.get(c.domain) ?? {
        domain: c.domain,
        mentions: 0,
        responseCount: activeResponses.length,
      };
      cur.mentions += 1;
      compMap.set(c.domain, cur);
    }
  }

  const competitorComparison = Array.from(compMap.values()).map((c) => ({
    domain: c.domain,
    responsesWithMention: c.mentions,
    totalSampled: c.responseCount,
    mentionRate:
      c.responseCount > 0 ? Number(((c.mentions / c.responseCount) * 100).toFixed(1)) : 0,
  }));

  // Absent-brand repeated questions
  const absentCounts = new Map<string, { promptText: string; topic: string; absentCount: number }>();
  for (const resp of responses) {
    if (resp.analysis_status === 'failed' || resp.brand_mentioned) continue;
    const key = String(resp.prompt_text);
    const cur = absentCounts.get(key) ?? {
      promptText: key,
      topic: String(resp.topic || 'General'),
      absentCount: 0,
    };
    cur.absentCount += 1;
    absentCounts.set(key, cur);
  }

  const absentBrandPrompts = Array.from(absentCounts.values())
    .sort((a, b) => b.absentCount - a.absentCount)
    .slice(0, 12);

  // Citation frequency summary by provenance
  const groundedSourcesCount = citations.filter(
    (c) => c.provenance_type === 'grounded_provider_source'
  ).length;
  const responseUrlCount = citations.filter(
    (c) => c.provenance_type === 'model_response_url'
  ).length;

  return {
    latestRun,
    runs,
    brandMentionRate,
    topicVisibility,
    competitorComparison,
    absentBrandPrompts,
    prompts,
    responses: activeResponses,
    citationSummary: {
      totalRecords: citations.length,
      groundedSourcesCount,
      responseUrlCount,
    },
    latestDiagnostics: (latestRun?.summary_json ?? null) as GeoDiagnosticInsights | null,
  };
}

export async function runDeepGeoDiagnosticAnalysis(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  domain: string;
  businessName: string;
  providerId?: SupportedAiProviderId;
}): Promise<{ runId: string | null; diagnostics: GeoDiagnosticInsights }> {
  const overview = await buildGeoOverview(params.supabase, params.websiteId);
  const completedResponses = overview.responses.filter((r) => r.analysis_status !== 'failed');

  if (completedResponses.length === 0) {
    throw new Error('Run at least one completed AI Visibility sampling batch before running GEO diagnostic synthesis.');
  }

  const [{ data: crawledPages }, { data: knowledgeFacts }] = await Promise.all([
    params.supabase
      .from('crawled_pages')
      .select('url, title, meta_description, h1_texts, schema_types')
      .eq('website_id', params.websiteId)
      .eq('http_status', 200)
      .limit(15),
    params.supabase
      .from('knowledge_facts')
      .select('fact_key, fact_value, verification_status')
      .eq('website_id', params.websiteId)
      .in('verification_status', ['verified', 'corrected'])
      .limit(20),
  ]);

  const evidencePayload = {
    business: {
      name: params.businessName,
      domain: params.domain,
      observedMentionRatePct: overview.brandMentionRate,
    },
    topicVisibility: overview.topicVisibility,
    competitorComparison: overview.competitorComparison,
    sampledResponses: completedResponses.slice(0, 12).map((r) => ({
      prompt: r.prompt_text,
      topic: r.topic,
      brandMentioned: r.brand_mentioned,
      sentiment: r.sentiment,
      brandContext: r.brand_context,
      competitorsDetected: r.competitor_mentions_json,
    })),
    absentPrompts: overview.absentBrandPrompts.slice(0, 8),
    crawledPagesSample: (crawledPages ?? []).map((p) => ({
      url: p.url,
      title: p.title,
      h1: p.h1_texts,
      schemas: p.schema_types,
    })),
    verifiedBusinessFacts: (knowledgeFacts ?? []).map((f) => ({
      key: f.fact_key,
      value: f.fact_value,
    })),
  };

  const provider = getAiProvider(params.providerId ?? 'gemini');
  const structured = await provider.generateStructured<GeoDiagnosticInsights>({
    systemInstruction:
      'You are an AI Search / GEO analyst. Analyze ONLY the supplied empirical sampling data, crawled pages, and verified business facts. Never invent traffic percentages, search share, or external rankings.',
    prompt: `Analyze these sampled AI visibility results and verified website context for ${params.businessName} (${params.domain}). Identify how the brand is currently positioned in sampled outputs, what verified business details are missing or unclear, what content gaps exist, and concrete next steps.\n\nEvidence JSON:\n${JSON.stringify(evidencePayload)}`,
    responseSchema: geoInsightsResponseSchema,
    zodSchema: geoInsightsSchema,
    thinkingLevel: 'LOW',
  });

  if (overview.latestRun?.id) {
    await params.supabase
      .from('ai_visibility_runs')
      .update({ summary_json: structured.data })
      .eq('id', overview.latestRun.id);
  }

  await recordAiUsageAndQuota({
    supabase: params.supabase,
    organizationId: params.organizationId,
    websiteId: params.websiteId,
    feature: 'geo_analysis',
    provider: provider.id,
    modelId: structured.modelId,
    promptTokens: structured.usage.promptTokens,
    completionTokens: structured.usage.completionTokens,
    totalTokens: structured.usage.totalTokens,
    estimatedCostUsd: structured.usage.estimatedCostUsd,
    latencyMs: structured.usage.latencyMs,
    status: 'success',
  });

  return {
    runId: overview.latestRun?.id ?? null,
    diagnostics: structured.data,
  };
}
