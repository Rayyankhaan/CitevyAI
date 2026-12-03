import { Type, type Schema } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { getAiProvider } from '@/src/server/ai/providerRegistry';
import { recordAiUsageAndQuota } from '@/src/server/ai/pricingAndLimiter';
import type { SupportedAiProviderId } from '@/src/server/ai/types';
import {
  computeCommercialPriorityScore,
  detectKeywordCannibalization,
  detectThinClusterPages,
  evaluateCommodityTest,
  evaluateOnPageChecklist,
  normalizeKeywordQuery,
} from './keywordPlanner';

function inferPageType(pageUrl: string): string {
  try {
    const path = new URL(pageUrl, 'https://example.com').pathname.toLowerCase();
    if (path === '/' || path === '') return 'home';
    if (path.includes('-vs-') || path.includes('/compare')) return 'comparison';
    if (path.includes('calculator') || path.includes('estimator')) return 'calculator';
    if (path.includes('case-stud')) return 'case_study';
    if (path.includes('pricing')) return 'product';
    if (path.includes('/blog') || path.includes('/guide') || path.includes('/learn')) return 'article';
    if (path.includes('/industries') || path.includes('/industry')) return 'cluster_industry';
    if (path.includes('/locations') || path.includes('/city')) return 'cluster_location';
    if (path.includes('/use-cases')) return 'cluster_use_case';
    if (path.includes('/services') || path.includes('/solutions') || path.includes('/treatments')) return 'service';
    if (path.includes('/resources') || path.includes('/hub') || path.includes('/library')) return 'hub';
    return 'landing';
  } catch {
    return 'other';
  }
}

const strategyAiSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    pageSuggestions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          pageUrl: { type: Type.STRING },
          recommendedPageType: {
            type: Type.STRING,
            enum: [
              'home',
              'service',
              'product',
              'pillar',
              'cluster_industry',
              'cluster_location',
              'cluster_use_case',
              'comparison',
              'calculator',
              'case_study',
              'article',
              'hub',
              'landing',
              'other',
            ],
          },
          suggestedPrimaryQuery: { type: Type.STRING, nullable: true },
          supportingQueries: { type: Type.ARRAY, items: { type: Type.STRING } },
          searchIntent: {
            type: Type.STRING,
            enum: ['Transactional', 'Commercial', 'Local', 'Informational', 'Navigational', 'None'],
          },
          firstChangeRecommendation: { type: Type.STRING },
          internalLinkTargets: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: [
          'pageUrl',
          'recommendedPageType',
          'suggestedPrimaryQuery',
          'supportingQueries',
          'searchIntent',
          'firstChangeRecommendation',
          'internalLinkTargets',
        ],
      },
    },
    newPageOpportunities: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          planKind: { type: Type.STRING, enum: ['new_page', 'cluster_page', 'content_queue'] },
          pageName: { type: Type.STRING },
          targetUrl: { type: Type.STRING },
          pillarUrl: { type: Type.STRING, nullable: true },
          clusterType: {
            type: Type.STRING,
            enum: ['service', 'industry', 'use_case', 'location', 'comparison', 'calculator', 'case_study', 'how_to', 'other'],
          },
          suggestedPrimaryQuery: { type: Type.STRING, nullable: true },
          supportingQueries: { type: Type.ARRAY, items: { type: Type.STRING } },
          searchIntent: {
            type: Type.STRING,
            enum: ['Transactional', 'Commercial', 'Local', 'Informational', 'Navigational'],
          },
          subQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
          firstPartyProofNeeded: { type: Type.ARRAY, items: { type: Type.STRING } },
          shipsOnlyIf: { type: Type.STRING },
          mustNotTarget: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: [
          'planKind',
          'pageName',
          'targetUrl',
          'pillarUrl',
          'clusterType',
          'suggestedPrimaryQuery',
          'supportingQueries',
          'searchIntent',
          'subQuestions',
          'firstPartyProofNeeded',
          'shipsOnlyIf',
          'mustNotTarget',
        ],
      },
    },
  },
  required: ['pageSuggestions', 'newPageOpportunities'],
};

