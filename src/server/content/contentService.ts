import { Type, type Schema } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { getAiProvider } from '@/src/server/ai/providerRegistry';
import { assertOrgMonthlyAiQuota, recordAiUsageAndQuota } from '@/src/server/ai/pricingAndLimiter';
import { AiProviderError, type SupportedAiProviderId } from '@/src/server/ai/types';

export type ContentFormatOption =
  | 'FAQPage Schema'
  | 'AEO Direct Answer'
  | 'SEO Page Brief'
  | 'SEO Article'
  | 'Landing Page Copy'
  | 'Landing Page Optimization'
  | 'Product Description'
  | 'FAQ Block'
  | 'Meta Tags'
  | 'Content Refresh';

const generatedContentZodSchema = z.object({
  title: z.string().min(4).max(160),
  metaTitle: z.string().min(4).max(80),
  metaDescription: z.string().min(20).max(175),
  bodyMarkdown: z.string().min(60).max(15000),
  suggestedHeadings: z.array(z.string().min(2).max(160)).min(1).max(12),
  internalLinkTargets: z.array(z.string().min(3).max(300)).max(8),
  recommendedSchemaType: z.string().min(2).max(80),
  recommendedJsonLdSnippet: z.string().max(4000).optional(),
  aeoReadinessScore: z.number().int().min(30).max(100),
  usedVerifiedFactKeys: z.array(z.string()).max(15),
});

const generatedContentGeminiSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    metaTitle: { type: Type.STRING },
    metaDescription: { type: Type.STRING },
    bodyMarkdown: { type: Type.STRING },
    suggestedHeadings: { type: Type.ARRAY, items: { type: Type.STRING } },
    internalLinkTargets: { type: Type.ARRAY, items: { type: Type.STRING } },
    recommendedSchemaType: { type: Type.STRING },
    recommendedJsonLdSnippet: { type: Type.STRING },
    aeoReadinessScore: { type: Type.INTEGER },
    usedVerifiedFactKeys: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: [
    'title',
    'metaTitle',
    'metaDescription',
    'bodyMarkdown',
    'suggestedHeadings',
    'internalLinkTargets',
    'recommendedSchemaType',
    'aeoReadinessScore',
    'usedVerifiedFactKeys',
  ],
};

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export async function generateAndSaveContentDraft(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  userId: string;
  planId: string;
  promptsLimit: number;
  domain: string;
  businessName: string;
  industry: string;
  topic: string;
  format: ContentFormatOption;
  targetUrl: string;
  targetKeyword?: string;
  searchIntent?: string;
  instructions?: string;
  existingContent?: string;
  providerId?: SupportedAiProviderId;
}) {
  await assertOrgMonthlyAiQuota({
    supabase: params.supabase,
    organizationId: params.organizationId,
    planId: params.planId,
    promptsLimit: params.promptsLimit,
    metric: 'content_generations',
    requestedUnits: 1,
    provider: params.providerId ?? 'gemini',
  });

  const [pagesRes, factsRes, aeoRes, keywordsRes, pageMapsRes, competitorCmpRes] = await Promise.all([
    params.supabase
      .from('crawled_pages')
      .select('url, title, meta_description, h1_texts')
      .eq('website_id', params.websiteId)
      .eq('http_status', 200)
      .limit(18),
    params.supabase
      .from('knowledge_facts')
      .select('fact_key, fact_value, source_url, verification_status')
      .eq('website_id', params.websiteId)
      .in('verification_status', ['verified', 'corrected'])
      .limit(30),
    params.supabase
      .from('aeo_opportunities')
      .select('question, suggested_answer, relevant_url')
      .eq('website_id', params.websiteId)
      .eq('status', 'open')
      .limit(8),
    params.supabase
      .from('keyword_research_records')
      .select('keyword, search_intent, monthly_volume, priority_score')
      .eq('website_id', params.websiteId)
      .order('priority_score', { ascending: false })
      .limit(12),
    params.supabase
      .from('seo_page_maps')
      .select('page_url, primary_query, supporting_queries_json')
      .eq('website_id', params.websiteId)
      .limit(10),
    params.supabase
      .from('competitor_comparisons')
      .select('competitor_domain, extracted_topics_json, gaps_json, compared_at')
      .eq('website_id', params.websiteId)
      .order('compared_at', { ascending: false })
      .limit(3),
  ]);

  const crawledPages = pagesRes.data ?? [];
  const verifiedFacts = factsRes.data ?? [];
  const aeoQuestions = aeoRes.data ?? [];
  const keywordStrategy = keywordsRes.data ?? [];
  const mappedPages = pageMapsRes.data ?? [];
  const competitorComparisons = (competitorCmpRes.data ?? []).map((c) => ({
    competitorDomain: c.competitor_domain,
    topics: Array.isArray(c.extracted_topics_json) ? c.extracted_topics_json.slice(0, 6) : [],
    gaps: Array.isArray(c.gaps_json)
      ? c.gaps_json.slice(0, 4).map((g: Record<string, unknown>) => ({
          title: g.title,
          category: g.category,
          suggestedTopic: g.suggestedTopic,
        }))
      : [],
  }));

  const groundingContext = {
    business: {
      name: params.businessName,
      domain: params.domain,
      industry: params.industry,
    },
    verifiedKnowledgeFacts: verifiedFacts.map((f) => ({
      key: f.fact_key,
      value: f.fact_value,
      sourceUrl: f.source_url,
    })),
    availableInternalUrls: crawledPages.map((p) => ({
      url: p.url,
      title: p.title,
      h1: Array.isArray(p.h1_texts) ? p.h1_texts[0] ?? null : null,
    })),
    openAeoQuestions: aeoQuestions,
    keywordStrategy,
    mappedPages,
    competitorContentGaps: competitorComparisons,
  };

  const provider = getAiProvider(params.providerId ?? 'gemini');
  const structured = await provider.generateStructured({
    systemInstruction: [
      'You are a senior SEO, AEO, and GEO content strategist for Citevy AI.',
      'Generate clear, accurate, structured marketing/editorial content grounded ONLY in the supplied verifiedKnowledgeFacts, availableInternalUrls, keywordStrategy, and competitorContentGaps.',
      'CRITICAL: Never fabricate pricing, statistics, certifications, testimonials, or internal URLs that are not in verifiedKnowledgeFacts or availableInternalUrls.',
      'If a factual detail is missing from verifiedKnowledgeFacts, write cleanly around verified facts or insert a clear [VERIFY: detail] bracket placeholder rather than guessing.',
      'Format bodyMarkdown cleanly with markdown headings, concise answer-first paragraphs, and internal link suggestions only from availableInternalUrls.',
      'Also specify recommendedSchemaType (e.g., FAQPage, Article, Product, LocalBusiness, HowTo) and a clean recommendedJsonLdSnippet using verified facts or clear [VERIFY: ...] placeholders.',
    ].join(' '),
    prompt: [
      `Content Format: ${params.format}`,
      `Topic: ${params.topic}`,
      `Target URL: ${params.targetUrl}`,
      params.targetKeyword ? `Target Keyword: ${params.targetKeyword}` : '',
      params.searchIntent ? `Search Intent: ${params.searchIntent}` : '',
      params.instructions ? `Additional Brief Instructions: ${params.instructions}` : '',
      params.existingContent ? `Existing Copy to Refresh:\n${params.existingContent.slice(0, 4000)}` : '',
      `Verified Grounding Context:\n${JSON.stringify(groundingContext)}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
    responseSchema: generatedContentGeminiSchema,
    zodSchema: generatedContentZodSchema,
    thinkingLevel: 'LOW',
  });

  const data = structured.data;
  const wordCount = countWords(data.bodyMarkdown);
  const metadataJson = {
    metaTitle: data.metaTitle,
    metaDescription: data.metaDescription,
    suggestedHeadings: data.suggestedHeadings,
    internalLinkTargets: data.internalLinkTargets,
    usedVerifiedFactKeys: data.usedVerifiedFactKeys,
    recommendedSchemaType: data.recommendedSchemaType,
    recommendedJsonLdSnippet: data.recommendedJsonLdSnippet ?? '',
  };

  const { data: draft, error: draftErr } = await params.supabase
    .from('content_drafts')
    .insert({
      organization_id: params.organizationId,
      website_id: params.websiteId,
      created_by: params.userId,
      title: data.title,
      topic: params.topic,
      target_topic: params.topic,
      target_keyword: params.targetKeyword ?? null,
      search_intent: params.searchIntent ?? 'Informational',
      format: params.format,
      content_type: params.format.toLowerCase().replace(/\s+/g, '_'),
      target_url: params.targetUrl,
      body: data.bodyMarkdown,
      aeo_score: data.aeoReadinessScore,
      word_count: wordCount,
      ai_provider: provider.id,
      model_id: structured.modelId,
      metadata_json: metadataJson,
      status: 'draft',
      current_version: 1,
    })
    .select('*')
    .single();

  if (draftErr || !draft) {
    throw new AiProviderError({
      message: `Failed saving content draft: ${draftErr?.message ?? 'Unknown error'}`,
      code: 'UPSTREAM_ERROR',
      statusCode: 500,
      provider: provider.id,
    });
  }

  await params.supabase.from('content_versions').insert({
    organization_id: params.organizationId,
    draft_id: draft.id,
    version_number: 1,
    title: data.title,
    body: data.bodyMarkdown,
    metadata_json: metadataJson,
    ai_provider: provider.id,
    model_id: structured.modelId,
    change_note: `Initial AI generation (${params.format})`,
    created_by: params.userId,
  });

  await recordAiUsageAndQuota({
    supabase: params.supabase,
    organizationId: params.organizationId,
    websiteId: params.websiteId,
    feature: 'content_generation',
    provider: provider.id,
    modelId: structured.modelId,
    promptTokens: structured.usage.promptTokens,
    completionTokens: structured.usage.completionTokens,
    totalTokens: structured.usage.totalTokens,
    estimatedCostUsd: structured.usage.estimatedCostUsd,
    latencyMs: structured.usage.latencyMs,
    status: 'success',
    quotaMetric: 'content_generations',
    quotaUnits: 1,
  });

  return {
    draft,
    usage: structured.usage,
  };
}

export async function listContentDrafts(supabase: SupabaseClient, websiteId: string) {
  const { data, error } = await supabase
    .from('content_drafts')
    .select('*')
    .eq('website_id', websiteId)
    .order('updated_at', { ascending: false })
    .limit(50);

  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function getContentDraftWithVersions(supabase: SupabaseClient, draftId: string) {
  const [{ data: draft, error: dErr }, { data: versions, error: vErr }] = await Promise.all([
    supabase.from('content_drafts').select('*').eq('id', draftId).maybeSingle(),
    supabase
      .from('content_versions')
      .select('*')
      .eq('draft_id', draftId)
      .order('version_number', { ascending: false }),
  ]);

  if (dErr) throw new Error(dErr.message);
  if (vErr) throw new Error(vErr.message);
  return { draft, versions: versions ?? [] };
}

export async function updateContentDraft(params: {
  supabase: SupabaseClient;
  draftId: string;
  userId: string;
  title?: string;
  body?: string;
  targetUrl?: string;
  status?: 'draft' | 'approved' | 'archived';
  metadataJson?: Record<string, unknown>;
  changeNote?: string;
}) {
  const { data: existing, error: fetchErr } = await params.supabase
    .from('content_drafts')
    .select('*')
    .eq('id', params.draftId)
    .maybeSingle();

  if (fetchErr || !existing) {
    throw new Error('Content draft not found.');
  }

  const nextTitle = params.title !== undefined ? params.title.trim() : String(existing.title);
  const nextBody = params.body !== undefined ? params.body : String(existing.body);
  const contentChanged = nextTitle !== existing.title || nextBody !== existing.body;
  const nextVersion = contentChanged ? Number(existing.current_version ?? 1) + 1 : Number(existing.current_version ?? 1);

  const { data: updated, error: updateErr } = await params.supabase
    .from('content_drafts')
    .update({
      title: nextTitle,
      body: nextBody,
      word_count: countWords(nextBody),
      ...(params.targetUrl !== undefined ? { target_url: params.targetUrl } : {}),
      ...(params.status !== undefined ? { status: params.status } : {}),
      ...(params.metadataJson !== undefined ? { metadata_json: params.metadataJson } : {}),
      current_version: nextVersion,
    })
    .eq('id', params.draftId)
    .select('*')
    .single();

  if (updateErr || !updated) {
    throw new Error(updateErr?.message ?? 'Failed updating draft.');
  }

  if (contentChanged) {
    await params.supabase.from('content_versions').insert({
      organization_id: existing.organization_id,
      draft_id: params.draftId,
      version_number: nextVersion,
      title: nextTitle,
      body: nextBody,
      metadata_json: params.metadataJson ?? existing.metadata_json ?? {},
      ai_provider: existing.ai_provider ?? 'gemini',
      model_id: existing.model_id ?? 'gemini-4-hydrogen',
      change_note: params.changeNote?.trim() || 'Manual editor revision',
      created_by: params.userId,
    });
  }

  return updated;
}

export async function duplicateContentDraft(params: {
  supabase: SupabaseClient;
  draftId: string;
  userId: string;
}) {
  const { data: existing, error: fetchErr } = await params.supabase
    .from('content_drafts')
    .select('*')
    .eq('id', params.draftId)
    .maybeSingle();

  if (fetchErr || !existing) {
    throw new Error('Content draft not found.');
  }

  const copyTitle = `${existing.title} (Copy)`;
  const { data: created, error: insertErr } = await params.supabase
    .from('content_drafts')
    .insert({
      organization_id: existing.organization_id,
      website_id: existing.website_id,
      created_by: params.userId,
      title: copyTitle,
      topic: existing.topic,
      target_topic: existing.target_topic,
      target_keyword: existing.target_keyword,
      search_intent: existing.search_intent,
      format: existing.format,
      content_type: existing.content_type,
      target_url: existing.target_url,
      body: existing.body,
      aeo_score: existing.aeo_score,
      word_count: existing.word_count,
      ai_provider: existing.ai_provider,
      model_id: existing.model_id,
      metadata_json: existing.metadata_json ?? {},
      status: 'draft',
      current_version: 1,
    })
    .select('*')
    .single();

  if (insertErr || !created) {
    throw new Error(insertErr?.message ?? 'Failed duplicating draft.');
  }

  await params.supabase.from('content_versions').insert({
    organization_id: existing.organization_id,
    draft_id: created.id,
    version_number: 1,
    title: copyTitle,
    body: existing.body,
    metadata_json: existing.metadata_json ?? {},
    ai_provider: existing.ai_provider ?? 'gemini',
    model_id: existing.model_id ?? 'gemini-4-hydrogen',
    change_note: `Duplicated from draft ${existing.id}`,
    created_by: params.userId,
  });

  return created;
}
