import { NextRequest, NextResponse } from 'next/server';
import {
  analyzeContentGapsSchema,
  updateContentGapStatusSchema,
} from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { buildKeywordClusters } from '@/src/server/keywords/clusteringEngine';
import {
  persistGapsAndOpportunities,
  synthesizeContentGapsAndOpportunities,
  type GapAnalysisCompetitorPage,
  type GapAnalysisOwnPage,
} from '@/src/server/keywords/gapAndOpportunityEngine';
import type { KeywordIntentLabel } from '@/src/server/keywords/providers/types';

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = analyzeContentGapsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid gap analysis request.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  const { supabase, organization, website } = access.ctx;

  const [{ data: ownRows }, { data: compRows }, { data: kwRows }, { data: findingsRows }] =
    await Promise.all([
      supabase
        .from('crawled_pages')
        .select('url, http_status, title, meta_description, h1_texts, word_count, schema_types, internal_links_count')
        .eq('website_id', website.id)
        .eq('http_status', 200)
        .order('crawled_at', { ascending: false })
        .limit(80),
      supabase
        .from('competitor_crawled_pages')
        .select('*')
        .eq('website_id', website.id)
        .order('crawled_at', { ascending: false })
        .limit(80),
      supabase
        .from('keyword_research_records')
        .select('*')
        .eq('website_id', website.id)
        .order('priority_score', { ascending: false })
        .limit(200),
      supabase
        .from('seo_findings')
        .select('rule_id, title, severity, affected_url, description')
        .eq('website_id', website.id)
        .eq('status', 'open')
        .limit(20),
    ]);

  const ownPages: GapAnalysisOwnPage[] = (ownRows ?? []).map((p) => ({
    url: String(p.url),
    httpStatus: Number(p.http_status ?? 200),
    title: p.title ? String(p.title) : null,
    metaDescription: p.meta_description ? String(p.meta_description) : null,
    h1Texts: Array.isArray(p.h1_texts) ? p.h1_texts.map(String) : [],
    wordCount: Number(p.word_count ?? 0),
    schemaTypes: Array.isArray(p.schema_types) ? p.schema_types.map(String) : [],
    internalLinksCount: Number(p.internal_links_count ?? 0),
  }));

  const compPages: GapAnalysisCompetitorPage[] = (compRows ?? []).map((cp) => ({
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

  const clusters = buildKeywordClusters({
    keywords: (kwRows ?? []).map((k) => ({
      keyword: String(k.keyword),
      normalizedKeyword: String(k.normalized_keyword),
      searchIntent: (k.search_intent ?? 'Informational') as KeywordIntentLabel,
      monthlyVolume:
        k.monthly_volume !== null && k.monthly_volume !== undefined ? Number(k.monthly_volume) : null,
      keywordDifficulty:
        k.keyword_difficulty !== null && k.keyword_difficulty !== undefined
          ? Number(k.keyword_difficulty)
          : null,
      cpcUsd: k.cpc_usd !== null && k.cpc_usd !== undefined ? Number(k.cpc_usd) : null,
      researchSource: String(k.research_source ?? 'Manual'),
      providerId: String(k.provider_id ?? 'manual'),
    })),
    ownPages: ownPages.map((p) => ({
      url: p.url,
      title: p.title,
      metaDescription: p.metaDescription,
      h1Texts: p.h1Texts,
      wordCount: p.wordCount,
    })),
  });

  if (clusters.length > 0) {
    await supabase
      .from('keyword_clusters')
      .upsert(
        clusters.map((c) => ({
          organization_id: organization.id,
          website_id: website.id,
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
        })),
        { onConflict: 'website_id,normalized_primary_keyword' }
      );
  }

  const synthesis = await synthesizeContentGapsAndOpportunities({
    ownDomain: website.domain,
    businessName: website.business_name,
    industry: website.industry,
    ownPages,
    competitorPages: compPages,
    clusters,
    seoFindings: (findingsRows ?? []).map((f) => ({
      ruleId: String(f.rule_id ?? 'seo'),
      title: String(f.title),
      severity: String(f.severity),
      affectedUrl: f.affected_url ? String(f.affected_url) : null,
      description: String(f.description),
    })),
    useAi: parsed.data.useAi,
    supabase,
    organizationId: organization.id,
    websiteId: website.id,
  });

  await persistGapsAndOpportunities({
    supabase,
    organizationId: organization.id,
    websiteId: website.id,
    gaps: synthesis.gaps,
    opportunities: synthesis.opportunities,
  });

  const [{ data: gaps }, { data: opportunities }, { data: updatedClusters }] = await Promise.all([
    supabase
      .from('content_gaps')
      .select('*')
      .eq('website_id', website.id)
      .order('detected_at', { ascending: false })
      .limit(120),
    supabase
      .from('content_opportunities')
      .select('*')
      .eq('website_id', website.id)
      .order('priority_score', { ascending: false })
      .limit(100),
    supabase
      .from('keyword_clusters')
      .select('*')
      .eq('website_id', website.id)
      .order('keyword_count', { ascending: false })
      .limit(100),
  ]);

  return NextResponse.json(
    {
      ok: true,
      gaps: gaps ?? [],
      opportunities: opportunities ?? [],
      clusters: updatedClusters ?? [],
    },
    { status: 200 }
  );
}

export async function PATCH(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = updateContentGapStatusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid gap update request.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  const { supabase, website } = access.ctx;

  if (parsed.data.gapId && parsed.data.gapStatus) {
    await supabase
      .from('content_gaps')
      .update({ status: parsed.data.gapStatus })
      .eq('id', parsed.data.gapId)
      .eq('website_id', website.id);
  }

  if (parsed.data.opportunityId && parsed.data.opportunityStatus) {
    await supabase
      .from('content_opportunities')
      .update({ status: parsed.data.opportunityStatus })
      .eq('id', parsed.data.opportunityId)
      .eq('website_id', website.id);
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
