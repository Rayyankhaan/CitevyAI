import { Type, type Schema } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { getAiProvider } from '@/src/server/ai/providerRegistry';
import { assertOrgMonthlyAiQuota, recordAiUsageAndQuota } from '@/src/server/ai/pricingAndLimiter';
import type { SupportedAiProviderId } from '@/src/server/ai/types';
import type { ContentBriefOutlineNode } from '@/src/types/rankpilot';

export interface DeterministicBriefInput {
  domain: string;
  businessName: string;
  industry: string;
  primaryKeyword: string;
  secondaryKeywords: string[];
  searchIntent: 'Transactional' | 'Commercial' | 'Local' | 'Informational' | 'Navigational';
  topicTitle?: string;
  targetUrl?: string;
  targetWordCount?: number;
  crawledPages: Array<{ url: string; title: string | null; h1_texts?: string[] }>;
  competitorPages: Array<{ url: string; competitor_domain: string; title: string | null; word_count: number; headings_json?: unknown[] }>;
  citationOpportunities: Array<{ title: string; description: string; target_url: string }>;
  aeoQuestions: Array<{ question: string }>;
}

export interface GeneratedBriefPayload {
  seoTitle: string;
  slug: string;
  targetUrl: string;
  metaDescription: string;
  searchIntent: 'Transactional' | 'Commercial' | 'Local' | 'Informational' | 'Navigational';
  primaryKeyword: string;
  secondaryKeywords: string[];
  h1: string;
  outlineJson: ContentBriefOutlineNode[];
  questionsToAnswer: string[];
  recommendedSections: string[];
  internalLinkingSuggestions: Array<{ url: string; anchorText: string; reason: string }>;
  externalReferencesJson: Array<{ label: string; guidance: string }>;
  schemaRecommendations: Array<{ schemaType: string; reason: string }>;
  competitorObservations: string[];
  aiCitationOpportunities: string[];
  qualityRequirements: string[];
  targetWordCount: number;
}

function buildSlug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 70) || 'content-guide';
}

