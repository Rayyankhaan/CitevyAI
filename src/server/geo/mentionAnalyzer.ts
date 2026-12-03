import type { GroundedCitationSource } from '@/src/server/ai/types';

export const VISIBILITY_METHODOLOGY_VERSION = 'v1.0-sampled-ai';

export type CitationProvenanceType =
  | 'grounded_provider_source'
  | 'model_response_url'
  | 'crawler_discovered_domain'
  | 'ai_inferred_suggestion';

export type SourceCategoryType =
  | 'official_site'
  | 'editorial'
  | 'directory'
  | 'social_community'
  | 'docs'
  | 'news'
  | 'unknown';

export interface EntityMatchResult {
  entityName: string;
  matchedAlias: string | null;
  mentioned: boolean;
  mentionCount: number;
  firstIndex: number | null;
  sentiment: 'Positive' | 'Neutral' | 'Negative' | 'Absent';
  snippets: string[];
}

export interface AnalyzedCitationItem {
  sourceUrl: string;
  normalizedUrl: string;
  domain: string;
  title: string | null;
  provenanceType: CitationProvenanceType;
  sourceType: SourceCategoryType;
}

export interface SampledResponseAnalysis {
  brandMentioned: boolean;
  brandPositionRank: number | null;
  brandContext: string | null;
  brandSentiment: 'Positive' | 'Neutral' | 'Negative' | 'Absent';
  brandMatch: EntityMatchResult;
  competitorMatches: EntityMatchResult[];
  urlsExtracted: string[];
  citations: AnalyzedCitationItem[];
  evidenceSnippets: string[];
}

const URL_REGEX = /https?:\/\/[^\s<>()[\]"'`,;]+/gi;

const DIRECTORY_DOMAINS = [
  'practo.com',
  'justdial.com',
  'yelp.com',
  'google.com',
  'maps.google.com',
  'trustpilot.com',
  'g2.com',
  'capterra.com',
  'clutch.co',
  'sulekha.com',
  'yellowpages.com',
  'foursquare.com',
  'healthgrades.com',
  'zocdoc.com',
  'tripadvisor.com',
];

const SOCIAL_DOMAINS = [
  'reddit.com',
  'quora.com',
  'linkedin.com',
  'youtube.com',
  'instagram.com',
  'facebook.com',
  'x.com',
  'twitter.com',
  'medium.com',
  'github.com',
];

const NEWS_DOMAINS = [
  'forbes.com',
  'techcrunch.com',
  'reuters.com',
  'bloomberg.com',
  'bbc.com',
  'nytimes.com',
  'timesofindia.indiatimes.com',
  'hindustantimes.com',
  'thehindu.com',
  'economictimes.indiatimes.com',
];

export function stripWww(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, '');
}

export function normalizeExtractedUrl(rawUrl: string): { normalizedUrl: string; domain: string } | null {
  try {
    const cleaned = rawUrl.trim().replace(/[).,;!?]+$/, '');
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    parsed.hash = '';
    const domain = stripWww(parsed.hostname);
    if (!domain || !domain.includes('.')) return null;
    const path = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
    const normalizedUrl = `${parsed.protocol}//${domain}${path}${parsed.search}`;
    return { normalizedUrl, domain };
  } catch {
    return null;
  }
}

export function extractUrlsFromText(text: string): string[] {
  if (!text) return [];
  const matches = text.match(URL_REGEX) ?? [];
  const seen = new Set<string>();
  const results: string[] = [];

  for (const match of matches) {
    const normalized = normalizeExtractedUrl(match);
    if (normalized && !seen.has(normalized.normalizedUrl)) {
      seen.add(normalized.normalizedUrl);
      results.push(normalized.normalizedUrl);
    }
  }
  return results;
}

