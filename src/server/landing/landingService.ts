import { Type, type Schema } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { getAiProvider } from '@/src/server/ai/providerRegistry';
import { assertOrgMonthlyAiQuota, recordAiUsageAndQuota } from '@/src/server/ai/pricingAndLimiter';
import { AiProviderError, type SupportedAiProviderId } from '@/src/server/ai/types';
import { countWords } from '@/src/server/content/contentService';
import { secureFetch } from '@/src/server/crawler/ssrfGuard';
import { inspectLandingHtml } from './landingAnalyzer';

const landingAuditAiSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    recommendedLayout: { type: Type.STRING, enum: ['A', 'B', 'C', 'D'] },
    layoutRationale: { type: Type.STRING },
    headlineAlternatives: { type: Type.ARRAY, items: { type: Type.STRING } },
    subheadlineAlternatives: { type: Type.ARRAY, items: { type: Type.STRING } },
    ctaRecommendations: { type: Type.ARRAY, items: { type: Type.STRING } },
    benefitCopy: { type: Type.ARRAY, items: { type: Type.STRING } },
    faqRecommendations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          question: { type: Type.STRING },
          answer: { type: Type.STRING },
        },
        required: ['question', 'answer'],
      },
    },
    seoMeta: {
      type: Type.OBJECT,
      properties: {
        indexRecommendation: { type: Type.STRING, enum: ['index', 'noindex'] },
        rationale: { type: Type.STRING },
        proposedTitle: { type: Type.STRING },
        proposedMetaDescription: { type: Type.STRING },
      },
      required: ['indexRecommendation', 'rationale', 'proposedTitle', 'proposedMetaDescription'],
    },
    aeoImprovements: { type: Type.ARRAY, items: { type: Type.STRING } },
    sectionOrdering: { type: Type.ARRAY, items: { type: Type.STRING } },
    mobileUxRecommendations: { type: Type.ARRAY, items: { type: Type.STRING } },
    recommendations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          category: {
            type: Type.STRING,
            enum: [
              'hero',
              'cta',
              'benefits',
              'how_it_works',
              'social_proof',
              'faq',
              'risk_reversal',
              'seo_meta',
              'aeo',
              'section_order',
              'mobile_ux',
              'typography_spacing',
            ],
          },
          priority: { type: Type.STRING, enum: ['Critical', 'High', 'Medium', 'Low'] },
          title: { type: Type.STRING },
          currentEvidence: { type: Type.STRING },
          proposedRecommendation: { type: Type.STRING },
          alternatives: { type: Type.ARRAY, items: { type: Type.STRING } },
          requiresProof: { type: Type.BOOLEAN },
          missingProofPlaceholder: { type: Type.STRING, nullable: true },
        },
        required: [
          'category',
          'priority',
          'title',
          'currentEvidence',
          'proposedRecommendation',
          'alternatives',
          'requiresProof',
          'missingProofPlaceholder',
        ],
      },
    },
  },
  required: [
    'recommendedLayout',
    'layoutRationale',
    'headlineAlternatives',
    'subheadlineAlternatives',
    'ctaRecommendations',
    'benefitCopy',
    'faqRecommendations',
    'seoMeta',
    'aeoImprovements',
    'sectionOrdering',
    'mobileUxRecommendations',
    'recommendations',
  ],
};