const strategyAiZodSchema = z.object({
  pageSuggestions: z.array(
    z.object({
      pageUrl: z.string().min(1),
      recommendedPageType: z.enum([
        'home',
        'service',
        'product',
        'pillar',
        'cluster_industry',
        'cluster_location',
        'cluster_use_case',
        'comparison',
        'calculator',
        'case_study',
        'article',
        'hub',
        'landing',
        'other',
      ]),
      suggestedPrimaryQuery: z.string().nullable(),
      supportingQueries: z.array(z.string()).max(6),
      searchIntent: z.enum(['Transactional', 'Commercial', 'Local', 'Informational', 'Navigational', 'None']),
      firstChangeRecommendation: z.string().min(4).max(300),
      internalLinkTargets: z.array(z.string()).max(6),
    })
  ),
  newPageOpportunities: z
    .array(
      z.object({
        planKind: z.enum(['new_page', 'cluster_page', 'content_queue']),
        pageName: z.string().min(2).max(160),
        targetUrl: z.string().min(1).max(300),
        pillarUrl: z.string().nullable(),
        clusterType: z.enum(['service', 'industry', 'use_case', 'location', 'comparison', 'calculator', 'case_study', 'how_to', 'other']),
        suggestedPrimaryQuery: z.string().nullable(),
        supportingQueries: z.array(z.string()).max(6),
        searchIntent: z.enum(['Transactional', 'Commercial', 'Local', 'Informational', 'Navigational']),
        subQuestions: z.array(z.string()).max(8),
        firstPartyProofNeeded: z.array(z.string()).min(2).max(6),
        shipsOnlyIf: z.string().min(5).max(300),
        mustNotTarget: z.array(z.string()).max(6),
      })
    )
    .max(5),
});

