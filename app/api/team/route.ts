import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { resolveServerAppOrigin } from '@/src/lib/appUrl';
import { createSupabaseAdminClient } from '@/src/lib/supabase/server';
import { requireOrgAccess } from '@/src/server/authContext';
import { createTeamInvitation, listTeamAndInvitations } from '@/src/server/agency/teamService';

const inviteSchema = z.object({
  organizationId: z.string().uuid(),
  email: z.string().trim().email(),
  role: z.enum(['admin', 'manager', 'analyst', 'editor', 'viewer']),
});

const roleUpdateSchema = z.object({
  organizationId: z.string().uuid(),
  memberId: z.string().uuid(),
  role: z.enum(['admin', 'manager', 'analyst', 'editor', 'viewer']),
});

export async function GET(request: NextRequest) {
  const orgId = request.nextUrl.searchParams.get('organizationId') ?? '';
  if (!z.string().uuid().safeParse(orgId).success) {
    return NextResponse.json({ error: 'Valid organizationId query parameter is required.' }, { status: 400 });
  }

  const access = await requireOrgAccess({ organizationId: orgId });
  if (!access.ok) return access.response;

  const data = await listTeamAndInvitations({
    supabase: access.ctx.supabase,
    organizationId: orgId,
  });
  return NextResponse.json(data, { status: 200 });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = inviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid team invitation payload.' },
      { status: 400 }
    );
  }

  const access = await requireOrgAccess({
    organizationId: parsed.data.organizationId,
    allowedRoles: ['owner', 'admin', 'manager'],
  });
  if (!access.ok) return access.response;

  const res = await createTeamInvitation({
    supabase: access.ctx.supabase,
    organizationId: parsed.data.organizationId,
    organizationName: access.ctx.organization.name,
    planId: access.ctx.organization.plan_id,
    actorUserId: access.ctx.user.id,
    invitedEmail: parsed.data.email,
    role: parsed.data.role,
    appOrigin: resolveServerAppOrigin(request),
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.statusCode });
  }
  return NextResponse.json(res, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = roleUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid role update.' }, { status: 400 });
  }

  const access = await requireOrgAccess({
    organizationId: parsed.data.organizationId,
    allowedRoles: ['owner', 'admin'],
  });
  if (!access.ok) return access.response;

  const { data: targetMember } = await access.ctx.supabase
    .from('organization_members')
    .select('id, role')
    .eq('id', parsed.data.memberId)
    .eq('organization_id', parsed.data.organizationId)
    .maybeSingle();

  if (!targetMember) {
    return NextResponse.json({ error: 'Team member not found.' }, { status: 404 });
  }
  if (targetMember.role === 'owner') {
    return NextResponse.json({ error: 'Cannot demote the organization owner.' }, { status: 403 });
  }

  await access.ctx.supabase
    .from('organization_members')
    .update({ role: parsed.data.role })
    .eq('id', parsed.data.memberId)
    .eq('organization_id', parsed.data.organizationId);

  return NextResponse.json({ ok: true }, { status: 200 });
}

export async function DELETE(request: NextRequest) {
  const orgId = request.nextUrl.searchParams.get('organizationId') ?? '';
  const inviteId = request.nextUrl.searchParams.get('invitationId') ?? '';
  if (!z.string().uuid().safeParse(orgId).success || !z.string().uuid().safeParse(inviteId).success) {
    return NextResponse.json({ error: 'Valid organizationId and invitationId are required.' }, { status: 400 });
  }

  const access = await requireOrgAccess({
    organizationId: orgId,
    allowedRoles: ['owner', 'admin', 'manager'],
  });
  if (!access.ok) return access.response;

  const inviteDb = createSupabaseAdminClient() ?? access.ctx.supabase;
  const { error } = await inviteDb
    .from('team_invitations')
    .update({ status: 'revoked' })
    .eq('id', inviteId)
    .eq('organization_id', orgId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
