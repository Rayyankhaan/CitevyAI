import type { SupabaseClient } from '@supabase/supabase-js';
import { countWords } from '@/src/server/content/contentService';

export type CitationOpportunityType =
  | 'missing_brand_mention'
  | 'competitor_only_citation'
  | 'missing_answer_page'
  | 'missing_comparison_page'
  | 'outdated_cited_page'
  | 'weak_schema_citation';

export interface DetectedCitationOpportunity {
  opportunityType: CitationOpportunityType;
  title: string;
  description: string;
  priority: 'Critical' | 'High' | 'Medium' | 'Low';
  confidenceLevel: 'high' | 'medium' | 'low';
  relatedPromptIds: string[];
  relatedPrompts: Array<{ id: string; promptText: string; topic: string; provider: string }>;
  competitorEvidence: Array<{ domain: string; promptText: string; observationId: string; citedUrls: string[] }>;
  supportingCitationIds: string[];
  supportingObservationIds: string[];
  targetUrl: string;
  suggestedImprovement: string;
}

function slugifyTopic(val: string): string {
  return (
    val
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 56) || 'guide'
  );
}

export function detectCitationOpportunitiesFromEvidence(params: {
  businessName: string;
  domain: string;
  responses: Array<{
    id: string;
    prompt_id: string;
    prompt_text: string;
    topic: string;
    provider: string;
    analysis_status: string;
    brand_mentioned: boolean;
    competitor_mentions_json?: Array<{ domain?: string; mentionCount?: number }> | null;
  }>;
  citations: Array<{
    id: string;
    response_id: string | null;
    prompt_id?: string | null;
    normalized_url: string;
    domain: string;
    is_user_site?: boolean | null;
    cited_for_brand?: boolean | null;
    cited_competitors?: string[] | null;
  }>;
  crawledPages: Array<{
    url: string;
    title: string | null;
    schema_types?: string[] | null;
    word_count?: number | null;
  }>;
}): DetectedCitationOpportunity[] {
  const validResponses = params.responses.filter((r) => r.analysis_status !== 'failed');
  if (validResponses.length === 0) return [];

  const opportunities: DetectedCitationOpportunity[] = [];
  const citationsByResponse = new Map<string, typeof params.citations>();
  for (const c of params.citations) {
    if (!c.response_id) continue;
    const list = citationsByResponse.get(c.response_id) ?? [];
    list.push(c);
    citationsByResponse.set(c.response_id, list);
  }

  // 1. Competitor-only visibility prompts (competitor mentioned or cited while user brand & user site absent)
  const compGapBuckets = new Map<
    string,
    {
      promptId: string;
      promptText: string;
      topic: string;
      providers: Set<string>;
      observationIds: string[];
      citationIds: string[];
      evidence: Array<{ domain: string; promptText: string; observationId: string; citedUrls: string[] }>;
    }
  >();

  for (const resp of validResponses) {
    const respCits = citationsByResponse.get(resp.id) ?? [];
    const userSiteCited = respCits.some((c) => Boolean(c.is_user_site || c.cited_for_brand));
    const compMentions = Array.isArray(resp.competitor_mentions_json)
      ? resp.competitor_mentions_json.filter((m) => Boolean(m?.domain))
      : [];
    const compCitedDomains = respCits.flatMap((c) => c.cited_competitors ?? []);

    if (!resp.brand_mentioned && !userSiteCited && (compMentions.length > 0 || compCitedDomains.length > 0)) {
      const existing = compGapBuckets.get(resp.prompt_id) ?? {
        promptId: resp.prompt_id,
        promptText: resp.prompt_text,
        topic: resp.topic || 'General',
        providers: new Set<string>(),
        observationIds: [],
        citationIds: [],
        evidence: [],
      };
      existing.providers.add(resp.provider);
      existing.observationIds.push(resp.id);
      for (const c of respCits) existing.citationIds.push(c.id);

      const mentionedDom = String(compMentions[0]?.domain ?? compCitedDomains[0] ?? 'competitor');
      existing.evidence.push({
        domain: mentionedDom,
        promptText: resp.prompt_text,
        observationId: resp.id,
        citedUrls: respCits.slice(0, 4).map((c) => c.normalized_url),
      });
      compGapBuckets.set(resp.prompt_id, existing);
    }
  }

  for (const bucket of Array.from(compGapBuckets.values()).slice(0, 6)) {
    const isComparison = /\bvs\b|alternative|compare|comparison/i.test(bucket.promptText);
    const opportunityType: CitationOpportunityType = isComparison
      ? 'missing_comparison_page'
      : 'competitor_only_citation';
    const targetUrl = isComparison
      ? `/compare/${slugifyTopic(bucket.topic)}`
      : `/guides/${slugifyTopic(bucket.topic)}`;

    opportunities.push({
      opportunityType,
      title: isComparison
        ? `Create factual comparison page for "${bucket.promptText.slice(0, 80)}"`
        : `Competitor cited while ${params.businessName} omitted on "${bucket.topic}"`,
      description: `Across ${bucket.observationIds.length} AI observation(s) (${Array.from(bucket.providers).join(', ')}), competitors were surfaced without citing ${params.domain}.`,
      priority: bucket.observationIds.length >= 2 ? 'Critical' : 'High',
      confidenceLevel: bucket.citationIds.length > 0 ? 'high' : 'medium',
      relatedPromptIds: [bucket.promptId],
      relatedPrompts: [
        {
          id: bucket.promptId,
          promptText: bucket.promptText,
          topic: bucket.topic,
          provider: Array.from(bucket.providers).join(', '),
        },
      ],
      competitorEvidence: bucket.evidence,
      supportingCitationIds: Array.from(new Set(bucket.citationIds)),
      supportingObservationIds: bucket.observationIds,
      targetUrl,
      suggestedImprovement: isComparison
        ? `Publish a verified side-by-side comparison page at ${targetUrl} detailing concrete capabilities, use cases, and grounded facts for ${params.businessName}.`
        : `Publish an answer-first resource at ${targetUrl} directly answering "${bucket.promptText}" with verifiable facts and structured FAQPage/Article schema.`,
    });
  }

  // 2. Missing brand mentions without matching website page
  const absentBrandBuckets = new Map<
    string,
    {
      promptId: string;
      promptText: string;
      topic: string;
      provider: string;
      observationIds: string[];
    }
  >();
  for (const resp of validResponses) {
    if (resp.brand_mentioned || compGapBuckets.has(resp.prompt_id)) continue;
    const cur = absentBrandBuckets.get(resp.prompt_id) ?? {
      promptId: resp.prompt_id,
      promptText: resp.prompt_text,
      topic: resp.topic || 'General',
      provider: resp.provider,
      observationIds: [],
    };
    cur.observationIds.push(resp.id);
    absentBrandBuckets.set(resp.prompt_id, cur);
  }

  for (const gap of Array.from(absentBrandBuckets.values()).slice(0, 5)) {
    const topicTokens = gap.topic.toLowerCase().split(/\s+/).filter((t) => t.length >= 4);
    const matchingPage = params.crawledPages.find((p) => {
      const hay = `${p.url} ${p.title ?? ''}`.toLowerCase();
      return topicTokens.some((tok) => hay.includes(tok));
    });

    if (!matchingPage) {
      const targetUrl = `/answers/${slugifyTopic(gap.promptText)}`;
      opportunities.push({
        opportunityType: 'missing_answer_page',
        title: `Missing answer page for "${gap.promptText.slice(0, 80)}"`,
        description: `${params.businessName} was not mentioned in ${gap.observationIds.length} completed observation(s), and no matching crawled page covered "${gap.topic}".`,
        priority: 'High',
        confidenceLevel: 'medium',
        relatedPromptIds: [gap.promptId],
        relatedPrompts: [
          {
            id: gap.promptId,
            promptText: gap.promptText,
            topic: gap.topic,
            provider: gap.provider,
          },
        ],
        competitorEvidence: [],
        supportingCitationIds: [],
        supportingObservationIds: gap.observationIds,
        targetUrl,
        suggestedImprovement: `Create a dedicated answer-first landing or FAQ guide at ${targetUrl} targeting "${gap.promptText}".`,
      });
    } else {
      const schemas = Array.isArray(matchingPage.schema_types) ? matchingPage.schema_types : [];
      const lacksSchema = schemas.length === 0;
      opportunities.push({
        opportunityType: lacksSchema ? 'weak_schema_citation' : 'missing_brand_mention',
        title: lacksSchema
          ? `Add structured schema & direct answer summary on ${matchingPage.url}`
          : `Strengthen citation clarity on existing page ${matchingPage.url}`,
        description: lacksSchema
          ? `${matchingPage.url} relates to "${gap.topic}" (${gap.observationIds.length} unmentioned observation(s)) but has no detected JSON-LD structured data.`
          : `${matchingPage.url} exists for "${gap.topic}" (${matchingPage.word_count ?? 0} words) yet ${params.businessName} was not cited on "${gap.promptText}".`,
        priority: 'Medium',
        confidenceLevel: 'medium',
        relatedPromptIds: [gap.promptId],
        relatedPrompts: [
          {
            id: gap.promptId,
            promptText: gap.promptText,
            topic: gap.topic,
            provider: gap.provider,
          },
        ],
        competitorEvidence: [],
        supportingCitationIds: [],
        supportingObservationIds: gap.observationIds,
        targetUrl: matchingPage.url,
        suggestedImprovement: `Add concise 40–60 word direct answers, verified proof statements, and FAQPage/Article JSON-LD on ${matchingPage.url}.`,
      });
    }
  }

  return opportunities;
}