export async function runSeoStrategyAnalysis(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  userId: string;
  domain: string;
  businessName: string;
  industry: string;
  useAiSuggestions: boolean;
  providerId?: SupportedAiProviderId;
}) {
  const [crawledRes, existingMapsRes, researchRes, plansRes, aeoRes, visRes, gscRes, kgRes] =
    await Promise.all([
      params.supabase
        .from('crawled_pages')
        .select('id, url, title, meta_description, h1_texts, headings_json, internal_links_count, incoming_internal_links, images_total, images_missing_alt, word_count, http_status, is_indexable')
        .eq('website_id', params.websiteId)
        .eq('http_status', 200)
        .order('depth', { ascending: true })
        .limit(40),
      params.supabase
        .from('seo_page_maps')
        .select('*')
        .eq('website_id', params.websiteId),
      params.supabase
        .from('keyword_research_records')
        .select('*')
        .eq('website_id', params.websiteId),
      params.supabase
        .from('seo_content_plans')
        .select('*')
        .eq('website_id', params.websiteId),
      params.supabase
        .from('aeo_opportunities')
        .select('question, topic, relevant_url')
        .eq('website_id', params.websiteId)
        .limit(12),
      params.supabase
        .from('ai_visibility_responses')
        .select('prompt_text, topic, brand_mentioned')
        .eq('website_id', params.websiteId)
        .eq('brand_mentioned', false)
        .limit(10),
      params.supabase
        .from('integrations')
        .select('status, account_detail, last_synced_at')
        .eq('website_id', params.websiteId)
        .eq('provider', 'gsc')
        .maybeSingle(),
      params.supabase
        .from('knowledge_facts')
        .select('fact_key, fact_value, source_url')
        .eq('website_id', params.websiteId)
        .in('verification_status', ['verified', 'corrected'])
        .limit(20),
    ]);

  const crawledPages = crawledRes.data ?? [];
  const existingMaps = existingMapsRes.data ?? [];
  const researchRows = researchRes.data ?? [];
  const existingPlans = plansRes.data ?? [];
  const aeoGaps = aeoRes.data ?? [];
  const missedPrompts = visRes.data ?? [];
  const gscConnected = gscRes.data?.status === 'connected';
  const verifiedFacts = kgRes.data ?? [];

  const existingByUrl = new Map<string, Record<string, unknown>>(
    existingMaps.map((m) => [String(m.page_url), m as Record<string, unknown>])
  );
  const researchByNorm = new Map<string, Record<string, unknown>>(
    researchRows.map((r) => [String(r.normalized_keyword), r as Record<string, unknown>])
  );

  // Optional Gemini qualitative strategy suggestions (never invents volume, KD, or CPC!)
  let aiSuggestions: z.infer<typeof strategyAiZodSchema> | null = null;
  if (params.useAiSuggestions && (crawledPages.length > 0 || existingMaps.length > 0)) {
    const provider = getAiProvider(params.providerId ?? 'gemini');
    if (provider.isConfigured()) {
      const promptPayload = {
        business: { name: params.businessName, domain: params.domain, industry: params.industry },
        crawledPages: crawledPages.slice(0, 15).map((p) => ({
          url: p.url,
          title: p.title,
          h1: p.h1_texts,
          wordCount: p.word_count,
        })),
        existingKeywordResearch: researchRows.slice(0, 20).map((r) => ({
          keyword: r.keyword,
          intent: r.search_intent,
          volume: r.monthly_volume,
          kd: r.keyword_difficulty,
          cpcUsd: r.cpc_usd,
        })),
        aeoGaps,
        missedAiPrompts: missedPrompts,
        verifiedFactsCount: verifiedFacts.length,
      };

      const res = await provider.generateStructured({
        systemInstruction: [
          'You are a Principal SEO Strategy Planner following strict change discipline.',
          'Rules: 1) One primary query per page (zero cannibalization).',
          '2) Prioritize buyer intent (Transactional/Commercial/Local) before Informational halo content.',
          '3) NEVER invent search volume, keyword difficulty, or CPC numbers — omit numbers if not in existingKeywordResearch.',
          '4) Require >= 2 first-party proof items for every new page opportunity (commodity test).',
          '5) Avoid thin repetitive city/industry templates.',
        ].join(' '),
        prompt: `Review this website inventory and signals, then propose page type/query mappings and up to 4 prioritized new/cluster page plans:\n${JSON.stringify(promptPayload)}`,
        responseSchema: strategyAiSchema,
        zodSchema: strategyAiZodSchema,
        thinkingLevel: 'LOW',
      });

      aiSuggestions = res.data;
      await recordAiUsageAndQuota({
        supabase: params.supabase,
        organizationId: params.organizationId,
        websiteId: params.websiteId,
        feature: 'seo_strategy_analysis',
        provider: provider.id,
        modelId: res.modelId,
        promptTokens: res.usage.promptTokens,
        completionTokens: res.usage.completionTokens,
        totalTokens: res.usage.totalTokens,
        estimatedCostUsd: res.usage.estimatedCostUsd,
        latencyMs: res.usage.latencyMs,
        status: 'success',
      });
    }
  }

  const aiByUrl = new Map(
    (aiSuggestions?.pageSuggestions ?? []).map((s) => [s.pageUrl, s])
  );

  // Build or refresh seo_page_maps from crawled pages
  const upserts: Array<Record<string, unknown>> = [];
  const baseReviewDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();

  for (const cp of crawledPages) {
    const pageUrl = String(cp.url);
    const prev = existingByUrl.get(pageUrl);
    const aiMatch = aiByUrl.get(pageUrl);

    const existingPrimary = prev?.primary_query ? String(prev.primary_query) : null;
    const primaryQuery = existingPrimary ?? (aiMatch?.suggestedPrimaryQuery || null);
    const normQuery = normalizeKeywordQuery(primaryQuery);
    const research = normQuery ? researchByNorm.get(normQuery) : undefined;

    const existingSupporting = Array.isArray(prev?.supporting_queries_json)
      ? (prev.supporting_queries_json as string[])
      : [];
    const supporting =
      existingSupporting.length > 0 ? existingSupporting : aiMatch?.supportingQueries ?? [];

    const commodityEvidence = Array.isArray(prev?.commodity_evidence_json)
      ? (prev.commodity_evidence_json as string[])
      : [];

    const checklist = evaluateOnPageChecklist({
      pageUrl,
      title: cp.title ? String(cp.title) : null,
      metaDescription: cp.meta_description ? String(cp.meta_description) : null,
      h1Texts: Array.isArray(cp.h1_texts) ? cp.h1_texts : [],
      headings: Array.isArray(cp.headings_json) ? cp.headings_json : [],
      internalLinksCount: Number(cp.internal_links_count ?? 0),
      incomingInternalLinks: Number(cp.incoming_internal_links ?? 0),
      imagesTotal: Number(cp.images_total ?? 0),
      imagesMissingAlt: Number(cp.images_missing_alt ?? 0),
      wordCount: Number(cp.word_count ?? 0),
      primaryQuery,
      hasCannibalization: false,
      commodityEvidenceCount: commodityEvidence.length,
    });

    upserts.push({
      organization_id: params.organizationId,
      website_id: params.websiteId,
      crawled_page_id: cp.id,
      page_url: pageUrl,
      page_type: prev?.page_type ? String(prev.page_type) : aiMatch?.recommendedPageType ?? inferPageType(pageUrl),
      primary_query: primaryQuery,
      normalized_primary_query: normQuery || null,
      primary_research_id: research?.id ?? prev?.primary_research_id ?? null,
      supporting_queries_json: supporting,
      search_intent: prev?.search_intent
        ? String(prev.search_intent)
        : (research?.search_intent as string) ?? aiMatch?.searchIntent ?? 'None',
      monthly_volume: research?.monthly_volume ?? prev?.monthly_volume ?? null,
      keyword_difficulty: research?.keyword_difficulty ?? prev?.keyword_difficulty ?? null,
      cpc_usd: research?.cpc_usd ?? prev?.cpc_usd ?? null,
      research_source: research?.research_source ?? prev?.research_source ?? 'None yet',
      research_country: research?.country_database ?? prev?.research_country ?? 'US',
      research_retrieved_at: research?.retrieved_at ?? prev?.research_retrieved_at ?? null,
      is_research_stale: Boolean(research?.is_stale ?? prev?.is_research_stale ?? false),
      first_change:
        prev?.first_change && String(prev.first_change) !== 'None'
          ? String(prev.first_change)
          : aiMatch?.firstChangeRecommendation ?? 'Title tag & meta description only',
      status: prev?.status ? String(prev.status) : 'Proposed',
      next_review_date: prev?.next_review_date ?? baseReviewDate,
      internal_link_targets_json:
        Array.isArray(prev?.internal_link_targets_json) && prev.internal_link_targets_json.length > 0
          ? prev.internal_link_targets_json
          : aiMatch?.internalLinkTargets ?? [],
      commodity_evidence_json: commodityEvidence,
      checklist_json: checklist,
    });
  }

  if (upserts.length > 0) {
    await params.supabase
      .from('seo_page_maps')
      .upsert(upserts, { onConflict: 'website_id,page_url' });
  }

  // Insert AI-suggested new page opportunities if they do not already exist by target_url
  if (aiSuggestions?.newPageOpportunities?.length) {
    const existingTargetUrls = new Set(existingPlans.map((p) => String(p.target_url)));
    const newPlanRows = aiSuggestions.newPageOpportunities
      .filter((opp) => !existingTargetUrls.has(opp.targetUrl))
      .map((opp) => {
        const norm = normalizeKeywordQuery(opp.suggestedPrimaryQuery);
        const research = norm ? researchByNorm.get(norm) : undefined;
        const prio = computeCommercialPriorityScore({
          searchIntent: opp.searchIntent,
          monthlyVolume: (research?.monthly_volume as number | null) ?? null,
          keywordDifficulty: (research?.keyword_difficulty as number | null) ?? null,
          cpcUsd: (research?.cpc_usd as number | null) ?? null,
        });
        return {
          organization_id: params.organizationId,
          website_id: params.websiteId,
          plan_kind: opp.planKind,
          page_name: opp.pageName,
          target_url: opp.targetUrl,
          pillar_url: opp.pillarUrl,
          cluster_type: opp.clusterType,
          primary_query: opp.suggestedPrimaryQuery,
          supporting_queries_json: opp.supportingQueries,
          search_intent: opp.searchIntent,
          monthly_volume: research?.monthly_volume ?? null,
          keyword_difficulty: research?.keyword_difficulty ?? null,
          cpc_usd: research?.cpc_usd ?? null,
          priority_rank: Math.max(1, 2000 - prio),
          sub_questions_json: opp.subQuestions,
          first_party_proof_needed: opp.firstPartyProofNeeded,
          first_party_evidence_supplied: [],
          commodity_test_passed: false,
          ships_only_if: opp.shipsOnlyIf,
          must_not_target_json: opp.mustNotTarget,
          status: 'Waiting for Data',
          created_by: params.userId,
        };
      });

    if (newPlanRows.length > 0) {
      await params.supabase.from('seo_content_plans').insert(newPlanRows);
    }
  }

  return loadSeoStrategyWorkspace(params.supabase, params.websiteId, gscConnected);
}

