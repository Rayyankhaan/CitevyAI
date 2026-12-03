import { NextRequest, NextResponse } from 'next/server';
import { landingAuditRequestSchema } from '@/src/lib/validation/schemas';
import { aiErrorToResponse } from '@/src/server/ai/httpError';
import { checkAndConsumeOrgAiRateLimit } from '@/src/server/ai/pricingAndLimiter';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { runLandingPageAudit } from '@/src/server/landing/landingService';

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = landingAuditRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid landing page audit payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const access = await requireWebsiteAccess({
    websiteId: d.websiteId,
    allowedRoles: ['owner', 'admin', 'editor'],
  });
  if (!access.ok) return access.response;

  const { supabase, user, organization, website } = access.ctx;

  if (d.useAiEnrichment) {
    const rate = checkAndConsumeOrgAiRateLimit(organization.id);
    if (!rate.allowed) {
      return NextResponse.json({ error: 'AI rate limit reached. Retry shortly.' }, { status: 429 });
    }
  }

  try {
    const result = await runLandingPageAudit({
      supabase,
      organizationId: organization.id,
      websiteId: website.id,
      userId: user.id,
      domain: website.domain,
      businessName: website.business_name,
      industry: website.industry,
      pageUrl: d.pageUrl,
      audience: d.audience,
      offer: d.offer,
      conversionGoal: d.conversionGoal,
      trafficSource: d.trafficSource,
      brandVoice: d.brandVoice,
      fetchLiveIfMissing: d.fetchLiveIfMissing,
      useAiEnrichment: d.useAiEnrichment,
      providerId: d.provider,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return aiErrorToResponse(err);
  }
}
