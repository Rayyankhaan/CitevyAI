import { NextRequest, NextResponse } from 'next/server';
import { contentGenerateSchema } from '@/src/lib/validation/schemas';
import { aiErrorToResponse } from '@/src/server/ai/httpError';
import { checkAndConsumeOrgAiRateLimit } from '@/src/server/ai/pricingAndLimiter';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { generateAndSaveContentDraft } from '@/src/server/content/contentService';

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = contentGenerateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid content generation payload.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  const { supabase, user, organization, website } = access.ctx;
  const rate = checkAndConsumeOrgAiRateLimit(organization.id);
  if (!rate.allowed) {
    return NextResponse.json({ error: 'AI rate limit reached. Retry shortly.' }, { status: 429 });
  }

  try {
    const res = await generateAndSaveContentDraft({
      supabase,
      organizationId: organization.id,
      websiteId: website.id,
      userId: user.id,
      planId: organization.plan_id,
      promptsLimit: organization.prompts_limit,
      domain: website.domain,
      businessName: website.business_name,
      industry: website.industry,
      topic: parsed.data.topic,
      format: parsed.data.format,
      targetUrl: parsed.data.targetUrl,
      targetKeyword: parsed.data.targetKeyword,
      searchIntent: parsed.data.searchIntent,
      instructions: parsed.data.instructions,
      existingContent: parsed.data.existingContent,
      selectedSection: parsed.data.selectedSection,
      briefId: parsed.data.briefId,
      campaignId: parsed.data.campaignId,
      draftId: parsed.data.draftId,
      action: parsed.data.action,
      confirmOverwrite: parsed.data.confirmOverwrite,
      providerId: parsed.data.provider,
    });
    return NextResponse.json(res, { status: parsed.data.draftId ? 200 : 201 });
  } catch (err) {
    return aiErrorToResponse(err);
  }
}
