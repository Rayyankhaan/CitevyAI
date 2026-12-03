import { Type, type Schema } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { getAiProvider } from '@/src/server/ai/providerRegistry';
import { recordAiUsageAndQuota } from '@/src/server/ai/pricingAndLimiter';
import { AiProviderError, type SupportedAiProviderId } from '@/src/server/ai/types';

export const AEO_SCHEMA_DISCLAIMER =
  'Structured data (such as FAQPage or HowTo JSON-LD) clarifies page semantics for crawlers, but does not guarantee Google rich results or AI answer citations.';

const aeoOpportunityItemSchema = z.object({
  question: z.string().min(8).max(260),
  topic: z.string().min(2).max(80),
  relevant_url: z.string().max(400).nullable(),
  existing_answer_evidence: z.string().max(500).nullable(),
  answer_gap: z.string().min(10).max(500),
  suggested_answer: z.string().min(20).max(900),
  suggested_headings: z.array(z.string().min(3).max(160)).min(1).max(6),
  recommended_schema: z.enum(['FAQPage', 'HowTo', 'QAPage', 'Service', 'Article']),
  confidence: z.number().int().min(30).max(100),
  priority: z.enum(['Critical', 'High', 'Medium', 'Low']),
  supporting_source: z.enum(['crawled_content', 'tracked_prompts', 'knowledge_graph']),
});

const aeoResponseZodSchema = z.object({
  opportunities: z.array(aeoOpportunityItemSchema).min(1).max(12),
});

const aeoGeminiSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    opportunities: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          question: { type: Type.STRING },
          topic: { type: Type.STRING },
          relevant_url: { type: Type.STRING, nullable: true },
          existing_answer_evidence: { type: Type.STRING, nullable: true },
          answer_gap: { type: Type.STRING },
          suggested_answer: { type: Type.STRING },
          suggested_headings: { type: Type.ARRAY, items: { type: Type.STRING } },
          recommended_schema: {
            type: Type.STRING,
            enum: ['FAQPage', 'HowTo', 'QAPage', 'Service', 'Article'],
          },
          confidence: { type: Type.INTEGER },
          priority: { type: Type.STRING, enum: ['Critical', 'High', 'Medium', 'Low'] },
          supporting_source: {
            type: Type.STRING,
            enum: ['crawled_content', 'tracked_prompts', 'knowledge_graph'],
          },
        },
        required: [
          'question',
          'topic',
          'relevant_url',
          'existing_answer_evidence',
          'answer_gap',
          'suggested_answer',
          'suggested_headings',
          'recommended_schema',
          'confidence',
          'priority',
          'supporting_source',
        ],
      },
    },
  },
  required: ['opportunities'],
};

