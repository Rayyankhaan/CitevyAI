import { FindingSeverity, SeoFindingDraft } from './seoAnalyzer';

export interface GeneratedRecommendation {
  ruleId: string;
  engine: 'SEO';
  title: string;
  problem: string;
  summary: string;
  affectedPages: string[];
  evidence: string[];
  severity: FindingSeverity;
  estimatedImpact: string;
  confidence: number;
  effort: 'Low' | 'Medium' | 'High';
  suggestedAction: string;
  implementationGuidance: string;
  status: 'pending';
}

const SEVERITY_RANK: Record<FindingSeverity, number> = {
  Critical: 4,
  High: 3,
  Medium: 2,
  Low: 1,
};

function qualitativeImpactForRule(severity: FindingSeverity, category: string): string {
  if (severity === 'Critical') {
    return `High technical impact on ${category} health — resolving restores crawlability and index eligibility.`;
  }
  if (severity === 'High') {
    return `Significant ${category} quality impact — strengthens search engine parsing and snippet relevance.`;
  }
  if (severity === 'Medium') {
    return `Moderate ${category} optimization — reduces technical debt and improves page clarity.`;
  }
  return `Incremental ${category} refinement — improves semantic structure and accessibility.`;
}

function effortForRule(ruleId: string): 'Low' | 'Medium' | 'High' {
  if (
    ruleId === 'missing_title' ||
    ruleId === 'title_too_long' ||
    ruleId === 'title_too_short' ||
    ruleId === 'missing_meta_description' ||
    ruleId === 'missing_viewport' ||
    ruleId === 'missing_html_lang' ||
    ruleId === 'images_missing_alt' ||
    ruleId === 'robots_txt_missing'
  ) {
    return 'Low';
  }
  if (
    ruleId === 'slow_server_response' ||
    ruleId === 'large_html_payload' ||
    ruleId === 'excessive_assets' ||
    ruleId === 'mixed_content' ||
    ruleId === 'non_https_page'
  ) {
    return 'High';
  }
  return 'Medium';
}

export function generateDeterministicRecommendations(
  findings: SeoFindingDraft[]
): GeneratedRecommendation[] {
  const grouped = new Map<string, SeoFindingDraft[]>();

  for (const f of findings) {
    const list = grouped.get(f.ruleId) ?? [];
    list.push(f);
    grouped.set(f.ruleId, list);
  }

  const recommendations: GeneratedRecommendation[] = [];

  for (const [ruleId, items] of grouped.entries()) {
    const primary = items[0];
    const highestSeverity = items.reduce<FindingSeverity>(
      (best, cur) => (SEVERITY_RANK[cur.severity] > SEVERITY_RANK[best] ? cur.severity : best),
      primary.severity
    );

    const affectedPages = Array.from(
      new Set(items.map((i) => i.affectedUrl).filter((u): u is string => Boolean(u)))
    );

    const sampleEvidence = Array.from(new Set(items.flatMap((i) => i.evidence))).slice(0, 6);
    const avgConfidence = Math.round(
      items.reduce((sum, i) => sum + i.confidence, 0) / Math.max(1, items.length)
    );

    const countLabel = affectedPages.length > 1 ? ` across ${affectedPages.length} pages` : '';
    const title = `${primary.title.replace(/\s*\(\d+.*?\)$/, '')}${countLabel}`;

    recommendations.push({
      ruleId,
      engine: 'SEO',
      title,
      problem: primary.description,
      summary: `${items.length} occurrence${items.length === 1 ? '' : 's'} detected in ${primary.category}. ${primary.recommendedFix}`,
      affectedPages: affectedPages.slice(0, 20),
      evidence: sampleEvidence,
      severity: highestSeverity,
      estimatedImpact: qualitativeImpactForRule(highestSeverity, primary.category),
      confidence: avgConfidence,
      effort: effortForRule(ruleId),
      suggestedAction: primary.recommendedFix,
      implementationGuidance: `Review the ${affectedPages.length || 1} affected URL(s), apply "${primary.recommendedFix}", and re-run the RankPilot crawler to verify resolution.`,
      status: 'pending',
    });
  }

  recommendations.sort((a, b) => {
    const sevDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (sevDiff !== 0) return sevDiff;
    return b.affectedPages.length - a.affectedPages.length;
  });

  return recommendations;
}
