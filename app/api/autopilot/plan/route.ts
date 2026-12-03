import { NextRequest, NextResponse } from 'next/server';
import { autopilotPlanRequestSchema } from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { runAutoPilotPlanner } from '@/src/server/autopilot/plannerService';

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = autopilotPlanRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid planner request payload.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'editor'],
  });
  if (!access.ok) return access.response;

  try {
    const result = await runAutoPilotPlanner({
      supabase: access.ctx.supabase,
      organizationId: access.ctx.organization.id,
      websiteId: access.ctx.website.id,
      domain: access.ctx.website.domain,
      actorUserId: access.ctx.user.id,
      maxActions: parsed.data.maxActions,
      includeSources: parsed.data.includeSources,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed running AutoPilot planner.' },
      { status: 500 }
    );
  }
}
