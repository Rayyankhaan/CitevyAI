import { NextRequest, NextResponse } from 'next/server';
import {
  authenticatePublicApiRequest,
  logPublicApiResponse,
} from '@/src/server/publicApi/apiKeyService';

export async function GET(request: NextRequest) {
  const auth = await authenticatePublicApiRequest(request, 'read:content');
  if (!auth.ok) return auth.response;

  const websiteId = request.nextUrl.searchParams.get('websiteId');
  let query = auth.ctx.adminClient
    .from('content_drafts')
    .select('id, website_id, title, format, target_url, status, aeo_score, word_count, created_at')
    .eq('organization_id', auth.ctx.organizationId)
    .order('created_at', { ascending: false })
    .limit(30);

  if (websiteId) query = query.eq('website_id', websiteId);
  const { data } = await query;

  await logPublicApiResponse({ ctx: auth.ctx, request, statusCode: 200 });
  return NextResponse.json({ data: data ?? [], organizationId: auth.ctx.organizationId }, { status: 200 });
}
