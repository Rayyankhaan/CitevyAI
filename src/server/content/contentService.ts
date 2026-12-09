import { Type, type Schema } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { getAiProvider } from '@/src/server/ai/providerRegistry';
import { assertOrgMonthlyAiQuota, recordAiUsageAndQuota } from '@/src/server/ai/pricingAndLimiter';
import { AiProviderError, type SupportedAiProviderId } from '@/src/server/ai/types';
import type { ContentDraftWorkflowStatus, ContentFormatType } from '@/src/types/rankpilot';

export type ContentFormatOption = ContentFormatType;

export type ContentAiActionOption =
  | 'generate'
  | 'rewrite_section'
  | 'expand'
  | 'shorten'
  | 'improve_readability'
  | 'improve_coverage'
  | 'optimize_intent'
  | 'generate_faqs'
  | 'generate_metadata';

const generatedContentZodSchema = z.object({
  title: z.string().min(4).max(180),
  metaTitle: z.string().min(4).max(90),
  metaDescription: z.string().min(20).max(200),
  bodyMarkdown: z.string().min(40).max(35000),
  suggestedHeadings: z.array(z.string().min(2).max(180)).min(1).max(16),
  internalLinkTargets: z.array(z.string().min(1).max(300)).max(10),
  recommendedSchemaType: z.string().min(2).max(80),
  recommendedJsonLdSnippet: z.string().max(4000).optional(),
  aeoReadinessScore: z.number().int().min(20).max(100),
  usedVerifiedFactKeys: z.array(z.string()).max(20),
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

export function computeReadingTimeMinutes(text: string): number {
  const words = countWords(text);
  if (words === 0) return 0;
  return Math.max(1, Math.ceil(words / 220));
}

const ACTION_INSTRUCTIONS: Record<ContentAiActionOption, string> = {
  generate: 'Write a complete, publish-ready draft aligned with the topic, brief, and target search intent.',
  rewrite_section: 'Rewrite ONLY the supplied selectedSection (or tighten the existing copy) for clarity, accuracy, and stronger structure while preserving verified facts and integrating seamlessly.',
  expand: 'Expand the existingContent with deeper practical sections, verified technical detail, examples anchored in verified knowledge facts, and scannable H2/H3 subsections.',
  shorten: 'Condense the existingContent into tighter, high-signal prose removing filler while retaining every verified fact and core heading.',
  improve_readability: 'Improve readability: shorten dense sentences, break long blocks into scannable bullet points, and sharpen subheadings without changing factual meaning.',
  improve_coverage: 'Improve topical depth and semantic subtopic coverage around the target keyword and related cluster terms without keyword stuffing.',
  optimize_intent: 'Realign headings, opening answer, and calls to action cleanly with the specified searchIntent.',
  generate_faqs: 'Generate high-intent Q&A FAQ pairs grounded in verified facts plus a valid FAQPage JSON-LD snippet.',
  generate_metadata: 'Generate optimized SEO title, meta description, suggested H2 outline, and schema recommendation while preserving the existing body copy.',
};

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
  selectedSection?: string;
  briefId?: string;
  campaignId?: string;
  draftId?: string;
  action?: ContentAiActionOption;
  confirmOverwrite?: boolean;
  providerId?: SupportedAiProviderId;
}) {
  const action: ContentAiActionOption = params.action ?? 'generate';
  const provider = getAiProvider(params.providerId ?? 'gemini');

  if (!provider.isConfigured()) {
    throw new AiProviderError({
      message: `AI provider not connected (${provider.displayName}). Configure the server API key to generate or transform content.`,
      code: 'PROVIDER_NOT_CONFIGURED',
      statusCode: 503,
      provider: provider.id,
      retryable: false,
    });
  }

  let existingDraft: Record<string, unknown> | null = null;
  if (params.draftId) {
    const { data: foundDraft } = await params.supabase
      .from('content_drafts')
      .select('*')
      .eq('id', params.draftId)
      .eq('website_id', params.websiteId)
      .maybeSingle();

    if (!foundDraft) {
      throw new AiProviderError({
        message: 'Target draft not found for this website.',
        code: 'BAD_REQUEST',
        statusCode: 404,
        provider: provider.id,
      });
    }
    existingDraft = foundDraft as Record<string, unknown>;

    const hasExistingBody = String(existingDraft.body ?? '').trim().length > 0;
    if (action === 'generate' && hasExistingBody && !params.confirmOverwrite) {
      throw new AiProviderError({
        message:
          'Existing draft already contains content. Confirm overwrite or choose a targeted AI edit action so your work is not replaced unexpectedly.',
        code: 'BAD_REQUEST',
        statusCode: 409,
        provider: provider.id,
      });
    }
  }

  await assertOrgMonthlyAiQuota({
    supabase: params.supabase,
    organizationId: params.organizationId,
    planId: params.planId,
    promptsLimit: params.promptsLimit,
    metric: 'content_generations',
    requestedUnits: 1,
    provider: provider.id,
  });

  const [pagesRes, factsRes, aeoRes, keywordsRes, pageMapsRes, competitorCmpRes, briefRes] =
    await Promise.all([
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
      params.briefId
        ? params.supabase
            .from('content_briefs')
            .select('*')
            .eq('id', params.briefId)
            .eq('website_id', params.websiteId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

  const crawledPages = pagesRes.data ?? [];
  const verifiedFacts = factsRes.data ?? [];
  const aeoQuestions = aeoRes.data ?? [];
  const keywordStrategy = keywordsRes.data ?? [];
  const mappedPages = pageMapsRes.data ?? [];
  const linkedBrief = briefRes.data ?? null;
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
    linkedBrief: linkedBrief
      ? {
          seoTitle: linkedBrief.seo_title,
          h1: linkedBrief.h1,
          primaryKeyword: linkedBrief.primary_keyword,
          secondaryKeywords: linkedBrief.secondary_keywords,
          outline: linkedBrief.outline_json,
          questionsToAnswer: linkedBrief.questions_to_answer,
          qualityRequirements: linkedBrief.quality_requirements,
        }
      : null,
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

  const baseCopy = params.existingContent ?? (existingDraft ? String(existingDraft.body ?? '') : '');

  const structured = await provider.generateStructured({
    systemInstruction: [
      'You are a senior SEO, AEO, and GEO content strategist for Citevy AI.',
      ACTION_INSTRUCTIONS[action],
      'Generate clear, accurate, structured editorial/marketing content grounded ONLY in the supplied verifiedKnowledgeFacts, linkedBrief, availableInternalUrls, keywordStrategy, and competitorContentGaps.',
      'CRITICAL: Never fabricate pricing, statistics, certifications, testimonials, or internal URLs that are not in verifiedKnowledgeFacts or availableInternalUrls.',
      'If a factual detail is missing from verifiedKnowledgeFacts, write cleanly around verified facts or insert a clear [VERIFY: detail] placeholder rather than guessing.',
      'Format bodyMarkdown cleanly with markdown headings, concise answer-first paragraphs, and natural keyword usage (never stuff keywords).',
    ].join(' '),
    prompt: [
      `Action: ${action}`,
      `Content Format: ${params.format}`,
      `Topic: ${params.topic}`,
      `Target URL: ${params.targetUrl}`,
      params.targetKeyword ? `Target Keyword: ${params.targetKeyword}` : '',
      params.searchIntent ? `Search Intent: ${params.searchIntent}` : '',
      params.instructions ? `Additional Brief Instructions: ${params.instructions}` : '',
      params.selectedSection ? `Selected Section to Rewrite:\n${params.selectedSection.slice(0, 6000)}` : '',
      baseCopy ? `Existing Draft Content:\n${baseCopy.slice(0, 12000)}` : '',
      `Verified Grounding Context:\n${JSON.stringify(groundingContext)}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
    responseSchema: generatedContentGeminiSchema,
    zodSchema: generatedContentZodSchema,
    thinkingLevel: 'LOW',
  });

  const data = structured.data;
  const finalBody =
    action === 'generate_metadata' && baseCopy.trim().length > 0
      ? baseCopy
      : action === 'rewrite_section' && params.selectedSection && baseCopy.includes(params.selectedSection)
      ? baseCopy.replace(params.selectedSection, data.bodyMarkdown)
      : action === 'generate_faqs' && baseCopy.trim().length > 0 && params.draftId
      ? `${baseCopy.trim()}\n\n${data.bodyMarkdown}`
      : data.bodyMarkdown;

  const wordCount = countWords(finalBody);
  const readingTimeMinutes = computeReadingTimeMinutes(finalBody);
  const metadataJson = {
    metaTitle: data.metaTitle,
    metaDescription: data.metaDescription,
    suggestedHeadings: data.suggestedHeadings,
    internalLinkTargets: data.internalLinkTargets,
    usedVerifiedFactKeys: data.usedVerifiedFactKeys,
    recommendedSchemaType: data.recommendedSchemaType,
    recommendedJsonLdSnippet: data.recommendedJsonLdSnippet ?? '',
  };

  let savedDraft: Record<string, unknown>;
  if (existingDraft && params.draftId) {
    const nextVersion = Number(existingDraft.current_version ?? 1) + 1;
    const { data: updated, error: updErr } = await params.supabase
      .from('content_drafts')
      .update({
        title: action === 'rewrite_section' || action === 'generate_faqs' ? String(existingDraft.title) : data.title,
        body: finalBody,
        word_count: wordCount,
        reading_time_minutes: readingTimeMinutes,
        aeo_score: data.aeoReadinessScore,
        ai_provider: provider.id,
        model_id: structured.modelId,
        metadata_json: metadataJson,
        current_version: nextVersion,
        updated_by: params.userId,
        ...(params.briefId ? { brief_id: params.briefId } : {}),
        ...(params.campaignId ? { campaign_id: params.campaignId } : {}),
      })
      .eq('id', params.draftId)
      .select('*')
      .single();

    if (updErr || !updated) {
      throw new AiProviderError({
        message: `Failed updating content draft: ${updErr?.message ?? 'Unknown error'}`,
        code: 'UPSTREAM_ERROR',
        statusCode: 500,
        provider: provider.id,
      });
    }
    savedDraft = updated as Record<string, unknown>;

    await params.supabase.from('content_versions').insert({
      organization_id: params.organizationId,
      draft_id: params.draftId,
      brief_id: params.briefId ?? (existingDraft.brief_id as string | null) ?? null,
      version_number: nextVersion,
      title: String(savedDraft.title),
      body: finalBody,
      metadata_json: metadataJson,
      ai_provider: provider.id,
      model_id: structured.modelId,
      source_action: `ai_${action}`,
      change_note: `AI action: ${action.replace(/_/g, ' ')} (${provider.displayName})`,
      created_by: params.userId,
    });
  } else {
    const { data: inserted, error: draftErr } = await params.supabase
      .from('content_drafts')
      .insert({
        organization_id: params.organizationId,
        website_id: params.websiteId,
        brief_id: params.briefId ?? null,
        campaign_id: params.campaignId ?? null,
        created_by: params.userId,
        updated_by: params.userId,
        title: data.title,
        topic: params.topic,
        target_topic: params.topic,
        target_keyword: params.targetKeyword ?? null,
        search_intent: params.searchIntent ?? 'Informational',
        format: params.format,
        content_type: params.format.toLowerCase().replace(/\s+/g, '_'),
        target_url: params.targetUrl,
        body: finalBody,
        aeo_score: data.aeoReadinessScore,
        word_count: wordCount,
        reading_time_minutes: readingTimeMinutes,
        ai_provider: provider.id,
        model_id: structured.modelId,
        metadata_json: metadataJson,
        status: 'draft',
        current_version: 1,
      })
      .select('*')
      .single();

    if (draftErr || !inserted) {
      throw new AiProviderError({
        message: `Failed saving content draft: ${draftErr?.message ?? 'Unknown error'}`,
        code: 'UPSTREAM_ERROR',
        statusCode: 500,
        provider: provider.id,
      });
    }
    savedDraft = inserted as Record<string, unknown>;

    await params.supabase.from('content_versions').insert({
      organization_id: params.organizationId,
      draft_id: String(savedDraft.id),
      brief_id: params.briefId ?? null,
      version_number: 1,
      title: data.title,
      body: finalBody,
      metadata_json: metadataJson,
      ai_provider: provider.id,
      model_id: structured.modelId,
      source_action: `ai_${action}`,
      change_note: `Initial AI generation (${params.format})`,
      created_by: params.userId,
    });

    if (params.briefId) {
      await params.supabase
        .from('content_briefs')
        .update({ status: 'in_production' })
        .eq('id', params.briefId);
    }
  }

  await recordAiUsageAndQuota({
    supabase: params.supabase,
    organizationId: params.organizationId,
    websiteId: params.websiteId,
    feature: action === 'generate' ? 'content_generation' : 'content_rewrite',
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
    draft: savedDraft,
    usage: structured.usage,
    action,
  };
}

export async function listContentDrafts(supabase: SupabaseClient, websiteId: string) {
  const { data, error } = await supabase
    .from('content_drafts')
    .select('*')
    .eq('website_id', websiteId)
    .order('updated_at', { ascending: false })
    .limit(60);

  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function getContentDraftWithVersions(supabase: SupabaseClient, draftId: string) {
  const [{ data: draft, error: dErr }, { data: versions, error: vErr }, { data: approvals }] =
    await Promise.all([
      supabase.from('content_drafts').select('*').eq('id', draftId).maybeSingle(),
      supabase
        .from('content_versions')
        .select('*')
        .eq('draft_id', draftId)
        .order('version_number', { ascending: false }),
      supabase
        .from('content_approvals')
        .select('*')
        .eq('draft_id', draftId)
        .order('created_at', { ascending: false })
        .limit(25),
    ]);

  if (dErr) throw new Error(dErr.message);
  if (vErr) throw new Error(vErr.message);
  return { draft, versions: versions ?? [], approvals: approvals ?? [] };
}

export async function autosaveContentDraft(params: {
  supabase: SupabaseClient;
  draftId: string;
  userId: string;
  title?: string;
  body?: string;
  targetUrl?: string;
  targetKeyword?: string;
}) {
  const { data: existing, error: fetchErr } = await params.supabase
    .from('content_drafts')
    .select('id, title, body')
    .eq('id', params.draftId)
    .maybeSingle();

  if (fetchErr || !existing) {
    throw new Error('Content draft not found.');
  }

  const nextTitle = params.title !== undefined ? params.title.trim() : String(existing.title);
  const nextBody = params.body !== undefined ? params.body : String(existing.body);

  const { data: updated, error: updateErr } = await params.supabase
    .from('content_drafts')
    .update({
      title: nextTitle,
      body: nextBody,
      word_count: countWords(nextBody),
      reading_time_minutes: computeReadingTimeMinutes(nextBody),
      last_autosaved_at: new Date().toISOString(),
      updated_by: params.userId,
      ...(params.targetUrl !== undefined ? { target_url: params.targetUrl } : {}),
      ...(params.targetKeyword !== undefined ? { target_keyword: params.targetKeyword } : {}),
    })
    .eq('id', params.draftId)
    .select('*')
    .single();

  if (updateErr || !updated) {
    throw new Error(updateErr?.message ?? 'Failed autosaving draft.');
  }

  return updated;
}

export async function updateContentDraft(params: {
  supabase: SupabaseClient;
  draftId: string;
  userId: string;
  title?: string;
  body?: string;
  targetUrl?: string;
  targetKeyword?: string;
  status?: ContentDraftWorkflowStatus;
  briefId?: string | null;
  campaignId?: string | null;
  assigneeUserId?: string | null;
  metadataJson?: Record<string, unknown>;
  changeNote?: string;
  sourceAction?: string;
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
  const shouldForceVersion = params.sourceAction === 'restore';
  const createVersion = contentChanged || shouldForceVersion;
  const nextVersion = createVersion ? Number(existing.current_version ?? 1) + 1 : Number(existing.current_version ?? 1);

  const { data: updated, error: updateErr } = await params.supabase
    .from('content_drafts')
    .update({
      title: nextTitle,
      body: nextBody,
      word_count: countWords(nextBody),
      reading_time_minutes: computeReadingTimeMinutes(nextBody),
      updated_by: params.userId,
      ...(params.targetUrl !== undefined ? { target_url: params.targetUrl } : {}),
      ...(params.targetKeyword !== undefined ? { target_keyword: params.targetKeyword } : {}),
      ...(params.status !== undefined ? { status: params.status } : {}),
      ...(params.briefId !== undefined ? { brief_id: params.briefId } : {}),
      ...(params.campaignId !== undefined ? { campaign_id: params.campaignId } : {}),
      ...(params.assigneeUserId !== undefined ? { assignee_user_id: params.assigneeUserId } : {}),
      ...(params.metadataJson !== undefined ? { metadata_json: params.metadataJson } : {}),
      current_version: nextVersion,
    })
    .eq('id', params.draftId)
    .select('*')
    .single();

  if (updateErr || !updated) {
    throw new Error(updateErr?.message ?? 'Failed updating draft.');
  }

  if (createVersion) {
    await params.supabase.from('content_versions').insert({
      organization_id: existing.organization_id,
      draft_id: params.draftId,
      brief_id: (existing.brief_id as string | null) ?? null,
      version_number: nextVersion,
      title: nextTitle,
      body: nextBody,
      metadata_json: params.metadataJson ?? existing.metadata_json ?? {},
      ai_provider: existing.ai_provider ?? 'gemini',
      model_id: existing.model_id ?? 'gemini-4-hydrogen',
      source_action: params.sourceAction ?? 'manual_save',
      optimization_score: existing.optimization_score ?? null,
      change_note: params.changeNote?.trim() || 'Manual editor revision',
      created_by: params.userId,
    });
  }

  return updated;
}

export async function createManualContentDraft(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  userId: string;
  title: string;
  topic: string;
  format?: ContentFormatOption;
  targetUrl?: string;
  targetKeyword?: string;
  searchIntent?: string;
  body: string;
  briefId?: string | null;
  campaignId?: string | null;
  metadataJson?: Record<string, unknown>;
}) {
  const format = params.format ?? 'SEO Article';
  const wordCount = countWords(params.body);
  const readingTimeMinutes = computeReadingTimeMinutes(params.body);

  const { data: created, error: insErr } = await params.supabase
    .from('content_drafts')
    .insert({
      organization_id: params.organizationId,
      website_id: params.websiteId,
      brief_id: params.briefId ?? null,
      campaign_id: params.campaignId ?? null,
      created_by: params.userId,
      updated_by: params.userId,
      title: params.title,
      topic: params.topic,
      target_topic: params.topic,
      target_keyword: params.targetKeyword ?? null,
      search_intent: params.searchIntent ?? 'Informational',
      format,
      content_type: format.toLowerCase().replace(/\s+/g, '_'),
      target_url: params.targetUrl ?? '/',
      body: params.body,
      aeo_score: 70,
      word_count: wordCount,
      reading_time_minutes: readingTimeMinutes,
      ai_provider: 'manual',
      model_id: 'human-author',
      metadata_json: params.metadataJson ?? {},
      status: 'draft',
      current_version: 1,
    })
    .select('*')
    .single();

  if (insErr || !created) {
    throw new Error(insErr?.message ?? 'Failed creating draft from brief.');
  }

  await params.supabase.from('content_versions').insert({
    organization_id: params.organizationId,
    draft_id: created.id,
    brief_id: params.briefId ?? null,
    version_number: 1,
    title: params.title,
    body: params.body,
    metadata_json: params.metadataJson ?? {},
    ai_provider: 'manual',
    model_id: 'human-author',
    source_action: params.briefId ? 'created_from_brief' : 'manual_create',
    change_note: params.briefId ? 'Created structured outline draft from SEO Content Brief' : 'Manual draft created',
    created_by: params.userId,
  });

  if (params.briefId) {
    await params.supabase
      .from('content_briefs')
      .update({ status: 'in_production' })
      .eq('id', params.briefId);
  }

  return created;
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
      brief_id: existing.brief_id ?? null,
      campaign_id: existing.campaign_id ?? null,
      created_by: params.userId,
      updated_by: params.userId,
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
      reading_time_minutes: computeReadingTimeMinutes(String(existing.body ?? '')),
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
    brief_id: existing.brief_id ?? null,
    version_number: 1,
    title: copyTitle,
    body: existing.body,
    metadata_json: existing.metadata_json ?? {},
    ai_provider: existing.ai_provider ?? 'gemini',
    model_id: existing.model_id ?? 'gemini-4-hydrogen',
    source_action: 'duplicate',
    change_note: `Duplicated from draft ${existing.id}`,
    created_by: params.userId,
  });

  return created;
}
