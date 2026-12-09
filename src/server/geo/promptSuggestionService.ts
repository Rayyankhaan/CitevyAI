import { Type, type Schema } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { getAiProvider } from '@/src/server/ai/providerRegistry';
import { recordAiUsageAndQuota } from '@/src/server/ai/pricingAndLimiter';
import type { SupportedAiProviderId } from '@/src/server/ai/types';

export type PromptTypeCategory = 'branded' | 'non_branded' | 'competitor_comparison' | 'general';

export interface PromptSuggestionItem {
  promptText: string;
  topic: string;
  intent: 'Commercial' | 'Transactional' | 'Local' | 'Informational' | 'Comparison';
  promptType: PromptTypeCategory;
  promptCategory: string;
  sourceOrigin: 'website_suggestion' | 'keyword_suggestion';
  sourceKeywordId?: string | null;
  rationale: string;
  isSuggestion: true;
}

const aiSuggestionsSchema = z.object({
  suggestions: z
    .array(
      z.object({
        promptText: z.string().min(8).max(260),
        topic: z.string().min(2).max(80),
        intent: z.enum(['Commercial', 'Transactional', 'Local', 'Informational', 'Comparison']),
        promptType: z.enum(['branded', 'non_branded', 'competitor_comparison']),
        rationale: z.string().min(6).max(240),
      })
    )
    .max(8),
});

const aiSuggestionsGeminiSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    suggestions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          promptText: { type: Type.STRING },
          topic: { type: Type.STRING },
          intent: { type: Type.STRING },
          promptType: { type: Type.STRING },
          rationale: { type: Type.STRING },
        },
        required: ['promptText', 'topic', 'intent', 'promptType', 'rationale'],
      },
    },
  },
  required: ['suggestions'],
};