export async function generateAndPersistCitationOpportunities(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  domain: string;
  businessName: string;
}) {
  const [respRes, citRes, pagesRes] = await Promise.all([
    params.supabase
      .from('ai_visibility_responses')
      .select('id, prompt_id, prompt_text, topic, provider, analysis_status, brand_mentioned, competitor_mentions_json')
      .eq('website_id', params.websiteId)
      .neq('analysis_status', 'failed')
      .order('sampled_at', { ascending: false })
      .limit(120),
    params.supabase
      .from('ai_citation_sources')
      .select('id, response_id, prompt_id, normalized_url, domain, is_user_site, cited_for_brand, cited_competitors')
      .eq('website_id', params.websiteId)
      .limit(300),
    params.supabase
      .from('crawled_pages')
      .select('url, title, schema_types, word_count')
      .eq('website_id', params.websiteId)
      .eq('http_status', 200)
      .limit(40),
  ]);

  if (respRes.error) {
    throw new Error(`Failed loading observations: ${respRes.error.message}`);
  }

  const detected = detectCitationOpportunitiesFromEvidence({
    businessName: params.businessName,
    domain: params.domain,
    responses: (respRes.data ?? []).map((r) => ({
      id: String(r.id),
      prompt_id: String(r.prompt_id),
      prompt_text: String(r.prompt_text),
      topic: String(r.topic ?? 'General'),
      provider: String(r.provider),
      analysis_status: String(r.analysis_status),
      brand_mentioned: Boolean(r.brand_mentioned),
      competitor_mentions_json: Array.isArray(r.competitor_mentions_json)
        ? (r.competitor_mentions_json as Array<{ domain?: string; mentionCount?: number }>)
        : [],
    })),
    citations: (citRes.data ?? []).map((c) => ({
      id: String(c.id),
      response_id: c.response_id ? String(c.response_id) : null,
      prompt_id: c.prompt_id ? String(c.prompt_id) : null,
      normalized_url: String(c.normalized_url),
      domain: String(c.domain),
      is_user_site: Boolean(c.is_user_site),
      cited_for_brand: Boolean(c.cited_for_brand),
      cited_competitors: Array.isArray(c.cited_competitors) ? c.cited_competitors.map(String) : [],
    })),
    crawledPages: pagesRes.data ?? [],
  });

  if (detected.length === 0) {
    return { generated: 0, opportunities: [] };
  }

  // Replace open regenerated opportunities without overwriting sent_to_studio / drafted / addressed rows
  const { data: existingRows } = await params.supabase
    .from('ai_citation_opportunities')
    .select('id, title, status')
    .eq('website_id', params.websiteId);

  const lockedTitles = new Set(
    (existingRows ?? [])
      .filter((row) => row.status !== 'open')
      .map((row) => String(row.title).trim().toLowerCase())
  );

  await params.supabase
    .from('ai_citation_opportunities')
    .delete()
    .eq('website_id', params.websiteId)
    .eq('status', 'open');

  const toInsert = detected
    .filter((d) => !lockedTitles.has(d.title.trim().toLowerCase()))
    .map((d) => ({
      organization_id: params.organizationId,
      website_id: params.websiteId,
      opportunity_type: d.opportunityType,
      title: d.title,
      description: d.description,
      priority: d.priority,
      confidence_level: d.confidenceLevel,
      related_prompt_ids: d.relatedPromptIds,
      related_prompts_json: d.relatedPrompts,
      competitor_evidence_json: d.competitorEvidence,
      supporting_citation_ids: d.supportingCitationIds,
      supporting_observation_ids: d.supportingObservationIds,
      target_url: d.targetUrl,
      suggested_improvement: d.suggestedImprovement,
      status: 'open',
    }));

  if (toInsert.length === 0) {
    return { generated: 0, opportunities: [] };
  }

  const { data: inserted, error: insertErr } = await params.supabase
    .from('ai_citation_opportunities')
    .insert(toInsert)
    .select('*');

  if (insertErr) {
    throw new Error(`Failed storing citation opportunities: ${insertErr.message}`);
  }

  return {
    generated: (inserted ?? []).length,
    opportunities: inserted ?? [],
  };
}

