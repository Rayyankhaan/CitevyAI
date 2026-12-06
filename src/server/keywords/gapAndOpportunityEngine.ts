import { Type, type Schema } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { recordAiUsageAndQuota } from '@/src/server/ai/pricingAndLimiter';
import { getAiProvider } from '@/src/server/ai/providerRegistry';
import { extractTopicsFromCrawledPages } from '@/src/server/competitors/competitorService';
import { computeCommercialPriorityScore, normalizeKeywordQuery } from '@/src/server/strategy/keywordPlanner';
import type { BuiltKeywordCluster } from './clusteringEngine';
import type { KeywordIntentLabel } from './providers/types';

export type ContentGapType =
  | 'missing_topic'
  | 'missing_supporting_article'
  | 'missing_landing_page'
  | 'weak_existing_page'
  | 'content_improvement';

export interface GapAnalysisOwnPage {
  url: string;
  httpStatus: number;
  title: string | null;
  metaDescription: string | null;
  h1Texts: string[];
  headings?: Array<{ level?: number; text: string }>;
  wordCount: number;
  schemaTypes: string[];
  internalLinksCount?: number;
}

export interface GapAnalysisCompetitorPage {
  competitorDomain: string;
  url: string;
  httpStatus: number;
  title: string | null;
  metaDescription: string | null;
  h1Texts: string[];
  headings?: Array<{ level?: number; text: string }>;
  wordCount: number;
  schemaTypes: string[];
  extractedTopics: string[];
}

export interface GapAnalysisFindingInput {
  ruleId: string;
  title: string;
  severity: string;
  affectedUrl: string | null;
  description: string;
}

export interface SynthesizedContentGap {
  gapType: ContentGapType;
  severity: 'Critical' | 'High' | 'Medium' | 'Low';
  title: string;
  topic: string;
  targetUrl: string | null;
  competitorDomain: string | null;
  recommendedPageType: string;
  sourcePages: Array<{ url: string; domain: string; title: string | null; wordCount: number }>;
  crawlEvidence: string[];
}

export interface SynthesizedContentOpportunity {
  title: string;
  primaryKeyword: string;
  normalizedPrimaryKeyword: string;
  supportingKeywords: string[];
  searchIntent: KeywordIntentLabel;
  recommendedPageType: 'article' | 'landing' | 'comparison' | 'faq' | 'guide' | 'product';
  targetUrl: string;
  contentBrief: string;
  internalLinkSuggestions: Array<{ targetUrl: string; anchorSuggestion: string; reason: string }>;
  evidenceSource: {
    sourceType: 'competitor_gap' | 'keyword_cluster' | 'weak_page_audit' | 'seo_finding';
    competitorUrls: string[];
    ownUrls: string[];
    evidenceSummary: string[];
    generatedAt: string;
  };
  priorityScore: number;
  linkedGapTopic?: string;
}

const aiBriefSynthesisSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    refined: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          primaryKeyword: { type: Type.STRING },
          proposedTitle: { type: Type.STRING },
          contentBrief: { type: Type.STRING },
        },
        required: ['primaryKeyword', 'proposedTitle', 'contentBrief'],
      },
    },
  },
  required: ['refined'],
};

const aiBriefSynthesisZod = z.object({
  refined: z.array(
    z.object({
      primaryKeyword: z.string().min(1),
      proposedTitle: z.string().min(6).max(150),
      contentBrief: z.string().min(30).max(1600),
    })
  ),
});

function slugifyTopic(topic: string): string {
  const slug = topic
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 58);
  return slug || 'topic';
}

