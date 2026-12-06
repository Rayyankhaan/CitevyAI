import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { sendOpportunityToStudioSchema } from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { countWords } from '@/src/server/content/contentService';

function mapRecommendedTypeToContentFormat(pageType: string):
  | 'SEO Article'
  | 'Landing Page Copy'
  | 'Product Description'
  | 'FAQ Block'
  | 'SEO Page Brief' {
  switch (pageType) {
    case 'landing':
      return 'Landing Page Copy';
    case 'product':
      return 'Product Description';
    case 'faq':
      return 'FAQ Block';
    case 'article':
    case 'guide':
    case 'comparison':
      return 'SEO Article';
    default:
      return 'SEO Page Brief';
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Valid opportunity ID is required.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = sendOpportunityToStudioSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid request payload.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  const { supabase, organization, website, user } = access.ctx;

  const { data: opp, error: oppErr } = await supabase
    .from('content_opportunities')
    .select('*')
    .eq('id', id)
    .eq('website_id', website.id)
    .maybeSingle();

  if (oppErr || !opp) {
    return NextResponse.json({ error: 'Content opportunity not found.' }, { status: 404 });
  }

  const supportingKeywords = Array.isArray(opp.supporting_keywords_json)
    ? opp.supporting_keywords_json.map(String)
    : [];
  const internalLinks = Array.isArray(opp.internal_link_suggestions_json)
    ? (opp.internal_link_suggestions_json as Array<{
        targetUrl?: string;
        anchorSuggestion?: string;
        reason?: string;
      }>)
    : [];
  const evidenceObj = (opp.evidence_source_json ?? {}) as {
    evidenceSummary?: string[];
    competitorUrls?: string[];
    ownUrls?: string[];
  };

  const format = mapRecommendedTypeToContentFormat(String(opp.recommended_page_type ?? 'article'));
  const briefMarkdown = [
    `# ${String(opp.title)}`,
    '',
    `**Primary Keyword:** ${String(opp.primary_keyword)}`,
    `**Search Intent:** ${String(opp.search_intent)}`,
    `**Recommended Page Type:** ${String(opp.recommended_page_type)}`,
    `**Target URL:** ${String(opp.target_url)}`,
    supportingKeywords.length > 0 ? `**Supporting Keywords:** ${supportingKeywords.join(', ')}` : '',
    '',
    '## Editorial Brief',
    String(opp.content_brief),
    '',
    '## Internal Linking Plan (Crawled Site Pages)',
    ...(internalLinks.length > 0
      ? internalLinks.map(
          (l) => `- Link to \`${l.targetUrl ?? '/'}\` (anchor: "${l.anchorSuggestion ?? ''}") — ${l.reason ?? ''}`
        )
      : ['- [VERIFY: Add 2+ relevant internal links from existing crawled pages]']),
    '',
    '## Crawl & Competitor Evidence',
    ...(Array.isArray(evidenceObj.evidenceSummary) && evidenceObj.evidenceSummary.length > 0
      ? evidenceObj.evidenceSummary.map((e) => `- ${e}`)
      : ['- Derived from Search Intelligence opportunity analysis']),
    ...(Array.isArray(evidenceObj.competitorUrls) && evidenceObj.competitorUrls.length > 0
      ? ['', '**Reference Competitor URLs:**', ...evidenceObj.competitorUrls.map((u) => `- ${u}`)]
      : []),
    '',
    '## Verification Checklist',
    '- [VERIFY: Confirm all product/service claims against your Business Knowledge Graph before publishing]',
    '- [VERIFY: Add matching JSON-LD schema and review meta title/description length]',
  ]
    .filter((line) => line !== undefined)
    .join('\n');

  const metadataJson = {
    metaTitle: String(opp.title).slice(0, 70),
    metaDescription: String(opp.content_brief).slice(0, 155),
    suggestedHeadings: [
      String(opp.title),
      `What Is ${String(opp.primary_keyword)}?`,
      ...(supportingKeywords.slice(0, 3).map((k: string) => k)),
    ],
    internalLinkTargets: internalLinks.map((l) => String(l.targetUrl ?? '')).filter(Boolean),
    usedVerifiedFactKeys: [],
    recommendedSchemaType:
      format === 'FAQ Block'
        ? 'FAQPage'
        : format === 'Product Description'
        ? 'Product'
        : 'Article',
    opportunityId: String(opp.id),
  };

  const { data: draft, error: draftErr } = await supabase
    .from('content_drafts')
    .insert({
      organization_id: organization.id,
      website_id: website.id,
      created_by: user.id,
      title: String(opp.title),
      topic: String(opp.title),
      target_topic: String(opp.primary_keyword),
      target_keyword: String(opp.primary_keyword),
      search_intent: String(opp.search_intent ?? 'Commercial'),
      format,
      content_type: format.toLowerCase().replace(/\s+/g, '_'),
      target_url: String(opp.target_url ?? '/'),
      body: briefMarkdown,
      aeo_score: 75,
      word_count: countWords(briefMarkdown),
      ai_provider: 'opportunity_brief',
      model_id: 'phase2-opportunity-sync',
      metadata_json: metadataJson,
      status: 'draft',
      current_version: 1,
    })
    .select('*')
    .single();

  if (draftErr || !draft) {
    return NextResponse.json(
      { error: draftErr?.message ?? 'Failed creating Content Studio draft from opportunity.' },
      { status: 500 }
    );
  }

  await supabase.from('content_versions').insert({
    organization_id: organization.id,
    draft_id: draft.id,
    version_number: 1,
    title: String(opp.title),
    body: briefMarkdown,
    metadata_json: metadataJson,
    ai_provider: 'opportunity_brief',
    model_id: 'phase2-opportunity-sync',
    change_note: `Sent from Search Intelligence opportunity (${String(opp.primary_keyword)})`,
    created_by: user.id,
  });

  const { data: updatedOpp } = await supabase
    .from('content_opportunities')
    .update({
      status: 'sent_to_studio',
      linked_draft_id: draft.id,
    })
    .eq('id', opp.id)
    .select('*')
    .single();

  if (opp.linked_gap_id) {
    await supabase
      .from('content_gaps')
      .update({ status: 'in_progress' })
      .eq('id', opp.linked_gap_id)
      .eq('status', 'open');
  }

  return NextResponse.json(
    {
      ok: true,
      draft,
      opportunity: updatedOpp ?? opp,
    },
    { status: 201 }
  );
}
