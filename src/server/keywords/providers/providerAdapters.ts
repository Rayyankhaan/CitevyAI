import { getServerEnv } from '@/src/lib/env';
import { secureFetch, type LookupFn, type SecureFetchOptions } from '@/src/server/crawler/ssrfGuard';
import { normalizeKeywordQuery } from '@/src/server/strategy/keywordPlanner';
import type {
  DiscoveredKeywordItem,
  KeywordDiscoveryProviderResult,
  KeywordDiscoveryRequest,
  KeywordIntentLabel,
  KeywordTrendPoint,
  SearchIntelligenceProvider,
  SerpRankCheckRequest,
  SerpRankCheckResult,
} from './types';

const COUNTRY_TO_DATAFORSEO_LOCATION: Record<string, number> = {
  US: 2840,
  IN: 2356,
  GB: 2826,
  UK: 2826,
  CA: 2124,
  AU: 2036,
  DE: 2276,
  FR: 2250,
  SG: 2702,
  AE: 2784,
};

function normalizeDomainHost(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/.*$/, '');
}

function urlMatchesTargetDomain(candidateUrl: string, targetDomain: string): boolean {
  try {
    const host = new URL(candidateUrl).hostname.toLowerCase().replace(/^www\./, '');
    const cleanTarget = normalizeDomainHost(targetDomain);
    return host === cleanTarget || host.endsWith(`.${cleanTarget}`);
  } catch {
    return false;
  }
}

function mapProviderIntent(raw: unknown): KeywordIntentLabel | null {
  if (typeof raw !== 'string') return null;
  const lower = raw.trim().toLowerCase();
  if (lower.includes('transact')) return 'Transactional';
  if (lower.includes('commerc')) return 'Commercial';
  if (lower.includes('navig')) return 'Navigational';
  if (lower.includes('inform')) return 'Informational';
  return null;
}

function dedupeDiscoveredKeywords(items: DiscoveredKeywordItem[]): DiscoveredKeywordItem[] {
  const seen = new Map<string, DiscoveredKeywordItem>();
  for (const item of items) {
    const norm = normalizeKeywordQuery(item.keyword);
    if (!norm || norm.length < 2) continue;
    if (!seen.has(norm)) {
      seen.set(norm, { ...item, normalizedKeyword: norm });
    }
  }
  return Array.from(seen.values());
}

// ============================================================================
// 1. DATAFORSEO PROVIDER (REAL SEARCH VOLUME, KD, CPC, TRENDS & SERP RANKS)
// ============================================================================
export class DataForSEOProvider implements SearchIntelligenceProvider {
  public readonly capabilities = {
    id: 'dataforseo' as const,
    displayName: 'DataForSEO',
    supportsKeywordDiscovery: true,
    suppliesVolumeMetrics: true,
    suppliesKeywordDifficulty: true,
    suppliesCpc: true,
    suppliesTrends: true,
    supportsSerpRankings: true,
    requiresCredentials: true,
    envKeysRequired: ['DATAFORSEO_LOGIN', 'DATAFORSEO_PASSWORD'],
    notes: 'Supplies live Google Ads search volume, CPC, keyword difficulty, monthly trends, and SERP organic rankings when DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD are configured.',
  };

  public isConfigured(): boolean {
    const env = getServerEnv();
    return Boolean(env.DATAFORSEO_LOGIN && env.DATAFORSEO_PASSWORD);
  }

  private getAuthHeader(): string {
    const env = getServerEnv();
    return `Basic ${Buffer.from(`${env.DATAFORSEO_LOGIN}:${env.DATAFORSEO_PASSWORD}`, 'utf8').toString('base64')}`;
  }

