import { Type, type Schema } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { getAiProvider } from '@/src/server/ai/providerRegistry';
import { assertOrgMonthlyAiQuota, recordAiUsageAndQuota } from '@/src/server/ai/pricingAndLimiter';
import type { SupportedAiProviderId } from '@/src/server/ai/types';
import type {
  ContentFormatType,
  ContentStrategyEvidenceSource,
  ContentStrategyRecommendationType,
} from '@/src/types/rankpilot';

export interface StrategyBuildContext {
  website: {
    id: string;
    domain: string;
    business_name: string;
    industry: string;
    region_label?: string;
  };
  keywords: Array<{
    id: string;
    keyword: string;
    search_intent: string;
    monthly_volume: number | null;
    keyword_difficulty: number | null;
    priority_score: number;
    matching_page_urls?: string[];
  }>;
  clusters: Array<{
    id: string;
    cluster_name: string;
    main_topic: string;
    primary_keyword: string;
    primary_intent: string;
    supporting_keywords_json: unknown[];
    matching_pages_json: unknown[];
    missing_content_opportunities_json: unknown[];
  }>;
  gaps: Array<{
    id: string;
    gap_type: string;
    severity: string;
    title: string;
    topic: string;
    target_url: string | null;
    competitor_domain: string | null;
    recommended_page_type: string;
  }>;
  seoFindings: Array<{
    id: string;
    rule_id: string;
    category: string;
    severity: string;
    title: string;
    affected_url: string | null;
  }>;
  citationOpportunities: Array<{
    id: string;
    opportunity_type: string;
    title: string;
    description: string;
    priority: string;
    target_url: string;
    related_prompts_json: unknown[];
  }>;
  crawledPages: Array<{
    url: string;
    title: string | null;
    meta_description: string | null;
    word_count: number;
    http_status: number;
  }>;
}

export interface DeterministicStrategyCandidate {
  recommendation_type: ContentStrategyRecommendationType;
  title: string;
  target_keyword: string;
  secondary_keywords: string[];
  cluster_name: string | null;
  search_intent: 'Transactional' | 'Commercial' | 'Local' | 'Informational' | 'Navigational';
  recommended_format: ContentFormatType;
  target_url: string;
  priority_level: 'Critical' | 'High' | 'Medium' | 'Low';
  priority_score: number;
  rationale: string;
  evidence_sources_json: ContentStrategyEvidenceSource[];
  linked_keyword_id: string | null;
  linked_cluster_id: string | null;
  linked_gap_id: string | null;
  linked_citation_opportunity_id: string | null;
}

function slugifyPath(text: string, prefix = '/guides'): string {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return slug ? `${prefix}/${slug}` : prefix;
}

function normalizeIntent(
  raw: string | null | undefined
): 'Transactional' | 'Commercial' | 'Local' | 'Informational' | 'Navigational' {
  const v = (raw ?? '').trim().toLowerCase();
  if (v === 'transactional') return 'Transactional';
  if (v === 'commercial') return 'Commercial';
  if (v === 'local') return 'Local';
  if (v === 'navigational') return 'Navigational';
  return 'Informational';
}

function safePathname(urlStr: string | null | undefined): string {
  if (!urlStr) return '/';
  try {
    return new URL(urlStr, 'https://example.com').pathname || '/';
  } catch {
    return urlStr.startsWith('/') ? urlStr : `/${urlStr}`;
  }
}

