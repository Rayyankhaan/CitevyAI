import { Type, type Schema } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { getAiProvider } from '@/src/server/ai/providerRegistry';
import { recordAiUsageAndQuota } from '@/src/server/ai/pricingAndLimiter';
import { AiProviderError, type SupportedAiProviderId } from '@/src/server/ai/types';

const aioRecommendationItemSchema = z.object({
  engine: z.enum(['SEO', 'AEO', 'GEO', 'Local', 'AIO']),
  title: z.string().min(6).max(160),
  problem: z.string().min(10).max(400),
  summary: z.string().min(12).max(500),
  evidence: z.array(z.string().min(5).max(300)).min(1).max(6),
  impact_category: z.enum([
    'ai_visibility',
    'technical_indexability',
    'answer_readiness',
    'citation_coverage',
    'ai_crawler_access',
    'knowledge_consistency',
  ]),
  priority: z.enum(['Critical', 'High', 'Medium', 'Low']),
  confidence: z.number().int().min(30).max(100),
  effort: z.enum(['Low', 'Medium', 'High']),
  suggested_action: z.string().min(10).max(500),
  relevant_url: z.string().max(400).nullable(),
  supporting_analysis: z.string().min(10).max(600),
  source_modules: z
    .array(z.enum(['seo_findings', 'crawler_auditor', 'ai_visibility', 'citations', 'aeo_opportunities']))
    .min(1)
    .max(5),
});

const aioResponseZodSchema = z.object({
  recommendations: z.array(aioRecommendationItemSchema).min(1).max(10),
});

const aioGeminiSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    recommendations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          engine: { type: Type.STRING, enum: ['SEO', 'AEO', 'GEO', 'Local', 'AIO'] },
          title: { type: Type.STRING },
          problem: { type: Type.STRING },
          summary: { type: Type.STRING },
          evidence: { type: Type.ARRAY, items: { type: Type.STRING } },
          impact_category: {
            type: Type.STRING,
            enum: [
              'ai_visibility',
              'technical_indexability',
              'answer_readiness',
              'citation_coverage',
              'ai_crawler_access',
              'knowledge_consistency',
            ],
          },
          priority: { type: Type.STRING, enum: ['Critical', 'High', 'Medium', 'Low'] },
          confidence: { type: Type.INTEGER },
          effort: { type: Type.STRING, enum: ['Low', 'Medium', 'High'] },
          suggested_action: { type: Type.STRING },
          relevant_url: { type: Type.STRING, nullable: true },
          supporting_analysis: { type: Type.STRING },
          source_modules: {
            type: Type.ARRAY,
            items: {
              type: Type.STRING,
              enum: ['seo_findings', 'crawler_auditor', 'ai_visibility', 'citations', 'aeo_opportunities'],
            },
          },
        },
        required: [
          'engine',
          'title',
          'problem',
          'summary',
          'evidence',
          'impact_category',
          'priority',
          'confidence',
          'effort',
          'suggested_action',
          'relevant_url',
          'supporting_analysis',
          'source_modules',
        ],
      },
    },
  },
  required: ['recommendations'],
};

const IMPACT_CATEGORY_LABEL: Record<string, string> = {
  ai_visibility: 'AI Visibility & Brand Presence',
  technical_indexability: 'Crawlability & Technical Indexation',
  answer_readiness: 'Answer Engine Readiness',
  citation_coverage: 'Third-Party Citation Coverage',
  ai_crawler_access: 'AI Crawler Access Governance',
  knowledge_consistency: 'Verified Business Knowledge Graph',
};

