import { NextRequest, NextResponse } from 'next/server';
import { createContentPlanSchema, updateContentPlanSchema } from '@/src/lib/validation/schemas';
import { requireAuthenticatedSession, requireWebsiteAccess } from '@/src/server/authContext';
import {
  computeCommercialPriorityScore,
  detectThinClusterPages,
  evaluateCommodityTest,
} from '@/src/server/strategy/keywordPlanner';

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = createContentPlanSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid content plan payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const access = await requireWebsiteAccess({
    websiteId: d.websiteId,
    allowedRoles: ['owner', 'admin', 'editor'],
  });
  if (!access.ok) return access.response;

  const { supabase, organization, website, user } = access.ctx;
  const commodity = evaluateCommodityTest(d.firstPartyEvidenceSupplied);
  const prio = computeCommercialPriorityScore({
    searchIntent: d.searchIntent === 'None' ? 'Informational' : d.searchIntent,
    monthlyVolume: d.monthlyVolume ?? null,
    keywordDifficulty: d.keywordDifficulty ?? null,
    cpcUsd: d.cpcUsd ?? null,
  });

  const { data: existingPlans } = await supabase
    .from('seo_content_plans')
    .select('id, page_name, target_url, cluster_type, primary_query, first_party_evidence_supplied')
    .eq('website_id', website.id);

  const candidateId = 'candidate-new-plan';
  const thinMap = detectThinClusterPages([
    ...(existingPlans ?? []).map((p) => ({
      id: String(p.id),
      pageName: String(p.page_name),
      targetUrl: String(p.target_url),
      clusterType: p.cluster_type ? String(p.cluster_type) : null,
      primaryQuery: p.primary_query ? String(p.primary_query) : null,
      commodityEvidence: Array.isArray(p.first_party_evidence_supplied)
        ? (p.first_party_evidence_supplied as string[])
        : [],
    })),
    {
      id: candidateId,
      pageName: d.pageName,
      targetUrl: d.targetUrl,
      clusterType: d.clusterType,
      primaryQuery: d.primaryQuery ?? null,
      commodityEvidence: d.firstPartyEvidenceSupplied,
    },
  ]);

  const { data: created, error } = await supabase
    .from('seo_content_plans')
    .insert({
      organization_id: organization.id,
      website_id: website.id,
      plan_kind: d.planKind,
      page_name: d.pageName,
      target_url: d.targetUrl,
      pillar_url: d.pillarUrl ?? null,
      cluster_type: d.clusterType,
      primary_query: d.primaryQuery ?? null,
      supporting_queries_json: d.supportingQueries,
      search_intent: d.searchIntent,
      monthly_volume: d.monthlyVolume ?? null,
      keyword_difficulty: d.keywordDifficulty ?? null,
      cpc_usd: d.cpcUsd ?? null,
      priority_rank: Math.max(1, 2000 - prio),
      sub_questions_json: d.subQuestions,
      first_party_proof_needed: d.firstPartyProofNeeded,
      first_party_evidence_supplied: d.firstPartyEvidenceSupplied,
      commodity_test_passed: commodity.passed,
      serp_live_check_notes: d.serpLiveCheckNotes,
      ships_only_if: d.shipsOnlyIf,
      must_not_target_json: d.mustNotTarget,
      internal_links_to_add: d.internalLinksToAdd,
      thin_cluster_warning: thinMap.get(candidateId) ?? null,
      status: commodity.passed ? 'Proposed' : 'Waiting for Data',
      created_by: user.id,
    })
    .select('*')
    .single();

  if (error || !created) {
    return NextResponse.json(
      { error: `Failed creating SEO content plan: ${error?.message ?? 'Unknown error'}` },
      { status: 500 }
    );
  }

  return NextResponse.json({ plan: created, commodityTest: commodity }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = updateContentPlanSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid content plan update payload.' },
      { status: 400 }
    );
  }

  const sessionRes = await requireAuthenticatedSession();
  if (!sessionRes.ok) return sessionRes.response;

  const { supabase, user } = sessionRes.ctx;
  const { data: existing } = await supabase
    .from('seo_content_plans')
    .select('*')
    .eq('id', parsed.data.planId)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: 'Content plan not found or access denied.' }, { status: 404 });
  }

  const { data: member } = await supabase
    .from('organization_members')
    .select('role')
    .eq('organization_id', existing.organization_id)
    .eq('user_id', user.id)
    .eq('status', 'active')
    .maybeSingle();

  if (!member || !['owner', 'admin', 'editor'].includes(String(member.role))) {
    return NextResponse.json({ error: 'Insufficient role permissions.' }, { status: 403 });
  }

  const nextEvidence =
    parsed.data.firstPartyEvidenceSupplied ??
    (Array.isArray(existing.first_party_evidence_supplied)
      ? (existing.first_party_evidence_supplied as string[])
      : []);
  const commodity = evaluateCommodityTest(nextEvidence);

  if (
    parsed.data.status &&
    ['Ready for Approval', 'Approved', 'Shipped'].includes(parsed.data.status) &&
    !commodity.passed
  ) {
    return NextResponse.json(
      {
        error: `Commodity Test failed: supply at least ${commodity.requiredCount} unique first-party evidence items (currently ${commodity.validCount}/2) before approving new content.`,
      },
      { status: 400 }
    );
  }

  const { data: updated, error } = await supabase
    .from('seo_content_plans')
    .update({
      ...(parsed.data.status ? { status: parsed.data.status } : {}),
      ...(parsed.data.firstPartyEvidenceSupplied
        ? { first_party_evidence_supplied: parsed.data.firstPartyEvidenceSupplied }
        : {}),
      ...(parsed.data.serpLiveCheckNotes !== undefined
        ? { serp_live_check_notes: parsed.data.serpLiveCheckNotes }
        : {}),
      ...(parsed.data.primaryQuery !== undefined ? { primary_query: parsed.data.primaryQuery } : {}),
      commodity_test_passed: commodity.passed,
    })
    .eq('id', parsed.data.planId)
    .select('*')
    .single();

  if (error || !updated) {
    return NextResponse.json({ error: 'Failed updating SEO content plan.' }, { status: 500 });
  }

  return NextResponse.json({ plan: updated, commodityTest: commodity }, { status: 200 });
}
