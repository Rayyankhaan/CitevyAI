import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { updateAutoPilotRuleSchema } from '@/src/lib/validation/schemas';
import { requireAuthenticatedSession, requireOrgAccess } from '@/src/server/authContext';
import { deleteAutoPilotRule, updateAutoPilotRule } from '@/src/server/autopilot/rulesEngine';

async function resolveRuleOrgAccess(ruleId: string, allowedRoles: ('owner' | 'admin' | 'manager' | 'editor')[]) {
  const sessionRes = await requireAuthenticatedSession();
  if (!sessionRes.ok) return { ok: false as const, response: sessionRes.response };

  const { data: rule } = await sessionRes.ctx.supabase
    .from('autopilot_rules')
    .select('id, organization_id, website_id')
    .eq('id', ruleId)
    .maybeSingle();

  if (!rule) {
    return {
      ok: false as const,
      response: NextResponse.json({ error: 'Automation rule not found.' }, { status: 404 }),
    };
  }

  const orgAccess = await requireOrgAccess({
    organizationId: String(rule.organization_id),
    allowedRoles,
  });
  if (!orgAccess.ok) return { ok: false as const, response: orgAccess.response };

  return { ok: true as const, ctx: orgAccess.ctx };
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid automation rule id.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = updateAutoPilotRuleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid rule update payload.' },
      { status: 400 }
    );
  }

  const access = await resolveRuleOrgAccess(id, ['owner', 'admin', 'manager', 'editor']);
  if (!access.ok) return access.response;

  const updated = await updateAutoPilotRule({
    supabase: access.ctx.supabase,
    organizationId: access.ctx.organization.id,
    ruleId: id,
    actorUserId: access.ctx.user.id,
    patch: parsed.data,
  });

  if (!updated) {
    return NextResponse.json({ error: 'Automation rule not found.' }, { status: 404 });
  }

  return NextResponse.json({ rule: updated }, { status: 200 });
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid automation rule id.' }, { status: 400 });
  }

  const access = await resolveRuleOrgAccess(id, ['owner', 'admin']);
  if (!access.ok) return access.response;

  const ok = await deleteAutoPilotRule({
    supabase: access.ctx.supabase,
    organizationId: access.ctx.organization.id,
    ruleId: id,
    actorUserId: access.ctx.user.id,
  });

  if (!ok) {
    return NextResponse.json({ error: 'Failed deleting automation rule.' }, { status: 404 });
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