export function classifyDomainSourceType(
  domain: string,
  ownDomain: string,
  competitorDomains: string[] = []
): SourceCategoryType {
  const clean = stripWww(domain);
  const cleanOwn = stripWww(ownDomain);

  if (clean === cleanOwn || clean.endsWith(`.${cleanOwn}`)) {
    return 'official_site';
  }
  if (competitorDomains.some((c) => clean === stripWww(c) || clean.endsWith(`.${stripWww(c)}`))) {
    return 'official_site';
  }
  if (DIRECTORY_DOMAINS.some((d) => clean === d || clean.endsWith(`.${d}`))) {
    return 'directory';
  }
  if (SOCIAL_DOMAINS.some((d) => clean === d || clean.endsWith(`.${d}`))) {
    return 'social_community';
  }
  if (NEWS_DOMAINS.some((d) => clean === d || clean.endsWith(`.${d}`))) {
    return 'news';
  }
  if (clean.startsWith('docs.') || clean.includes('wikipedia.org') || clean.endsWith('.gov') || clean.endsWith('.edu')) {
    return 'docs';
  }
  return 'editorial';
}

function buildAliases(name: string, domain?: string): string[] {
  const set = new Set<string>();
  const cleanName = name.trim();
  if (cleanName.length >= 2) {
    set.add(cleanName);
    const noPunct = cleanName.replace(/[^\w\s-]/g, ' ').replace(/\s+/g, ' ').trim();
    if (noPunct.length >= 3) set.add(noPunct);
  }
  if (domain) {
    const bare = stripWww(domain);
    set.add(bare);
    const rootLabel = bare.split('.')[0];
    if (rootLabel && rootLabel.length >= 4) {
      set.add(rootLabel);
    }
  }
  return Array.from(set).sort((a, b) => b.length - a.length);
}

function escapeRegExp(val: string): string {
  return val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractSnippetAround(text: string, index: number, matchLength: number): string {
  const start = Math.max(0, index - 85);
  const end = Math.min(text.length, index + matchLength + 125);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < text.length ? '…' : '';
  return `${prefix}${text.slice(start, end).replace(/\s+/g, ' ').trim()}${suffix}`;
}

const POSITIVE_CUES = [
  'recommended',
  'trusted',
  'top-rated',
  'top rated',
  'leading',
  'reputable',
  'popular',
  'well-known',
  'specializes',
  'excellent',
  'reliable',
  'best',
  'highly rated',
];

const NEGATIVE_CUES = [
  'avoid',
  'poor',
  'complaints',
  'outdated',
  'unverified',
  'warning',
  'issue',
  'limited',
  'negative',
  'inconsistent',
];

function classifySnippetSentiment(snippets: string[]): 'Positive' | 'Neutral' | 'Negative' | 'Absent' {
  if (snippets.length === 0) return 'Absent';
  const combined = snippets.join(' ').toLowerCase();
  const posHits = POSITIVE_CUES.filter((cue) => combined.includes(cue)).length;
  const negHits = NEGATIVE_CUES.filter((cue) => combined.includes(cue)).length;

  if (negHits > posHits) return 'Negative';
  if (posHits > 0) return 'Positive';
  return 'Neutral';
}

export function detectEntityMentions(
  text: string,
  entityName: string,
  aliases: string[]
): EntityMatchResult {
  if (!text) {
    return {
      entityName,
      matchedAlias: null,
      mentioned: false,
      mentionCount: 0,
      firstIndex: null,
      sentiment: 'Absent',
      snippets: [],
    };
  }

  let totalMatches = 0;
  let firstIndex: number | null = null;
  let primaryAlias: string | null = null;
  const snippets: string[] = [];
  const seenRanges: Array<[number, number]> = [];

  for (const alias of aliases) {
    if (alias.length < 3) continue;
    const regex = new RegExp(`(?<![a-z0-9])${escapeRegExp(alias)}(?![a-z0-9])`, 'gi');
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const idx = match.index;
      const end = idx + match[0].length;
      const overlaps = seenRanges.some(([s, e]) => idx < e && end > s);
      if (overlaps) continue;
      seenRanges.push([idx, end]);
      totalMatches += 1;
      if (firstIndex === null || idx < firstIndex) {
        firstIndex = idx;
        primaryAlias = match[0];
      }
      if (snippets.length < 3) {
        snippets.push(extractSnippetAround(text, idx, match[0].length));
      }
    }
  }

  return {
    entityName,
    matchedAlias: primaryAlias,
    mentioned: totalMatches > 0,
    mentionCount: totalMatches,
    firstIndex,
    sentiment: classifySnippetSentiment(snippets),
    snippets,
  };
}

