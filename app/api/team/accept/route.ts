import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createSupabaseAdminClient } from '@/src/lib/supabase/server';
import { requireAuthenticatedSession } from '@/src/server/authContext';
import { hashInviteToken } from '@/src/server/agency/teamService';

const acceptSchema = z.object({
  token: z.string().min(10),
});

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = acceptSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Valid invitation token is required.' }, { status: 400 });
  }

  const session = await requireAuthenticatedSession();
  if (!session.ok) return session.response;

  const adminClient = createSupabaseAdminClient();
  if (!adminClient) {
    return NextResponse.json({ error: 'Service role client unavailable.' }, { status: 503 });
  }

  const tokenHash = hashInviteToken(parsed.data.token.trim());
  const { data: invite } = await adminClient
    .from('team_invitations')
    .select('*')
    .eq('token_hash', tokenHash)
    .maybeSingle();

  if (!invite || invite.status !== 'pending') {
    return NextResponse.json({ error: 'Invitation token is invalid or no longer active.' }, { status: 404 });
  }

  if (Date.parse(String(invite.expires_at)) <= Date.now()) {
    await adminClient.from('team_invitations').update({ status: 'expired' }).eq('id', invite.id);
    return NextResponse.json({ error: 'Invitation token has expired.' }, { status: 410 });
  }

  const userEmail = (session.ctx.user.email ?? '').trim().toLowerCase();
  if (userEmail !== String(invite.invited_email).trim().toLowerCase()) {
    return NextResponse.json(
      { error: `This invitation was issued for ${invite.invited_email}. Sign in with that email address to accept.` },
      { status: 403 }
    );
  }

  await adminClient.from('organization_members').upsert(
    {
      organization_id: invite.organization_id,
      user_id: session.ctx.user.id,
      invited_email: userEmail,
      role: invite.role,
      status: 'active',
      last_active_at: new Date().toISOString(),
    },
    { onConflict: 'organization_id,invited_email' }
  );

  await adminClient
    .from('team_invitations')
    .update({ status: 'accepted', accepted_at: new Date().toISOString() })
    .eq('id', invite.id);

  return NextResponse.json({ ok: true, organizationId: invite.organization_id, role: invite.role }, { status: 200 });
}
