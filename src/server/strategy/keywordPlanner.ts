import type { StrategySearchIntent } from '@/src/types/rankpilot';

export function normalizeKeywordQuery(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

const INTENT_PRIORITY_BASE: Record<Exclude<StrategySearchIntent, 'None'>, number> = {
  Transactional: 1000,
  Commercial: 750,
  Local: 550,
  Informational: 200,
  Navigational: -200, // Per seo planner.md Section 3: mark navigational targets Hold
};

/**
 * Ranks queries by intent first, then winnable volume (lower KD), then CPC buyer signal.
 * Never fabricates missing research metrics: null values remain unknown.
 */
export function computeCommercialPriorityScore(input: {
  searchIntent: Exclude<StrategySearchIntent, 'None'>;
  monthlyVolume: number | null | undefined;
  keywordDifficulty: number | null | undefined;
  cpcUsd: number | null | undefined;
  isStale?: boolean;
}): number {
  let score = INTENT_PRIORITY_BASE[input.searchIntent] ?? 200;

  if (typeof input.keywordDifficulty === 'number' && !input.isStale) {
    // Lower KD gives higher winnability bonus (up to +300)
    score += Math.max(0, 100 - Math.min(100, input.keywordDifficulty)) * 3;
  }

  if (typeof input.cpcUsd === 'number' && !input.isStale) {
    // High CPC is a reliable buyer signal (up to +200)
    score += Math.min(200, Math.round(input.cpcUsd * 20));
  }

  if (typeof input.monthlyVolume === 'number' && input.monthlyVolume > 0 && !input.isStale) {
    score += Math.min(120, Math.round(Math.log10(input.monthlyVolume + 1) * 30));
  }

  if (input.isStale) {
    score -= 100;
  }

  return Math.max(0, Math.round(score));
}

export interface PageCannibalizationCandidate {
  id: string;
  pageUrl: string;
  primaryQuery: string | null;
  supportingQueries: string[];
  status: string;
}

export interface CannibalizationAlert {
  normalizedQuery: string;
  severity: 'Critical' | 'Warning';
  conflictType: 'duplicate_primary_query' | 'primary_supporting_overlap';
  pageUrls: string[];
  recommendation: string;
}

export function detectKeywordCannibalization(
  pages: PageCannibalizationCandidate[]
): {
  alerts: CannibalizationAlert[];
  groupByPageId: Map<string, string>;
} {
  const byPrimary = new Map<string, PageCannibalizationCandidate[]>();
  const bySupporting = new Map<string, PageCannibalizationCandidate[]>();

  for (const page of pages) {
    if (page.status === 'Hold') continue;
    const norm = normalizeKeywordQuery(page.primaryQuery);
    if (norm && norm !== 'none yet' && norm !== 'not a search target' && norm !== 'no winnable query yet') {
      const list = byPrimary.get(norm) ?? [];
      list.push(page);
      byPrimary.set(norm, list);
    }

    for (const sup of page.supportingQueries) {
      const sNorm = normalizeKeywordQuery(sup);
      if (sNorm) {
        const list = bySupporting.get(sNorm) ?? [];
        list.push(page);
        bySupporting.set(sNorm, list);
      }
    }
  }

  const alerts: CannibalizationAlert[] = [];
  const groupByPageId = new Map<string, string>();

  for (const [normQuery, matching] of byPrimary.entries()) {
    if (matching.length > 1) {
      const urls = matching.map((p) => p.pageUrl);
      for (const p of matching) {
        groupByPageId.set(p.id, `dup:${normQuery}`);
      }
      alerts.push({
        normalizedQuery: normQuery,
        severity: 'Critical',
        conflictType: 'duplicate_primary_query',
        pageUrls: urls,
        recommendation: `Rule 1 violation: ${matching.length} pages target "${normQuery}". Assign distinct primary queries or merge overlapping pages with a 301 redirect plan.`,
      });
    }

    const supportingMatches = (bySupporting.get(normQuery) ?? []).filter(
      (p) => !matching.some((m) => m.id === p.id)
    );
    if (supportingMatches.length > 0 && matching.length >= 1) {
      const urls = [...matching.map((m) => m.pageUrl), ...supportingMatches.map((s) => s.pageUrl)];
      for (const s of supportingMatches) {
        if (!groupByPageId.has(s.id)) {
          groupByPageId.set(s.id, `overlap:${normQuery}`);
        }
      }
      alerts.push({
        normalizedQuery: normQuery,
        severity: 'Warning',
        conflictType: 'primary_supporting_overlap',
        pageUrls: urls,
        recommendation: `"${normQuery}" is a primary target on ${matching[0].pageUrl} and a supporting query on ${supportingMatches.map((s) => s.pageUrl).join(', ')}. Add a "must not target" note or link internally to the primary page.`,
      });
    }
  }

  return { alerts, groupByPageId };
}

export function evaluateCommodityTest(evidenceList: string[]): {
  passed: boolean;
  validCount: number;
  requiredCount: number;
} {
  const unique = Array.from(
    new Set(evidenceList.map((e) => e.trim()).filter((e) => e.length >= 5))
  );
  return {
    passed: unique.length >= 2,
    validCount: unique.length,
    requiredCount: 2,
  };
}

export interface ClusterThinnessCandidate {
  id: string;
  pageName: string;
  targetUrl: string;
  clusterType: string | null;
  primaryQuery: string | null;
  commodityEvidence: string[];
}

export function detectThinClusterPages(
  plans: ClusterThinnessCandidate[]
): Map<string, string> {
  const warnings = new Map<string, string>();
  const clusterPlans = plans.filter((p) =>
    p.clusterType && ['industry', 'location', 'use_case'].includes(p.clusterType)
  );

  for (let i = 0; i < clusterPlans.length; i++) {
    const a = clusterPlans[i];
    const commodity = evaluateCommodityTest(a.commodityEvidence);
    if (!commodity.passed) {
      warnings.set(
        a.id,
        `Thin cluster risk (${a.clusterType}): requires at least 2 unique first-party proof items (currently ${commodity.validCount}/2) so it is not a swapped-word duplicate.`
      );
      continue;
    }

    const aTokens = normalizeKeywordQuery(a.pageName).split(' ').filter(Boolean);
    for (let j = i + 1; j < clusterPlans.length; j++) {
      const b = clusterPlans[j];
      if (a.clusterType !== b.clusterType) continue;
      const bTokens = normalizeKeywordQuery(b.pageName).split(' ').filter(Boolean);
      if (aTokens.length === bTokens.length && aTokens.length >= 3) {
        let diffs = 0;
        for (let k = 0; k < aTokens.length; k++) {
          if (aTokens[k] !== bTokens[k]) diffs++;
        }
        if (diffs <= 1) {
          const msg = `Near-duplicate cluster pattern with "${b.pageName}" (${b.targetUrl}). Per Section 5, merge or add distinct first-party tables and POV.`;
          warnings.set(a.id, msg);
          warnings.set(b.id, msg);
        }
      }
    }
  }

  return warnings;
}

export interface OnPageChecklistResult {
  greenScore: number;
  band: 'green' | 'yellow' | 'red';
  passedCount: number;
  totalCount: number;
  checks: Array<{
    id: string;
    label: string;
    group: 'Basic SEO' | 'Additional SEO' | 'Title Readability' | 'Content & First-Party';
    passed: boolean;
    note: string;
  }>;
}

export function evaluateOnPageChecklist(params: {
  pageUrl: string;
  title: string | null;
  metaDescription: string | null;
  h1Texts: string[];
  headings: Array<{ tag: string; text: string }>;
  internalLinksCount: number;
  incomingInternalLinks: number;
  imagesTotal: number;
  imagesMissingAlt: number;
  wordCount: number;
  primaryQuery: string | null;
  hasCannibalization: boolean;
  commodityEvidenceCount: number;
}): OnPageChecklistResult {
  const query = normalizeKeywordQuery(params.primaryQuery);
  const titleLower = (params.title ?? '').toLowerCase();
  const metaLower = (params.metaDescription ?? '').toLowerCase();
  const h1Lower = params.h1Texts.join(' ').toLowerCase();
  const subheadingsLower = params.headings
    .filter((h) => h.tag.toLowerCase() === 'h2' || h.tag.toLowerCase() === 'h3')
    .map((h) => h.text.toLowerCase())
    .join(' ');
  const slugLower = params.pageUrl.toLowerCase();
  const hasQuery = Boolean(query && query !== 'none yet' && query !== 'not a search target');

  const checks: OnPageChecklistResult['checks'] = [
    {
      id: 'keyword_in_title_start',
      label: 'Primary query in first 50 chars of SEO title',
      group: 'Basic SEO',
      passed: hasQuery ? titleLower.slice(0, 50).includes(query) : Boolean(params.title && params.title.length >= 15),
      note: hasQuery
        ? titleLower.slice(0, 50).includes(query)
          ? 'Primary query appears early in SEO title.'
          : 'Place primary query naturally in the first 50 characters of the title.'
        : 'Assign a researched primary query or keep title descriptive.',
    },
    {
      id: 'keyword_in_meta',
      label: 'Custom meta description leads with answer/query',
      group: 'Basic SEO',
      passed: Boolean(params.metaDescription && (!hasQuery || metaLower.includes(query))),
      note: !params.metaDescription
        ? 'Missing custom meta description.'
        : hasQuery && !metaLower.includes(query)
        ? 'Include the primary query naturally in meta description.'
        : 'Custom meta description present.',
    },
    {
      id: 'keyword_in_url',
      label: 'Clean short URL (<=75 chars total) without unnecessary changes',
      group: 'Basic SEO',
      passed: params.pageUrl.length <= 75,
      note: params.pageUrl.length <= 75 ? 'URL length is concise.' : 'URL exceeds 75 chars; keep new slugs concise (never change live slugs without a 301 plan).',
    },
    {
      id: 'h1_clear',
      label: 'Clear descriptive H1 matching topic',
      group: 'Basic SEO',
      passed: params.h1Texts.length === 1 && (!hasQuery || h1Lower.includes(query)),
      note:
        params.h1Texts.length !== 1
          ? `Detected ${params.h1Texts.length} H1 tags (expected 1).`
          : hasQuery && !h1Lower.includes(query)
          ? 'H1 does not clearly include the primary query.'
          : 'Single topic-aligned H1 present.',
    },
    {
      id: 'keyword_in_subheadings',
      label: 'Primary query/topic represented in H2/H3 subheadings',
      group: 'Additional SEO',
      passed: Boolean(subheadingsLower && (!hasQuery || subheadingsLower.includes(query))),
      note: !subheadingsLower
        ? 'No H2/H3 subheadings detected.'
        : 'Subheadings structure key buyer questions.',
    },
    {
      id: 'unique_focus_keyword',
      label: 'One primary query per page (zero cannibalization)',
      group: 'Additional SEO',
      passed: !params.hasCannibalization,
      note: params.hasCannibalization
        ? 'Cannibalization conflict detected with another page.'
        : 'No primary query overlap detected.',
    },
    {
      id: 'internal_links',
      label: 'Internal links from >= 2 related pages & outbound to money pages',
      group: 'Additional SEO',
      passed: params.internalLinksCount >= 2 && params.incomingInternalLinks >= 1,
      note: `Outgoing internal links: ${params.internalLinksCount}; incoming internal links: ${params.incomingInternalLinks}.`,
    },
    {
      id: 'image_alt_media',
      label: 'Original visual media with descriptive alt text',
      group: 'Content & First-Party',
      passed: params.imagesTotal > 0 && params.imagesMissingAlt === 0,
      note:
        params.imagesTotal === 0
          ? 'No original screenshots, charts, or diagrams detected.'
          : params.imagesMissingAlt > 0
          ? `${params.imagesMissingAlt} image(s) missing alt text.`
          : `${params.imagesTotal} image(s) include alt descriptions.`,
    },
    {
      id: 'first_party_proof',
      label: 'Commodity test (>= 2 first-party proof items)',
      group: 'Content & First-Party',
      passed: params.commodityEvidenceCount >= 2,
      note: `Verified/supplied first-party proof items: ${params.commodityEvidenceCount}/2.`,
    },
  ];

  // Note: We explicitly avoid enforcing arbitrary 2500+ word count or keyword density stuffing per Section 6 ("Aim for green, not 100").
  const passedCount = checks.filter((c) => c.passed).length;
  const greenScore = Math.round((passedCount / checks.length) * 100);
  const band: 'green' | 'yellow' | 'red' =
    greenScore >= 81 ? 'green' : greenScore >= 51 ? 'yellow' : 'red';

  void slugLower;
  return {
    greenScore,
    band,
    passedCount,
    totalCount: checks.length,
    checks,
  };
}