export function buildDeterministicContentStrategy(
  ctx: StrategyBuildContext,
  maxRecommendations = 12
): DeterministicStrategyCandidate[] {
  const results: DeterministicStrategyCandidate[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (item: DeterministicStrategyCandidate) => {
    const key = `${item.recommendation_type}:${item.target_keyword.toLowerCase()}:${item.target_url.toLowerCase()}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    results.push(item);
  };

  // 1. Competitor content gaps -> missing pillars, comparison pages, or product/service pages
  for (const gap of ctx.gaps) {
    const intent =
      gap.gap_type === 'missing_landing_page'
        ? 'Commercial'
        : gap.title.toLowerCase().includes('vs')
        ? 'Commercial'
        : 'Informational';
    const recType: ContentStrategyRecommendationType =
      gap.gap_type === 'missing_landing_page'
        ? 'product_or_service_page'
        : gap.title.toLowerCase().includes('vs') || gap.title.toLowerCase().includes('compar')
        ? 'comparison_page'
        : gap.gap_type === 'weak_existing_page'
        ? 'refresh_existing_page'
        : 'supporting_cluster_article';
    const format: ContentFormatType =
      recType === 'comparison_page'
        ? 'Comparison Article'
        : recType === 'product_or_service_page'
        ? 'Landing Page Copy'
        : recType === 'refresh_existing_page'
        ? 'Content Refresh'
        : 'SEO Article';
    const score = gap.severity === 'Critical' ? 94 : gap.severity === 'High' ? 84 : 72;
    pushUnique({
      recommendation_type: recType,
      title: gap.title,
      target_keyword: gap.topic,
      secondary_keywords: [],
      cluster_name: gap.topic,
      search_intent: intent,
      recommended_format: format,
      target_url: gap.target_url ? safePathname(gap.target_url) : slugifyPath(gap.topic, '/guides'),
      priority_level: gap.severity === 'Critical' ? 'Critical' : gap.severity === 'High' ? 'High' : 'Medium',
      priority_score: score,
      rationale: gap.competitor_domain
        ? `Observed competitor gap vs ${gap.competitor_domain} on topic "${gap.topic}". No synthetic volume assumed; backed by crawled competitor gap evidence.`
        : `Identified content gap on "${gap.topic}" from crawled site & competitor comparison.`,
      evidence_sources_json: [
        {
          sourceType: 'competitor_gap',
          sourceId: gap.id,
          label: `${gap.gap_type.replace(/_/g, ' ')} (${gap.severity})`,
          detail: gap.competitor_domain
            ? `Competitor ${gap.competitor_domain} covers ${gap.topic}`
            : `Site coverage gap for ${gap.topic}`,
        },
      ],
      linked_keyword_id: null,
      linked_cluster_id: null,
      linked_gap_id: gap.id,
      linked_citation_opportunity_id: null,
    });
  }

  // 2. AI citation opportunities -> FAQ/AEO expansions & comparison pages
  for (const opp of ctx.citationOpportunities) {
    const isComparison = opp.opportunity_type === 'missing_comparison_page';
    const isMissingPage = opp.opportunity_type === 'missing_answer_page' || opp.opportunity_type === 'competitor_only_citation';
    const recType: ContentStrategyRecommendationType = isComparison
      ? 'comparison_page'
      : opp.opportunity_type === 'outdated_cited_page' || opp.opportunity_type === 'weak_schema_citation'
      ? 'faq_aeo_expansion'
      : isMissingPage
      ? 'tutorial_guide'
      : 'faq_aeo_expansion';

    const format: ContentFormatType = isComparison
      ? 'Comparison Article'
      : recType === 'tutorial_guide'
      ? 'Tutorial Guide'
      : 'AEO Direct Answer';

    const score = opp.priority === 'Critical' ? 92 : opp.priority === 'High' ? 85 : 70;
    const keyword = opp.title.replace(/^missing\s+/i, '').slice(0, 110);
    pushUnique({
      recommendation_type: recType,
      title: opp.title,
      target_keyword: keyword,
      secondary_keywords: [],
      cluster_name: 'AI Citation Readiness',
      search_intent: isComparison ? 'Commercial' : 'Informational',
      recommended_format: format,
      target_url: opp.target_url && opp.target_url !== '/' ? safePathname(opp.target_url) : slugifyPath(keyword, '/answers'),
      priority_level: (opp.priority as 'Critical' | 'High' | 'Medium' | 'Low') || 'High',
      priority_score: score,
      rationale: `AI Citation Intelligence found ${opp.opportunity_type.replace(/_/g, ' ')}: ${opp.description}`,
      evidence_sources_json: [
        {
          sourceType: 'ai_citation_opportunity',
          sourceId: opp.id,
          label: `AI Citation (${opp.priority})`,
          detail: opp.description.slice(0, 220),
        },
      ],
      linked_keyword_id: null,
      linked_cluster_id: null,
      linked_gap_id: null,
      linked_citation_opportunity_id: opp.id,
    });
  }

  // 3. Keyword clusters missing dedicated coverage -> new pillar or supporting cluster articles
  for (const cl of ctx.clusters) {
    const hasMatchingPage = Array.isArray(cl.matching_pages_json) && cl.matching_pages_json.length > 0;
    const secondary = Array.isArray(cl.supporting_keywords_json)
      ? cl.supporting_keywords_json
          .map((item) => (typeof item === 'string' ? item : String((item as Record<string, unknown>)?.keyword ?? '')))
          .filter(Boolean)
          .slice(0, 8)
      : [];
    const recType: ContentStrategyRecommendationType = hasMatchingPage
      ? 'supporting_cluster_article'
      : 'new_pillar_page';
    const intent = normalizeIntent(cl.primary_intent);
    pushUnique({
      recommendation_type: recType,
      title: hasMatchingPage
        ? `Supporting Cluster Guide: ${cl.cluster_name}`
        : `New Pillar Page: ${cl.cluster_name}`,
      target_keyword: cl.primary_keyword,
      secondary_keywords: secondary,
      cluster_name: cl.cluster_name,
      search_intent: intent,
      recommended_format: intent === 'Transactional' || intent === 'Commercial' ? 'Landing Page Copy' : 'SEO Article',
      target_url: slugifyPath(cl.primary_keyword, hasMatchingPage ? '/blog' : '/topics'),
      priority_level: hasMatchingPage ? 'Medium' : 'High',
      priority_score: hasMatchingPage ? 74 : 86,
      rationale: hasMatchingPage
        ? `Topic cluster "${cl.cluster_name}" already has mapped coverage; expand authority with supporting articles covering ${secondary.length} cluster terms.`
        : `Topic cluster "${cl.cluster_name}" has ${secondary.length + 1} discovered keywords without a dedicated pillar page on ${ctx.website.domain}.`,
      evidence_sources_json: [
        {
          sourceType: 'keyword_cluster',
          sourceId: cl.id,
          label: `Cluster: ${cl.cluster_name}`,
          detail: `Primary keyword "${cl.primary_keyword}" (${cl.primary_intent})`,
        },
      ],
      linked_keyword_id: null,
      linked_cluster_id: cl.id,
      linked_gap_id: null,
      linked_citation_opportunity_id: null,
    });
  }

  // 4. Unmapped high-priority keyword research records
  for (const kw of ctx.keywords) {
    const matched = Array.isArray(kw.matching_page_urls) && kw.matching_page_urls.length > 0;
    const intent = normalizeIntent(kw.search_intent);
    const recType: ContentStrategyRecommendationType = matched
      ? 'refresh_existing_page'
      : intent === 'Informational'
      ? 'tutorial_guide'
      : 'product_or_service_page';
    const targetUrl = matched && kw.matching_page_urls?.[0]
      ? safePathname(kw.matching_page_urls[0])
      : slugifyPath(kw.keyword, intent === 'Informational' ? '/learn' : '/solutions');
    pushUnique({
      recommendation_type: recType,
      title: matched
        ? `Optimize ${targetUrl} for "${kw.keyword}"`
        : `Create ${intent} Page for "${kw.keyword}"`,
      target_keyword: kw.keyword,
      secondary_keywords: [],
      cluster_name: null,
      search_intent: intent,
      recommended_format: matched ? 'Content Refresh' : intent === 'Informational' ? 'Tutorial Guide' : 'Landing Page Copy',
      target_url: targetUrl,
      priority_level: kw.priority_score >= 80 ? 'High' : 'Medium',
      priority_score: Math.min(90, Math.max(55, kw.priority_score || 68)),
      rationale: kw.monthly_volume != null
        ? `Backed by researched keyword "${kw.keyword}" (provider volume: ${kw.monthly_volume}, intent: ${intent}).`
        : `Backed by discovered keyword "${kw.keyword}" (intent: ${intent}; search volume unmeasured by active provider).`,
      evidence_sources_json: [
        {
          sourceType: 'keyword_research',
          sourceId: kw.id,
          label: `Keyword (${intent})`,
          detail: kw.monthly_volume != null ? `Volume ${kw.monthly_volume}` : 'Volume not supplied by provider',
        },
      ],
      linked_keyword_id: kw.id,
      linked_cluster_id: null,
      linked_gap_id: null,
      linked_citation_opportunity_id: null,
    });
  }

  // 5. Thin / missing-meta crawled pages & SEO findings -> refresh recommendations
  const thinOrWeakPages = ctx.crawledPages.filter(
    (p) => p.http_status === 200 && (p.word_count < 350 || !p.meta_description || !p.title)
  );
  for (const page of thinOrWeakPages.slice(0, 4)) {
    const pathname = safePathname(page.url);
    const finding = ctx.seoFindings.find((f) => f.affected_url && safePathname(f.affected_url) === pathname);
    pushUnique({
      recommendation_type: 'refresh_existing_page',
      title: `Refresh & Expand Thin Page: ${pathname}`,
      target_keyword: page.title ? page.title.slice(0, 80) : `${ctx.website.business_name} ${pathname.replace(/\//g, ' ').trim()}`.trim(),
      secondary_keywords: [],
      cluster_name: 'On-Page Quality & Depth',
      search_intent: pathname === '/' ? 'Commercial' : 'Informational',
      recommended_format: 'Content Refresh',
      target_url: pathname,
      priority_level: finding?.severity === 'Critical' ? 'Critical' : 'High',
      priority_score: finding?.severity === 'Critical' ? 89 : 76,
      rationale: `Crawled page ${pathname} has ${page.word_count} words${!page.meta_description ? ', missing meta description' : ''}${finding ? `, and active SEO finding: ${finding.title}` : ''}.`,
      evidence_sources_json: [
        {
          sourceType: 'crawled_page',
          label: `Crawled ${pathname}`,
          detail: `${page.word_count} words, HTTP ${page.http_status}`,
        },
        ...(finding
          ? [
              {
                sourceType: 'seo_finding' as const,
                sourceId: finding.id,
                label: finding.title,
                detail: `${finding.severity} · ${finding.category}`,
              },
            ]
          : []),
      ],
      linked_keyword_id: null,
      linked_cluster_id: null,
      linked_gap_id: null,
      linked_citation_opportunity_id: null,
    });
  }

  // 6. Baseline business profile fallback ONLY if site has zero crawled pages/keywords/gaps yet
  if (results.length === 0) {
    pushUnique({
      recommendation_type: 'new_pillar_page',
      title: `Core ${ctx.website.industry} Guide for ${ctx.website.business_name}`,
      target_keyword: `${ctx.website.industry.toLowerCase()} ${ctx.website.business_name.toLowerCase()}`.trim(),
      secondary_keywords: [],
      cluster_name: ctx.website.industry,
      search_intent: 'Commercial',
      recommended_format: 'SEO Article',
      target_url: '/guides/overview',
      priority_level: 'Medium',
      priority_score: 65,
      rationale: `Generated from verified website profile (${ctx.website.domain} · ${ctx.website.industry}). Run a website crawl and keyword discovery for deeper evidence-backed plans.`,
      evidence_sources_json: [
        {
          sourceType: 'website_profile',
          label: `Website Profile (${ctx.website.domain})`,
          detail: `Industry: ${ctx.website.industry}`,
        },
      ],
      linked_keyword_id: null,
      linked_cluster_id: null,
      linked_gap_id: null,
      linked_citation_opportunity_id: null,
    });
  }

  return results
    .sort((a, b) => b.priority_score - a.priority_score)
    .slice(0, maxRecommendations);
}

const strategyAiRefinementZod = z.object({
  recommendations: z
    .array(
      z.object({
        title: z.string().min(4).max(180),
        targetKeyword: z.string().min(2).max(160),
        secondaryKeywords: z.array(z.string().max(120)).max(6),
        recommendationType: z.enum([
          'new_pillar_page',
          'supporting_cluster_article',
          'comparison_page',
          'faq_aeo_expansion',
          'refresh_existing_page',
          'product_or_service_page',
          'tutorial_guide',
        ]),
        recommendedFormat: z.enum([
          'SEO Article',
          'Landing Page Copy',
          'Product Description',
          'FAQ Block',
          'AEO Direct Answer',
          'Content Refresh',
          'Comparison Article',
          'Tutorial Guide',
        ]),
        searchIntent: z.enum(['Transactional', 'Commercial', 'Local', 'Informational', 'Navigational']),
        targetUrl: z.string().min(1).max(200),
        rationale: z.string().min(10).max(500),
      })
    )
    .max(6),
});

const strategyAiRefinementSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    recommendations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          targetKeyword: { type: Type.STRING },
          secondaryKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
          recommendationType: { type: Type.STRING },
          recommendedFormat: { type: Type.STRING },
          searchIntent: { type: Type.STRING },
          targetUrl: { type: Type.STRING },
          rationale: { type: Type.STRING },
        },
        required: [
          'title',
          'targetKeyword',
          'secondaryKeywords',
          'recommendationType',
          'recommendedFormat',
          'searchIntent',
          'targetUrl',
          'rationale',
        ],
      },
    },
  },
  required: ['recommendations'],
};