  public async discoverKeywords(
    request: KeywordDiscoveryRequest,
    deps?: { fetchFn?: typeof fetch }
  ): Promise<KeywordDiscoveryProviderResult> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        providerId: 'dataforseo',
        providerLabel: 'DataForSEO',
        metricsSupplied: false,
        keywords: [],
        error: 'DataForSEO credentials (DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD) are not configured.',
      };
    }

    const fetchFn = deps?.fetchFn ?? fetch;
    const country = request.country.trim().toUpperCase();
    const locationCode = COUNTRY_TO_DATAFORSEO_LOCATION[country] ?? 2840;
    const languageCode = (request.language || 'en').trim().toLowerCase().slice(0, 2);
    const limit = Math.min(50, Math.max(5, request.limit ?? 25));
    const retrievedAt = new Date().toISOString();

    const res = await fetchFn(
      'https://api.dataforseo.com/v3/dataforseo_labs/google/keyword_suggestions/live',
      {
        method: 'POST',
        headers: {
          Authorization: this.getAuthHeader(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify([
          {
            keyword: request.seedKeyword.trim(),
            location_code: locationCode,
            language_code: languageCode,
            include_seed_keyword: true,
            limit,
          },
        ]),
      }
    );

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return {
        ok: false,
        providerId: 'dataforseo',
        providerLabel: 'DataForSEO',
        metricsSupplied: false,
        keywords: [],
        error: `DataForSEO keyword API returned HTTP ${res.status}${txt ? `: ${txt.slice(0, 140)}` : ''}.`,
      };
    }

    const json = (await res.json()) as {
      status_code?: number;
      status_message?: string;
      tasks?: Array<{
        status_code?: number;
        status_message?: string;
        result?: Array<{
          items?: Array<{
            keyword?: string;
            keyword_info?: {
              search_volume?: number | null;
              cpc?: number | null;
              monthly_searches?: Array<{ year?: number; month?: number; search_volume?: number | null }>;
            };
            keyword_properties?: {
              keyword_difficulty?: number | null;
            };
            search_intent_info?: {
              main_intent?: string | null;
            };
          }>;
        }>;
      }>;
    };

    const task = json.tasks?.[0];
    if (task && task.status_code && task.status_code >= 40000) {
      return {
        ok: false,
        providerId: 'dataforseo',
        providerLabel: 'DataForSEO',
        metricsSupplied: false,
        keywords: [],
        error: task.status_message || `DataForSEO returned task error ${task.status_code}.`,
      };
    }

    const rawItems = task?.result?.[0]?.items ?? [];
    const mapped: DiscoveredKeywordItem[] = [];
    for (const item of rawItems) {
      if (!item.keyword) continue;
      const volRaw = item.keyword_info?.search_volume;
      const kdRaw = item.keyword_properties?.keyword_difficulty;
      const cpcRaw = item.keyword_info?.cpc;
      const monthlyRaw = Array.isArray(item.keyword_info?.monthly_searches)
        ? item.keyword_info!.monthly_searches!
            .filter((m) => typeof m.year === 'number' && typeof m.month === 'number')
            .slice(0, 12)
            .map((m): KeywordTrendPoint => ({
              year: Number(m.year),
              month: Number(m.month),
              searchVolume: typeof m.search_volume === 'number' ? Number(m.search_volume) : null,
            }))
        : null;

      mapped.push({
        keyword: item.keyword.trim(),
        normalizedKeyword: normalizeKeywordQuery(item.keyword),
        country,
        language: languageCode,
        monthlyVolume: typeof volRaw === 'number' && Number.isFinite(volRaw) ? Math.round(volRaw) : null,
        keywordDifficulty: typeof kdRaw === 'number' && Number.isFinite(kdRaw) ? Math.round(kdRaw) : null,
        cpcUsd: typeof cpcRaw === 'number' && Number.isFinite(cpcRaw) ? Number(cpcRaw.toFixed(2)) : null,
        trend: monthlyRaw && monthlyRaw.length > 0 ? monthlyRaw : null,
        serpFeatures: [],
        providerIntent: mapProviderIntent(item.search_intent_info?.main_intent),
        providerId: 'dataforseo',
        researchSource: 'DataForSEO Labs (Google)',
        retrievedAt,
      });
    }

    return {
      ok: true,
      providerId: 'dataforseo',
      providerLabel: 'DataForSEO Labs',
      metricsSupplied: mapped.some(
        (k) => k.monthlyVolume !== null || k.keywordDifficulty !== null || k.cpcUsd !== null
      ),
      keywords: dedupeDiscoveredKeywords(mapped),
    };
  }

  public async checkSerpRank(
    request: SerpRankCheckRequest,
    deps?: { fetchFn?: typeof fetch }
  ): Promise<SerpRankCheckResult> {
    const checkedAt = new Date().toISOString();
    if (!this.isConfigured()) {
      return {
        ok: false,
        measured: false,
        providerId: 'dataforseo',
        providerLabel: 'DataForSEO SERP API',
        keyword: request.keyword,
        country: request.country,
        device: request.device,
        rankingUrl: null,
        organicPosition: null,
        serpFeatures: [],
        checkedAt,
        error: 'DataForSEO credentials are not configured.',
      };
    }

    const fetchFn = deps?.fetchFn ?? fetch;
    const country = request.country.trim().toUpperCase();
    const locationCode = COUNTRY_TO_DATAFORSEO_LOCATION[country] ?? 2840;
    const languageCode = (request.language || 'en').trim().toLowerCase().slice(0, 2);

    const res = await fetchFn('https://api.dataforseo.com/v3/serp/google/organic/live/advanced', {
      method: 'POST',
      headers: {
        Authorization: this.getAuthHeader(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        {
          keyword: request.keyword.trim(),
          location_code: locationCode,
          language_code: languageCode,
          device: request.device,
          depth: 100,
        },
      ]),
    });

    if (!res.ok) {
      return {
        ok: false,
        measured: false,
        providerId: 'dataforseo',
        providerLabel: 'DataForSEO SERP API',
        keyword: request.keyword,
        country,
        device: request.device,
        rankingUrl: null,
        organicPosition: null,
        serpFeatures: [],
        checkedAt,
        error: `DataForSEO SERP API returned HTTP ${res.status}.`,
      };
    }

    const json = (await res.json()) as {
      tasks?: Array<{
        result?: Array<{
          item_types?: string[];
          items?: Array<{
            type?: string;
            rank_group?: number;
            rank_absolute?: number;
            url?: string;
            domain?: string;
          }>;
        }>;
      }>;
    };

    const resultBlock = json.tasks?.[0]?.result?.[0];
    const items = resultBlock?.items ?? [];
    const organicItems = items.filter((i) => i.type === 'organic' && i.url);
    const match = organicItems.find((i) => i.url && urlMatchesTargetDomain(i.url, request.domain));
    const serpFeatures = Array.from(
      new Set(
        (resultBlock?.item_types ?? items.map((i) => i.type ?? ''))
          .filter((t) => Boolean(t) && t !== 'organic')
      )
    ).slice(0, 10);

    return {
      ok: true,
      measured: true,
      providerId: 'dataforseo',
      providerLabel: 'DataForSEO SERP API',
      keyword: request.keyword,
      country,
      device: request.device,
      rankingUrl: match?.url ?? null,
      organicPosition:
        match && typeof (match.rank_group ?? match.rank_absolute) === 'number'
          ? Number(match.rank_group ?? match.rank_absolute)
          : null,
      serpFeatures,
      checkedAt,
    };
  }
}

