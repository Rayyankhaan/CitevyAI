import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createContentBriefSchema } from '@/src/lib/validation/schemas';
import { aiErrorToResponse } from '@/src/server/ai/httpError';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { generateAndSaveContentBrief, listContentBriefs } from '@/src/server/content/contentBriefService';

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  try {
    const briefs = await listContentBriefs(access.ctx.supabase, websiteId);
    return NextResponse.json({ briefs }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed loading content briefs.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = createContentBriefSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid content brief payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const access = await requireWebsiteAccess({
    websiteId: d.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  try {
    const result = await generateAndSaveContentBrief({
      supabase: access.ctx.supabase,
      organizationId: access.ctx.organization.id,
      websiteId: access.ctx.website.id,
      userId: access.ctx.user.id,
      planId: access.ctx.organization.plan_id,
      promptsLimit: access.ctx.organization.prompts_limit,
      primaryKeyword: d.primaryKeyword,
      secondaryKeywords: d.secondaryKeywords,
      searchIntent: d.searchIntent,
      targetUrl: d.targetUrl,
      topicTitle: d.topicTitle,
      targetWordCount: d.targetWordCount,
      strategyPlanId: d.strategyPlanId,
      campaignId: d.campaignId,
      useAiEnrichment: d.useAiEnrichment,
      providerId: d.provider,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return aiErrorToResponse(err);
  }
}
