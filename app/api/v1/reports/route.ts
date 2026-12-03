import { NextRequest, NextResponse } from 'next/server';
import {
  authenticatePublicApiRequest,
  logPublicApiResponse,
} from '@/src/server/publicApi/apiKeyService';

export async function GET(request: NextRequest) {
  const auth = await authenticatePublicApiRequest(request, 'read:reports');
  if (!auth.ok) return auth.response;

  const websiteId = request.nextUrl.searchParams.get('websiteId');
  let query = auth.ctx.adminClient
    .from('generated_reports')
    .select('id, website_id, title, date_range_start, date_range_end, white_label_brand, created_at')
    .eq('organization_id', auth.ctx.organizationId)
    .order('created_at', { ascending: false })
    .limit(25);

  if (websiteId) query = query.eq('website_id', websiteId);
  const { data } = await query;

  await logPublicApiResponse({ ctx: auth.ctx, request, statusCode: 200 });
  return NextResponse.json({ data: data ?? [], organizationId: auth.ctx.organizationId }, { status: 200 });
}