// ============================================================================
// 2. SERPER PROVIDER (REAL GOOGLE SERP POSITIONS, PAA & RELATED SEARCHES)
// ============================================================================
export class SerperProvider implements SearchIntelligenceProvider {
  public readonly capabilities = {
    id: 'serper' as const,
    displayName: 'Serper Google Search API',
    supportsKeywordDiscovery: true,
    suppliesVolumeMetrics: false,
    suppliesKeywordDifficulty: false,
    suppliesCpc: false,
    suppliesTrends: false,
    supportsSerpRankings: true,
    requiresCredentials: true,
    envKeysRequired: ['SERPER_API_KEY'],
    notes: 'Supplies live Google organic SERP positions, SERP features, People Also Ask, and related searches via SERPER_API_KEY. Search volume, KD, and CPC remain Unavailable.',
  };

  public isConfigured(): boolean {
    return Boolean(getServerEnv().SERPER_API_KEY);
  }

  private async querySerper(
    params: { q: string; country: string; language: string; num?: number },
    fetchFn: typeof fetch
  ) {
    const key = getServerEnv().SERPER_API_KEY;
    const res = await fetchFn('https://google.serper.dev/search', {
      method: 'POST',
      headers: {
        'X-API-KEY': key,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        q: params.q,
        gl: params.country.trim().toLowerCase(),
        hl: (params.language || 'en').trim().toLowerCase().slice(0, 2),
        num: params.num ?? 50,
      }),
    });
    if (!res.ok) {
      throw new Error(`Serper API returned HTTP ${res.status}.`);
    }
    return (await res.json()) as {
      organic?: Array<{ link?: string; position?: number; title?: string }>;
      peopleAlsoAsk?: Array<{ question?: string }>;
      relatedSearches?: Array<{ query?: string }>;
      answerBox?: Record<string, unknown>;
      knowledgeGraph?: Record<string, unknown>;
    };
  }

  public async discoverKeywords(
    request: KeywordDiscoveryRequest,
    deps?: { fetchFn?: typeof fetch }
  ): Promise<KeywordDiscoveryProviderResult> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        providerId: 'serper',
        providerLabel: 'Serper Google Search API',
        metricsSupplied: false,
        keywords: [],
        error: 'SERPER_API_KEY is not configured.',
      };
    }

    const fetchFn = deps?.fetchFn ?? fetch;
    const country = request.country.trim().toUpperCase();
    const language = (request.language || 'en').trim().toLowerCase();
    const retrievedAt = new Date().toISOString();

    try {
      const data = await this.querySerper(
        { q: request.seedKeyword.trim(), country, language, num: 20 },
        fetchFn
      );

      const serpFeatures: string[] = [];
      if (data.answerBox) serpFeatures.push('featured_snippet');
      if (data.knowledgeGraph) serpFeatures.push('knowledge_graph');
      if (Array.isArray(data.peopleAlsoAsk) && data.peopleAlsoAsk.length > 0) {
        serpFeatures.push('people_also_ask');
      }
      if (Array.isArray(data.relatedSearches) && data.relatedSearches.length > 0) {
        serpFeatures.push('related_searches');
      }

      const candidates = [
        request.seedKeyword.trim(),
        ...(data.relatedSearches ?? []).map((r) => r.query ?? ''),
        ...(data.peopleAlsoAsk ?? []).map((p) => p.question ?? ''),
      ].filter((s) => s.trim().length >= 2);

      const items: DiscoveredKeywordItem[] = candidates.map((kw, idx) => ({
        keyword: kw.trim(),
        normalizedKeyword: normalizeKeywordQuery(kw),
        country,
        language,
        monthlyVolume: null,
        keywordDifficulty: null,
        cpcUsd: null,
        trend: null,
        serpFeatures: idx === 0 ? serpFeatures : [],
        providerIntent: null,
        providerId: 'serper',
        researchSource: 'Serper Live SERP (Related Searches & PAA)',
        retrievedAt,
      }));

      return {
        ok: true,
        providerId: 'serper',
        providerLabel: 'Serper Google Search API',
        metricsSupplied: false,
        keywords: dedupeDiscoveredKeywords(items),
      };
    } catch (err) {
      return {
        ok: false,
        providerId: 'serper',
        providerLabel: 'Serper Google Search API',
        metricsSupplied: false,
        keywords: [],
        error: err instanceof Error ? err.message : 'Serper request failed.',
      };
    }
  }

  public async checkSerpRank(
    request: SerpRankCheckRequest,
    deps?: { fetchFn?: typeof fetch }
  ): Promise<SerpRankCheckResult> {
    const checkedAt = new Date().toISOString();
    if (!this.isConfigured()) {
      return {
        ok: false,
        measured: false,
        providerId: 'serper',
        providerLabel: 'Serper Google Search API',
        keyword: request.keyword,
        country: request.country,
        device: request.device,
        rankingUrl: null,
        organicPosition: null,
        serpFeatures: [],
        checkedAt,
        error: 'SERPER_API_KEY is not configured.',
      };
    }

    try {
      const data = await this.querySerper(
        { q: request.keyword.trim(), country: request.country, language: request.language, num: 100 },
        deps?.fetchFn ?? fetch
      );
      const match = (data.organic ?? []).find(
        (r) => r.link && urlMatchesTargetDomain(r.link, request.domain)
      );
      const serpFeatures: string[] = [];
      if (data.answerBox) serpFeatures.push('featured_snippet');
      if (data.knowledgeGraph) serpFeatures.push('knowledge_graph');
      if (Array.isArray(data.peopleAlsoAsk) && data.peopleAlsoAsk.length > 0) {
        serpFeatures.push('people_also_ask');
      }

      return {
        ok: true,
        measured: true,
        providerId: 'serper',
        providerLabel: 'Serper Google Search API',
        keyword: request.keyword,
        country: request.country.toUpperCase(),
        device: request.device,
        rankingUrl: match?.link ?? null,
        organicPosition: match && typeof match.position === 'number' ? match.position : null,
        serpFeatures,
        checkedAt,
      };
    } catch (err) {
      return {
        ok: false,
        measured: false,
        providerId: 'serper',
        providerLabel: 'Serper Google Search API',
        keyword: request.keyword,
        country: request.country,
        device: request.device,
        rankingUrl: null,
        organicPosition: null,
        serpFeatures: [],
        checkedAt,
        error: err instanceof Error ? err.message : 'Serper rank check failed.',
      };
    }
  }
}

