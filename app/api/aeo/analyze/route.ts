import { NextRequest, NextResponse } from 'next/server';
import { websiteAiActionSchema } from '@/src/lib/validation/schemas';
import { runAeoAnalysis } from '@/src/server/aeo/aeoAnalyzer';
import { aiErrorToResponse } from '@/src/server/ai/httpError';
import { checkAndConsumeOrgAiRateLimit } from '@/src/server/ai/pricingAndLimiter';
import { requireWebsiteAccess } from '@/src/server/authContext';

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = websiteAiActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid AEO analysis payload.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'editor'],
  });
  if (!access.ok) return access.response;

  const { supabase, organization, website } = access.ctx;
  const rate = checkAndConsumeOrgAiRateLimit(organization.id);
  if (!rate.allowed) {
    return NextResponse.json({ error: 'AI rate limit reached. Retry shortly.' }, { status: 429 });
  }

  try {
    const res = await runAeoAnalysis({
      supabase,
      organizationId: organization.id,
      websiteId: website.id,
      domain: website.domain,
      businessName: website.business_name,
      industry: website.industry,
      providerId: parsed.data.provider,
    });
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return aiErrorToResponse(err);
  }
}