export async function loadSeoStrategyWorkspace(
  supabase: SupabaseClient,
  websiteId: string,
  gscConnectedOverride?: boolean
) {
  const [pagesRes, keywordsRes, plansRes, gscRes] = await Promise.all([
    supabase
      .from('seo_page_maps')
      .select('*')
      .eq('website_id', websiteId)
      .order('created_at', { ascending: true }),
    supabase
      .from('keyword_research_records')
      .select('*')
      .eq('website_id', websiteId)
      .order('priority_score', { ascending: false }),
    supabase
      .from('seo_content_plans')
      .select('*')
      .eq('website_id', websiteId)
      .order('priority_rank', { ascending: true }),
    gscConnectedOverride === undefined
      ? supabase
          .from('integrations')
          .select('status')
          .eq('website_id', websiteId)
          .eq('provider', 'gsc')
          .maybeSingle()
      : Promise.resolve({ data: { status: gscConnectedOverride ? 'connected' : 'not_connected' } }),
  ]);

  const pageMaps = pagesRes.data ?? [];
  const keywords = keywordsRes.data ?? [];
  const plans = plansRes.data ?? [];
  const gscConnected = gscRes.data?.status === 'connected';

  const { alerts: cannibalizationAlerts, groupByPageId } = detectKeywordCannibalization(
    pageMaps.map((p) => ({
      id: String(p.id),
      pageUrl: String(p.page_url),
      primaryQuery: p.primary_query ? String(p.primary_query) : null,
      supportingQueries: Array.isArray(p.supporting_queries_json)
        ? (p.supporting_queries_json as string[])
        : [],
      status: String(p.status),
    }))
  );

  // Sync cannibalization_group flags back for clarity
  const enrichedPages = pageMaps.map((p) => ({
    ...p,
    cannibalization_group: groupByPageId.get(String(p.id)) ?? null,
  }));

  const thinWarnings = detectThinClusterPages(
    plans.map((pl) => ({
      id: String(pl.id),
      pageName: String(pl.page_name),
      targetUrl: String(pl.target_url),
      clusterType: pl.cluster_type ? String(pl.cluster_type) : null,
      primaryQuery: pl.primary_query ? String(pl.primary_query) : null,
      commodityEvidence: Array.isArray(pl.first_party_evidence_supplied)
        ? (pl.first_party_evidence_supplied as string[])
        : [],
    }))
  );

  const enrichedPlans = plans.map((pl) => {
    const supplied = Array.isArray(pl.first_party_evidence_supplied)
      ? (pl.first_party_evidence_supplied as string[])
      : [];
    const commodity = evaluateCommodityTest(supplied);
    return {
      ...pl,
      commodity_test_passed: commodity.passed,
      thin_cluster_warning: thinWarnings.get(String(pl.id)) ?? pl.thin_cluster_warning ?? null,
    };
  });

  // Compute internal link recommendations across money/service/pillar pages
  const moneyPages = enrichedPages.filter((p) =>
    ['service', 'product', 'pillar', 'home'].includes(String(p.page_type))
  );
  const internalLinkRecommendations = enrichedPages
    .filter((p) => !['home', 'hub'].includes(String(p.page_type)) && (p.internal_link_targets_json?.length ?? 0) === 0)
    .slice(0, 8)
    .map((p) => ({
      fromUrl: p.page_url,
      suggestedTargets: moneyPages
        .filter((m) => m.page_url !== p.page_url)
        .slice(0, 2)
        .map((m) => m.page_url),
      rationale: 'Link supporting pages to primary money pages with descriptive anchor text (Section 6).',
    }))
    .filter((rec) => rec.suggestedTargets.length > 0);

  return {
    pages: enrichedPages,
    keywords,
    plans: enrichedPlans,
    cannibalizationAlerts,
    internalLinkRecommendations,
    gscConnected,
  };
}