// ============================================================================
// 3. SERPAPI PROVIDER (REAL GOOGLE SERP POSITIONS & RELATED QUERIES)
// ============================================================================
export class SerpApiProvider implements SearchIntelligenceProvider {
  public readonly capabilities = {
    id: 'serpapi' as const,
    displayName: 'SerpApi Google Search',
    supportsKeywordDiscovery: true,
    suppliesVolumeMetrics: false,
    suppliesKeywordDifficulty: false,
    suppliesCpc: false,
    suppliesTrends: false,
    supportsSerpRankings: true,
    requiresCredentials: true,
    envKeysRequired: ['SERPAPI_API_KEY'],
    notes: 'Supplies live Google organic SERP rankings, SERP features, related questions, and related searches when SERPAPI_API_KEY is configured.',
  };

  public isConfigured(): boolean {
    return Boolean(getServerEnv().SERPAPI_API_KEY);
  }

  private async querySerpApi(
    params: { q: string; country: string; language: string; device?: 'desktop' | 'mobile'; num?: number },
    fetchFn: typeof fetch
  ) {
    const key = getServerEnv().SERPAPI_API_KEY;
    const url = new URL('https://serpapi.com/search.json');
    url.searchParams.set('engine', 'google');
    url.searchParams.set('q', params.q);
    url.searchParams.set('gl', params.country.trim().toLowerCase());
    url.searchParams.set('hl', (params.language || 'en').trim().toLowerCase().slice(0, 2));
    url.searchParams.set('device', params.device ?? 'desktop');
    url.searchParams.set('num', String(params.num ?? 50));
    url.searchParams.set('api_key', key);

    const res = await fetchFn(url.toString());
    if (!res.ok) {
      throw new Error(`SerpApi returned HTTP ${res.status}.`);
    }
    return (await res.json()) as {
      organic_results?: Array<{ link?: string; position?: number }>;
      related_questions?: Array<{ question?: string }>;
      related_searches?: Array<{ query?: string }>;
      answer_box?: Record<string, unknown>;
      knowledge_graph?: Record<string, unknown>;
    };
  }

