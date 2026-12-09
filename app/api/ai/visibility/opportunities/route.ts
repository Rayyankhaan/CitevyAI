import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { citationOpportunityActionSchema } from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { generateAndPersistCitationOpportunities } from '@/src/server/geo/citationOpportunityService';

const querySchema = z.object({
  websiteId: z.string().uuid('Valid websiteId is required.'),
});

export async function GET(request: NextRequest) {
  const parsed = querySchema.safeParse({
    websiteId: request.nextUrl.searchParams.get('websiteId') ?? '',
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid websiteId.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({ websiteId: parsed.data.websiteId });
  if (!access.ok) return access.response;

  const { data, error } = await access.ctx.supabase
    .from('ai_citation_opportunities')
    .select('*')
    .eq('website_id', parsed.data.websiteId)
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) {
    return NextResponse.json({ error: 'Failed loading citation opportunities.' }, { status: 500 });
  }

  return NextResponse.json({ opportunities: data ?? [] }, { status: 200 });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = citationOpportunityActionSchema.safeParse(body);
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

  const { supabase, organization, website } = access.ctx;

  try {
    const result = await generateAndPersistCitationOpportunities({
      supabase,
      organizationId: organization.id,
      websiteId: website.id,
      domain: website.domain,
      businessName: website.business_name,
    });

    const { data: allRows } = await supabase
      .from('ai_citation_opportunities')
      .select('*')
      .eq('website_id', website.id)
      .order('created_at', { ascending: false })
      .limit(50);

    return NextResponse.json(
      {
        ok: true,
        generated: result.generated,
        opportunities: allRows ?? result.opportunities,
      },
      { status: 200 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed generating citation opportunities.' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = citationOpportunityActionSchema.safeParse(body);
  if (!parsed.success || !parsed.data.opportunityId || !parsed.data.status) {
    return NextResponse.json(
      { error: 'Valid websiteId, opportunityId, and status are required.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  const { data, error } = await access.ctx.supabase
    .from('ai_citation_opportunities')
    .update({ status: parsed.data.status })
    .eq('id', parsed.data.opportunityId)
    .eq('website_id', access.ctx.website.id)
    .select('*')
    .single();

  if (error || !data) {
    return NextResponse.json({ error: 'Citation opportunity not found or update failed.' }, { status: 404 });
  }

  return NextResponse.json({ opportunity: data }, { status: 200 });
}