export function generateDeterministicPromptSuggestions(params: {
  businessName: string;
  domain: string;
  industry: string;
  regionLabel: string;
  crawledPages: Array<{ url: string; title: string | null; h1_texts?: unknown }>;
  keywords: Array<{ id?: string; keyword: string; search_intent?: string | null }>;
  competitors: string[];
  existingPromptTexts: string[];
  filterType?: PromptTypeCategory | 'all';
}): PromptSuggestionItem[] {
  const existingSet = new Set(params.existingPromptTexts.map((t) => t.trim().toLowerCase()));
  const suggestions: PromptSuggestionItem[] = [];
  const seenPrompts = new Set<string>();

  const pushSuggestion = (item: PromptSuggestionItem) => {
    const key = item.promptText.trim().toLowerCase();
    if (!key || existingSet.has(key) || seenPrompts.has(key)) return;
    if (params.filterType && params.filterType !== 'all' && item.promptType !== params.filterType) {
      return;
    }
    seenPrompts.add(key);
    suggestions.push(item);
  };

  const cleanIndustry = params.industry.trim() || 'software';
  const region = params.regionLabel.trim() || 'Global';
  const isGlobal = region.toLowerCase() === 'global';

  // 1. Branded prompts from real business profile
  pushSuggestion({
    promptText: `What is ${params.businessName} (${params.domain}) and who is it best for?`,
    topic: 'Brand Reputation',
    intent: 'Informational',
    promptType: 'branded',
    promptCategory: cleanIndustry,
    sourceOrigin: 'website_suggestion',
    rationale: `Evaluates how AI assistants describe ${params.businessName} directly.`,
    isSuggestion: true,
  });

  pushSuggestion({
    promptText: `Is ${params.businessName} a reliable choice for ${cleanIndustry.toLowerCase()}?`,
    topic: 'Brand Trust',
    intent: 'Commercial',
    promptType: 'branded',
    promptCategory: cleanIndustry,
    sourceOrigin: 'website_suggestion',
    rationale: 'Measures sentiment and proof points surfaced for branded evaluation queries.',
    isSuggestion: true,
  });

  // 2. Non-branded prompts from crawled pages & industry
  pushSuggestion({
    promptText: isGlobal
      ? `Best ${cleanIndustry.toLowerCase()} platforms and tools to consider`
      : `Best ${cleanIndustry.toLowerCase()} providers in ${region}`,
    topic: cleanIndustry,
    intent: isGlobal ? 'Commercial' : 'Local',
    promptType: 'non_branded',
    promptCategory: cleanIndustry,
    sourceOrigin: 'website_suggestion',
    rationale: `Derived from website industry (${cleanIndustry}) and region (${region}).`,
    isSuggestion: true,
  });

  for (const page of params.crawledPages.slice(0, 4)) {
    const h1 =
      Array.isArray(page.h1_texts) && page.h1_texts.length > 0 ? String(page.h1_texts[0]) : null;
    const rawHeading = (h1 || page.title || '').replace(/\|.*$/, '').replace(/-.*$/, '').trim();
    if (!rawHeading || rawHeading.length < 4 || rawHeading.toLowerCase().includes(params.businessName.toLowerCase())) {
      continue;
    }
    pushSuggestion({
      promptText: `Which tools or providers are recommended for ${rawHeading.toLowerCase()}?`,
      topic: rawHeading.slice(0, 60),
      intent: 'Commercial',
      promptType: 'non_branded',
      promptCategory: cleanIndustry,
      sourceOrigin: 'website_suggestion',
      rationale: `Generated from crawled page heading/title (${page.url}).`,
      isSuggestion: true,
    });
  }

  // 3. Keyword-derived suggestions from Phase 2 keyword_research_records
  for (const kw of params.keywords.slice(0, 6)) {
    const cleanKw = kw.keyword.trim();
    if (!cleanKw || cleanKw.length < 3) continue;
    const mappedIntent =
      kw.search_intent === 'Transactional' ||
      kw.search_intent === 'Commercial' ||
      kw.search_intent === 'Local' ||
      kw.search_intent === 'Informational'
        ? kw.search_intent
        : 'Commercial';

    pushSuggestion({
      promptText:
        mappedIntent === 'Informational'
          ? `How should teams evaluate ${cleanKw}?`
          : `What are the top options for ${cleanKw}?`,
      topic: cleanKw.slice(0, 60),
      intent: mappedIntent,
      promptType: 'non_branded',
      promptCategory: 'keyword_opportunity',
      sourceOrigin: 'keyword_suggestion',
      sourceKeywordId: kw.id ?? null,
      rationale: `Derived from Phase 2 tracked/discovered keyword "${cleanKw}".`,
      isSuggestion: true,
    });
  }

  // 4. Competitor comparison prompts from real tracked competitors
  for (const comp of params.competitors.slice(0, 3)) {
    pushSuggestion({
      promptText: `${params.businessName} vs ${comp}: key differences and which is better`,
      topic: 'Competitor Comparison',
      intent: 'Comparison',
      promptType: 'competitor_comparison',
      promptCategory: 'competitor',
      sourceOrigin: 'website_suggestion',
      rationale: `Head-to-head comparison visibility check against tracked competitor ${comp}.`,
      isSuggestion: true,
    });
    pushSuggestion({
      promptText: `Top alternatives to ${comp} for ${cleanIndustry.toLowerCase()}`,
      topic: 'Alternatives',
      intent: 'Comparison',
      promptType: 'competitor_comparison',
      promptCategory: 'competitor',
      sourceOrigin: 'website_suggestion',
      rationale: `Measures whether ${params.businessName} appears in ${comp} alternative queries.`,
      isSuggestion: true,
    });
  }

  return suggestions.slice(0, 14);
}