  public async discoverKeywords(
    request: KeywordDiscoveryRequest,
    deps?: { fetchFn?: typeof fetch }
  ): Promise<KeywordDiscoveryProviderResult> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        providerId: 'serpapi',
        providerLabel: 'SerpApi Google Search',
        metricsSupplied: false,
        keywords: [],
        error: 'SERPAPI_API_KEY is not configured.',
      };
    }

    const fetchFn = deps?.fetchFn ?? fetch;
    const country = request.country.trim().toUpperCase();
    const language = (request.language || 'en').trim().toLowerCase();
    const retrievedAt = new Date().toISOString();

    try {
      const data = await this.querySerpApi(
        { q: request.seedKeyword.trim(), country, language, num: 20 },
        fetchFn
      );
      const serpFeatures: string[] = [];
      if (data.answer_box) serpFeatures.push('featured_snippet');
      if (data.knowledge_graph) serpFeatures.push('knowledge_graph');
      if (Array.isArray(data.related_questions) && data.related_questions.length > 0) {
        serpFeatures.push('people_also_ask');
      }

      const candidates = [
        request.seedKeyword.trim(),
        ...(data.related_searches ?? []).map((r) => r.query ?? ''),
        ...(data.related_questions ?? []).map((q) => q.question ?? ''),
      ].filter((s) => s.trim().length >= 2);

      return {
        ok: true,
        providerId: 'serpapi',
        providerLabel: 'SerpApi Google Search',
        metricsSupplied: false,
        keywords: dedupeDiscoveredKeywords(
          candidates.map((kw, idx) => ({
            keyword: kw.trim(),
            normalizedKeyword: normalizeKeywordQuery(kw),
            country,
            language,
            monthlyVolume: null,
            keywordDifficulty: null,
            cpcUsd: null,
            trend: null,
            serpFeatures: idx === 0 ? serpFeatures : [],
            providerIntent: null,
            providerId: 'serpapi',
            researchSource: 'SerpApi Live SERP (Related Searches & Questions)',
            retrievedAt,
          }))
        ),
      };
    } catch (err) {
      return {
        ok: false,
        providerId: 'serpapi',
        providerLabel: 'SerpApi Google Search',
        metricsSupplied: false,
        keywords: [],
        error: err instanceof Error ? err.message : 'SerpApi request failed.',
      };
    }
  }

  public async checkSerpRank(
    request: SerpRankCheckRequest,
    deps?: { fetchFn?: typeof fetch }
  ): Promise<SerpRankCheckResult> {
    const checkedAt = new Date().toISOString();
    if (!this.isConfigured()) {
      return {
        ok: false,
        measured: false,
        providerId: 'serpapi',
        providerLabel: 'SerpApi Google Search',
        keyword: request.keyword,
        country: request.country,
        device: request.device,
        rankingUrl: null,
        organicPosition: null,
        serpFeatures: [],
        checkedAt,
        error: 'SERPAPI_API_KEY is not configured.',
      };
    }

    try {
      const data = await this.querySerpApi(
        {
          q: request.keyword.trim(),
          country: request.country,
          language: request.language,
          device: request.device,
          num: 100,
        },
        deps?.fetchFn ?? fetch
      );
      const match = (data.organic_results ?? []).find(
        (r) => r.link && urlMatchesTargetDomain(r.link, request.domain)
      );
      const serpFeatures: string[] = [];
      if (data.answer_box) serpFeatures.push('featured_snippet');
      if (data.knowledge_graph) serpFeatures.push('knowledge_graph');
      if (Array.isArray(data.related_questions) && data.related_questions.length > 0) {
        serpFeatures.push('people_also_ask');
      }

      return {
        ok: true,
        measured: true,
        providerId: 'serpapi',
        providerLabel: 'SerpApi Google Search',
        keyword: request.keyword,
        country: request.country.toUpperCase(),
        device: request.device,
        rankingUrl: match?.link ?? null,
        organicPosition: match && typeof match.position === 'number' ? match.position : null,
        serpFeatures,
        checkedAt,
      };
    } catch (err) {
      return {
        ok: false,
        measured: false,
        providerId: 'serpapi',
        providerLabel: 'SerpApi Google Search',
        keyword: request.keyword,
        country: request.country,
        device: request.device,
        rankingUrl: null,
        organicPosition: null,
        serpFeatures: [],
        checkedAt,
        error: err instanceof Error ? err.message : 'SerpApi rank check failed.',
      };
    }
  }
}

