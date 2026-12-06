import type { SupabaseClient } from '@supabase/supabase-js';
import type { LookupFn, SecureFetchOptions } from '@/src/server/crawler/ssrfGuard';
import {
  ensureFreshGoogleAccessToken,
  queryGscAnalytics,
} from '@/src/server/google/googleOAuthAndApis';
import { normalizeKeywordQuery } from '@/src/server/strategy/keywordPlanner';
import {
  DataForSEOProvider,
  GoogleAutocompleteProvider,
  SerpApiProvider,
  SerperProvider,
} from './providerAdapters';
import type {
  DiscoveredKeywordItem,
  KeywordDiscoveryProviderResult,
  KeywordDiscoveryRequest,
  ProviderAvailabilityInfo,
  SearchIntelligenceProvider,
  SearchProviderId,
  SerpRankCheckRequest,
  SerpRankCheckResult,
} from './types';

export function getSearchProviders(): SearchIntelligenceProvider[] {
  return [
    new DataForSEOProvider(),
    new SerperProvider(),
    new SerpApiProvider(),
    new GoogleAutocompleteProvider(),
  ];
}

export async function listProviderAvailability(params?: {
  supabase?: SupabaseClient;
  websiteId?: string;
}): Promise<ProviderAvailabilityInfo[]> {
  let gscConnected = false;
  if (params?.supabase && params?.websiteId) {
    const { data: gscConn } = await params.supabase
      .from('oauth_connections')
      .select('status, selected_property')
      .eq('website_id', params.websiteId)
      .eq('service', 'gsc')
      .maybeSingle();

    gscConnected = Boolean(gscConn?.status === 'connected' && gscConn?.selected_property);
  }

  const staticProviders: ProviderAvailabilityInfo[] = getSearchProviders().map((p) => {
    const configured = p.isConfigured();
    return {
      ...p.capabilities,
      configured,
      status: configured ? 'configured' : 'not_configured',
    };
  });

  const gscProvider: ProviderAvailabilityInfo = {
    id: 'google_search_console',
    displayName: 'Google Search Console (OAuth)',
    supportsKeywordDiscovery: true,
    suppliesVolumeMetrics: false,
    suppliesKeywordDifficulty: false,
    suppliesCpc: false,
    suppliesTrends: false,
    supportsSerpRankings: true,
    requiresCredentials: true,
    envKeysRequired: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
    notes: gscConnected
      ? 'Connected for this website. Supplies verified search queries, clicks, impressions, and average organic position.'
      : 'Connect Google Search Console in Integrations to pull verified queries and average ranking positions for your own domain.',
    configured: gscConnected,
    status: gscConnected ? 'configured' : 'not_configured',
  };

  return [staticProviders[0], gscProvider, ...staticProviders.slice(1)];
}

