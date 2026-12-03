import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { updateLandingRecSchema } from '@/src/lib/validation/schemas';
import { requireAuthenticatedSession, requireWebsiteAccess } from '@/src/server/authContext';

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  const { supabase } = access.ctx;
  const [auditsRes, recsRes, draftsRes, gscRes] = await Promise.all([
    supabase
      .from('landing_page_audits')
      .select('*')
      .eq('website_id', websiteId)
      .order('created_at', { ascending: false })
      .limit(20),
    supabase
      .from('landing_page_recommendations')
      .select('*')
      .eq('website_id', websiteId)
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('content_drafts')
      .select('*')
      .eq('website_id', websiteId)
      .eq('format', 'Landing Page Optimization')
      .order('updated_at', { ascending: false })
      .limit(25),
    supabase
      .from('integrations')
      .select('status, account_detail, last_synced_at')
      .eq('website_id', websiteId)
      .eq('provider', 'gsc')
      .maybeSingle(),
  ]);

  if (auditsRes.error) {
    return NextResponse.json({ error: 'Failed loading landing page audits.' }, { status: 500 });
  }

  return NextResponse.json(
    {
      audits: auditsRes.data ?? [],
      recommendations: recsRes.data ?? [],
      drafts: draftsRes.data ?? [],
      gscConnected: gscRes.data?.status === 'connected',
      gscDetail: gscRes.data?.account_detail ?? null,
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

  const parsed = updateLandingRecSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid recommendation update payload.' },
      { status: 400 }
    );
  }

  const sessionRes = await requireAuthenticatedSession();
  if (!sessionRes.ok) return sessionRes.response;

  const { supabase, user } = sessionRes.ctx;
  const { data: rec } = await supabase
    .from('landing_page_recommendations')
    .select('id, organization_id')
    .eq('id', parsed.data.recommendationId)
    .maybeSingle();

  if (!rec) {
    return NextResponse.json({ error: 'Recommendation not found or access denied.' }, { status: 404 });
  }

  const { data: member } = await supabase
    .from('organization_members')
    .select('role')
    .eq('organization_id', rec.organization_id)
    .eq('user_id', user.id)
    .eq('status', 'active')
    .maybeSingle();

  if (!member || !['owner', 'admin', 'editor'].includes(String(member.role))) {
    return NextResponse.json({ error: 'Insufficient role permissions.' }, { status: 403 });
  }

  const { data: updated, error } = await supabase
    .from('landing_page_recommendations')
    .update({ status: parsed.data.status })
    .eq('id', parsed.data.recommendationId)
    .select('*')
    .single();

  if (error || !updated) {
    return NextResponse.json({ error: 'Failed updating recommendation status.' }, { status: 500 });
  }

  return NextResponse.json({ recommendation: updated }, { status: 200 });
}
