import type { SupabaseClient } from '@supabase/supabase-js';
import { executeWebsiteCrawl } from '@/src/server/crawler/crawlerEngine';
import type { LookupFn, SecureFetchOptions } from '@/src/server/crawler/ssrfGuard';
import { BRAND } from '@/src/config/brand';
import { extractTopicsFromCrawledPages } from '@/src/server/competitors/competitorService';
import { computeCommercialPriorityScore, normalizeKeywordQuery } from '@/src/server/strategy/keywordPlanner';
import { buildKeywordClusters, type ClusterOwnPageInput } from './clusteringEngine';
import {
  persistGapsAndOpportunities,
  synthesizeContentGapsAndOpportunities,
  type GapAnalysisCompetitorPage,
  type GapAnalysisOwnPage,
} from './gapAndOpportunityEngine';
import { classifyKeywordIntents } from './intentClassifier';
import { discoverWithSearchProviders, listProviderAvailability } from './providers';
import type { DiscoveredKeywordItem, KeywordIntentLabel, SearchProviderId } from './providers/types';

export interface RunKeywordDiscoveryParams {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  userId: string;
  domain: string;
  businessName: string;
  industry: string;
  seedKeyword: string;
  country: string;
  language: string;
  targetIntent?: KeywordIntentLabel | 'All';
  competitorDomains?: string[];
  preferredProvider?: SearchProviderId | 'auto';
  limit?: number;
  useAi?: boolean;
  deps?: {
    fetchFn?: typeof fetch;
    lookupFn?: LookupFn;
    mockTransport?: SecureFetchOptions['mockTransport'];
  };
}