export function buildDeterministicContentBrief(input: DeterministicBriefInput): GeneratedBriefPayload {
  const cleanTitle = input.topicTitle?.trim() || `${input.primaryKeyword} — Complete Guide | ${input.businessName}`;
  const slug = buildSlug(input.primaryKeyword);
  const targetUrl =
    input.targetUrl && input.targetUrl.trim()
      ? input.targetUrl.trim().startsWith('/')
        ? input.targetUrl.trim()
        : `/${input.targetUrl.trim()}`
      : `/guides/${slug}`;

  const seoTitle = cleanTitle.slice(0, 62);
  const h1 = input.topicTitle?.trim() || `${input.primaryKeyword}: Key Workflows, Benchmarks & Implementation`;
  const metaDescription = `Explore ${input.primaryKeyword} for ${input.industry} teams: verified capabilities, comparison criteria, implementation steps, and FAQs from ${input.businessName}.`.slice(
    0,
    158
  );

  const intentSections: Record<DeterministicBriefInput['searchIntent'], ContentBriefOutlineNode[]> = {
    Commercial: [
      { level: 'H2', heading: `What to Evaluate in ${input.primaryKeyword}`, notes: 'Direct answer summary within the first 80 words for AI/AEO extraction.' },
      { level: 'H3', heading: 'Core Selection Criteria & Trade-offs', notes: 'Compare measurable technical capabilities, limits, and total cost of ownership.' },
      { level: 'H2', heading: `How ${input.businessName} Approaches ${input.primaryKeyword}`, notes: 'Cite only verified product facts from Business Knowledge Graph.' },
      { level: 'H2', heading: 'Comparison Checklist & Readiness Matrix', notes: 'Structured table comparing options without unverified competitor claims.' },
      { level: 'H2', heading: 'Frequently Asked Questions', notes: 'Concise 2-4 sentence answers aligned with FAQPage schema.' },
    ],
    Transactional: [
      { level: 'H2', heading: `Why Teams Choose ${input.businessName} for ${input.primaryKeyword}`, notes: 'Lead with specific verified outcome and primary CTA.' },
      { level: 'H2', heading: 'Included Capabilities & Architecture', notes: 'List concrete deliverables, security, and onboarding timeline.' },
      { level: 'H3', heading: 'Onboarding & Verification Steps', notes: 'Show step-by-step setup requirements.' },
      { level: 'H2', heading: 'Security, Reliability & Support Guarantees', notes: 'Include factual SLAs or verified compliance statements only.' },
      { level: 'H2', heading: 'Pricing & Plan Questions', notes: 'Use [VERIFY: pricing] if exact numbers are not verified in Knowledge Graph.' },
    ],
    Informational: [
      { level: 'H2', heading: `What Is ${input.primaryKeyword}?`, notes: 'Concise definition optimized for featured snippets and AI citations.' },
      { level: 'H2', heading: 'Why It Matters & Common Failure Modes', notes: 'Explain root causes and diagnostic signals.' },
      { level: 'H2', heading: `Step-by-Step Guide to ${input.primaryKeyword}`, notes: 'Numbered practical workflow with concrete checks.' },
      { level: 'H3', heading: 'Validation & Ongoing Monitoring', notes: 'Detail how readers verify results safely.' },
      { level: 'H2', heading: 'Frequently Asked Questions', notes: 'Answer high-intent follow-up questions cleanly.' },
    ],
    Local: [
      { level: 'H2', heading: `${input.primaryKeyword} Services by ${input.businessName}`, notes: 'Reference verified location, hours, and service area.' },
      { level: 'H2', heading: 'Service Coverage & Local Turnaround', notes: 'Highlight specific neighborhoods/regions verified in Business Locations.' },
      { level: 'H2', heading: 'Booking Process & Local FAQs', notes: 'Align NAP details identically with Google Business Profile.' },
    ],
    Navigational: [
      { level: 'H2', heading: `${input.businessName} ${input.primaryKeyword} Overview`, notes: 'Provide fast links to core product/account pages.' },
      { level: 'H2', heading: 'Key Resources & Documentation', notes: 'Link directly to verified internal URLs.' },
    ],
  };

  const questionsFromAeo = input.aeoQuestions.map((q) => q.question).slice(0, 5);
  const defaultQuestions = [
    `What is ${input.primaryKeyword} and who is it built for?`,
    `How do teams evaluate ${input.primaryKeyword} without risking implementation errors?`,
    `What verified capabilities does ${input.businessName} provide for ${input.primaryKeyword}?`,
  ];
  const questionsToAnswer = Array.from(new Set([...questionsFromAeo, ...defaultQuestions])).slice(0, 7);

  const internalLinkingSuggestions = input.crawledPages
    .slice(0, 6)
    .map((p) => {
      let pathname = p.url;
      try {
        pathname = new URL(p.url).pathname || '/';
      } catch {
        // keep relative
      }
      return {
        url: pathname,
        anchorText: p.title ? p.title.slice(0, 65) : pathname,
        reason: `Connect topic cluster to existing crawled page (${pathname}).`,
      };
    });

  const competitorObservations =
    input.competitorPages.length > 0
      ? input.competitorPages.slice(0, 5).map(
          (cp) => `${cp.competitor_domain} covers "${cp.title ?? cp.url}" (${cp.word_count} words crawled).`
        )
      : ['No crawled competitor pages stored yet — run Competitor Analysis to populate real competitor page benchmarks.'];

  const aiCitationOpportunities =
    input.citationOpportunities.length > 0
      ? input.citationOpportunities.slice(0, 5).map((op) => `${op.title}: ${op.description.slice(0, 140)}`)
      : [
          'Include a 40-60 word answer-first summary right below the primary H1/H2 for LLM citation extraction.',
          'Add concrete, verifiable specifications rather than generic marketing claims.',
        ];

  const schemaRecommendations = [
    {
      schemaType: input.searchIntent === 'Informational' ? 'Article' : 'WebPage',
      reason: `Primary entity & editorial markup for ${input.searchIntent} search intent.`,
    },
    {
      schemaType: 'FAQPage',
      reason: 'Structured Q&A eligibility for search snippets and AI answer extraction.',
    },
  ];
  if (input.searchIntent === 'Local') {
    schemaRecommendations.push({
      schemaType: 'LocalBusiness',
      reason: 'Aligns geographic service coverage and verified NAP attributes.',
    });
  }

  return {
    seoTitle,
    slug,
    targetUrl,
    metaDescription,
    searchIntent: input.searchIntent,
    primaryKeyword: input.primaryKeyword,
    secondaryKeywords: input.secondaryKeywords,
    h1,
    outlineJson: intentSections[input.searchIntent],
    questionsToAnswer,
    recommendedSections: intentSections[input.searchIntent].map((s) => `${s.level}: ${s.heading}`),
    internalLinkingSuggestions,
    externalReferencesJson: [
      {
        label: 'Primary Source Documentation / Standards',
        guidance: 'Link only to authoritative primary documentation or verified standards — never fabricate statistics.',
      },
    ],
    schemaRecommendations,
    competitorObservations,
    aiCitationOpportunities,
    qualityRequirements: [
      'Avoid keyword stuffing: place primary keyword naturally in H1, intro, 1-2 subheadings, and meta description.',
      'Cite only facts verified in Knowledge Graph or crawled pages; mark missing data with [VERIFY: ...].',
      'Include clear scannable H2/H3 structure, concise paragraphs (<= 4 sentences), and alt text for any media.',
      `Target realistic editorial depth (~${input.targetWordCount ?? 1400} words) matching user intent.`,
    ],
    targetWordCount: input.targetWordCount ?? 1400,
  };
}

