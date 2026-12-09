export type AiVisibilityTabId =
  | 'overview'
  | 'prompts'
  | 'mentions'
  | 'citations'
  | 'competitors'
  | 'opportunities'
  | 'runs'
  | 'providers';

export type SupportedProviderId = 'gemini' | 'openai' | 'anthropic' | 'perplexity';

export interface ProviderStatusItem {
  id: SupportedProviderId;
  dbProvider: string;
  displayName: string;
  available: boolean;
  configured: boolean;
  statusLabel: 'Connected' | 'Not connected';
  defaultModel: string;
  requiredEnvVars: string[];
  capabilities: {
    textGeneration: boolean;
    structuredJson: boolean;
    groundedCitations: boolean;
  };
  note: string;
  lastSuccessAt?: string | null;
  lastErrorAt?: string | null;
  lastErrorCode?: string | null;
}

export interface LivePromptRecord {
  id: string;
  prompt_text: string;
  topic: string;
  intent: string;
  country: string;
  language: string;
  prompt_type?: 'branded' | 'non_branded' | 'competitor_comparison' | 'general';
  prompt_category?: string;
  source_origin?: 'manual' | 'keyword_suggestion' | 'website_suggestion';
  notes?: string;
  is_active: boolean;
  last_run_at?: string | null;
  group_id: string | null;
  competitors_json?: string[];
}

export interface PromptSuggestionItem {
  promptText: string;
  topic: string;
  intent: 'Commercial' | 'Transactional' | 'Local' | 'Informational' | 'Comparison';
  promptType: 'branded' | 'non_branded' | 'competitor_comparison' | 'general';
  promptCategory: string;
  sourceOrigin: 'website_suggestion' | 'keyword_suggestion';
  sourceKeywordId?: string | null;
  rationale: string;
  isSuggestion: true;
}

export interface LiveVisibilityRun {
  id: string;
  provider: string;
  providers_json?: string[];
  model_id: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  country: string;
  language: string;
  grounding_enabled: boolean;
  total_prompts: number;
  completed_prompts: number;
  failed_prompts: number;
  brand_mention_rate: number | null;
  visibility_score?: number | null;
  sample_size_status?: 'sufficient' | 'insufficient_data';
  methodology_version: string;
  error_message: string | null;
  response_excerpt?: string | null;
  run_at: string;
  started_at?: string | null;
  completed_at: string | null;
}

export interface LiveVisibilityResponse {
  id: string;
  run_id: string;
  prompt_id: string;
  prompt_text: string;
  topic: string;
  country: string;
  language: string;
  provider: string;
  adapter_provider?: SupportedProviderId;
  model_id: string;
  grounding_used: boolean;
  raw_response: string;
  analysis_status: 'completed' | 'failed' | 'partial';
  brand_mentioned: boolean;
  brand_position_rank: number | null;
  brand_context: string | null;
  sentiment: 'Positive' | 'Neutral' | 'Absent' | 'Negative';
  competitor_mentions_json: Array<{
    domain: string;
    mentionCount: number;
    sentiment: string;
    answerPosition?: number | null;
    snippet?: string;
  }>;
  urls_extracted: string[];
  cited_domains?: string[];
  citation_count?: number;
  grounded_sources_json: Array<{ url: string; title: string }>;
  evidence_snippets: string[];
  request_id?: string | null;
  latency_ms?: number;
  extraction_method?: string;
  error_message: string | null;
  methodology_version: string;
  sampled_at: string;
}

export interface ProviderVisibilityScore {
  provider: SupportedProviderId;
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
  competitorMentionRates: Array<{ domain: string; mentionsCount: number; mentionRate: number }>;
  byProvider: ProviderVisibilityScore[];
  methodology: {
    version: string;
    minSampleObservations: number;
    measurementWindowLabel: string;
    formula: string;
    disclaimer: string;
  };
}

export interface LiveMentionRecord {
  id: string;
  response_id: string;
  prompt_id?: string | null;
  provider?: string;
  adapter_provider?: SupportedProviderId;
  entity_name: string;
  entity_type: 'brand' | 'competitor';
  mention_type?: string;
  answer_position?: number | null;
  sentiment_confidence?: 'reliable' | 'low';
  matched_alias: string;
  mention_count: number;
  sentiment: string;
  evidence_snippet: string;
  prompt_text?: string | null;
  topic?: string | null;
  model_id?: string | null;
  sampled_at?: string;
  created_at: string;
}

export interface CitationOpportunityRecord {
  id: string;
  opportunity_type: string;
  title: string;
  description: string;
  priority: 'Critical' | 'High' | 'Medium' | 'Low';
  confidence_level: 'high' | 'medium' | 'low';
  related_prompt_ids: string[];
  related_prompts_json: Array<{ id?: string; promptText?: string; topic?: string; provider?: string }>;
  competitor_evidence_json: Array<{ domain?: string; promptText?: string; citedUrls?: string[] }>;
  supporting_observation_ids: string[];
  target_url: string;
  suggested_improvement: string;
  status: 'open' | 'sent_to_studio' | 'drafted' | 'addressed' | 'dismissed';
  linked_draft_id: string | null;
  created_at: string;
}

export interface CompetitorVisibilityPayload {
  sampleSizeStatus: 'sufficient' | 'insufficient_data';
  validObservationsCount: number;
  minSampleThreshold: number;
  brandSummary: {
    domain: string;
    businessName: string;
    mentionsCount: number;
    mentionRate: number | null;
  };
  competitorLeaderboard: Array<{
    domain: string;
    mentionsCount: number;
    citationsCount: number;
    mentionRate: number;
    sharedPromptsCount: number;
    competitorOnlyPromptsCount: number;
  }>;
  promptComparisons: Array<{
    promptId: string;
    promptText: string;
    topic: string;
    provider: string;
    brandMentioned: boolean;
    competitorsMentioned: string[];
    userSiteCited: boolean;
    observationId: string;
    sampledAt: string;
  }>;
}

export interface GeoDiagnostics {
  brandPositioningSummary: string;
  missingBusinessInfo: string[];
  contentGaps: string[];
  actionableNextSteps: string[];
}