export async function sendCitationOpportunityToContentStudio(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  userId: string;
  opportunityId: string;
}) {
  const { data: opp, error: oppErr } = await params.supabase
    .from('ai_citation_opportunities')
    .select('*')
    .eq('id', params.opportunityId)
    .eq('website_id', params.websiteId)
    .eq('organization_id', params.organizationId)
    .maybeSingle();

  if (oppErr || !opp) {
    return { ok: false as const, status: 404, error: 'Citation opportunity not found.' };
  }

  const relatedPrompts = Array.isArray(opp.related_prompts_json)
    ? (opp.related_prompts_json as Array<{ id?: string; promptText?: string; topic?: string; provider?: string }>)
    : [];
  const competitorEvidence = Array.isArray(opp.competitor_evidence_json)
    ? (opp.competitor_evidence_json as Array<{ domain?: string; promptText?: string; citedUrls?: string[] }>)
    : [];
  const observationIds = Array.isArray(opp.supporting_observation_ids)
    ? opp.supporting_observation_ids.map(String)
    : [];
  const citationIds = Array.isArray(opp.supporting_citation_ids)
    ? opp.supporting_citation_ids.map(String)
    : [];

  const primaryPrompt = relatedPrompts[0]?.promptText || String(opp.title);
  const topic = relatedPrompts[0]?.topic || 'AI Visibility';
  const format =
    opp.opportunity_type === 'missing_answer_page' || opp.opportunity_type === 'weak_schema_citation'
      ? 'AEO Direct Answer'
      : 'SEO Page Brief';

  const briefMarkdown = [
    `# ${String(opp.title)}`,
    '',
    `**Opportunity Type:** ${String(opp.opportunity_type)}`,
    `**Priority:** ${String(opp.priority)} · **Confidence:** ${String(opp.confidence_level)}`,
    `**Target URL:** ${String(opp.target_url)}`,
    '',
    '## Recommended Improvement',
    String(opp.suggested_improvement || opp.description),
    '',
    '## Related Tracked Prompts',
    ...(relatedPrompts.length > 0
      ? relatedPrompts.map((p) => `- ${p.promptText ?? ''} (${p.provider ?? 'sampled'} · ${p.topic ?? 'General'})`)
      : [`- ${primaryPrompt}`]),
    '',
    '## Competitor & Citation Evidence',
    ...(competitorEvidence.length > 0
      ? competitorEvidence.map(
          (e) =>
            `- Competitor **${e.domain ?? 'unknown'}** surfaced on prompt "${e.promptText ?? ''}"${
              Array.isArray(e.citedUrls) && e.citedUrls.length > 0
                ? ` — cited URLs: ${e.citedUrls.join(', ')}`
                : ''
            }`
        )
      : ['- Derived from sampled AI observations where brand mention or website citation was missing.']),
    '',
    '## Verification & Editorial Checklist',
    '- [VERIFY: Ground every capability, pricing claim, and benchmark in Business Knowledge Graph verified facts before publishing]',
    '- [VERIFY: Add FAQPage / Article JSON-LD and concise answer-first summary near top of page]',
  ].join('\n');

  const metadataJson = {
    metaTitle: String(opp.title).slice(0, 70),
    metaDescription: String(opp.description).slice(0, 155),
    suggestedHeadings: [
      String(opp.title),
      primaryPrompt,
      'Evidence & Key Capabilities',
      'Frequently Asked Questions',
    ],
    internalLinkTargets: [String(opp.target_url || '/')],
    usedVerifiedFactKeys: [],
    recommendedSchemaType: format === 'AEO Direct Answer' ? 'FAQPage' : 'Article',
    sourceCitationOpportunityId: String(opp.id),
    sourceObservationIds: observationIds,
    supportingCitationIds: citationIds,
    relatedPromptIds: Array.isArray(opp.related_prompt_ids)
      ? opp.related_prompt_ids.map(String)
      : [],
  };

  const { data: draft, error: draftErr } = await params.supabase
    .from('content_drafts')
    .insert({
      organization_id: params.organizationId,
      website_id: params.websiteId,
      created_by: params.userId,
      title: String(opp.title),
      topic,
      target_topic: primaryPrompt.slice(0, 120),
      target_keyword: primaryPrompt.slice(0, 120),
      search_intent: 'Commercial',
      format,
      content_type: format.toLowerCase().replace(/\s+/g, '_'),
      target_url: String(opp.target_url || '/'),
      body: briefMarkdown,
      aeo_score: 76,
      word_count: countWords(briefMarkdown),
      ai_provider: 'citation_opportunity',
      model_id: 'phase3-citation-opportunity',
      metadata_json: metadataJson,
      status: 'draft',
      current_version: 1,
    })
    .select('*')
    .single();

  if (draftErr || !draft) {
    return {
      ok: false as const,
      status: 500,
      error: draftErr?.message ?? 'Failed creating Content Studio draft from citation opportunity.',
    };
  }

  await params.supabase.from('content_versions').insert({
    organization_id: params.organizationId,
    draft_id: draft.id,
    version_number: 1,
    title: String(opp.title),
    body: briefMarkdown,
    metadata_json: metadataJson,
    ai_provider: 'citation_opportunity',
    model_id: 'phase3-citation-opportunity',
    change_note: `Sent from AI Citation Opportunity (${String(opp.opportunity_type)}) with ${observationIds.length} source observation(s)`,
    created_by: params.userId,
  });

  const { data: updatedOpportunity } = await params.supabase
    .from('ai_citation_opportunities')
    .update({
      status: 'sent_to_studio',
      linked_draft_id: draft.id,
    })
    .eq('id', opp.id)
    .select('*')
    .single();

  return {
    ok: true as const,
    draft,
    opportunity: updatedOpportunity ?? opp,
  };
}
