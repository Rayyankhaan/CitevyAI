import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { contentStrategyRequestSchema } from '@/src/lib/validation/schemas';
import { aiErrorToResponse } from '@/src/server/ai/httpError';
import { requireWebsiteAccess } from '@/src/server/authContext';
import {
  generateAndPersistContentStrategy,
  listContentStrategyPlans,
} from '@/src/server/content/contentStrategyService';

const patchStrategySchema = z.object({
  websiteId: z.string().uuid(),
  planId: z.string().uuid(),
  status: z.enum(['proposed', 'brief_created', 'scheduled', 'in_progress', 'completed', 'dismissed']),
});

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  try {
    const recommendations = await listContentStrategyPlans(access.ctx.supabase, websiteId);
    return NextResponse.json({ recommendations }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed loading content strategy plans.' },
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

  const parsed = contentStrategyRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid content strategy payload.' },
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
    const res = await generateAndPersistContentStrategy({
      supabase: access.ctx.supabase,
      organizationId: access.ctx.organization.id,
      websiteId: access.ctx.website.id,
      userId: access.ctx.user.id,
      planId: access.ctx.organization.plan_id,
      promptsLimit: access.ctx.organization.prompts_limit,
      useAiEnrichment: d.useAiEnrichment,
      providerId: d.provider,
      maxRecommendations: d.maxRecommendations,
    });
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return aiErrorToResponse(err);
  }
}

export async function PATCH(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = patchStrategySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid strategy status update.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  const { data: updated, error } = await access.ctx.supabase
    .from('content_strategy_plans')
    .update({ status: parsed.data.status })
    .eq('id', parsed.data.planId)
    .eq('website_id', parsed.data.websiteId)
    .select('*')
    .maybeSingle();

  if (error || !updated) {
    return NextResponse.json({ error: 'Strategy recommendation not found.' }, { status: 404 });
  }
  return NextResponse.json({ recommendation: updated }, { status: 200 });
}