const landingAuditAiZod = z.object({
  recommendedLayout: z.enum(['A', 'B', 'C', 'D']),
  layoutRationale: z.string().min(10).max(400),
  headlineAlternatives: z.array(z.string().min(6).max(140)).min(2).max(5),
  subheadlineAlternatives: z.array(z.string().min(10).max(260)).min(2).max(4),
  ctaRecommendations: z.array(z.string().min(3).max(60)).min(2).max(4),
  benefitCopy: z.array(z.string().min(8).max(220)).min(3).max(5),
  faqRecommendations: z
    .array(z.object({ question: z.string().min(6).max(180), answer: z.string().min(12).max(400) }))
    .min(3)
    .max(10),
  seoMeta: z.object({
    indexRecommendation: z.enum(['index', 'noindex']),
    rationale: z.string().min(8).max(300),
    proposedTitle: z.string().min(8).max(80),
    proposedMetaDescription: z.string().min(20).max(175),
  }),
  aeoImprovements: z.array(z.string().min(8).max(240)).min(2).max(6),
  sectionOrdering: z.array(z.string().min(3).max(120)).min(5).max(12),
  mobileUxRecommendations: z.array(z.string().min(8).max(240)).min(2).max(6),
  recommendations: z
    .array(
      z.object({
        category: z.enum([
          'hero',
          'cta',
          'benefits',
          'how_it_works',
          'social_proof',
          'faq',
          'risk_reversal',
          'seo_meta',
          'aeo',
          'section_order',
          'mobile_ux',
          'typography_spacing',
        ]),
        priority: z.enum(['Critical', 'High', 'Medium', 'Low']),
        title: z.string().min(5).max(140),
        currentEvidence: z.string().min(5).max(300),
        proposedRecommendation: z.string().min(8).max(500),
        alternatives: z.array(z.string()).max(4),
        requiresProof: z.boolean(),
        missingProofPlaceholder: z.string().nullable(),
      })
    )
    .min(3)
    .max(12),
});

function resolveTargetUrl(domain: string, pageUrl: string): string {
  if (/^https?:\/\//i.test(pageUrl)) {
    const parsed = new URL(pageUrl);
    const normSite = domain.replace(/^www\./, '').toLowerCase();
    const normHost = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (normHost !== normSite && !normHost.endsWith(`.${normSite}`)) {
      throw new AiProviderError({
        message: `Landing page URL host (${parsed.hostname}) must belong to verified website domain (${domain}).`,
        code: 'BAD_REQUEST',
        statusCode: 400,
        provider: 'gemini',
      });
    }
    return parsed.toString();
  }
  const path = pageUrl.startsWith('/') ? pageUrl : `/${pageUrl}`;
  return `https://${domain}${path}`;
}

