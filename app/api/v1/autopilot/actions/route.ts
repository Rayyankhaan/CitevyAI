import { NextRequest, NextResponse } from 'next/server';
import {
  authenticatePublicApiRequest,
  logPublicApiResponse,
} from '@/src/server/publicApi/apiKeyService';

export async function GET(request: NextRequest) {
  const auth = await authenticatePublicApiRequest(request, 'read:autopilot');
  if (!auth.ok) return auth.response;

  const websiteId = request.nextUrl.searchParams.get('websiteId');
  let query = auth.ctx.adminClient
    .from('autopilot_actions')
    .select('id, website_id, action_code, title, lifecycle_state, action_type, target_url, verified_at, created_at')
    .eq('organization_id', auth.ctx.organizationId)
    .order('created_at', { ascending: false })
    .limit(30);

  if (websiteId) query = query.eq('website_id', websiteId);
  const { data } = await query;

  await logPublicApiResponse({ ctx: auth.ctx, request, statusCode: 200 });
  return NextResponse.json({ data: data ?? [], organizationId: auth.ctx.organizationId }, { status: 200 });
}