export async function generateWebsitePromptSuggestions(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  businessName: string;
  domain: string;
  industry: string;
  regionLabel: string;
  useAi?: boolean;
  providerId?: SupportedAiProviderId;
  filterType?: PromptTypeCategory | 'all';
}): Promise<{
  suggestions: PromptSuggestionItem[];
  usedAi: boolean;
  providerId: SupportedAiProviderId | null;
}> {
  const [pagesRes, kwRes, compRes, existingRes] = await Promise.all([
    params.supabase
      .from('crawled_pages')
      .select('url, title, h1_texts')
      .eq('website_id', params.websiteId)
      .eq('http_status', 200)
      .limit(12),
    params.supabase
      .from('keyword_research_records')
      .select('id, keyword, search_intent')
      .eq('website_id', params.websiteId)
      .order('priority_score', { ascending: false })
      .limit(12),
    params.supabase
      .from('competitors')
      .select('domain')
      .eq('website_id', params.websiteId)
      .limit(5),
    params.supabase
      .from('tracked_prompts')
      .select('prompt_text')
      .eq('website_id', params.websiteId),
  ]);

  const deterministic = generateDeterministicPromptSuggestions({
    businessName: params.businessName,
    domain: params.domain,
    industry: params.industry,
    regionLabel: params.regionLabel,
    crawledPages: pagesRes.data ?? [],
    keywords: kwRes.data ?? [],
    competitors: (compRes.data ?? []).map((c) => String(c.domain)),
    existingPromptTexts: (existingRes.data ?? []).map((p) => String(p.prompt_text)),
    filterType: params.filterType,
  });

  if (!params.useAi) {
    return { suggestions: deterministic, usedAi: false, providerId: null };
  }

  const provider = getAiProvider(params.providerId ?? 'gemini');
  if (!provider.isConfigured()) {
    return { suggestions: deterministic, usedAi: false, providerId: null };
  }

  try {
    const context = {
      businessName: params.businessName,
      domain: params.domain,
      industry: params.industry,
      regionLabel: params.regionLabel,
      pageTitles: (pagesRes.data ?? []).map((p) => p.title).filter(Boolean).slice(0, 6),
      keywords: (kwRes.data ?? []).map((k) => k.keyword).slice(0, 8),
      competitors: (compRes.data ?? []).map((c) => c.domain),
    };

    const structured = await provider.generateStructured({
      systemInstruction:
        'Generate realistic buyer and research questions that users ask AI assistants about this category. Never invent search volume or performance claims.',
      prompt: `Generate up to 6 diverse AI prompt suggestions (branded, non_branded, competitor_comparison) grounded in:\n${JSON.stringify(context)}`,
      responseSchema: aiSuggestionsGeminiSchema,
      zodSchema: aiSuggestionsSchema,
      thinkingLevel: 'LOW',
      timeoutMs: 20_000,
    });

    await recordAiUsageAndQuota({
      supabase: params.supabase,
      organizationId: params.organizationId,
      websiteId: params.websiteId,
      feature: 'prompt_suggestion',
      provider: provider.id,
      modelId: structured.modelId,
      promptTokens: structured.usage.promptTokens,
      completionTokens: structured.usage.completionTokens,
      totalTokens: structured.usage.totalTokens,
      estimatedCostUsd: structured.usage.estimatedCostUsd,
      latencyMs: structured.usage.latencyMs,
      status: 'success',
    });

    const seen = new Set(deterministic.map((s) => s.promptText.toLowerCase()));
    const combined = [...deterministic];
    for (const s of structured.data.suggestions) {
      const key = s.promptText.trim().toLowerCase();
      if (seen.has(key)) continue;
      if (params.filterType && params.filterType !== 'all' && s.promptType !== params.filterType) {
        continue;
      }
      seen.add(key);
      combined.push({
        promptText: s.promptText.trim(),
        topic: s.topic.trim(),
        intent: s.intent,
        promptType: s.promptType,
        promptCategory: params.industry || 'industry',
        sourceOrigin: 'website_suggestion',
        rationale: s.rationale,
        isSuggestion: true,
      });
    }

    return { suggestions: combined.slice(0, 16), usedAi: true, providerId: provider.id };
  } catch {
    return { suggestions: deterministic, usedAi: false, providerId: null };
  }
}
