import { mapDbProviderToAdapterProvider } from '@/src/server/ai/providerRegistry';
import type { SupportedAiProviderId } from '@/src/server/ai/types';
import { VISIBILITY_METHODOLOGY_VERSION } from './mentionAnalyzer';

export const MIN_SAMPLE_OBSERVATIONS = 5;

export interface ScoringObservationInput {
  id: string;
  prompt_id: string;
  provider: string;
  analysis_status: string;
  brand_mentioned: boolean;
  competitor_mentions_json?: Array<{ domain?: string; mentionCount?: number }> | null;
  sampled_at: string;
}

export interface ScoringCitationInput {
  response_id: string | null;
  domain: string;
  is_user_site?: boolean | null;
  cited_for_brand?: boolean | null;
}

export interface ProviderVisibilityScore {
  provider: SupportedAiProviderId;
  validObservations: number;
  failedObservations: number;
  sampleSizeStatus: 'sufficient' | 'insufficient_data';
  statusLabel: 'Measured' | 'Insufficient data';
  brandMentionRate: number | null;
  websiteCitationRate: number | null;
  compositeScore: number | null;
  lastObservedAt: string | null;
}

export interface VisibilityScoreBreakdown {
  sampleSizeStatus: 'sufficient' | 'insufficient_data';
  statusLabel: 'Measured' | 'Insufficient data';
  statusDetail: string;
  validObservationsCount: number;
  failedObservationsCount: number;
  activeTrackedPromptsCount: number;
  coveredPromptsCount: number;
  compositeScore: number | null;
  brandMentionRate: number | null;
  websiteCitationRate: number | null;
  promptCoverageRate: number | null;
  competitorMentionRates: Array<{
    domain: string;
    mentionsCount: number;
    mentionRate: number;
  }>;
  byProvider: ProviderVisibilityScore[];
  methodology: {
    version: string;
    minSampleObservations: number;
    measurementWindowLabel: string;
    formula: string;
    disclaimer: string;
  };
}

