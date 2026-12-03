import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { listAeoOpportunities } from '@/src/server/aeo/aeoAnalyzer';
import { requireWebsiteAccess } from '@/src/server/authContext';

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
    const res = await listAeoOpportunities(access.ctx.supabase, parsed.data.websiteId);
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed loading AEO opportunities.' },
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

  const parsed = z
    .object({
      websiteId: z.string().uuid(),
      opportunityId: z.string().uuid(),
      status: z.enum(['open', 'drafted', 'dismissed']),
    })
    .safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid AEO status update.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'editor'],
  });
  if (!access.ok) return access.response;

  const { data, error } = await access.ctx.supabase
    .from('aeo_opportunities')
    .update({ status: parsed.data.status })
    .eq('id', parsed.data.opportunityId)
    .eq('website_id', access.ctx.website.id)
    .select('*')
    .single();

  if (error || !data) {
    return NextResponse.json({ error: 'AEO opportunity not found.' }, { status: 404 });
  }

  return NextResponse.json({ opportunity: data }, { status: 200 });
}