export async function discoverWithSearchProviders(params: {
  request: KeywordDiscoveryRequest;
  preferredProvider?: SearchProviderId | 'auto';
  supabase?: SupabaseClient;
  websiteId?: string;
  deps?: {
    fetchFn?: typeof fetch;
    lookupFn?: LookupFn;
    mockTransport?: SecureFetchOptions['mockTransport'];
  };
}): Promise<{
  primaryResult: KeywordDiscoveryProviderResult;
  gscDiscovered: DiscoveredKeywordItem[];
  providersUsed: string[];
}> {
  const providers = getSearchProviders();
  const preferred = params.preferredProvider ?? 'auto';
  const providersUsed: string[] = [];

  // 1. Optional Google Search Console query discovery (real verified site queries)
  const gscDiscovered: DiscoveredKeywordItem[] = [];
  if (params.supabase && params.websiteId && (preferred === 'auto' || preferred === 'google_search_console')) {
    const { data: gscConn } = await params.supabase
      .from('oauth_connections')
      .select('id, status, selected_property, encrypted_tokens')
      .eq('website_id', params.websiteId)
      .eq('service', 'gsc')
      .maybeSingle();

    if (
      gscConn?.status === 'connected' &&
      gscConn.selected_property &&
      gscConn.encrypted_tokens
    ) {
      try {
        const accessToken = await ensureFreshGoogleAccessToken({
          adminClient: params.supabase,
          connectionId: String(gscConn.id),
          encryptedTokens: String(gscConn.encrypted_tokens),
        });
        const end = new Date().toISOString().slice(0, 10);
        const start = new Date(Date.now() - 28 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        const gscData = await queryGscAnalytics(
          {
            accessToken,
            siteUrl: String(gscConn.selected_property),
            startDate: start,
            endDate: end,
          },
          params.deps?.fetchFn
        );

        const seedTokens = normalizeKeywordQuery(params.request.seedKeyword)
          .split(' ')
          .filter((t) => t.length >= 3);
        const retrievedAt = new Date().toISOString();

        for (const row of gscData.rows) {
          const norm = normalizeKeywordQuery(row.query);
          if (!norm) continue;
          const matchesSeed =
            seedTokens.length === 0 || seedTokens.some((tok) => norm.includes(tok));
          if (!matchesSeed) continue;
          gscDiscovered.push({
            keyword: row.query.trim(),
            normalizedKeyword: norm,
            country: params.request.country.trim().toUpperCase(),
            language: params.request.language.trim().toLowerCase(),
            monthlyVolume: null,
            keywordDifficulty: null,
            cpcUsd: null,
            trend: null,
            serpFeatures: [],
            providerIntent: null,
            providerId: 'google_search_console',
            researchSource: `Google Search Console (Clicks: ${row.clicks}, Impr: ${row.impressions}, Avg Pos: ${row.position})`,
            retrievedAt,
          });
        }
        if (gscDiscovered.length > 0) {
          providersUsed.push('google_search_console');
        }
      } catch {
        // Non-blocking: GSC failure falls back to active discovery provider
      }
    }
  }

  // 2. Select active keyword discovery provider
  let chosen: SearchIntelligenceProvider | undefined;
  if (preferred !== 'auto' && preferred !== 'google_search_console') {
    chosen = providers.find((p) => p.capabilities.id === preferred);
    if (!chosen || !chosen.isConfigured()) {
      return {
        primaryResult: {
          ok: false,
          providerId: preferred,
          providerLabel: chosen?.capabilities.displayName ?? preferred,
          metricsSupplied: false,
          keywords: [],
          error: `Selected provider "${preferred}" is not configured on the server.`,
        },
        gscDiscovered,
        providersUsed,
      };
    }
  } else {
    chosen =
      providers.find((p) => p.capabilities.id === 'dataforseo' && p.isConfigured()) ??
      providers.find((p) => p.capabilities.id === 'serper' && p.isConfigured()) ??
      providers.find((p) => p.capabilities.id === 'serpapi' && p.isConfigured()) ??
      providers.find((p) => p.capabilities.id === 'google_autocomplete' && p.isConfigured());
  }

  if (!chosen || !chosen.discoverKeywords) {
    return {
      primaryResult: {
        ok: false,
        providerId: 'google_autocomplete',
        providerLabel: 'No Provider Available',
        metricsSupplied: false,
        keywords: [],
        error: 'No keyword discovery provider is available.',
      },
      gscDiscovered,
      providersUsed,
    };
  }

  const primaryResult = await chosen.discoverKeywords(params.request, params.deps);
  if (primaryResult.ok) {
    providersUsed.push(primaryResult.providerId);
  }

  return { primaryResult, gscDiscovered, providersUsed };
}

export async function checkSerpRankingWithProviders(params: {
  request: SerpRankCheckRequest;
  preferredProvider?: SearchProviderId | 'auto';
  supabase?: SupabaseClient;
  websiteId?: string;
  deps?: { fetchFn?: typeof fetch };
}): Promise<SerpRankCheckResult> {
  const preferred = params.preferredProvider ?? 'auto';
  const providers = getSearchProviders();
  const checkedAt = new Date().toISOString();

  // Check external SERP providers first (DataForSEO, Serper, SerpApi)
  const serpCandidates =
    preferred === 'auto'
      ? providers.filter((p) => p.capabilities.supportsSerpRankings && p.isConfigured())
      : providers.filter(
          (p) =>
            p.capabilities.id === preferred &&
            p.capabilities.supportsSerpRankings &&
            p.isConfigured()
        );

  if (serpCandidates.length > 0 && serpCandidates[0].checkSerpRank) {
    return serpCandidates[0].checkSerpRank(params.request, params.deps);
  }

  // Try Google Search Console OAuth connection if configured for website
  if (params.supabase && params.websiteId && (preferred === 'auto' || preferred === 'google_search_console')) {
    const { data: gscConn } = await params.supabase
      .from('oauth_connections')
      .select('id, status, selected_property, encrypted_tokens')
      .eq('website_id', params.websiteId)
      .eq('service', 'gsc')
      .maybeSingle();

    if (gscConn?.status === 'connected' && gscConn.selected_property && gscConn.encrypted_tokens) {
      try {
        const accessToken = await ensureFreshGoogleAccessToken({
          adminClient: params.supabase,
          connectionId: String(gscConn.id),
          encryptedTokens: String(gscConn.encrypted_tokens),
        });
        const end = new Date().toISOString().slice(0, 10);
        const start = new Date(Date.now() - 28 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        const gsc = await queryGscAnalytics(
          {
            accessToken,
            siteUrl: String(gscConn.selected_property),
            startDate: start,
            endDate: end,
          },
          params.deps?.fetchFn
        );
        const targetNorm = normalizeKeywordQuery(params.request.keyword);
        const matchedRow = gsc.rows.find((r) => normalizeKeywordQuery(r.query) === targetNorm);

        return {
          ok: true,
          measured: true,
          providerId: 'google_search_console',
          providerLabel: 'Google Search Console (28d Avg Position)',
          keyword: params.request.keyword,
          country: params.request.country.toUpperCase(),
          device: params.request.device,
          rankingUrl: matchedRow?.page ?? null,
          organicPosition: matchedRow ? matchedRow.position : null,
          serpFeatures: [],
          checkedAt,
          rawMetadata: matchedRow
            ? { clicks: matchedRow.clicks, impressions: matchedRow.impressions, ctr: matchedRow.ctr }
            : { note: 'Query had no recorded impressions in the last 28 days of GSC data.' },
        };
      } catch (err) {
        return {
          ok: false,
          measured: false,
          providerId: 'google_search_console',
          providerLabel: 'Google Search Console',
          keyword: params.request.keyword,
          country: params.request.country,
          device: params.request.device,
          rankingUrl: null,
          organicPosition: null,
          serpFeatures: [],
          checkedAt,
          error: err instanceof Error ? err.message : 'Google Search Console rank query failed.',
        };
      }
    }
  }

  // Honest unconfigured state — NEVER simulate or invent ranking positions
  return {
    ok: false,
    measured: false,
    providerId: preferred === 'auto' ? 'dataforseo' : preferred,
    providerLabel: 'Not connected',
    keyword: params.request.keyword,
    country: params.request.country,
    device: params.request.device,
    rankingUrl: null,
    organicPosition: null,
    serpFeatures: [],
    checkedAt,
    error:
      'No rank tracking provider is configured. Connect Google Search Console in Integrations or set DATAFORSEO_LOGIN/DATAFORSEO_PASSWORD, SERPER_API_KEY, or SERPAPI_API_KEY on the server.',
  };
}
