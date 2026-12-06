import { Type, type Schema } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { recordAiUsageAndQuota } from '@/src/server/ai/pricingAndLimiter';
import { getAiProvider } from '@/src/server/ai/providerRegistry';
import { normalizeKeywordQuery } from '@/src/server/strategy/keywordPlanner';
import type { KeywordIntentLabel, KeywordIntentSource } from './providers/types';

export interface IntentClassificationEntry {
  keyword: string;
  normalizedKeyword: string;
  intent: KeywordIntentLabel;
  intentSource: KeywordIntentSource;
  rationale?: string;
}

const intentSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    classifications: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          keyword: { type: Type.STRING },
          intent: {
            type: Type.STRING,
            enum: ['Informational', 'Commercial', 'Transactional', 'Navigational'],
          },
          rationale: { type: Type.STRING },
        },
        required: ['keyword', 'intent', 'rationale'],
      },
    },
  },
  required: ['classifications'],
};

const intentZodSchema = z.object({
  classifications: z.array(
    z.object({
      keyword: z.string().min(1),
      intent: z.enum(['Informational', 'Commercial', 'Transactional', 'Navigational']),
      rationale: z.string().min(2).max(240),
    })
  ),
});

export function classifyKeywordIntentHeuristic(keyword: string, brandName?: string): KeywordIntentLabel {
  const lower = normalizeKeywordQuery(keyword);
  const brandLower = (brandName ?? '').trim().toLowerCase();

  if (
    brandLower &&
    brandLower.length >= 3 &&
    (lower === brandLower || lower.startsWith(`${brandLower} `) || lower.includes(`${brandLower} login`))
  ) {
    return 'Navigational';
  }
  if (
    /\b(login|sign in|signup|sign up|dashboard|portal|official site|contact us|support)\b/.test(lower)
  ) {
    return 'Navigational';
  }
  if (
    /\b(buy|price|pricing|cost|quote|demo|trial|book|hire|subscribe|discount|plan|plans|purchase|order)\b/.test(
      lower
    )
  ) {
    return 'Transactional';
  }
  if (
    /\b(best|top|vs|versus|compare|comparison|alternative|alternatives|review|reviews|software|tool|tools|platform|agency|service|services|solution|audit)\b/.test(
      lower
    )
  ) {
    return 'Commercial';
  }
  return 'Informational';
}

export async function classifyKeywordIntents(params: {
  keywords: Array<{ keyword: string; providerIntent?: KeywordIntentLabel | null }>;
  domain: string;
  businessName: string;
  useAi?: boolean;
  supabase?: SupabaseClient;
  organizationId?: string;
  websiteId?: string;
}): Promise<Map<string, IntentClassificationEntry>> {
  const results = new Map<string, IntentClassificationEntry>();
  const needsClassification: string[] = [];

  for (const item of params.keywords) {
    const norm = normalizeKeywordQuery(item.keyword);
    if (!norm) continue;
    if (item.providerIntent) {
      results.set(norm, {
        keyword: item.keyword,
        normalizedKeyword: norm,
        intent: item.providerIntent,
        intentSource: 'provider',
      });
    } else {
      needsClassification.push(item.keyword.trim());
    }
  }

  const uniquePending = Array.from(new Set(needsClassification)).slice(0, 60);
  if (uniquePending.length === 0) return results;

  const provider = getAiProvider('gemini');
  if (params.useAi !== false && provider.isConfigured()) {
    try {
      const res = await provider.generateStructured({
        systemInstruction: [
          'You are an SEO Search Intent Classifier.',
          'Classify each keyword into exactly one of: Informational, Commercial, Transactional, Navigational.',
          'Definitions: Transactional (ready to buy, pricing, demo, book, signup), Commercial (evaluating options, best/top, vs, alternative, software/service comparisons), Navigational (specific brand/login/website lookup), Informational (how/what/why guides, definitions, checklists).',
          'Do NOT invent search volumes, CPC, or difficulty metrics.',
        ].join(' '),
        prompt: JSON.stringify({
          business: params.businessName,
          domain: params.domain,
          keywords: uniquePending,
        }),
        responseSchema: intentSchema,
        zodSchema: intentZodSchema,
        thinkingLevel: 'LOW',
      });

      for (const item of res.data.classifications) {
        const norm = normalizeKeywordQuery(item.keyword);
        if (!norm) continue;
        results.set(norm, {
          keyword: item.keyword,
          normalizedKeyword: norm,
          intent: item.intent,
          intentSource: 'ai_gemini',
          rationale: item.rationale,
        });
      }

      if (params.supabase && params.organizationId) {
        await recordAiUsageAndQuota({
          supabase: params.supabase,
          organizationId: params.organizationId,
          websiteId: params.websiteId ?? null,
          feature: 'keyword_intent_classification',
          provider: provider.id,
          modelId: res.modelId,
          promptTokens: res.usage.promptTokens,
          completionTokens: res.usage.completionTokens,
          totalTokens: res.usage.totalTokens,
          estimatedCostUsd: res.usage.estimatedCostUsd,
          latencyMs: res.usage.latencyMs,
          status: 'success',
        }).catch(() => {});
      }
    } catch {
      // Fall back cleanly to deterministic rule-based intent classification labeled 'heuristic'
    }
  }

  for (const kw of uniquePending) {
    const norm = normalizeKeywordQuery(kw);
    if (!norm || results.has(norm)) continue;
    results.set(norm, {
      keyword: kw,
      normalizedKeyword: norm,
      intent: classifyKeywordIntentHeuristic(kw, params.businessName),
      intentSource: 'heuristic',
    });
  }

  return results;
}