// ============================================================================
// 4. GOOGLE AUTOCOMPLETE PROVIDER (REAL LIVE QUERY SUGGESTIONS; NO METRICS)
// ============================================================================
export class GoogleAutocompleteProvider implements SearchIntelligenceProvider {
  public readonly capabilities = {
    id: 'google_autocomplete' as const,
    displayName: 'Google Autocomplete Suggestions',
    supportsKeywordDiscovery: true,
    suppliesVolumeMetrics: false,
    suppliesKeywordDifficulty: false,
    suppliesCpc: false,
    suppliesTrends: false,
    supportsSerpRankings: false,
    requiresCredentials: false,
    envKeysRequired: [],
    notes: 'Discovers real live search query expansions from Google Suggest via SSRF-guarded fetch. Search volume, KD, and CPC are not supplied and remain Unavailable.',
  };

  public isConfigured(): boolean {
    return true;
  }

  public async discoverKeywords(
    request: KeywordDiscoveryRequest,
    deps?: {
      fetchFn?: typeof fetch;
      lookupFn?: LookupFn;
      mockTransport?: SecureFetchOptions['mockTransport'];
    }
  ): Promise<KeywordDiscoveryProviderResult> {
    const seed = request.seedKeyword.trim();
    const country = request.country.trim().toUpperCase();
    const language = (request.language || 'en').trim().toLowerCase().slice(0, 2);
    const retrievedAt = new Date().toISOString();

    const modifiers = [
      seed,
      `${seed} how`,
      `${seed} vs`,
      `${seed} pricing`,
      `${seed} alternative`,
      `best ${seed}`,
    ];

    const collected: string[] = [seed];
    let lastError: string | undefined;

    for (const q of modifiers) {
      const url = new URL('https://suggestqueries.google.com/complete/search');
      url.searchParams.set('client', 'firefox');
      url.searchParams.set('hl', language);
      url.searchParams.set('gl', country.toLowerCase());
      url.searchParams.set('q', q);

      const res = await secureFetch(url.toString(), {
        method: 'GET',
        timeoutMs: 6000,
        maxBytes: 256 * 1024,
        allowedContentTypes: ['application/json', 'text/javascript', 'application/javascript', 'text/plain'],
        lookupFn: deps?.lookupFn,
        mockTransport: deps?.mockTransport,
      });

      if (!res.ok) {
        lastError = res.error ?? `Suggest returned status ${res.status}`;
        continue;
      }

      try {
        const parsed = JSON.parse(res.body) as unknown;
        if (Array.isArray(parsed) && Array.isArray(parsed[1])) {
          for (const entry of parsed[1]) {
            if (typeof entry === 'string' && entry.trim().length >= 2) {
              collected.push(entry.trim());
            }
          }
        }
      } catch {
        lastError = 'Unable to parse Google Autocomplete JSON response.';
      }
    }

    const limit = Math.min(40, Math.max(5, request.limit ?? 25));
    const items: DiscoveredKeywordItem[] = dedupeDiscoveredKeywords(
      collected.map((kw) => ({
        keyword: kw,
        normalizedKeyword: normalizeKeywordQuery(kw),
        country,
        language,
        monthlyVolume: null,
        keywordDifficulty: null,
        cpcUsd: null,
        trend: null,
        serpFeatures: [],
        providerIntent: null,
        providerId: 'google_autocomplete',
        researchSource: 'Google Autocomplete (Live)',
        retrievedAt,
      }))
    ).slice(0, limit);

    return {
      ok: items.length > 0,
      providerId: 'google_autocomplete',
      providerLabel: 'Google Autocomplete Suggestions',
      metricsSupplied: false,
      keywords: items,
      ...(items.length === 0 && lastError ? { error: lastError } : {}),
    };
  }
}