export async function runKeywordDiscovery(params: RunKeywordDiscoveryParams) {
  const country = params.country.trim().toUpperCase();
  const language = (params.language || 'en').trim().toLowerCase().slice(0, 2);
  const preferred = params.preferredProvider ?? 'auto';
  const cleanCompetitors = Array.from(
    new Set(
      (params.competitorDomains ?? [])
        .map((d) =>
          d
            .trim()
            .toLowerCase()
            .replace(/^https?:\/\//, '')
            .replace(/^www\./, '')
            .replace(/\/.*$/, '')
        )
        .filter((d) => d.length >= 3 && d !== params.domain.toLowerCase().replace(/^www\./, ''))
    )
  ).slice(0, 5);

  const { data: runRow } = await params.supabase
    .from('keyword_research_runs')
    .insert({
      organization_id: params.organizationId,
      website_id: params.websiteId,
      seed_keyword: params.seedKeyword.trim(),
      domain: params.domain,
      country,
      language,
      target_intent: params.targetIntent && params.targetIntent !== 'All' ? params.targetIntent : null,
      competitor_domains: cleanCompetitors,
      provider_id: preferred,
      provider_label: preferred === 'auto' ? 'Auto Provider Resolution' : preferred,
      status: 'running',
      created_by: params.userId,
    })
    .select('id')
    .single();

  const runId = runRow?.id ? String(runRow.id) : null;

  try {
    // 1. Discover keywords via configured real search providers + optional GSC
    const discovery = await discoverWithSearchProviders({
      request: {
        seedKeyword: params.seedKeyword.trim(),
        domain: params.domain,
        country,
        language,
        limit: params.limit ?? 30,
        competitorDomains: cleanCompetitors,
      },
      preferredProvider: preferred,
      supabase: params.supabase,
      websiteId: params.websiteId,
      deps: params.deps,
    });

    // 2. Load own crawled pages & existing competitor crawled pages
    const [{ data: ownPagesRows }, { data: existingCompPages }, { data: existingRecords }] = await Promise.all([
      params.supabase
        .from('crawled_pages')
        .select('url, http_status, title, meta_description, h1_texts, word_count, schema_types, internal_links_count')
        .eq('website_id', params.websiteId)
        .eq('http_status', 200)
        .order('crawled_at', { ascending: false })
        .limit(80),
      params.supabase
        .from('competitor_crawled_pages')
        .select('*')
        .eq('website_id', params.websiteId)
        .order('crawled_at', { ascending: false })
        .limit(80),
      params.supabase
        .from('keyword_research_records')
        .select('normalized_keyword, user_corrected_intent, intent_source')
        .eq('website_id', params.websiteId)
        .eq('country_database', country),
    ]);

    const ownPages: ClusterOwnPageInput[] = (ownPagesRows ?? []).map((p) => ({
      url: String(p.url),
      title: p.title ? String(p.title) : null,
      metaDescription: p.meta_description ? String(p.meta_description) : null,
      h1Texts: Array.isArray(p.h1_texts) ? p.h1_texts.map(String) : [],
      wordCount: Number(p.word_count ?? 0),
    }));

    const ownGapPages: GapAnalysisOwnPage[] = (ownPagesRows ?? []).map((p) => ({
      url: String(p.url),
      httpStatus: Number(p.http_status ?? 200),
      title: p.title ? String(p.title) : null,
      metaDescription: p.meta_description ? String(p.meta_description) : null,
      h1Texts: Array.isArray(p.h1_texts) ? p.h1_texts.map(String) : [],
      wordCount: Number(p.word_count ?? 0),
      schemaTypes: Array.isArray(p.schema_types) ? p.schema_types.map(String) : [],
      internalLinksCount: Number(p.internal_links_count ?? 0),
    }));

    const competitorKeywords: DiscoveredKeywordItem[] = [];
    const compPagesForGap: GapAnalysisCompetitorPage[] = (existingCompPages ?? []).map((cp) => ({
      competitorDomain: String(cp.competitor_domain),
      url: String(cp.url),
      httpStatus: Number(cp.http_status ?? 200),
      title: cp.title ? String(cp.title) : null,
      metaDescription: cp.meta_description ? String(cp.meta_description) : null,
      h1Texts: Array.isArray(cp.h1_texts) ? cp.h1_texts.map(String) : [],
      headings: Array.isArray(cp.headings_json) ? cp.headings_json : [],
      wordCount: Number(cp.word_count ?? 0),
      schemaTypes: Array.isArray(cp.schema_types) ? cp.schema_types.map(String) : [],
      extractedTopics: Array.isArray(cp.extracted_topics) ? cp.extracted_topics.map(String) : [],
    }));

    // Optionally crawl up to 2 explicitly passed competitor domains that have no stored pages yet
    const alreadyCrawledDomains = new Set(compPagesForGap.map((p) => p.competitorDomain.toLowerCase()));
    const unCrawledCompetitors = cleanCompetitors
      .filter((d) => !alreadyCrawledDomains.has(d))
      .slice(0, 2);

    for (const compDomain of unCrawledCompetitors) {
      try {
        const crawl = await executeWebsiteCrawl({
          domain: compDomain,
          config: {
            maxPages: 4,
            maxDepth: 1,
            concurrency: 2,
            timeoutMs: 6000,
            userAgent: BRAND.crawlerUserAgent,
            respectRobotsTxt: true,
            checkExternalLinks: false,
          },
          lookupFn: params.deps?.lookupFn,
          mockTransport: params.deps?.mockTransport,
        });
        for (const page of crawl.pages) {
          compPagesForGap.push({
            competitorDomain: compDomain,
            url: page.url,
            httpStatus: page.httpStatus,
            title: page.title,
            metaDescription: page.metaDescription,
            h1Texts: page.h1Texts,
            headings: page.headings,
            wordCount: page.wordCount,
            schemaTypes: page.schemaTypes,
            extractedTopics: [],
          });
        }
      } catch {
        // Non-blocking: competitor crawl failures never block keyword discovery
      }
    }

    // Extract topic keywords from relevant competitor pages (transparently labeled, metrics strictly null)
    if (cleanCompetitors.length > 0) {
      const relevantCompPages = compPagesForGap.filter(
        (p) =>
          p.httpStatus === 200 &&
          cleanCompetitors.some((d) => p.competitorDomain.toLowerCase() === d)
      );
      const topics = extractTopicsFromCrawledPages(
        relevantCompPages.map((p) => ({
          url: p.url,
          title: p.title,
          h1Texts: p.h1Texts,
          headings: (p.headings ?? []).map((h) => ({ text: h.text })),
        })),
        cleanCompetitors[0] ?? params.domain
      ).slice(0, 8);

      const retrievedAt = new Date().toISOString();
      for (const t of topics) {
        const norm = normalizeKeywordQuery(t.topic);
        if (!norm) continue;
        competitorKeywords.push({
          keyword: t.topic,
          normalizedKeyword: norm,
          country,
          language,
          monthlyVolume: null,
          keywordDifficulty: null,
          cpcUsd: null,
          trend: null,
          serpFeatures: [],
          providerIntent: null,
          providerId: 'website_crawl',
          researchSource: `Competitor Crawl (${cleanCompetitors.join(', ')})`,
          retrievedAt,
        });
      }
    }

    // Merge discovered keywords (primary provider > GSC > competitor topics)
    const combinedMap = new Map<string, DiscoveredKeywordItem>();
    for (const item of [
      ...discovery.primaryResult.keywords,
      ...discovery.gscDiscovered,
      ...competitorKeywords,
    ]) {
      const norm = normalizeKeywordQuery(item.keyword);
      if (!norm) continue;
      if (!combinedMap.has(norm)) {
        combinedMap.set(norm, { ...item, normalizedKeyword: norm });
      }
    }

    const mergedKeywords = Array.from(combinedMap.values());

    if (mergedKeywords.length === 0) {
      if (runId) {
        await params.supabase
          .from('keyword_research_runs')
          .update({
            status: 'failed',
            provider_id: discovery.primaryResult.providerId,
            provider_label: discovery.primaryResult.providerLabel,
            error_message:
              discovery.primaryResult.error ?? 'No keywords returned from selected provider.',
          })
          .eq('id', runId);
      }

      return {
        ok: false as const,
        error:
          discovery.primaryResult.error ??
          'Provider returned zero keywords for this query.',
        runId,
      };
    }

    // 3. Classify Search Intent (provider -> Gemini -> deterministic heuristic, preserving user overrides)
    const intentMap = await classifyKeywordIntents({
      keywords: mergedKeywords.map((k) => ({
        keyword: k.keyword,
        providerIntent: k.providerIntent,
      })),
      domain: params.domain,
      businessName: params.businessName,
      useAi: params.useAi,
      supabase: params.supabase,
      organizationId: params.organizationId,
      websiteId: params.websiteId,
    });

    const userOverrides = new Map<string, string>();
    for (const rec of existingRecords ?? []) {
      if (rec.intent_source === 'user_override' && rec.user_corrected_intent) {
        userOverrides.set(String(rec.normalized_keyword), String(rec.user_corrected_intent));
      }
    }

    // 4. Build Non-Overlapping Semantic Topic Clusters
    const clusterInputs = mergedKeywords.map((k) => {
      const override = userOverrides.get(k.normalizedKeyword) as KeywordIntentLabel | undefined;
      const classified = intentMap.get(k.normalizedKeyword);
      const intent: KeywordIntentLabel = override ?? classified?.intent ?? 'Informational';
      return {
        keyword: k.keyword,
        normalizedKeyword: k.normalizedKeyword,
        searchIntent: intent,
        monthlyVolume: k.monthlyVolume,
        keywordDifficulty: k.keywordDifficulty,
        cpcUsd: k.cpcUsd,
        researchSource: k.researchSource,
        providerId: k.providerId,
      };
    });

    const clusters = buildKeywordClusters({
      keywords: clusterInputs,
      ownPages,
    });

    // Map each keyword to its cluster's matching own pages
    const clusterMatchingUrlsByNorm = new Map<string, string[]>();
    for (const cl of clusters) {
      const urls = cl.matchingPages.map((m) => m.url);
      clusterMatchingUrlsByNorm.set(cl.normalizedPrimaryKeyword, urls);
      for (const sup of cl.supportingKeywords) {
        clusterMatchingUrlsByNorm.set(normalizeKeywordQuery(sup), urls);
      }
    }

    // 5. Persist keyword_research_records cleanly (null = unavailable, never fabricated)
    const upsertRows = mergedKeywords.map((k) => {
      const override = userOverrides.get(k.normalizedKeyword) as KeywordIntentLabel | undefined;
      const classified = intentMap.get(k.normalizedKeyword);
      const finalIntent: KeywordIntentLabel = override ?? classified?.intent ?? 'Informational';
      const finalIntentSource = override ? 'user_override' : classified?.intentSource ?? 'heuristic';
      const priorityScore = computeCommercialPriorityScore({
        searchIntent: finalIntent,
        monthlyVolume: k.monthlyVolume,
        keywordDifficulty: k.keywordDifficulty,
        cpcUsd: k.cpcUsd,
      });

      return {
        organization_id: params.organizationId,
        website_id: params.websiteId,
        run_id: runId,
        keyword: k.keyword,
        normalized_keyword: k.normalizedKeyword,
        search_intent: finalIntent,
        user_corrected_intent: override ?? null,
        intent_source: finalIntentSource,
        monthly_volume: k.monthlyVolume,
        keyword_difficulty: k.keywordDifficulty,
        cpc_usd: k.cpcUsd,
        research_source: k.researchSource,
        provider_id: k.providerId,
        country_database: country,
        language,
        retrieved_at: k.retrievedAt,
        is_stale: false,
        priority_score:
          params.targetIntent && params.targetIntent !== 'All' && finalIntent === params.targetIntent
            ? priorityScore + 150
            : priorityScore,
        trend_json: k.trend,
        serp_features_json: k.serpFeatures,
        matching_page_urls: clusterMatchingUrlsByNorm.get(k.normalizedKeyword) ?? [],
        notes: classified?.rationale ?? '',
        created_by: params.userId,
      };
    });

    await params.supabase
      .from('keyword_research_records')
      .upsert(upsertRows, { onConflict: 'website_id,normalized_keyword,country_database' });

    // 6. Persist keyword_clusters
    if (clusters.length > 0) {
      const clusterRows = clusters.map((c) => ({
        organization_id: params.organizationId,
        website_id: params.websiteId,
        run_id: runId,
        cluster_name: c.clusterName,
        main_topic: c.mainTopic,
        primary_keyword: c.primaryKeyword,
        normalized_primary_keyword: c.normalizedPrimaryKeyword,
        primary_intent: c.primaryIntent,
        supporting_keywords_json: c.supportingKeywords,
        intent_distribution_json: c.intentDistribution,
        matching_pages_json: c.matchingPages,
        missing_content_opportunities_json: c.missingContentOpportunities,
        keyword_count: c.keywordCount,
      }));

      await params.supabase
        .from('keyword_clusters')
        .upsert(clusterRows, { onConflict: 'website_id,normalized_primary_keyword' });
    }

    // 7. Synthesize & persist Content Gaps and Prioritized Content Opportunities
    const { data: findingsRows } = await params.supabase
      .from('seo_findings')
      .select('rule_id, title, severity, affected_url, description')
      .eq('website_id', params.websiteId)
      .eq('status', 'open')
      .limit(20);

    const synthesis = await synthesizeContentGapsAndOpportunities({
      ownDomain: params.domain,
      businessName: params.businessName,
      industry: params.industry,
      ownPages: ownGapPages,
      competitorPages: compPagesForGap,
      clusters,
      seoFindings: (findingsRows ?? []).map((f) => ({
        ruleId: String(f.rule_id ?? 'seo'),
        title: String(f.title),
        severity: String(f.severity),
        affectedUrl: f.affected_url ? String(f.affected_url) : null,
        description: String(f.description),
      })),
      useAi: params.useAi,
      supabase: params.supabase,
      organizationId: params.organizationId,
      websiteId: params.websiteId,
    });

    await persistGapsAndOpportunities({
      supabase: params.supabase,
      organizationId: params.organizationId,
      websiteId: params.websiteId,
      gaps: synthesis.gaps,
      opportunities: synthesis.opportunities,
    });

    if (runId) {
      await params.supabase
        .from('keyword_research_runs')
        .update({
          status: discovery.primaryResult.ok ? 'completed' : 'partial',
          provider_id: discovery.primaryResult.providerId,
          provider_label: discovery.primaryResult.providerLabel,
          metrics_available: discovery.primaryResult.metricsSupplied,
          results_count: upsertRows.length,
          clusters_count: clusters.length,
          metadata_json: {
            providersUsed: discovery.providersUsed,
            gscCount: discovery.gscDiscovered.length,
            competitorTopicsCount: competitorKeywords.length,
            gapsGenerated: synthesis.gaps.length,
            opportunitiesGenerated: synthesis.opportunities.length,
          },
        })
        .eq('id', runId);
    }

    return {
      ok: true as const,
      runId,
      providerId: discovery.primaryResult.providerId,
      providerLabel: discovery.primaryResult.providerLabel,
      metricsSupplied: discovery.primaryResult.metricsSupplied,
      resultsCount: upsertRows.length,
      clustersCount: clusters.length,
      gapsCount: synthesis.gaps.length,
      opportunitiesCount: synthesis.opportunities.length,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Keyword discovery pipeline failed.';
    if (runId) {
      await params.supabase
        .from('keyword_research_runs')
        .update({ status: 'failed', error_message: message })
        .eq('id', runId);
    }
    return {
      ok: false as const,
      error: message,
      runId,
    };
  }
}

export async function overrideKeywordIntent(params: {
  supabase: SupabaseClient;
  websiteId: string;
  keywordId: string;
  intent: KeywordIntentLabel;
}) {
  const { data: existing, error: fetchErr } = await params.supabase
    .from('keyword_research_records')
    .select('id, monthly_volume, keyword_difficulty, cpc_usd, is_stale')
    .eq('id', params.keywordId)
    .eq('website_id', params.websiteId)
    .maybeSingle();

  if (fetchErr || !existing) {
    return { ok: false as const, error: 'Keyword record not found.' };
  }

  const nextPriority = computeCommercialPriorityScore({
    searchIntent: params.intent,
    monthlyVolume:
      existing.monthly_volume !== null && existing.monthly_volume !== undefined
        ? Number(existing.monthly_volume)
        : null,
    keywordDifficulty:
      existing.keyword_difficulty !== null && existing.keyword_difficulty !== undefined
        ? Number(existing.keyword_difficulty)
        : null,
    cpcUsd:
      existing.cpc_usd !== null && existing.cpc_usd !== undefined ? Number(existing.cpc_usd) : null,
    isStale: Boolean(existing.is_stale),
  });

  const { data: updated, error: updateErr } = await params.supabase
    .from('keyword_research_records')
    .update({
      search_intent: params.intent,
      user_corrected_intent: params.intent,
      intent_source: 'user_override',
      priority_score: nextPriority,
    })
    .eq('id', params.keywordId)
    .eq('website_id', params.websiteId)
    .select('*')
    .single();

  if (updateErr || !updated) {
    return { ok: false as const, error: updateErr?.message ?? 'Failed updating intent.' };
  }

  return { ok: true as const, keyword: updated };
}

export async function getSearchIntelligenceOverview(params: {
  supabase: SupabaseClient;
  websiteId: string;
}) {
  const [
    providers,
    runsRes,
    keywordsRes,
    clustersRes,
    gapsRes,
    opportunitiesRes,
    trackedRes,
    historyRes,
    compPagesRes,
    ownCountRes,
  ] = await Promise.all([
    listProviderAvailability({ supabase: params.supabase, websiteId: params.websiteId }),
    params.supabase
      .from('keyword_research_runs')
      .select('*')
      .eq('website_id', params.websiteId)
      .order('created_at', { ascending: false })
      .limit(20),
    params.supabase
      .from('keyword_research_records')
      .select('*')
      .eq('website_id', params.websiteId)
      .order('priority_score', { ascending: false })
      .limit(250),
    params.supabase
      .from('keyword_clusters')
      .select('*')
      .eq('website_id', params.websiteId)
      .order('keyword_count', { ascending: false })
      .limit(100),
    params.supabase
      .from('content_gaps')
      .select('*')
      .eq('website_id', params.websiteId)
      .order('detected_at', { ascending: false })
      .limit(120),
    params.supabase
      .from('content_opportunities')
      .select('*')
      .eq('website_id', params.websiteId)
      .order('priority_score', { ascending: false })
      .limit(100),
    params.supabase
      .from('tracked_keywords')
      .select('*')
      .eq('website_id', params.websiteId)
      .order('updated_at', { ascending: false })
      .limit(150),
    params.supabase
      .from('rank_tracking_history')
      .select('*')
      .eq('website_id', params.websiteId)
      .order('measured_at', { ascending: false })
      .limit(200),
    params.supabase
      .from('competitor_crawled_pages')
      .select('*')
      .eq('website_id', params.websiteId)
      .order('crawled_at', { ascending: false })
      .limit(120),
    params.supabase
      .from('crawled_pages')
      .select('id', { count: 'exact', head: true })
      .eq('website_id', params.websiteId),
  ]);

  return {
    providers,
    runs: runsRes.data ?? [],
    keywords: keywordsRes.data ?? [],
    clusters: clustersRes.data ?? [],
    gaps: gapsRes.data ?? [],
    opportunities: opportunitiesRes.data ?? [],
    trackedKeywords: trackedRes.data ?? [],
    rankHistory: historyRes.data ?? [],
    competitorPages: compPagesRes.data ?? [],
    ownPagesCount: ownCountRes.count ?? 0,
  };
}