export async function generateAioRecommendations(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  domain: string;
  businessName: string;
  providerId?: SupportedAiProviderId;
}) {
  const [findingsRes, crawlerRes, visibilityRes, citationsRes, aeoRes] = await Promise.all([
    params.supabase
      .from('seo_findings')
      .select('id, rule_id, severity, category, title, affected_url, recommended_fix, status')
      .eq('website_id', params.websiteId)
      .in('status', ['open', 'queued'])
      .order('detected_at', { ascending: false })
      .limit(20),
    params.supabase
      .from('crawler_policies')
      .select('bot_name, vendor, policy_status, bot_category, explanation')
      .eq('website_id', params.websiteId)
      .limit(15),
    params.supabase
      .from('ai_visibility_responses')
      .select('prompt_text, topic, brand_mentioned, sentiment, competitor_mentions_json, analysis_status')
      .eq('website_id', params.websiteId)
      .neq('analysis_status', 'failed')
      .order('sampled_at', { ascending: false })
      .limit(20),
    params.supabase
      .from('ai_citation_sources')
      .select('domain, provenance_type, source_type, citation_count, cited_for_brand, cited_competitors')
      .eq('website_id', params.websiteId)
      .limit(30),
    params.supabase
      .from('aeo_opportunities')
      .select('question, topic, relevant_url, answer_gap, priority, status')
      .eq('website_id', params.websiteId)
      .eq('status', 'open')
      .limit(15),
  ]);

  const findings = findingsRes.data ?? [];
  const crawlerPolicies = crawlerRes.data ?? [];
  const visibilityResponses = visibilityRes.data ?? [];
  const citations = citationsRes.data ?? [];
  const aeoOpportunities = aeoRes.data ?? [];

  if (
    findings.length === 0 &&
    crawlerPolicies.length === 0 &&
    visibilityResponses.length === 0 &&
    aeoOpportunities.length === 0
  ) {
    throw new AiProviderError({
      message: 'No live SEO crawl findings, crawler audits, AI visibility runs, or AEO opportunities exist yet for this site.',
      code: 'BAD_REQUEST',
      statusCode: 400,
      provider: params.providerId ?? 'gemini',
    });
  }

  const evidenceContext = {
    website: { domain: params.domain, businessName: params.businessName },
    openSeoFindings: findings,
    aiCrawlerPolicies: crawlerPolicies,
    sampledAiVisibility: visibilityResponses,
    citationSources: citations,
    aeoOpportunities,
  };

  const provider = getAiProvider(params.providerId ?? 'gemini');
  const structured = await provider.generateStructured({
    systemInstruction: [
      'You are the RankPilot AIO cross-engine strategist combining technical SEO, AI crawler access, GEO visibility, citations, and AEO opportunities.',
      'Generate prioritized, deduplicated, evidence-backed recommendations.',
      'CRITICAL: Never fabricate traffic lift percentages, revenue estimates, or fake metrics. Only cite evidence actually present in the supplied JSON.',
      'Prioritize cross-engine leverage (for example, blocked AI crawlers + low brand mention rate, or missing FAQ/direct answers on core pages).',
    ].join(' '),
    prompt: `Synthesize up to 7 high-signal AIO cross-engine recommendations from this live workspace evidence:\n${JSON.stringify(evidenceContext)}`,
    responseSchema: aioGeminiSchema,
    zodSchema: aioResponseZodSchema,
    thinkingLevel: 'LOW',
  });

  // Remove prior pending AIO-synthesized recommendations to prevent duplicates while keeping approved/dismissed
  await params.supabase
    .from('recommendations')
    .delete()
    .eq('website_id', params.websiteId)
    .eq('engine', 'AIO')
    .eq('status', 'pending');

  const rows = structured.data.recommendations.map((rec) => ({
    organization_id: params.organizationId,
    website_id: params.websiteId,
    engine: rec.engine,
    title: rec.title,
    problem: rec.problem,
    summary: rec.summary,
    evidence: rec.evidence,
    severity: rec.priority,
    priority: rec.priority,
    impact_category: rec.impact_category,
    estimated_impact: IMPACT_CATEGORY_LABEL[rec.impact_category] ?? rec.impact_category,
    estimated_uplift: IMPACT_CATEGORY_LABEL[rec.impact_category] ?? rec.impact_category,
    confidence: rec.confidence,
    effort: rec.effort,
    suggested_action: rec.suggested_action,
    implementation_guidance: rec.supporting_analysis,
    relevant_url: rec.relevant_url,
    supporting_analysis: rec.supporting_analysis,
    source_modules: rec.source_modules,
    status: 'pending',
  }));

  const { data: inserted, error: insertErr } = await params.supabase
    .from('recommendations')
    .insert(rows)
    .select('*')
    .order('created_at', { ascending: false });

  if (insertErr) {
    throw new AiProviderError({
      message: `Failed saving AIO recommendations: ${insertErr.message}`,
      code: 'UPSTREAM_ERROR',
      statusCode: 500,
      provider: provider.id,
    });
  }

  await recordAiUsageAndQuota({
    supabase: params.supabase,
    organizationId: params.organizationId,
    websiteId: params.websiteId,
    feature: 'aio_synthesis',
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
    recommendations: inserted ?? [],
    usage: structured.usage,
  };
}

export async function listAllRecommendations(supabase: SupabaseClient, websiteId: string) {
  const { data, error } = await supabase
    .from('recommendations')
    .select('*')
    .eq('website_id', websiteId)
    .order('created_at', { ascending: false })
    .limit(60);

  if (error) throw new Error(error.message);
  return data ?? [];
}
