import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createUserKnowledgeFactSchema } from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { getKnowledgeGraph } from '@/src/server/knowledge/knowledgeExtractor';

export async function GET(request: NextRequest) {
  const parsed = z
    .object({ websiteId: z.string().uuid('Valid websiteId is required.') })
    .safeParse({ websiteId: request.nextUrl.searchParams.get('websiteId') ?? '' });

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid websiteId.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({ websiteId: parsed.data.websiteId });
  if (!access.ok) return access.response;

  try {
    const graph = await getKnowledgeGraph(access.ctx.supabase, parsed.data.websiteId);
    return NextResponse.json(graph, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed loading knowledge graph.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = createUserKnowledgeFactSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid business fact payload.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'editor'],
  });
  if (!access.ok) return access.response;

  const { supabase, organization, website, user } = access.ctx;
  const now = new Date().toISOString();

  const { data: entity, error: entErr } = await supabase
    .from('knowledge_entities')
    .insert({
      organization_id: organization.id,
      website_id: website.id,
      entity_type: parsed.data.entityType,
      name: parsed.data.entityName,
      canonical_value: parsed.data.factValue,
      description: `User-verified business fact (${parsed.data.factKey})`,
      source_url: parsed.data.sourceUrl || `https://${website.domain}`,
      source_origin: 'user_provided',
      verification_status: 'verified',
      confidence: 100,
      last_verified_at: now,
      reviewed_by: user.id,
    })
    .select('*')
    .single();

  if (entErr || !entity) {
    return NextResponse.json({ error: entErr?.message ?? 'Failed saving entity.' }, { status: 500 });
  }

  const { data: fact, error: factErr } = await supabase
    .from('knowledge_facts')
    .insert({
      organization_id: organization.id,
      website_id: website.id,
      entity_id: entity.id,
      fact_key: parsed.data.factKey,
      fact_value: parsed.data.factValue,
      source_url: parsed.data.sourceUrl || `https://${website.domain}`,
      source_origin: 'user_provided',
      verification_status: 'verified',
      confidence: 100,
      last_verified_at: now,
      reviewed_by: user.id,
    })
    .select('*')
    .single();

  if (factErr) {
    return NextResponse.json({ error: factErr.message }, { status: 500 });
  }

  return NextResponse.json({ entity, fact }, { status: 201 });
}