function toTitleCase(text: string): string {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function inferPageTypeFromIntent(
  intent: KeywordIntentLabel,
  keyword: string
): SynthesizedContentOpportunity['recommendedPageType'] {
  const lower = keyword.toLowerCase();
  if (/\b(vs|versus|compare|comparison|alternative)\b/.test(lower)) return 'comparison';
  if (/\b(faq|questions|what is|how does)\b/.test(lower)) return 'faq';
  if (intent === 'Transactional') return 'landing';
  if (intent === 'Commercial') return 'product';
  if (/\b(how to|guide|checklist|tutorial)\b/.test(lower)) return 'guide';
  return 'article';
}

function suggestInternalLinks(
  ownPages: GapAnalysisOwnPage[],
  topic: string,
  excludeUrl?: string | null
): Array<{ targetUrl: string; anchorSuggestion: string; reason: string }> {
  const topicWords = topic
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  return ownPages
    .filter((p) => p.httpStatus === 200 && p.url !== excludeUrl)
    .map((p) => {
      const hay = `${p.url} ${p.title ?? ''} ${p.h1Texts.join(' ')}`.toLowerCase();
      const hits = topicWords.filter((w) => hay.includes(w)).length;
      const isRoot = new URL(p.url.startsWith('http') ? p.url : `https://example.com${p.url}`).pathname === '/';
      return {
        page: p,
        score: hits * 10 + (isRoot ? 2 : 0) + (p.wordCount > 300 ? 1 : 0),
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map(({ page, score }) => ({
      targetUrl: page.url,
      anchorSuggestion: page.h1Texts[0] || page.title || topic,
      reason: score >= 10 ? 'Topically related existing crawled page' : 'Core site hub page',
    }));
}

export async function synthesizeContentGapsAndOpportunities(params: {
  ownDomain: string;
  businessName: string;
  industry: string;
  ownPages: GapAnalysisOwnPage[];
  competitorPages: GapAnalysisCompetitorPage[];
  clusters: BuiltKeywordCluster[];
  seoFindings?: GapAnalysisFindingInput[];
  useAi?: boolean;
  supabase?: SupabaseClient;
  organizationId?: string;
  websiteId?: string;
}): Promise<{
  gaps: SynthesizedContentGap[];
  opportunities: SynthesizedContentOpportunity[];
}> {
  const nowIso = new Date().toISOString();
  const okOwnPages = params.ownPages.filter((p) => p.httpStatus >= 200 && p.httpStatus < 300);
  const okCompPages = params.competitorPages.filter((p) => p.httpStatus >= 200 && p.httpStatus < 300);

  const ownCorpus = okOwnPages
    .map(
      (p) =>
        `${p.url} ${p.title ?? ''} ${p.metaDescription ?? ''} ${p.h1Texts.join(' ')} ${(p.headings ?? [])
          .slice(0, 12)
          .map((h) => h.text)
          .join(' ')}`
    )
    .join(' ')
    .toLowerCase();

  const gaps: SynthesizedContentGap[] = [];
  const opportunityMap = new Map<string, SynthesizedContentOpportunity>();
  const seenGapKeys = new Set<string>();

  const addGap = (gap: SynthesizedContentGap) => {
    const key = `${gap.gapType}:${normalizeKeywordQuery(gap.topic)}:${gap.targetUrl ?? gap.competitorDomain ?? ''}`;
    if (seenGapKeys.has(key)) return;
    seenGapKeys.add(key);
    gaps.push(gap);
  };

  const addOpportunity = (opp: SynthesizedContentOpportunity) => {
    const existing = opportunityMap.get(opp.normalizedPrimaryKeyword);
    if (!existing || opp.priorityScore > existing.priorityScore) {
      opportunityMap.set(opp.normalizedPrimaryKeyword, opp);
    }
  };

  // 1. Competitor Topics Missing or Weak on Own Site
  const compDomains = Array.from(new Set(okCompPages.map((p) => p.competitorDomain)));
  for (const compDomain of compDomains) {
    const domainPages = okCompPages.filter((p) => p.competitorDomain === compDomain);
    const extracted = extractTopicsFromCrawledPages(
      domainPages.map((p) => ({
        url: p.url,
        title: p.title,
        h1Texts: p.h1Texts,
        headings: (p.headings ?? []).map((h) => ({ text: h.text })),
      })),
      compDomain
    );

    const ownAvgWords =
      okOwnPages.length > 0
        ? Math.round(okOwnPages.reduce((s, p) => s + p.wordCount, 0) / okOwnPages.length)
        : 0;
    const compAvgWords =
      domainPages.length > 0
        ? Math.round(domainPages.reduce((s, p) => s + p.wordCount, 0) / domainPages.length)
        : 0;

    for (const topicItem of extracted.slice(0, 10)) {
      const topicNorm = normalizeKeywordQuery(topicItem.topic);
      if (!topicNorm) continue;
      const isCoveredOnOwn = ownCorpus.includes(topicNorm);
      const matchingCompPages = domainPages.filter((p) => topicItem.urls.includes(p.url));

      if (!isCoveredOnOwn) {
        const isCommercialLanding = /\b(pricing|platform|software|tool|enterprise|solution|demo|audit|feature|comparison)\b/.test(
          topicNorm
        );
        const gapType: ContentGapType = isCommercialLanding ? 'missing_landing_page' : 'missing_topic';
        const severity: SynthesizedContentGap['severity'] =
          topicItem.occurrences >= 2 ? 'High' : 'Medium';
        const recPageType = isCommercialLanding ? 'landing' : 'article';
        const targetUrl = isCommercialLanding
          ? `/solutions/${slugifyTopic(topicItem.topic)}`
          : `/guides/${slugifyTopic(topicItem.topic)}`;

        const evidenceLines = [
          `Topic "${topicItem.topic}" appears ${topicItem.occurrences} time(s) in titles/headings on ${compDomain}.`,
          `Not detected in ${okOwnPages.length} crawled page(s) for ${params.ownDomain}.`,
        ];

        addGap({
          gapType,
          severity,
          title:
            gapType === 'missing_landing_page'
              ? `Missing landing page topic: "${topicItem.topic}"`
              : `Missing competitor topic: "${topicItem.topic}"`,
          topic: topicItem.topic,
          targetUrl,
          competitorDomain: compDomain,
          recommendedPageType: recPageType,
          sourcePages: matchingCompPages.slice(0, 4).map((p) => ({
            url: p.url,
            domain: p.competitorDomain,
            title: p.title,
            wordCount: p.wordCount,
          })),
          crawlEvidence: evidenceLines,
        });

        const intent: KeywordIntentLabel = isCommercialLanding ? 'Commercial' : 'Informational';
        addOpportunity({
          title: `${toTitleCase(topicItem.topic)} — ${params.businessName}`,
          primaryKeyword: topicItem.topic,
          normalizedPrimaryKeyword: topicNorm,
          supportingKeywords: extracted
            .filter((other) => other.topic !== topicItem.topic)
            .slice(0, 3)
            .map((other) => other.topic),
          searchIntent: intent,
          recommendedPageType: recPageType,
          targetUrl,
          contentBrief: `Create a ${recPageType} page addressing "${topicItem.topic}" grounded in verified ${params.businessName} facts. Competitor ${compDomain} covers this topic across ${matchingCompPages.length} crawled page(s) (${compAvgWords} avg words). Include clear answer-first H2 sections, verified product proof, and relevant JSON-LD.`,
          internalLinkSuggestions: suggestInternalLinks(okOwnPages, topicItem.topic),
          evidenceSource: {
            sourceType: 'competitor_gap',
            competitorUrls: matchingCompPages.slice(0, 4).map((p) => p.url),
            ownUrls: [],
            evidenceSummary: evidenceLines,
            generatedAt: nowIso,
          },
          priorityScore: computeCommercialPriorityScore({
            searchIntent: intent,
            monthlyVolume: null,
            keywordDifficulty: null,
            cpcUsd: null,
          }) + topicItem.occurrences * 40,
          linkedGapTopic: topicItem.topic,
        });
      }
    }

    // Check schema & depth improvement gaps between competitor and own matching pages
    if (okOwnPages.length > 0 && compAvgWords > ownAvgWords + 200) {
      const topComp = [...domainPages].sort((a, b) => b.wordCount - a.wordCount)[0];
      const thinnestOwn = [...okOwnPages].sort((a, b) => a.wordCount - b.wordCount)[0];
      if (topComp && thinnestOwn) {
        const evidenceLines = [
          `${compDomain} averages ${compAvgWords} words across crawled pages vs ${ownAvgWords} words on ${params.ownDomain}.`,
          `Competitor benchmark ${topComp.url} (${topComp.wordCount} words) vs own page ${thinnestOwn.url} (${thinnestOwn.wordCount} words).`,
        ];
        addGap({
          gapType: 'content_improvement',
          severity: 'Medium',
          title: `Content depth improvement vs ${compDomain} (${ownAvgWords} vs ${compAvgWords} avg words)`,
          topic: thinnestOwn.title || `Content depth for ${params.ownDomain}`,
          targetUrl: thinnestOwn.url,
          competitorDomain: compDomain,
          recommendedPageType: 'refresh',
          sourcePages: [
            { url: topComp.url, domain: compDomain, title: topComp.title, wordCount: topComp.wordCount },
            { url: thinnestOwn.url, domain: params.ownDomain, title: thinnestOwn.title, wordCount: thinnestOwn.wordCount },
          ],
          crawlEvidence: evidenceLines,
        });
      }
    }
  }

  // 2. Keyword Cluster Coverage Gaps (Missing Supporting Articles & Uncovered Clusters)
  for (const cluster of params.clusters.slice(0, 15)) {
    const normPrimary = cluster.normalizedPrimaryKeyword;
    const isCommercialOrTx =
      cluster.primaryIntent === 'Commercial' || cluster.primaryIntent === 'Transactional';

    if (cluster.matchingPages.length === 0) {
      const gapType: ContentGapType = isCommercialOrTx
        ? 'missing_landing_page'
        : 'missing_topic';
      const mappedIntent: KeywordIntentLabel =
        cluster.primaryIntent === 'Local'
          ? 'Commercial'
          : (cluster.primaryIntent as KeywordIntentLabel);
      const recType = inferPageTypeFromIntent(mappedIntent, cluster.primaryKeyword);
      const targetUrl = `/${recType === 'landing' || recType === 'product' ? 'solutions' : 'guides'}/${slugifyTopic(
        cluster.primaryKeyword
      )}`;
      const evidenceLines = [
        `Keyword cluster "${cluster.clusterName}" (${cluster.keywordCount} keyword(s), intent: ${cluster.primaryIntent}) has 0 matching crawled pages on ${params.ownDomain}.`,
      ];

      addGap({
        gapType,
        severity: isCommercialOrTx ? 'High' : 'Medium',
        title:
          gapType === 'missing_landing_page'
            ? `Uncovered commercial cluster: "${cluster.primaryKeyword}"`
            : `Uncovered topic cluster: "${cluster.primaryKeyword}"`,
        topic: cluster.primaryKeyword,
        targetUrl,
        competitorDomain: null,
        recommendedPageType: recType,
        sourcePages: [],
        crawlEvidence: evidenceLines,
      });

      addOpportunity({
        title: `${toTitleCase(cluster.primaryKeyword)} — Complete ${
          recType === 'landing' ? 'Solution' : 'Guide'
        }`,
        primaryKeyword: cluster.primaryKeyword,
        normalizedPrimaryKeyword: normPrimary,
        supportingKeywords: cluster.supportingKeywords.slice(0, 6),
        searchIntent:
          cluster.primaryIntent === 'Local' ? 'Commercial' : (cluster.primaryIntent as KeywordIntentLabel),
        recommendedPageType: recType,
        targetUrl,
        contentBrief: `Target primary keyword "${cluster.primaryKeyword}" (${cluster.primaryIntent} intent)${
          cluster.supportingKeywords.length > 0
            ? ` and cover supporting queries: ${cluster.supportingKeywords.slice(0, 5).join(', ')}`
            : ''
        }. Ground every product claim in verified Knowledge Graph facts for ${params.businessName}.`,
        internalLinkSuggestions: suggestInternalLinks(okOwnPages, cluster.primaryKeyword),
        evidenceSource: {
          sourceType: 'keyword_cluster',
          competitorUrls: [],
          ownUrls: [],
          evidenceSummary: evidenceLines,
          generatedAt: nowIso,
        },
        priorityScore: cluster.priorityScore,
        linkedGapTopic: cluster.primaryKeyword,
      });
    } else if (cluster.supportingKeywords.length >= 2 && cluster.matchingPages.length === 1) {
      const matchedPage = cluster.matchingPages[0];
      const nextSubtopic = cluster.supportingKeywords[0];
      const targetUrl = `/guides/${slugifyTopic(nextSubtopic)}`;
      const evidenceLines = [
        `${cluster.keywordCount} keywords in cluster "${cluster.clusterName}" currently map to a single page (${matchedPage.url}, ${matchedPage.wordCount} words).`,
      ];

      addGap({
        gapType: 'missing_supporting_article',
        severity: 'Medium',
        title: `Missing supporting content for cluster "${cluster.primaryKeyword}"`,
        topic: nextSubtopic,
        targetUrl: matchedPage.url,
        competitorDomain: null,
        recommendedPageType: 'article',
        sourcePages: [
          {
            url: matchedPage.url,
            domain: params.ownDomain,
            title: matchedPage.title,
            wordCount: matchedPage.wordCount,
          },
        ],
        crawlEvidence: evidenceLines,
      });

      addOpportunity({
        title: `${toTitleCase(nextSubtopic)} (Supporting Guide for ${cluster.clusterName})`,
        primaryKeyword: nextSubtopic,
        normalizedPrimaryKeyword: normalizeKeywordQuery(nextSubtopic),
        supportingKeywords: cluster.supportingKeywords.slice(1, 5),
        searchIntent:
          cluster.primaryIntent === 'Local' ? 'Commercial' : (cluster.primaryIntent as KeywordIntentLabel),
        recommendedPageType: 'article',
        targetUrl,
        contentBrief: `Create a supporting article focused on "${nextSubtopic}" and link directly back to pillar page ${matchedPage.url}. Address user questions around ${cluster.supportingKeywords
          .slice(0, 4)
          .join(', ')}.`,
        internalLinkSuggestions: [
          {
            targetUrl: matchedPage.url,
            anchorSuggestion: matchedPage.title || cluster.primaryKeyword,
            reason: 'Primary cluster pillar page',
          },
          ...suggestInternalLinks(okOwnPages, nextSubtopic, matchedPage.url),
        ].slice(0, 4),
        evidenceSource: {
          sourceType: 'keyword_cluster',
          competitorUrls: [],
          ownUrls: [matchedPage.url],
          evidenceSummary: evidenceLines,
          generatedAt: nowIso,
        },
        priorityScore: Math.max(150, cluster.priorityScore - 80),
        linkedGapTopic: nextSubtopic,
      });
    }
  }

  // 3. Weak Existing Pages (Own Crawled Pages < 300 words or missing metadata/H1)
  for (const page of okOwnPages) {
    const reasons: string[] = [];
    if (page.wordCount > 0 && page.wordCount < 280) {
      reasons.push(`Low word count (${page.wordCount} words)`);
    }
    if (!page.metaDescription || page.metaDescription.trim().length === 0) {
      reasons.push('Missing meta description');
    }
    if (page.h1Texts.length === 0) {
      reasons.push('Missing H1 heading');
    }
    if (page.schemaTypes.length === 0) {
      reasons.push('No JSON-LD structured data detected');
    }

    if (reasons.length >= 2 || (page.wordCount > 0 && page.wordCount < 220)) {
      const topicGuess = page.h1Texts[0] || page.title || page.url;
      addGap({
        gapType: 'weak_existing_page',
        severity: page.wordCount < 180 ? 'High' : 'Medium',
        title: `Weak existing page needs optimization: ${page.url}`,
        topic: topicGuess,
        targetUrl: page.url,
        competitorDomain: null,
        recommendedPageType: 'refresh',
        sourcePages: [
          {
            url: page.url,
            domain: params.ownDomain,
            title: page.title,
            wordCount: page.wordCount,
          },
        ],
        crawlEvidence: [
          `Live crawl detected on ${page.url}: ${reasons.join('; ')}.`,
        ],
      });

      const normGuess = normalizeKeywordQuery(topicGuess.split('|')[0]?.split('-')[0] ?? topicGuess);
      if (normGuess && normGuess.length >= 3) {
        addOpportunity({
          title: `Refresh & Expand: ${topicGuess.slice(0, 90)}`,
          primaryKeyword: normGuess,
          normalizedPrimaryKeyword: normGuess,
          supportingKeywords: [],
          searchIntent: 'Commercial',
          recommendedPageType: 'landing',
          targetUrl: page.url,
          contentBrief: `Strengthen existing live page ${page.url} (${reasons.join(
            ', '
          )}). Add clear H1/meta description, structured answer blocks, verified proof items, and JSON-LD schema.`,
          internalLinkSuggestions: suggestInternalLinks(okOwnPages, normGuess, page.url),
          evidenceSource: {
            sourceType: 'weak_page_audit',
            competitorUrls: [],
            ownUrls: [page.url],
            evidenceSummary: reasons,
            generatedAt: nowIso,
          },
          priorityScore: 520,
          linkedGapTopic: topicGuess,
        });
      }
    }
  }

  // 4. Critical / High SEO Findings linked cleanly
  for (const finding of (params.seoFindings ?? []).slice(0, 6)) {
    if (!finding.affectedUrl) continue;
    const isContentRelated =
      /title|description|h1|thin|schema|faq|content|heading/i.test(finding.title);
    if (!isContentRelated) continue;

    addGap({
      gapType: 'content_improvement',
      severity: finding.severity === 'Critical' ? 'Critical' : 'High',
      title: finding.title,
      topic: finding.title,
      targetUrl: finding.affectedUrl,
      competitorDomain: null,
      recommendedPageType: 'refresh',
      sourcePages: [],
      crawlEvidence: [finding.description],
    });
  }

  const opportunities = Array.from(opportunityMap.values())
    .sort((a, b) => b.priorityScore - a.priorityScore)
    .slice(0, 20);

  // Optional Gemini brief refinement for top 6 opportunities (strictly grounded, no invented metrics)
  const aiProvider = getAiProvider('gemini');
  if (params.useAi !== false && opportunities.length > 0 && aiProvider.isConfigured()) {
    try {
      const topSlice = opportunities.slice(0, 6);
      const res = await aiProvider.generateStructured({
        systemInstruction: [
          'You are a senior SEO Content Strategist for Citevy AI.',
          'Refine the proposed page title and editorial contentBrief for each opportunity using ONLY the provided facts, URLs, and evidence.',
          'Never invent search volumes, traffic numbers, rankings, pricing, or unverified claims.',
        ].join(' '),
        prompt: JSON.stringify({
          businessName: params.businessName,
          domain: params.ownDomain,
          industry: params.industry,
          opportunities: topSlice.map((o) => ({
            primaryKeyword: o.primaryKeyword,
            supportingKeywords: o.supportingKeywords,
            searchIntent: o.searchIntent,
            pageType: o.recommendedPageType,
            targetUrl: o.targetUrl,
            evidence: o.evidenceSource.evidenceSummary,
          })),
        }),
        responseSchema: aiBriefSynthesisSchema,
        zodSchema: aiBriefSynthesisZod,
        thinkingLevel: 'LOW',
      });

      const refinedByKw = new Map(
        res.data.refined.map((r) => [normalizeKeywordQuery(r.primaryKeyword), r])
      );
      for (const opp of opportunities) {
        const match = refinedByKw.get(opp.normalizedPrimaryKeyword);
        if (match) {
          opp.title = match.proposedTitle;
          opp.contentBrief = match.contentBrief;
        }
      }

      if (params.supabase && params.organizationId) {
        await recordAiUsageAndQuota({
          supabase: params.supabase,
          organizationId: params.organizationId,
          websiteId: params.websiteId ?? null,
          feature: 'keyword_opportunity_synthesis',
          provider: aiProvider.id,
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
      // Deterministic grounded briefs remain intact
    }
  }

  return {
    gaps: gaps.slice(0, 30),
    opportunities,
  };
}

export async function persistGapsAndOpportunities(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  gaps: SynthesizedContentGap[];
  opportunities: SynthesizedContentOpportunity[];
}) {
  // Replace open gaps for fresh evidence snapshot while keeping addressed/dismissed history
  await params.supabase
    .from('content_gaps')
    .delete()
    .eq('website_id', params.websiteId)
    .eq('status', 'open');

  const insertedGapsByTopic = new Map<string, string>();

  if (params.gaps.length > 0) {
    const gapRows = params.gaps.map((g) => ({
      organization_id: params.organizationId,
      website_id: params.websiteId,
      gap_type: g.gapType,
      severity: g.severity,
      title: g.title,
      topic: g.topic,
      target_url: g.targetUrl,
      competitor_domain: g.competitorDomain,
      recommended_page_type: g.recommendedPageType,
      source_pages_json: g.sourcePages,
      crawl_evidence_json: g.crawlEvidence,
      status: 'open',
      detected_at: new Date().toISOString(),
    }));

    const { data: savedGaps } = await params.supabase
      .from('content_gaps')
      .insert(gapRows)
      .select('id, topic');

    for (const row of savedGaps ?? []) {
      insertedGapsByTopic.set(normalizeKeywordQuery(String(row.topic)), String(row.id));
    }
  }

  if (params.opportunities.length > 0) {
    // Preserve already sent_to_studio / drafted / dismissed statuses
    const { data: existingOpps } = await params.supabase
      .from('content_opportunities')
      .select('normalized_primary_keyword, status, linked_draft_id')
      .eq('website_id', params.websiteId);

    const existingMap = new Map(
      (existingOpps ?? []).map((o) => [
        String(o.normalized_primary_keyword),
        { status: String(o.status), linkedDraftId: o.linked_draft_id ? String(o.linked_draft_id) : null },
      ])
    );

    const oppRows = params.opportunities.map((o) => {
      const prev = existingMap.get(o.normalizedPrimaryKeyword);
      const linkedGapId = o.linkedGapTopic
        ? insertedGapsByTopic.get(normalizeKeywordQuery(o.linkedGapTopic)) ?? null
        : null;

      return {
        organization_id: params.organizationId,
        website_id: params.websiteId,
        title: o.title,
        primary_keyword: o.primaryKeyword,
        normalized_primary_keyword: o.normalizedPrimaryKeyword,
        supporting_keywords_json: o.supportingKeywords,
        search_intent: o.searchIntent,
        recommended_page_type: o.recommendedPageType,
        target_url: o.targetUrl,
        content_brief: o.contentBrief,
        internal_link_suggestions_json: o.internalLinkSuggestions,
        evidence_source_json: o.evidenceSource,
        priority_score: o.priorityScore,
        status: prev?.status ?? 'open',
        linked_draft_id: prev?.linkedDraftId ?? null,
        linked_gap_id: linkedGapId,
      };
    });

    await params.supabase
      .from('content_opportunities')
      .upsert(oppRows, { onConflict: 'website_id,normalized_primary_keyword' });
  }
}
