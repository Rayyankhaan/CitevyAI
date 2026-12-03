import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { websiteAiActionSchema } from '@/src/lib/validation/schemas';
import { aiErrorToResponse } from '@/src/server/ai/httpError';
import { checkAndConsumeOrgAiRateLimit } from '@/src/server/ai/pricingAndLimiter';
import { generateAioRecommendations, listAllRecommendations } from '@/src/server/aio/aioEngine';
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
    const recommendations = await listAllRecommendations(
      access.ctx.supabase,
      parsed.data.websiteId
    );
    return NextResponse.json({ recommendations }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed loading AIO recommendations.' },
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

  const parsed = websiteAiActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid AIO synthesis payload.' },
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
    const res = await generateAioRecommendations({
      supabase,
      organizationId: organization.id,
      websiteId: website.id,
      domain: website.domain,
      businessName: website.business_name,
      providerId: parsed.data.provider,
    });
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return aiErrorToResponse(err);
  }
}
