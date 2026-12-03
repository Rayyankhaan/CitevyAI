import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createAutoPilotActionSchema } from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import {
  listAutoPilotWorkspace,
  stageAutoPilotAction,
} from '@/src/server/autopilot/executionService';

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  try {
    const data = await listAutoPilotWorkspace(
      access.ctx.supabase,
      access.ctx.organization.id,
      access.ctx.website.id
    );
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed loading AutoPilot workspace.' },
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

  const parsed = createAutoPilotActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid AutoPilot action payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const access = await requireWebsiteAccess({
    websiteId: d.websiteId,
    allowedRoles: ['owner', 'admin', 'editor'],
  });
  if (!access.ok) return access.response;

  try {
    const action = await stageAutoPilotAction({
      supabase: access.ctx.supabase,
      organizationId: access.ctx.organization.id,
      websiteId: access.ctx.website.id,
      domain: access.ctx.website.domain,
      actorUserId: access.ctx.user.id,
      actionType: d.actionType,
      title: d.title,
      inspectorTitle: d.inspectorTitle,
      description: d.description,
      category: d.category,
      impact: d.impact,
      confidence: d.confidence,
      targetUrl: d.targetUrl,
      adapterProvider: d.adapterProvider,
      evidence: d.evidence,
      previousSnapshot: d.previousSnapshot,
      proposedPayload: d.proposedPayload,
      diffLines: d.diffLines,
      initialState: d.initialState,
      idempotencyKey: d.idempotencyKey,
      expiresInDays: d.expiresInDays,
    });
    return NextResponse.json({ action }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed staging AutoPilot action.' },
      { status: 500 }
    );
  }
}
