import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { updateAutoPilotSafetySchema } from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import {
  getKillSwitchState,
  getOrInitSafetyPolicy,
  updateSafetyPolicy,
} from '@/src/server/autopilot/safetyService';

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  const [policy, killSwitchState] = await Promise.all([
    getOrInitSafetyPolicy(access.ctx.supabase, access.ctx.organization.id, access.ctx.website.id),
    getKillSwitchState(access.ctx.supabase, access.ctx.organization.id, access.ctx.website.id),
  ]);
  return NextResponse.json({ safetyPolicy: policy, killSwitchState }, { status: 200 });
}

export async function PATCH(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = updateAutoPilotSafetySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid safety policy payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const access = await requireWebsiteAccess({
    websiteId: d.websiteId,
    allowedRoles: ['owner', 'admin'],
  });
  if (!access.ok) return access.response;

  try {
    const policy = await updateSafetyPolicy({
      supabase: access.ctx.supabase,
      organizationId: access.ctx.organization.id,
      websiteId: access.ctx.website.id,
      actorUserId: access.ctx.user.id,
      emergencyStopActive: d.emergencyStopActive,
      emergencyStopReason: d.emergencyStopReason,
      automationEnabled: d.automationEnabled,
      monitoredEngines: d.monitoredEngines,
      monitoringFrequency: d.monitoringFrequency,
      autoCreateRecommendations: d.autoCreateRecommendations,
      autoCreateBriefs: d.autoCreateBriefs,
      autoScheduleApprovedContent: d.autoScheduleApprovedContent,
      requireApproval: d.requireApproval,
      minApproverRole: d.minApproverRole,
      minConfidence: d.minConfidence,
      maxDailyExecutions: d.maxDailyExecutions,
      allowedActionTypes: d.allowedActionTypes,
      blockedActionTypes: d.blockedActionTypes,
      allowedUrlPrefixes: d.allowedUrlPrefixes,
      blockOverlappingChanges: d.blockOverlappingChanges,
      requireSafeSnapshotForRollback: d.requireSafeSnapshotForRollback,
    });
    const killSwitchState = await getKillSwitchState(
      access.ctx.supabase,
      access.ctx.organization.id,
      access.ctx.website.id
    );
    return NextResponse.json({ safetyPolicy: policy, killSwitchState }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed updating AutoPilot safety policy.' },
      { status: 500 }
    );
  }
}