export async function generateAndPersistContentStrategy(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  userId: string;
  planId: string;
  promptsLimit: number;
  useAiEnrichment?: boolean;
  providerId?: SupportedAiProviderId;
  maxRecommendations?: number;
}) {
  const [siteRes, kwRes, clusterRes, gapRes, findingRes, citRes, pagesRes] = await Promise.all([
    params.supabase
      .from('websites')
      .select('id, domain, business_name, industry, region_label')
      .eq('id', params.websiteId)
      .single(),
    params.supabase
      .from('keyword_research_records')
      .select('id, keyword, search_intent, monthly_volume, keyword_difficulty, priority_score, matching_page_urls')
      .eq('website_id', params.websiteId)
      .order('priority_score', { ascending: false })
      .limit(25),
    params.supabase
      .from('keyword_clusters')
      .select('id, cluster_name, main_topic, primary_keyword, primary_intent, supporting_keywords_json, matching_pages_json, missing_content_opportunities_json')
      .eq('website_id', params.websiteId)
      .limit(15),
    params.supabase
      .from('content_gaps')
      .select('id, gap_type, severity, title, topic, target_url, competitor_domain, recommended_page_type')
      .eq('website_id', params.websiteId)
      .eq('status', 'open')
      .limit(15),
    params.supabase
      .from('seo_findings')
      .select('id, rule_id, category, severity, title, affected_url')
      .eq('website_id', params.websiteId)
      .eq('status', 'open')
      .limit(20),
    params.supabase
      .from('ai_citation_opportunities')
      .select('id, opportunity_type, title, description, priority, target_url, related_prompts_json')
      .eq('website_id', params.websiteId)
      .eq('status', 'open')
      .limit(12),
    params.supabase
      .from('crawled_pages')
      .select('url, title, meta_description, word_count, http_status')
      .eq('website_id', params.websiteId)
      .order('crawled_at', { ascending: false })
      .limit(30),
  ]);

  if (siteRes.error || !siteRes.data) {
    throw new Error('Website record not found for content strategy.');
  }

  const ctx: StrategyBuildContext = {
    website: siteRes.data,
    keywords: kwRes.data ?? [],
    clusters: clusterRes.data ?? [],
    gaps: gapRes.data ?? [],
    seoFindings: findingRes.data ?? [],
    citationOpportunities: citRes.data ?? [],
    crawledPages: pagesRes.data ?? [],
  };

  let candidates = buildDeterministicContentStrategy(ctx, params.maxRecommendations ?? 12);
  let usedProvider = 'deterministic';
  let aiNotice: string | null = null;

  const provider = getAiProvider(params.providerId ?? 'gemini');
  if (params.useAiEnrichment !== false) {
    if (!provider.isConfigured()) {
      aiNotice = 'AI provider not connected — generated strategy strictly from crawled site, keyword, gap, and citation evidence.';
    } else {
      try {
        await assertOrgMonthlyAiQuota({
          supabase: params.supabase,
          organizationId: params.organizationId,
          planId: params.planId,
          promptsLimit: params.promptsLimit,
          metric: 'content_generations',
          requestedUnits: 1,
          provider: provider.id,
        });

        const structured = await provider.generateStructured({
          systemInstruction:
            'You are a principal SEO Content Strategist. Propose specific, non-overlapping content plans strictly grounded in the supplied keywords, clusters, crawled pages, SEO findings, and AI citation opportunities. NEVER invent search volume, traffic numbers, or competitor claims.',
          prompt: `Website: ${ctx.website.business_name} (${ctx.website.domain}, ${ctx.website.industry})\n\nEvidence Snapshot:\n${JSON.stringify({
            keywords: ctx.keywords.slice(0, 12),
            clusters: ctx.clusters.slice(0, 8),
            gaps: ctx.gaps.slice(0, 8),
            citationOpportunities: ctx.citationOpportunities.slice(0, 6),
            crawledPages: ctx.crawledPages.slice(0, 12),
          })}`,
          responseSchema: strategyAiRefinementSchema,
          zodSchema: strategyAiRefinementZod,
          thinkingLevel: 'LOW',
        });

        usedProvider = provider.id;
        for (const rec of structured.data.recommendations) {
          const dup = candidates.some(
            (c) => c.target_keyword.toLowerCase() === rec.targetKeyword.toLowerCase()
          );
          if (!dup && candidates.length < (params.maxRecommendations ?? 12)) {
            candidates.push({
              recommendation_type: rec.recommendationType,
              title: rec.title,
              target_keyword: rec.targetKeyword,
              secondary_keywords: rec.secondaryKeywords,
              cluster_name: 'AI Strategic Synthesis',
              search_intent: rec.searchIntent,
              recommended_format: rec.recommendedFormat,
              target_url: rec.targetUrl.startsWith('/') ? rec.targetUrl : `/${rec.targetUrl}`,
              priority_level: 'High',
              priority_score: 79,
              rationale: rec.rationale,
              evidence_sources_json: [
                {
                  sourceType: 'website_profile',
                  label: `Synthesized via ${provider.displayName}`,
                  detail: 'Grounded in persisted keyword, gap, and citation evidence.',
                },
              ],
              linked_keyword_id: null,
              linked_cluster_id: null,
              linked_gap_id: null,
              linked_citation_opportunity_id: null,
            });
          }
        }

        await recordAiUsageAndQuota({
          supabase: params.supabase,
          organizationId: params.organizationId,
          websiteId: params.websiteId,
          feature: 'content_strategy',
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
      } catch (err) {
        aiNotice =
          err instanceof Error
            ? `AI enrichment skipped (${err.message}); deterministic evidence plan preserved.`
            : 'AI enrichment skipped; deterministic evidence plan preserved.';
      }
    }
  }

  // Clear previously un-acted 'proposed' rows so re-running strategy keeps workspace crisp
  await params.supabase
    .from('content_strategy_plans')
    .delete()
    .eq('website_id', params.websiteId)
    .eq('status', 'proposed');

  if (candidates.length > 0) {
    const rows = candidates.map((c) => ({
      organization_id: params.organizationId,
      website_id: params.websiteId,
      recommendation_type: c.recommendation_type,
      title: c.title,
      target_keyword: c.target_keyword,
      secondary_keywords: c.secondary_keywords,
      cluster_name: c.cluster_name,
      search_intent: c.search_intent,
      recommended_format: c.recommended_format,
      target_url: c.target_url,
      priority_level: c.priority_level,
      priority_score: c.priority_score,
      rationale: c.rationale,
      evidence_sources_json: c.evidence_sources_json,
      linked_keyword_id: c.linked_keyword_id,
      linked_cluster_id: c.linked_cluster_id,
      linked_gap_id: c.linked_gap_id,
      linked_citation_opportunity_id: c.linked_citation_opportunity_id,
      ai_provider: usedProvider,
      status: 'proposed',
      created_by: params.userId,
    }));

    const { error: insErr } = await params.supabase.from('content_strategy_plans').insert(rows);
    if (insErr) throw new Error(insErr.message);
  }

  const { data: persisted } = await params.supabase
    .from('content_strategy_plans')
    .select('*')
    .eq('website_id', params.websiteId)
    .order('priority_score', { ascending: false })
    .limit(40);

  return {
    recommendations: persisted ?? [],
    aiProviderUsed: usedProvider,
    aiNotice,
    evidenceSummary: {
      keywordsCount: ctx.keywords.length,
      clustersCount: ctx.clusters.length,
      gapsCount: ctx.gaps.length,
      seoFindingsCount: ctx.seoFindings.length,
      citationOpportunitiesCount: ctx.citationOpportunities.length,
      crawledPagesCount: ctx.crawledPages.length,
    },
  };
}

export async function listContentStrategyPlans(supabase: SupabaseClient, websiteId: string) {
  const { data, error } = await supabase
    .from('content_strategy_plans')
    .select('*')
    .eq('website_id', websiteId)
    .order('priority_score', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) throw new Error(error.message);
  return data ?? [];
}
