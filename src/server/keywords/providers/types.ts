import type { LookupFn, SecureFetchOptions } from '@/src/server/crawler/ssrfGuard';

export type SearchProviderId =
  | 'dataforseo'
  | 'serper'
  | 'serpapi'
  | 'google_search_console'
  | 'google_autocomplete';

export type KeywordIntentLabel =
  | 'Informational'
  | 'Commercial'
  | 'Transactional'
  | 'Navigational';

export type KeywordIntentSource =
  | 'provider'
  | 'ai_gemini'
  | 'heuristic'
  | 'user_override';

export interface KeywordTrendPoint {
  year: number;
  month: number;
  searchVolume: number | null;
}

export interface SearchProviderCapabilities {
  id: SearchProviderId;
  displayName: string;
  supportsKeywordDiscovery: boolean;
  suppliesVolumeMetrics: boolean;
  suppliesKeywordDifficulty: boolean;
  suppliesCpc: boolean;
  suppliesTrends: boolean;
  supportsSerpRankings: boolean;
  requiresCredentials: boolean;
  envKeysRequired: string[];
  notes: string;
}

export interface ProviderAvailabilityInfo extends SearchProviderCapabilities {
  configured: boolean;
  status: 'configured' | 'not_configured';
}

export interface DiscoveredKeywordItem {
  keyword: string;
  normalizedKeyword: string;
  country: string;
  language: string;
  monthlyVolume: number | null;
  keywordDifficulty: number | null;
  cpcUsd: number | null;
  trend: KeywordTrendPoint[] | null;
  serpFeatures: string[];
  providerIntent: KeywordIntentLabel | null;
  providerId: SearchProviderId | 'website_crawl';
  researchSource: string;
  retrievedAt: string;
}

export interface KeywordDiscoveryRequest {
  seedKeyword: string;
  domain: string;
  country: string;
  language: string;
  limit?: number;
  competitorDomains?: string[];
}

export interface KeywordDiscoveryProviderResult {
  ok: boolean;
  providerId: SearchProviderId;
  providerLabel: string;
  metricsSupplied: boolean;
  keywords: DiscoveredKeywordItem[];
  error?: string;
}

export interface SerpRankCheckRequest {
  keyword: string;
  domain: string;
  country: string;
  language: string;
  device: 'desktop' | 'mobile';
}

export interface SerpRankCheckResult {
  ok: boolean;
  measured: boolean;
  providerId: SearchProviderId;
  providerLabel: string;
  keyword: string;
  country: string;
  device: 'desktop' | 'mobile';
  rankingUrl: string | null;
  organicPosition: number | null;
  serpFeatures: string[];
  checkedAt: string;
  error?: string;
  rawMetadata?: Record<string, unknown>;
}

export interface SearchIntelligenceProvider {
  readonly capabilities: SearchProviderCapabilities;
  isConfigured(): boolean;
  discoverKeywords?(
    request: KeywordDiscoveryRequest,
    deps?: {
      fetchFn?: typeof fetch;
      lookupFn?: LookupFn;
      mockTransport?: SecureFetchOptions['mockTransport'];
    }
  ): Promise<KeywordDiscoveryProviderResult>;
  checkSerpRank?(
    request: SerpRankCheckRequest,
    deps?: {
      fetchFn?: typeof fetch;
    }
  ): Promise<SerpRankCheckResult>;
}
