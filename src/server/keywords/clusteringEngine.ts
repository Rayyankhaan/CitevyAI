import { computeCommercialPriorityScore, normalizeKeywordQuery } from '@/src/server/strategy/keywordPlanner';
import type { StrategySearchIntent } from '@/src/types/rankpilot';

export interface ClusterKeywordInput {
  keyword: string;
  normalizedKeyword?: string;
  searchIntent: Exclude<StrategySearchIntent, 'None'>;
  monthlyVolume: number | null;
  keywordDifficulty: number | null;
  cpcUsd: number | null;
  researchSource: string;
  providerId: string;
}

export interface ClusterOwnPageInput {
  url: string;
  title: string | null;
  metaDescription: string | null;
  h1Texts: string[];
  wordCount: number;
}

export interface BuiltKeywordCluster {
  clusterName: string;
  mainTopic: string;
  primaryKeyword: string;
  normalizedPrimaryKeyword: string;
  primaryIntent: Exclude<StrategySearchIntent, 'None'>;
  supportingKeywords: string[];
  intentDistribution: Record<string, number>;
  matchingPages: Array<{
    url: string;
    title: string | null;
    wordCount: number;
    matchReason: string;
  }>;
  missingContentOpportunities: string[];
  keywordCount: number;
  priorityScore: number;
}

const CLUSTER_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'your', 'our', 'are', 'was',
  'were', 'will', 'have', 'has', 'had', 'not', 'but', 'all', 'can', 'how', 'why',
  'what', 'when', 'where', 'who', 'which', 'into', 'more', 'most', 'best', 'top',
  'vs', 'versus', 'compare', 'comparison', 'alternative', 'alternatives', 'review',
  'reviews', 'tool', 'tools', 'software', 'platform', 'app', 'apps', 'guide',
  'checklist', 'template', 'free', 'online', 'pricing', 'cost', 'buy', 'near', 'me',
  'in', 'on', 'to', 'of', 'a', 'an', 'is', 'do', 'does', 'you',
]);

function stemToken(token: string): string {
  if (token.length <= 3) return token;
  if (token.endsWith('ies') && token.length > 5) return `${token.slice(0, -3)}y`;
  if (token.endsWith('ing') && token.length > 6) return token.slice(0, -3);
  if (token.endsWith('es') && token.length > 5 && !token.endsWith('ses')) return token.slice(0, -2);
  if (token.endsWith('s') && !token.endsWith('ss') && token.length > 4) return token.slice(0, -1);
  return token;
}

export function extractSemanticTokens(phrase: string): string[] {
  const words = normalizeKeywordQuery(phrase)
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^-+|-+$/g, ''))
    .filter((w) => w.length >= 2 && !CLUSTER_STOPWORDS.has(w));
  const stemmed = words.map(stemToken);
  if (stemmed.length > 0) return Array.from(new Set(stemmed));
  // Fallback: keep all non-trivial tokens if every token was in stopword set
  return Array.from(
    new Set(
      normalizeKeywordQuery(phrase)
        .replace(/[^a-z0-9\s-]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 2)
        .map(stemToken)
    )
  );
}

function jaccardSimilarity(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection++;
  }
  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 0 : intersection / union;
}