export function computeVisibilityScoreBreakdown(params: {
  observations: ScoringObservationInput[];
  citations: ScoringCitationInput[];
  activePromptIds: string[];
  trackedCompetitors: string[];
  minSampleThreshold?: number;
}): VisibilityScoreBreakdown {
  const minThreshold = params.minSampleThreshold ?? MIN_SAMPLE_OBSERVATIONS;
  const validObservations = params.observations.filter(
    (obs) => obs.analysis_status === 'completed' || obs.analysis_status === 'partial'
  );
  const failedObservations = params.observations.filter(
    (obs) => obs.analysis_status === 'failed'
  );

  // Set of response IDs where the user's website domain was actually cited
  const citedUserSiteResponseIds = new Set<string>();
  for (const cit of params.citations) {
    if (cit.response_id && (cit.is_user_site || cit.cited_for_brand)) {
      citedUserSiteResponseIds.add(String(cit.response_id));
    }
  }

  const validCount = validObservations.length;
  const failedCount = failedObservations.length;
  const activePromptSet = new Set(params.activePromptIds);
  const coveredPromptIds = new Set(
    validObservations
      .map((obs) => String(obs.prompt_id))
      .filter((pid) => activePromptSet.size === 0 || activePromptSet.has(pid))
  );

  const activeCount = params.activePromptIds.length;
  const promptCoverageRate =
    activeCount > 0 && validCount > 0
      ? Number(((coveredPromptIds.size / activeCount) * 100).toFixed(1))
      : validCount > 0
      ? 100
      : null;

  const isSufficient = validCount >= minThreshold;

  const brandMentionRate =
    validCount > 0
      ? Number(
          (
            (validObservations.filter((obs) => Boolean(obs.brand_mentioned)).length / validCount) *
            100
          ).toFixed(1)
        )
      : null;

  const websiteCitationRate =
    validCount > 0
      ? Number(
          (
            (validObservations.filter((obs) => citedUserSiteResponseIds.has(String(obs.id))).length /
              validCount) *
            100
          ).toFixed(1)
        )
      : null;

  const compositeScore =
    isSufficient &&
    brandMentionRate !== null &&
    websiteCitationRate !== null &&
    promptCoverageRate !== null
      ? Math.round(
          brandMentionRate * 0.45 + websiteCitationRate * 0.3 + promptCoverageRate * 0.25
        )
      : null;

  // Competitor comparison counts strictly across valid observations
  const compCounts = new Map<string, number>();
  for (const domain of params.trackedCompetitors) {
    compCounts.set(domain, 0);
  }
  for (const obs of validObservations) {
    const mentions = Array.isArray(obs.competitor_mentions_json)
      ? obs.competitor_mentions_json
      : [];
    const seenInObs = new Set<string>();
    for (const m of mentions) {
      if (!m?.domain || seenInObs.has(m.domain)) continue;
      seenInObs.add(m.domain);
      compCounts.set(m.domain, (compCounts.get(m.domain) ?? 0) + 1);
    }
  }

  const competitorMentionRates = Array.from(compCounts.entries()).map(([domain, count]) => ({
    domain,
    mentionsCount: count,
    mentionRate: validCount > 0 ? Number(((count / validCount) * 100).toFixed(1)) : 0,
  }));

  // Per-provider transparent breakdown (never combining raw API calls silently without per-provider splits)
  const providerOrder: SupportedAiProviderId[] = ['gemini', 'openai', 'anthropic', 'perplexity'];
  const byProvider: ProviderVisibilityScore[] = providerOrder.map((providerId) => {
    const providerValid = validObservations.filter(
      (obs) => mapDbProviderToAdapterProvider(obs.provider) === providerId
    );
    const providerFailed = failedObservations.filter(
      (obs) => mapDbProviderToAdapterProvider(obs.provider) === providerId
    );
    const pValidCount = providerValid.length;
    const pSufficient = pValidCount >= minThreshold;
    const pMentionRate =
      pValidCount > 0
        ? Number(
            (
              (providerValid.filter((obs) => Boolean(obs.brand_mentioned)).length / pValidCount) *
              100
            ).toFixed(1)
          )
        : null;
    const pCitationRate =
      pValidCount > 0
        ? Number(
            (
              (providerValid.filter((obs) => citedUserSiteResponseIds.has(String(obs.id))).length /
                pValidCount) *
              100
            ).toFixed(1)
          )
        : null;
    const pComposite =
      pSufficient && pMentionRate !== null && pCitationRate !== null && promptCoverageRate !== null
        ? Math.round(pMentionRate * 0.45 + pCitationRate * 0.3 + promptCoverageRate * 0.25)
        : null;

    const sortedDates = [...providerValid]
      .map((o) => String(o.sampled_at))
      .sort((a, b) => b.localeCompare(a));

    return {
      provider: providerId,
      validObservations: pValidCount,
      failedObservations: providerFailed.length,
      sampleSizeStatus: pSufficient ? 'sufficient' : 'insufficient_data',
      statusLabel: pSufficient ? 'Measured' : 'Insufficient data',
      brandMentionRate: pMentionRate,
      websiteCitationRate: pCitationRate,
      compositeScore: pComposite,
      lastObservedAt: sortedDates[0] ?? null,
    };
  });

  const statusDetail = isSufficient
    ? `Calculated from ${validCount} completed prompt observation(s) across ${coveredPromptIds.size} tracked prompt(s).${
        failedCount > 0 ? ` ${failedCount} failed API request(s) excluded from rates.` : ''
      }`
    : validCount === 0
    ? 'No completed AI observations recorded yet. Configure at least one AI provider key and run visibility sampling.'
    : `Insufficient data: needs at least ${minThreshold} completed prompt observations before publishing a composite visibility score (currently ${validCount}).`;

  return {
    sampleSizeStatus: isSufficient ? 'sufficient' : 'insufficient_data',
    statusLabel: isSufficient ? 'Measured' : 'Insufficient data',
    statusDetail,
    validObservationsCount: validCount,
    failedObservationsCount: failedCount,
    activeTrackedPromptsCount: activeCount,
    coveredPromptsCount: coveredPromptIds.size,
    compositeScore,
    brandMentionRate,
    websiteCitationRate,
    promptCoverageRate,
    competitorMentionRates,
    byProvider,
    methodology: {
      version: VISIBILITY_METHODOLOGY_VERSION,
      minSampleObservations: minThreshold,
      measurementWindowLabel: 'Latest stored observations',
      formula:
        'Composite Score = 45% Brand Mention Rate + 30% Website Citation Rate + 25% Active Prompt Coverage (computed only when completed observations >= 5; failed API requests excluded).',
      disclaimer:
        'Measurements reflect direct API calls to configured providers and do not represent universal or personalized consumer search/chat rankings.',
    },
  };
}