export function analyzeSampledResponse(params: {
  rawText: string;
  groundedSources: GroundedCitationSource[];
  brandName: string;
  brandDomain: string;
  competitors: string[];
}): SampledResponseAnalysis {
  const brandAliases = buildAliases(params.brandName, params.brandDomain);
  const brandMatch = detectEntityMentions(params.rawText, params.brandName, brandAliases);

  const competitorMatches = params.competitors.map((compDomain) => {
    const clean = stripWww(compDomain);
    const label = clean.split('.')[0] ?? clean;
    const aliases = buildAliases(label, clean);
    return detectEntityMentions(params.rawText, clean, aliases);
  });

  // Compute ordinal mention rank among all entities actually detected in the response
  let brandPositionRank: number | null = null;
  if (brandMatch.mentioned && brandMatch.firstIndex !== null) {
    const detectedPositions = [
      { key: 'brand', pos: brandMatch.firstIndex },
      ...competitorMatches
        .filter((c) => c.mentioned && c.firstIndex !== null)
        .map((c) => ({ key: c.entityName, pos: c.firstIndex as number })),
    ].sort((a, b) => a.pos - b.pos);

    const rankIdx = detectedPositions.findIndex((item) => item.key === 'brand');
    brandPositionRank = rankIdx >= 0 ? rankIdx + 1 : 1;
  }

  // Strictly separate grounded provider sources from URLs parsed directly from model text
  const citations: AnalyzedCitationItem[] = [];
  const citationDedup = new Set<string>();

  for (const src of params.groundedSources) {
    const norm = normalizeExtractedUrl(src.url);
    if (!norm) continue;
    const dedupKey = `grounded:${norm.normalizedUrl}`;
    if (citationDedup.has(dedupKey)) continue;
    citationDedup.add(dedupKey);
    citations.push({
      sourceUrl: src.url,
      normalizedUrl: norm.normalizedUrl,
      domain: norm.domain,
      title: src.title || null,
      provenanceType: 'grounded_provider_source',
      sourceType: classifyDomainSourceType(norm.domain, params.brandDomain, params.competitors),
    });
  }

  const urlsExtracted = extractUrlsFromText(params.rawText);
  for (const extracted of urlsExtracted) {
    const norm = normalizeExtractedUrl(extracted);
    if (!norm) continue;
    const dedupKey = `response:${norm.normalizedUrl}`;
    if (citationDedup.has(dedupKey)) continue;
    citationDedup.add(dedupKey);
    citations.push({
      sourceUrl: extracted,
      normalizedUrl: norm.normalizedUrl,
      domain: norm.domain,
      title: null,
      provenanceType: 'model_response_url',
      sourceType: classifyDomainSourceType(norm.domain, params.brandDomain, params.competitors),
    });
  }

  const evidenceSnippets = [
    ...brandMatch.snippets,
    ...competitorMatches.flatMap((c) => (c.mentioned ? c.snippets.slice(0, 1) : [])),
  ].slice(0, 5);

  return {
    brandMentioned: brandMatch.mentioned,
    brandPositionRank,
    brandContext: brandMatch.snippets[0] ?? null,
    brandSentiment: brandMatch.sentiment,
    brandMatch,
    competitorMatches,
    urlsExtracted,
    citations,
    evidenceSnippets,
  };
}

export function computeBrandMentionRate(
  responses: Array<{ analysis_status: string; brand_mentioned: boolean }>
): number {
  const successful = responses.filter(
    (r) => r.analysis_status === 'completed' || r.analysis_status === 'partial'
  );
  if (successful.length === 0) return 0;
  const mentioned = successful.filter((r) => r.brand_mentioned).length;
  return Number(((mentioned / successful.length) * 100).toFixed(1));
}