const briefAiZod = z.object({
  seoTitle: z.string().min(4).max(160),
  metaDescription: z.string().min(30).max(175),
  h1: z.string().min(4).max(180),
  outline: z
    .array(
      z.object({
        level: z.enum(['H2', 'H3']),
        heading: z.string().min(2).max(180),
        notes: z.string().min(2).max(400),
      })
    )
    .min(3)
    .max(16),
  questionsToAnswer: z.array(z.string().min(5).max(240)).min(2).max(10),
  qualityRequirements: z.array(z.string().min(5).max(240)).min(2).max(8),
});

const briefAiGeminiSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    seoTitle: { type: Type.STRING },
    metaDescription: { type: Type.STRING },
    h1: { type: Type.STRING },
    outline: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          level: { type: Type.STRING, enum: ['H2', 'H3'] },
          heading: { type: Type.STRING },
          notes: { type: Type.STRING },
        },
        required: ['level', 'heading', 'notes'],
      },
    },
    questionsToAnswer: { type: Type.ARRAY, items: { type: Type.STRING } },
    qualityRequirements: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: ['seoTitle', 'metaDescription', 'h1', 'outline', 'questionsToAnswer', 'qualityRequirements'],
};

export async function generateAndSaveContentBrief(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  userId: string;
  planId: string;
  promptsLimit: number;
  primaryKeyword: string;
  secondaryKeywords?: string[];
  searchIntent: 'Transactional' | 'Commercial' | 'Local' | 'Informational' | 'Navigational';
  targetUrl?: string;
  topicTitle?: string;
  targetWordCount?: number;
  strategyPlanId?: string;
  campaignId?: string;
  useAiEnrichment?: boolean;
  providerId?: SupportedAiProviderId;
}) {
  const [siteRes, pagesRes, compPagesRes, citRes, aeoRes] = await Promise.all([
    params.supabase.from('websites').select('domain, business_name, industry').eq('id', params.websiteId).single(),
    params.supabase.from('crawled_pages').select('url, title, h1_texts').eq('website_id', params.websiteId).eq('http_status', 200).limit(12),
    params.supabase
      .from('competitor_crawled_pages')
      .select('url, competitor_domain, title, word_count, headings_json')
      .eq('website_id', params.websiteId)
      .limit(8),
    params.supabase
      .from('ai_citation_opportunities')
      .select('title, description, target_url')
      .eq('website_id', params.websiteId)
      .eq('status', 'open')
      .limit(6),
    params.supabase.from('aeo_opportunities').select('question').eq('website_id', params.websiteId).eq('status', 'open').limit(8),
  ]);

  if (siteRes.error || !siteRes.data) {
    throw new Error('Website record not found for brief generation.');
  }

  let briefData = buildDeterministicContentBrief({
    domain: siteRes.data.domain,
    businessName: siteRes.data.business_name,
    industry: siteRes.data.industry,
    primaryKeyword: params.primaryKeyword,
    secondaryKeywords: params.secondaryKeywords ?? [],
    searchIntent: params.searchIntent,
    topicTitle: params.topicTitle,
    targetUrl: params.targetUrl,
    targetWordCount: params.targetWordCount,
    crawledPages: pagesRes.data ?? [],
    competitorPages: compPagesRes.data ?? [],
    citationOpportunities: citRes.data ?? [],
    aeoQuestions: aeoRes.data ?? [],
  });

  let aiProviderUsed = 'deterministic';
  let modelIdUsed = 'rule-based';
  let aiNotice: string | null = null;

  const provider = getAiProvider(params.providerId ?? 'gemini');
  if (params.useAiEnrichment !== false) {
    if (!provider.isConfigured()) {
      aiNotice = 'AI provider not connected — generated structured SEO content brief from real site, competitor, and citation data.';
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

        const aiRes = await provider.generateStructured({
          systemInstruction:
            'You are a senior SEO Content Architect. Produce a sharp, actionable brief outline and metadata grounded strictly in the provided domain, keyword, crawled pages, and competitor pages. Never invent statistics or metrics.',
          prompt: `Create an SEO content brief for:\nBusiness: ${siteRes.data.business_name} (${siteRes.data.domain})\nPrimary Keyword: ${params.primaryKeyword}\nSecondary Keywords: ${(params.secondaryKeywords ?? []).join(', ') || 'None'}\nIntent: ${params.searchIntent}\nTarget Word Count: ${briefData.targetWordCount}\nCompetitor Pages: ${JSON.stringify(compPagesRes.data ?? [])}\nAEO Questions: ${JSON.stringify(aeoRes.data ?? [])}`,
          responseSchema: briefAiGeminiSchema,
          zodSchema: briefAiZod,
          thinkingLevel: 'LOW',
        });

        briefData = {
          ...briefData,
          seoTitle: aiRes.data.seoTitle,
          metaDescription: aiRes.data.metaDescription,
          h1: aiRes.data.h1,
          outlineJson: aiRes.data.outline,
          recommendedSections: aiRes.data.outline.map((n) => `${n.level}: ${n.heading}`),
          questionsToAnswer: aiRes.data.questionsToAnswer,
          qualityRequirements: aiRes.data.qualityRequirements,
        };
        aiProviderUsed = provider.id;
        modelIdUsed = aiRes.modelId;

        await recordAiUsageAndQuota({
          supabase: params.supabase,
          organizationId: params.organizationId,
          websiteId: params.websiteId,
          feature: 'content_brief',
          provider: provider.id,
          modelId: aiRes.modelId,
          promptTokens: aiRes.usage.promptTokens,
          completionTokens: aiRes.usage.completionTokens,
          totalTokens: aiRes.usage.totalTokens,
          estimatedCostUsd: aiRes.usage.estimatedCostUsd,
          latencyMs: aiRes.usage.latencyMs,
          status: 'success',
          quotaMetric: 'content_generations',
          quotaUnits: 1,
        });
      } catch (err) {
        aiNotice =
          err instanceof Error
            ? `AI brief enrichment unavailable (${err.message}); saved structured deterministic brief.`
            : 'AI brief enrichment unavailable; saved structured deterministic brief.';
      }
    }
  }

  const { data: saved, error: insErr } = await params.supabase
    .from('content_briefs')
    .insert({
      organization_id: params.organizationId,
      website_id: params.websiteId,
      strategy_plan_id: params.strategyPlanId ?? null,
      campaign_id: params.campaignId ?? null,
      seo_title: briefData.seoTitle,
      slug: briefData.slug,
      target_url: briefData.targetUrl,
      meta_description: briefData.metaDescription,
      search_intent: briefData.searchIntent,
      primary_keyword: briefData.primaryKeyword,
      secondary_keywords: briefData.secondaryKeywords,
      h1: briefData.h1,
      outline_json: briefData.outlineJson,
      questions_to_answer: briefData.questionsToAnswer,
      recommended_sections: briefData.recommendedSections,
      internal_linking_suggestions: briefData.internalLinkingSuggestions,
      external_references_json: briefData.externalReferencesJson,
      schema_recommendations: briefData.schemaRecommendations,
      competitor_observations: briefData.competitorObservations,
      ai_citation_opportunities: briefData.aiCitationOpportunities,
      quality_requirements: briefData.qualityRequirements,
      target_word_count: briefData.targetWordCount,
      ai_provider: aiProviderUsed,
      model_id: modelIdUsed,
      status: 'draft',
      created_by: params.userId,
      updated_by: params.userId,
    })
    .select('*')
    .single();

  if (insErr || !saved) {
    throw new Error(insErr?.message ?? 'Failed saving content brief.');
  }

  if (params.strategyPlanId) {
    await params.supabase
      .from('content_strategy_plans')
      .update({ status: 'brief_created' })
      .eq('id', params.strategyPlanId);
  }

  return { brief: saved, aiNotice };
}

export async function listContentBriefs(supabase: SupabaseClient, websiteId: string) {
  const { data, error } = await supabase
    .from('content_briefs')
    .select('*')
    .eq('website_id', websiteId)
    .order('updated_at', { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return data ?? [];
}
