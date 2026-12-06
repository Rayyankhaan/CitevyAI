import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseAdminClient } from '@/src/lib/supabase/server';
import { sendTransactionalEmail } from '@/src/server/notifications/notificationService';
import { consumeOrgQuota } from '@/src/server/usage/quotaService';
import type { CommercialOrgRole, DisplayOrgRole, TeamInvitationItem, TeamMember } from '@/src/types/rankpilot';

export function toDisplayRole(role: string): DisplayOrgRole {
  switch (role) {
    case 'owner':
      return 'Owner';
    case 'admin':
      return 'Admin';
    case 'manager':
      return 'Manager';
    case 'analyst':
      return 'Analyst';
    case 'editor':
      return 'Editor';
    default:
      return 'Viewer';
  }
}

export function hashInviteToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export async function listTeamAndInvitations(params: {
  supabase: SupabaseClient;
  organizationId: string;
}): Promise<{ members: TeamMember[]; invitations: TeamInvitationItem[] }> {
  const [{ data: memberRows }, { data: inviteRows }] = await Promise.all([
    params.supabase
      .from('organization_members')
      .select('id, user_id, role, status, last_active_at, created_at, profiles(full_name, email)')
      .eq('organization_id', params.organizationId)
      .order('created_at', { ascending: true }),
    params.supabase
      .from('team_invitations')
      .select('id, invited_email, role, status, expires_at, created_at')
      .eq('organization_id', params.organizationId)
      .order('created_at', { ascending: false })
      .limit(25),
  ]);

  const members: TeamMember[] = (memberRows ?? []).map((row) => {
    const prof = (Array.isArray(row.profiles) ? row.profiles[0] : row.profiles) as {
      full_name?: string;
      email?: string;
    } | null;
    const email = prof?.email ?? 'member@workspace';
    const name = prof?.full_name || email.split('@')[0] || 'Workspace Member';
    return {
      id: String(row.id),
      userId: String(row.user_id),
      name,
      email,
      role: toDisplayRole(String(row.role)),
      status: row.status === 'invited' ? 'Invited' : 'Active',
      lastActive: row.last_active_at
        ? `Last active ${String(row.last_active_at).slice(0, 10)}`
        : row.created_at
        ? `Joined ${String(row.created_at).slice(0, 10)}`
        : 'Active',
    };
  });

  return {
    members,
    invitations: (inviteRows ?? []) as TeamInvitationItem[],
  };
}

export async function createTeamInvitation(params: {
  supabase: SupabaseClient;
  organizationId: string;
  organizationName: string;
  planId: string;
  actorUserId: string;
  invitedEmail: string;
  role: Exclude<CommercialOrgRole, 'owner'>;
  appOrigin: string;
}): Promise<
  | { ok: true; invitationId: string; inviteLink: string; emailStatus: string }
  | { ok: false; statusCode: number; error: string }
> {
  const quota = await consumeOrgQuota({
    supabase: params.supabase,
    organizationId: params.organizationId,
    metric: 'team_members',
    units: 1,
    planId: params.planId,
    actorUserId: params.actorUserId,
    sourceRoute: '/api/team',
    allowOverageOverride: false,
  });

  if (!quota.allowed) {
    return {
      ok: false,
      statusCode: 429,
      error: `Team seat limit reached (${quota.used}/${quota.limit}). Upgrade your plan to invite more teammates.`,
    };
  }

  const rawToken = `cvy_inv_${crypto.randomBytes(24).toString('base64url')}`;
  const tokenHash = hashInviteToken(rawToken);
  const expiresAt = new Date(Date.now() + 7 * 86_400_000).toISOString();

  const inviteDb = createSupabaseAdminClient() ?? params.supabase;
  const { data: inviteRow, error } = await inviteDb
    .from('team_invitations')
    .insert({
      organization_id: params.organizationId,
      invited_email: params.invitedEmail.trim().toLowerCase(),
      role: params.role,
      token_hash: tokenHash,
      invited_by: params.actorUserId,
      status: 'pending',
      expires_at: expiresAt,
    })
    .select('id')
    .single();

  if (error || !inviteRow) {
    return { ok: false, statusCode: 500, error: error?.message ?? 'Failed to create team invitation.' };
  }

  const inviteLink = `${params.appOrigin}/dashboard?section=agency&inviteToken=${encodeURIComponent(rawToken)}`;
  const emailRes = await sendTransactionalEmail({
    supabase: params.supabase,
    organizationId: params.organizationId,
    to: params.invitedEmail.trim().toLowerCase(),
    subject: `You've been invited to ${params.organizationName} on Citevy AI`,
    category: 'team_invitation',
    textBody: `Join ${params.organizationName} as ${params.role}: ${inviteLink}`,
  });

  return {
    ok: true,
    invitationId: String(inviteRow.id),
    inviteLink,
    emailStatus: emailRes.status,
  };
}