export async function runAeoAnalysis(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  domain: string;
  businessName: string;
  industry: string;
  providerId?: SupportedAiProviderId;
}) {
  const [pagesRes, promptsRes, factsRes, latestJobRes] = await Promise.all([
    params.supabase
      .from('crawled_pages')
      .select('url, title, meta_description, h1_texts, headings_json, schema_types, word_count')
      .eq('website_id', params.websiteId)
      .eq('http_status', 200)
      .order('crawled_at', { ascending: false })
      .limit(20),
    params.supabase
      .from('tracked_prompts')
      .select('prompt_text, topic, intent')
      .eq('website_id', params.websiteId)
      .eq('is_active', true)
      .limit(25),
    params.supabase
      .from('knowledge_facts')
      .select('fact_key, fact_value, source_url, verification_status')
      .eq('website_id', params.websiteId)
      .in('verification_status', ['verified', 'corrected'])
      .limit(25),
    params.supabase
      .from('crawl_jobs')
      .select('id')
      .eq('website_id', params.websiteId)
      .eq('status', 'completed')
      .order('completed_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const pages = pagesRes.data ?? [];
  const prompts = promptsRes.data ?? [];
  const facts = factsRes.data ?? [];

  if (pages.length === 0 && prompts.length === 0) {
    throw new AiProviderError({
      message: 'Run a website crawl in SEO Engine or add tracked prompts in GEO Engine before running AEO analysis.',
      code: 'BAD_REQUEST',
      statusCode: 400,
      provider: params.providerId ?? 'gemini',
    });
  }

  const validUrlSet = new Set(pages.map((p) => String(p.url)));
  const evidenceContext = {
    website: {
      domain: params.domain,
      businessName: params.businessName,
      industry: params.industry,
    },
    crawledPages: pages.map((p) => ({
      url: p.url,
      title: p.title,
      metaDescription: p.meta_description,
      h1: p.h1_texts,
      headings: Array.isArray(p.headings_json) ? p.headings_json.slice(0, 12) : [],
      schemas: p.schema_types,
      wordCount: p.word_count,
    })),
    trackedPrompts: prompts,
    verifiedFacts: facts.map((f) => ({ key: f.fact_key, value: f.fact_value, sourceUrl: f.source_url })),
  };

  const provider = getAiProvider(params.providerId ?? 'gemini');
  const result = await provider.generateStructured({
    systemInstruction: [
      'You are an Answer Engine Optimization (AEO) specialist.',
      'Analyze the provided crawled pages, tracked buyer questions, and verified business facts.',
      'Identify high-value unanswered questions, weak direct answers, and missing FAQ sections.',
      'Only reference URLs that actually appear in crawledPages, or set relevant_url to null if a new page/section is needed.',
      'Do NOT invent statistics, prices, certifications, or claims not supported by verifiedFacts or crawledPages.',
      'Suggested answers must be 40 to 80 words, clear, direct, and factual.',
    ].join(' '),
    prompt: `Produce 4 to 8 prioritized AEO question & direct-answer opportunities grounded strictly in this site evidence:\n${JSON.stringify(evidenceContext)}`,
    responseSchema: aeoGeminiSchema,
    zodSchema: aeoResponseZodSchema,
    thinkingLevel: 'LOW',
  });

  // Replace stale open auto-generated AEO opportunities while keeping drafted/dismissed history
  await params.supabase
    .from('aeo_opportunities')
    .delete()
    .eq('website_id', params.websiteId)
    .eq('status', 'open');

  const crawlJobId = latestJobRes.data?.id ?? null;
  const rowsToInsert = result.data.opportunities.map((item) => ({
    organization_id: params.organizationId,
    website_id: params.websiteId,
    crawl_job_id: crawlJobId,
    question: item.question.trim(),
    topic: item.topic.trim(),
    relevant_url:
      item.relevant_url && validUrlSet.has(item.relevant_url) ? item.relevant_url : null,
    existing_answer_evidence: item.existing_answer_evidence,
    answer_gap: item.answer_gap,
    suggested_answer: item.suggested_answer,
    suggested_headings: item.suggested_headings,
    recommended_schema: item.recommended_schema,
    confidence: item.confidence,
    priority: item.priority,
    supporting_source: item.supporting_source,
    status: 'open',
  }));

  const { data: inserted, error: insertErr } = await params.supabase
    .from('aeo_opportunities')
    .insert(rowsToInsert)
    .select('*')
    .order('created_at', { ascending: false });

  if (insertErr) {
    throw new AiProviderError({
      message: `Failed persisting AEO opportunities: ${insertErr.message}`,
      code: 'UPSTREAM_ERROR',
      statusCode: 500,
      provider: provider.id,
    });
  }

  await recordAiUsageAndQuota({
    supabase: params.supabase,
    organizationId: params.organizationId,
    websiteId: params.websiteId,
    feature: 'aeo_analysis',
    provider: provider.id,
    modelId: result.modelId,
    promptTokens: result.usage.promptTokens,
    completionTokens: result.usage.completionTokens,
    totalTokens: result.usage.totalTokens,
    estimatedCostUsd: result.usage.estimatedCostUsd,
    latencyMs: result.usage.latencyMs,
    status: 'success',
  });

  return {
    opportunities: inserted ?? [],
    schemaDisclaimer: AEO_SCHEMA_DISCLAIMER,
    usage: result.usage,
  };
}

export async function listAeoOpportunities(supabase: SupabaseClient, websiteId: string) {
  const { data, error } = await supabase
    .from('aeo_opportunities')
    .select('*')
    .eq('website_id', websiteId)
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) {
    throw new Error(error.message);
  }

  return {
    opportunities: data ?? [],
    schemaDisclaimer: AEO_SCHEMA_DISCLAIMER,
  };
}
