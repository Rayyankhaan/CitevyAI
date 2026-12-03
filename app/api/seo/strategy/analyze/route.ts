import { NextRequest, NextResponse } from 'next/server';
import { strategyAnalyzeSchema } from '@/src/lib/validation/schemas';
import { aiErrorToResponse } from '@/src/server/ai/httpError';
import { checkAndConsumeOrgAiRateLimit } from '@/src/server/ai/pricingAndLimiter';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { runSeoStrategyAnalysis } from '@/src/server/strategy/strategyService';

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = strategyAnalyzeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid SEO strategy analysis payload.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'editor'],
  });
  if (!access.ok) return access.response;

  const { supabase, user, organization, website } = access.ctx;

  if (parsed.data.useAiSuggestions) {
    const rate = checkAndConsumeOrgAiRateLimit(organization.id);
    if (!rate.allowed) {
      return NextResponse.json({ error: 'AI rate limit reached. Retry shortly.' }, { status: 429 });
    }
  }

  try {
    const workspace = await runSeoStrategyAnalysis({
      supabase,
      organizationId: organization.id,
      websiteId: website.id,
      userId: user.id,
      domain: website.domain,
      businessName: website.business_name,
      industry: website.industry,
      useAiSuggestions: parsed.data.useAiSuggestions,
      providerId: parsed.data.provider,
    });
    return NextResponse.json(workspace, { status: 200 });
  } catch (err) {
    return aiErrorToResponse(err);
  }
}
