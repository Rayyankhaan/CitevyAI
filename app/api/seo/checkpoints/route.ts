import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createSeoCheckpointSchema } from '@/src/lib/validation/schemas';
import { aiErrorToResponse } from '@/src/server/ai/httpError';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { createCheckpoint, listCheckpoints } from '@/src/server/checkpoints/checkpointService';

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  try {
    const data = await listCheckpoints(access.ctx.supabase, websiteId);
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return aiErrorToResponse(err);
  }
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = createSeoCheckpointSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid SEO change checkpoint payload.' },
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

  try {
    const result = await createCheckpoint({
      supabase,
      organizationId: organization.id,
      websiteId: website.id,
      userId: user.id,
      pageMapId: d.pageMapId,
      draftId: d.draftId,
      affectedUrl: d.affectedUrl,
      changeType: d.changeType,
      originalValue: d.originalValue,
      proposedValue: d.proposedValue,
      reason: d.reason,
      evidence: d.evidence,
      expectedOutcome: d.expectedOutcome,
      redirectPlan: d.redirectPlan,
      measurementMetric: d.measurementMetric,
      rollbackCondition: d.rollbackCondition,
      baselineClicks14d: d.baselineClicks14d,
      baselineImpressions14d: d.baselineImpressions14d,
      baselineAvgPosition: d.baselineAvgPosition,
      stageInAutopilot: d.stageInAutopilot,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return aiErrorToResponse(err);
  }
}
