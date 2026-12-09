import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { sendOpportunityToStudioSchema } from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { sendCitationOpportunityToContentStudio } from '@/src/server/geo/citationOpportunityService';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Valid citation opportunity ID is required.' }, { status: 400 });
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

  const result = await sendCitationOpportunityToContentStudio({
    supabase,
    organizationId: organization.id,
    websiteId: website.id,
    userId: user.id,
    opportunityId: id,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json(
    {
      ok: true,
      draft: result.draft,
      opportunity: result.opportunity,
    },
    { status: 201 }
  );
}