function toTitleCase(input: string): string {
  return input
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function findMatchingOwnPages(
  clusterKeywords: string[],
  clusterTokens: string[],
  ownPages: ClusterOwnPageInput[]
): BuiltKeywordCluster['matchingPages'] {
  const matches: Array<{ url: string; title: string | null; wordCount: number; matchReason: string; score: number }> = [];

  for (const page of ownPages) {
    const haystack = `${page.url} ${page.title ?? ''} ${page.metaDescription ?? ''} ${page.h1Texts.join(' ')}`.toLowerCase();
    const pageTokens = extractSemanticTokens(`${page.url} ${page.title ?? ''} ${page.h1Texts.join(' ')}`);

    const exactKw = clusterKeywords.find((kw) => haystack.includes(kw.toLowerCase()));
    if (exactKw) {
      matches.push({
        url: page.url,
        title: page.title,
        wordCount: page.wordCount,
        matchReason: `Matches phrase "${exactKw}"`,
        score: 100,
      });
      continue;
    }

    if (clusterTokens.length > 0 && pageTokens.length > 0) {
      const overlapCount = clusterTokens.filter((t) => pageTokens.includes(t)).length;
      const ratio = overlapCount / clusterTokens.length;
      if (ratio >= 0.5 && overlapCount >= 1) {
        matches.push({
          url: page.url,
          title: page.title,
          wordCount: page.wordCount,
          matchReason: `Matches ${overlapCount}/${clusterTokens.length} core topic term(s)`,
          score: Math.round(ratio * 80),
        });
      }
    }
  }

  return matches
    .sort((a, b) => b.score - a.score || b.wordCount - a.wordCount)
    .slice(0, 5)
    .map(({ url, title, wordCount, matchReason }) => ({ url, title, wordCount, matchReason }));
}

/**
 * Deterministic semantic keyword clustering engine.
 * Guarantees non-overlapping assignment: every normalized keyword belongs to at most ONE cluster.
 */
export function buildKeywordClusters(params: {
  keywords: ClusterKeywordInput[];
  ownPages: ClusterOwnPageInput[];
}): BuiltKeywordCluster[] {
  // Deduplicate inputs first by normalizedKeyword
  const uniqueMap = new Map<string, ClusterKeywordInput & { norm: string; score: number; tokens: string[] }>();

  for (const kw of params.keywords) {
    const norm = normalizeKeywordQuery(kw.normalizedKeyword ?? kw.keyword);
    if (!norm) continue;
    const score = computeCommercialPriorityScore({
      searchIntent: kw.searchIntent,
      monthlyVolume: kw.monthlyVolume,
      keywordDifficulty: kw.keywordDifficulty,
      cpcUsd: kw.cpcUsd,
    });
    const existing = uniqueMap.get(norm);
    if (!existing || score > existing.score) {
      uniqueMap.set(norm, {
        ...kw,
        norm,
        score,
        tokens: extractSemanticTokens(norm),
      });
    }
  }

  // Sort candidates by priority score, then shorter/broader head-term length first so head terms anchor clusters cleanly
  const sorted = Array.from(uniqueMap.values()).sort(
    (a, b) =>
      b.score - a.score ||
      a.tokens.length - b.tokens.length ||
      a.norm.length - b.norm.length
  );

  const assigned = new Set<string>();
  const rawGroups: Array<{
    anchor: (typeof sorted)[number];
    members: Array<(typeof sorted)[number]>;
    topicTokens: string[];
  }> = [];

  for (const candidate of sorted) {
    if (assigned.has(candidate.norm)) continue;

    // Try matching to an existing cluster
    let bestGroupIdx = -1;
    let bestSim = 0;

    for (let idx = 0; idx < rawGroups.length; idx++) {
      const grp = rawGroups[idx];
      const anchorNorm = grp.anchor.norm;
      const containsAnchor =
        candidate.norm.includes(anchorNorm) || anchorNorm.includes(candidate.norm);
      const sim = jaccardSimilarity(candidate.tokens, grp.topicTokens);
      const sharedCoreCount = candidate.tokens.filter((t) => grp.topicTokens.includes(t)).length;

      if (containsAnchor || sim >= 0.45 || (sharedCoreCount >= 2 && sim >= 0.34)) {
        const effectiveScore = containsAnchor ? Math.max(sim, 0.8) : sim;
        if (effectiveScore > bestSim) {
          bestSim = effectiveScore;
          bestGroupIdx = idx;
        }
      }
    }

    if (bestGroupIdx >= 0) {
      rawGroups[bestGroupIdx].members.push(candidate);
      assigned.add(candidate.norm);
      // Keep topic tokens centered around anchor + top shared tokens
    } else {
      rawGroups.push({
        anchor: candidate,
        members: [candidate],
        topicTokens: candidate.tokens,
      });
      assigned.add(candidate.norm);
    }
  }

  // Format clusters cleanly and verify strict non-overlap
  const globalSeen = new Set<string>();
  const clusters: BuiltKeywordCluster[] = [];

  for (const grp of rawGroups) {
    // Pick highest priority member as primaryKeyword (tie-break: anchor / shorter phrase)
    const orderedMembers = [...grp.members]
      .filter((m) => {
        if (globalSeen.has(m.norm)) return false;
        globalSeen.add(m.norm);
        return true;
      })
      .sort((a, b) => b.score - a.score || a.norm.length - b.norm.length);

    if (orderedMembers.length === 0) continue;

    const primary = orderedMembers[0];
    const supporting = orderedMembers.slice(1).map((m) => m.keyword);

    const intentDistribution: Record<string, number> = {};
    for (const member of orderedMembers) {
      intentDistribution[member.searchIntent] = (intentDistribution[member.searchIntent] ?? 0) + 1;
    }

    const coreTopicPhrase = primary.tokens.slice(0, 3).join(' ') || primary.norm;
    const matchingPages = findMatchingOwnPages(
      orderedMembers.map((m) => m.keyword),
      primary.tokens,
      params.ownPages
    );

    const missingContentOpportunities: string[] = [];
    if (matchingPages.length === 0) {
      if (primary.searchIntent === 'Transactional' || primary.searchIntent === 'Commercial') {
        missingContentOpportunities.push(
          `No crawled page currently targets "${primary.keyword}". Create a dedicated ${primary.searchIntent.toLowerCase()} landing or comparison page.`
        );
      } else {
        missingContentOpportunities.push(
          `No crawled page matches the "${primary.keyword}" topic cluster. Create a structured guide or supporting article.`
        );
      }
    } else {
      const thinMatch = matchingPages.find((p) => p.wordCount > 0 && p.wordCount < 350);
      if (thinMatch) {
        missingContentOpportunities.push(
          `Matching page ${thinMatch.url} has ${thinMatch.wordCount} words — expand with supporting cluster subtopics.`
        );
      }
      if (supporting.length >= 2 && matchingPages.length === 1) {
        missingContentOpportunities.push(
          `${supporting.length} supporting queries map to a single page (${matchingPages[0].url}); evaluate adding dedicated H2 FAQ sections or split supporting articles.`
        );
      }
    }

    clusters.push({
      clusterName: toTitleCase(primary.keyword),
      mainTopic: toTitleCase(coreTopicPhrase),
      primaryKeyword: primary.keyword,
      normalizedPrimaryKeyword: primary.norm,
      primaryIntent: primary.searchIntent,
      supportingKeywords: supporting,
      intentDistribution,
      matchingPages,
      missingContentOpportunities,
      keywordCount: orderedMembers.length,
      priorityScore: primary.score,
    });
  }

  return clusters.sort((a, b) => b.priorityScore - a.priorityScore || b.keywordCount - a.keywordCount);
}
