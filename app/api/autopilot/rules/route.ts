import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createAutoPilotRuleSchema } from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import {
  AUTOPILOT_RULE_TEMPLATES,
  createAutoPilotRule,
  listAutoPilotRules,
} from '@/src/server/autopilot/rulesEngine';

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  const rules = await listAutoPilotRules(
    access.ctx.supabase,
    access.ctx.organization.id,
    access.ctx.website.id
  );

  return NextResponse.json(
    { rules, templates: AUTOPILOT_RULE_TEMPLATES },
    { status: 200 }
  );
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = createAutoPilotRuleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid automation rule payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  if (!d.websiteId) {
    return NextResponse.json({ error: 'websiteId is required when creating an automation rule.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({
    websiteId: d.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  try {
    const rule = await createAutoPilotRule({
      supabase: access.ctx.supabase,
      organizationId: access.ctx.organization.id,
      websiteId: access.ctx.website.id,
      actorUserId: access.ctx.user.id,
      name: d.name,
      description: d.description,
      templateKey: d.templateKey ?? null,
      engineScope: d.engineScope,
      triggerType: d.triggerType,
      triggerConfig: d.triggerConfig,
      actions: d.actions,
      conditions: d.conditions,
      frequency: d.frequency,
      priority: d.priority,
      requiresApproval: d.requiresApproval,
      maxExecutionsPerDay: d.maxExecutionsPerDay,
      cooldownMinutes: d.cooldownMinutes,
      status: d.status,
    });

    return NextResponse.json({ rule }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed creating automation rule.' },
      { status: 500 }
    );
  }
}
