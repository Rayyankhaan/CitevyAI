import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { killSwitchMutationSchema } from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import {
  getKillSwitchState,
  setKillSwitchState,
} from '@/src/server/autopilot/safetyService';

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  const killSwitchState = await getKillSwitchState(
    access.ctx.supabase,
    access.ctx.organization.id,
    access.ctx.website.id
  );

  return NextResponse.json({ killSwitchState }, { status: 200 });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = killSwitchMutationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid kill-switch payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  if (!d.websiteId) {
    return NextResponse.json({ error: 'websiteId is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({
    websiteId: d.websiteId,
    allowedRoles: ['owner', 'admin'],
  });
  if (!access.ok) return access.response;

  try {
    const res = await setKillSwitchState({
      supabase: access.ctx.supabase,
      organizationId: access.ctx.organization.id,
      websiteId: access.ctx.website.id,
      actorUserId: access.ctx.user.id,
      scope: d.scope,
      active: d.active,
      reason: d.reason,
    });
    return NextResponse.json(res, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed updating Global Kill Switch.' },
      { status: 500 }
    );
  }
}