export async function runLandingPageAudit(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  userId: string;
  domain: string;
  businessName: string;
  industry: string;
  pageUrl: string;
  audience: string;
  offer: string;
  conversionGoal: string;
  trafficSource: string;
  brandVoice: string;
  fetchLiveIfMissing: boolean;
  useAiEnrichment: boolean;
  providerId?: SupportedAiProviderId;
}) {
  const resolvedUrl = resolveTargetUrl(params.domain, params.pageUrl);

  const [crawledPageRes, factsRes, gscRes] = await Promise.all([
    params.supabase
      .from('crawled_pages')
      .select('id, url, title, meta_description, h1_texts, headings_json, response_time_ms, word_count, schema_types, has_viewport')
      .eq('website_id', params.websiteId)
      .or(`url.eq.${resolvedUrl},url.eq.${params.pageUrl}`)
      .limit(1)
      .maybeSingle(),
    params.supabase
      .from('knowledge_facts')
      .select('fact_key, fact_value, source_url')
      .eq('website_id', params.websiteId)
      .in('verification_status', ['verified', 'corrected'])
      .limit(25),
    params.supabase
      .from('integrations')
      .select('status, account_detail, last_synced_at')
      .eq('website_id', params.websiteId)
      .eq('provider', 'gsc')
      .maybeSingle(),
  ]);

  let htmlContent = '';
  let measuredResponseTimeMs: number | null = crawledPageRes.data?.response_time_ms ?? null;

  if (params.fetchLiveIfMissing) {
    const fetchRes = await secureFetch(resolvedUrl, {
      timeoutMs: 9000,
      maxBytes: 1_500_000,
      allowedContentTypes: ['text/html', 'application/xhtml+xml'],
    });
    if (fetchRes.ok && fetchRes.body) {
      htmlContent = fetchRes.body;
      measuredResponseTimeMs = fetchRes.responseTimeMs;
    } else if (!crawledPageRes.data) {
      throw new AiProviderError({
        message: `Unable to fetch ${resolvedUrl}: ${fetchRes.error ?? `HTTP ${fetchRes.status}`}`,
        code: 'BAD_REQUEST',
        statusCode: 400,
        provider: params.providerId ?? 'gemini',
      });
    }
  }

  if (!htmlContent && crawledPageRes.data) {
    const cp = crawledPageRes.data;
    const h1s = Array.isArray(cp.h1_texts) ? cp.h1_texts : [];
    const headings = Array.isArray(cp.headings_json) ? cp.headings_json : [];
    htmlContent = `<!doctype html><html><head>${cp.has_viewport ? '<meta name="viewport" content="width=device-width,initial-scale=1">' : ''}<title>${cp.title || ''}</title><meta name="description" content="${cp.meta_description || ''}">${Array.isArray(cp.schema_types) && cp.schema_types.includes('FAQPage') ? '<script type="application/ld+json">{"@type":"FAQPage"}</script>' : ''}</head><body>${h1s.map((h) => `<h1>${h}</h1>`).join('')}${headings.map((h: { tag?: string; text?: string }) => `<${h.tag || 'h2'}>${h.text || ''}</${h.tag || 'h2'}>`).join('')}</body></html>`;
  }

  const deterministic = inspectLandingHtml({
    html: htmlContent,
    pageUrl: resolvedUrl,
    trafficSource: params.trafficSource,
    conversionGoal: params.conversionGoal,
    responseTimeMs: measuredResponseTimeMs,
  });

  const gscBaseline =
    gscRes.data?.status === 'connected'
      ? {
          connected: true,
          note: `Search Console linked (${gscRes.data.account_detail ?? 'property verified'}). Live GSC query metrics sync on property refresh.`,
        }
      : {
          connected: false,
          note: 'Google Search Console not connected. Connect GSC in Integrations to compare live impressions and clicks.',
        };

  let aiEnriched: z.infer<typeof landingAuditAiZod> | null = null;
  let usedProvider = 'deterministic';
  let usedModel = 'rule-based';

  if (params.useAiEnrichment) {
    const provider = getAiProvider(params.providerId ?? 'gemini');
    if (provider.isConfigured()) {
      const res = await provider.generateStructured({
        systemInstruction: [
          'You are a Principal Conversion Copywriter & Landing Page Architect.',
          'Follow the rule: ONE offer -> ONE audience -> ONE primary action.',
          'CRITICAL: NEVER invent customer testimonials, client logos, statistics, prices, guarantees, or results.',
          'When proof is missing from verifiedKnowledgeFacts or extractedSignals, insert explicit placeholders like {{testimonial}}, {{price}}, {{metric}} and mark requiresProof: true.',
          'Avoid hyphens inside copy, avoid generic CTAs ("Learn more", "Submit"), and NEVER use banned filler words (revolutionize, supercharge, cutting edge, effortless, transform your workflow, take it to the next level, harness the power, world class).',
        ].join(' '),
        prompt: JSON.stringify({
          website: { domain: params.domain, businessName: params.businessName, industry: params.industry },
          intake: {
            pageUrl: resolvedUrl,
            audience: params.audience || 'Not specified — state reasonable assumption clearly',
            offer: params.offer || 'Not specified — infer strictly from extracted page copy',
            conversionGoal: params.conversionGoal,
            trafficSource: params.trafficSource,
            brandVoice: params.brandVoice,
          },
          verifiedKnowledgeFacts: factsRes.data ?? [],
          extractedSignals: deterministic.extractedSignals,
          missingProofItems: deterministic.missingProofItems,
          baselineDimensions: deterministic.dimensions,
        }),
        responseSchema: landingAuditAiSchema,
        zodSchema: landingAuditAiZod,
        thinkingLevel: 'LOW',
      });
      aiEnriched = res.data;
      usedProvider = provider.id;
      usedModel = res.modelId;

      await recordAiUsageAndQuota({
        supabase: params.supabase,
        organizationId: params.organizationId,
        websiteId: params.websiteId,
        feature: 'landing_audit',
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

  const analysisPayload = {
    dimensions: deterministic.dimensions,
    extractedSignals: deterministic.extractedSignals,
    headlineAlternatives: aiEnriched?.headlineAlternatives ?? [
      `${params.offer || params.businessName} for ${params.audience || 'high-intent buyers'} without wasted budget`,
      `The structured platform for ${params.audience || 'modern teams'}`,
    ],
    subheadlineAlternatives: aiEnriched?.subheadlineAlternatives ?? [
      `Clear ${params.conversionGoal} workflow tailored to ${params.audience || params.industry} using verified site signals.`,
    ],
    ctaRecommendations: aiEnriched?.ctaRecommendations ?? [
      params.conversionGoal === 'trial'
        ? 'Start free trial'
        : params.conversionGoal === 'demo'
        ? 'Book a demo'
        : 'Get started now',
    ],
    benefitCopy: aiEnriched?.benefitCopy ?? [
      'Faster Clarity: Show the exact outcome in the first screen without jargon.',
      'Verified Proof: Pair every benefit statement with first party data or {{testimonial}}.',
      'Single Action: Remove competing navigation and secondary buttons above the fold.',
    ],
    faqRecommendations: aiEnriched?.faqRecommendations ?? [
      {
        question: `Who is ${params.businessName} built for?`,
        answer: `${params.businessName} serves ${params.audience || params.industry} teams seeking ${params.offer || 'measurable outcomes'}.`,
      },
      {
        question: 'What happens after I take the primary action?',
        answer: `Visitors complete the ${params.conversionGoal} flow and receive next step guidance. {{sla_or_timeline}}`,
      },
    ],
    seoMeta: aiEnriched?.seoMeta ?? {
      indexRecommendation: params.trafficSource === 'ads' ? 'noindex' : 'index',
      rationale:
        params.trafficSource === 'ads'
          ? 'Ad only campaign pages should use noindex to prevent thin duplicate indexation.'
          : 'Evergreen search landing page should be indexed with custom title and meta description.',
      proposedTitle: deterministic.extractedSignals.currentTitle || `${params.businessName} | ${params.offer || params.industry}`,
      proposedMetaDescription:
        deterministic.extractedSignals.currentMetaDescription ||
        `Explore ${params.offer || params.businessName} for ${params.audience || params.industry}.`,
    },
    aeoImprovements: aiEnriched?.aeoImprovements ?? [
      'Convert core objections into plain question H2/H3 headings with concise 40 word answers.',
      'Add valid FAQPage JSON-LD matching the visible FAQ section.',
    ],
    sectionOrdering: aiEnriched?.sectionOrdering ?? [
      '1. Hero (Headline, Subheadline, Primary CTA, One Proof Signal, Hero Visual)',
      '2. Problem to Solution',
      '3. Benefits (3 to 5 outcome bullets)',
      '4. Tagline Reveal (standalone big type section)',
      '5. How It Works (3 steps)',
      '6. Social Proof ({{testimonial}} / {{logo_strip}})',
      '7. FAQ (6 to 12 questions)',
      '8. Risk Reversal',
      '9. Final CTA (identical to top)',
    ],
    mobileUxRecommendations: aiEnriched?.mobileUxRecommendations ?? [
      'Verify zero horizontal overflow at 390px viewport width.',
      'Keep primary CTA visible above the fold on mobile without oversized hero padding.',
    ],
  };

  const { data: audit, error: auditErr } = await params.supabase
    .from('landing_page_audits')
    .insert({
      organization_id: params.organizationId,
      website_id: params.websiteId,
      crawled_page_id: crawledPageRes.data?.id ?? null,
      page_url: resolvedUrl,
      audience: params.audience,
      offer: params.offer,
      conversion_goal: params.conversionGoal,
      traffic_source: params.trafficSource,
      brand_voice: params.brandVoice,
      recommended_layout: aiEnriched?.recommendedLayout ?? deterministic.recommendedLayout,
      layout_rationale: aiEnriched?.layoutRationale ?? deterministic.layoutRationale,
      overall_score: deterministic.overallScore,
      section_scores_json: deterministic.sectionScores,
      analysis_json: analysisPayload,
      missing_proof_items: deterministic.missingProofItems,
      gsc_baseline_json: gscBaseline,
      ai_provider: usedProvider,
      model_id: usedModel,
      created_by: params.userId,
    })
    .select('*')
    .single();

  if (auditErr || !audit) {
    throw new AiProviderError({
      message: `Failed saving landing page audit: ${auditErr?.message ?? 'Unknown error'}`,
      code: 'UPSTREAM_ERROR',
      statusCode: 500,
      provider: 'gemini',
    });
  }

  const recsToInsert = (
    aiEnriched?.recommendations ??
    deterministic.dimensions
      .filter((d) => d.status !== 'strong' && d.status !== 'not_measured')
      .slice(0, 8)
      .map((d) => ({
        category: d.key.includes('hero') || d.key === 'above_the_fold'
          ? 'hero'
          : d.key === 'primary_cta' || d.key === 'final_cta'
          ? 'cta'
          : d.key === 'social_proof'
          ? 'social_proof'
          : d.key === 'faqs'
          ? 'faq'
          : d.key === 'seo_metadata'
          ? 'seo_meta'
          : d.key === 'aeo_coverage'
          ? 'aeo'
          : d.key === 'mobile_responsiveness'
          ? 'mobile_ux'
          : 'benefits',
        priority: d.status === 'missing' ? ('High' as const) : ('Medium' as const),
        title: d.label,
        currentEvidence: d.finding,
        proposedRecommendation: d.recommendation,
        alternatives: [],
        requiresProof: d.key === 'social_proof' || d.key === 'risk_reversal',
        missingProofPlaceholder:
          d.key === 'social_proof'
            ? '{{testimonial}}'
            : d.key === 'risk_reversal'
            ? '{{risk_reversal}}'
            : null,
      }))
  ).map((r) => ({
    organization_id: params.organizationId,
    website_id: params.websiteId,
    audit_id: audit.id,
    category: r.category,
    priority: r.priority,
    title: r.title,
    current_evidence: r.currentEvidence,
    proposed_recommendation: r.proposedRecommendation,
    alternatives_json: r.alternatives,
    requires_proof: r.requiresProof,
    missing_proof_placeholder: r.missingProofPlaceholder,
    status: 'open',
  }));

  const { data: recommendations } = await params.supabase
    .from('landing_page_recommendations')
    .insert(recsToInsert)
    .select('*');

  return {
    audit,
    recommendations: recommendations ?? [],
  };
}

const landingOptimizeZod = z.object({
  title: z.string().min(4).max(160),
  seoMetaTitle: z.string().min(8).max(80),
  seoMetaDescription: z.string().min(20).max(175),
  heroHeadline: z.string().min(6).max(150),
  heroSubheadline: z.string().min(10).max(280),
  primaryCta: z.string().min(3).max(60),
  taglineReveal: z.string().min(12).max(280),
  bodyMarkdown: z.string().min(100).max(15000),
  missingProofPlaceholders: z.array(z.string()).max(10),
});

const landingOptimizeSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    seoMetaTitle: { type: Type.STRING },
    seoMetaDescription: { type: Type.STRING },
    heroHeadline: { type: Type.STRING },
    heroSubheadline: { type: Type.STRING },
    primaryCta: { type: Type.STRING },
    taglineReveal: { type: Type.STRING },
    bodyMarkdown: { type: Type.STRING },
    missingProofPlaceholders: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
  required: [
    'title',
    'seoMetaTitle',
    'seoMetaDescription',
    'heroHeadline',
    'heroSubheadline',
    'primaryCta',
    'taglineReveal',
    'bodyMarkdown',
    'missingProofPlaceholders',
  ],
};

export async function generateOptimizedLandingCopy(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  userId: string;
  planId: string;
  promptsLimit: number;
  domain: string;
  businessName: string;
  industry: string;
  pageUrl: string;
  audience: string;
  offer: string;
  conversionGoal: string;
  trafficSource: string;
  brandVoice: string;
  originalCopy: string;
  instructions: string;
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

  const { data: verifiedFacts } = await params.supabase
    .from('knowledge_facts')
    .select('fact_key, fact_value, source_url')
    .eq('website_id', params.websiteId)
    .in('verification_status', ['verified', 'corrected'])
    .limit(25);

  const provider = getAiProvider(params.providerId ?? 'gemini');
  const structured = await provider.generateStructured({
    systemInstruction: [
      'You are optimizing a high converting landing page following strict strategy and copy discipline.',
      'One offer -> one audience -> one primary action.',
      'NEVER invent testimonials, client logos, stats, prices, or guarantees. Insert {{testimonial}}, {{price}}, {{metric}} placeholders wherever proof is missing from verifiedKnowledgeFacts.',
      'No hyphens inside sentences, no banned buzzwords, sentence case for headings and buttons, and include Hero, Problem to Solution, Benefits, Tagline Reveal (minimum 2 lines), How It Works (3 steps), Proof Placeholders, FAQ (6+ questions), Risk Reversal, and Final CTA.',
    ].join(' '),
    prompt: JSON.stringify({
      business: { name: params.businessName, domain: params.domain, industry: params.industry },
      pageUrl: params.pageUrl,
      audience: params.audience,
      offer: params.offer,
      conversionGoal: params.conversionGoal,
      trafficSource: params.trafficSource,
      brandVoice: params.brandVoice,
      originalCopy: params.originalCopy.slice(0, 5000),
      instructions: params.instructions,
      verifiedKnowledgeFacts: verifiedFacts ?? [],
    }),
    responseSchema: landingOptimizeSchema,
    zodSchema: landingOptimizeZod,
    thinkingLevel: 'LOW',
  });

  const d = structured.data;
  const wordCount = countWords(d.bodyMarkdown);
  const metadataJson = {
    metaTitle: d.seoMetaTitle,
    metaDescription: d.seoMetaDescription,
    heroHeadline: d.heroHeadline,
    heroSubheadline: d.heroSubheadline,
    primaryCta: d.primaryCta,
    taglineReveal: d.taglineReveal,
    missingProofPlaceholders: d.missingProofPlaceholders,
    originalCopySnapshot: params.originalCopy.slice(0, 5000),
  };

  const { data: draft, error: draftErr } = await params.supabase
    .from('content_drafts')
    .insert({
      organization_id: params.organizationId,
      website_id: params.websiteId,
      created_by: params.userId,
      title: d.title,
      topic: `${params.offer} — ${params.audience}`,
      target_topic: params.offer,
      search_intent: 'Commercial',
      format: 'Landing Page Optimization',
      content_type: 'landing_page_optimization',
      target_url: params.pageUrl,
      body: d.bodyMarkdown,
      aeo_score: 88,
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
      message: `Failed saving optimized landing copy draft: ${draftErr?.message ?? 'Unknown error'}`,
      code: 'UPSTREAM_ERROR',
      statusCode: 500,
      provider: provider.id,
    });
  }

  await params.supabase.from('content_versions').insert({
    organization_id: params.organizationId,
    draft_id: draft.id,
    version_number: 1,
    title: d.title,
    body: d.bodyMarkdown,
    metadata_json: metadataJson,
    ai_provider: provider.id,
    model_id: structured.modelId,
    change_note: `Landing Page Optimizer v1 (${params.conversionGoal})`,
    created_by: params.userId,
  });

  await recordAiUsageAndQuota({
    supabase: params.supabase,
    organizationId: params.organizationId,
    websiteId: params.websiteId,
    feature: 'landing_optimization',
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

  return { draft, usage: structured.usage };
}
