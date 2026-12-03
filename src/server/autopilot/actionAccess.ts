import type { SupabaseClient, User } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { requireAuthenticatedSession, type OrgRole } from '@/src/server/authContext';

export async function requireAutoPilotActionAccess(params: {
  actionId: string;
  allowedRoles?: OrgRole[];
}): Promise<
  | {
      ok: true;
      ctx: {
        supabase: SupabaseClient;
        user: User;
        organizationId: string;
        websiteId: string;
        role: OrgRole;
      };
    }
  | { ok: false; response: NextResponse }
> {
  const sessionRes = await requireAuthenticatedSession();
  if (!sessionRes.ok) return sessionRes;

  const { supabase, user } = sessionRes.ctx;
  const allowedRoles = params.allowedRoles ?? ['owner', 'admin', 'editor', 'viewer'];

  const { data: action, error: actErr } = await supabase
    .from('autopilot_actions')
    .select('id, organization_id, website_id')
    .eq('id', params.actionId)
    .maybeSingle();

  if (actErr) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Failed loading AutoPilot action.' }, { status: 500 }),
    };
  }

  if (!action) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'AutoPilot action not found or access denied.' }, { status: 404 }),
    };
  }

  const { data: membership, error: memErr } = await supabase
    .from('organization_members')
    .select('role')
    .eq('organization_id', action.organization_id)
    .eq('user_id', user.id)
    .eq('status', 'active')
    .maybeSingle();

  if (memErr || !membership) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Organization membership could not be verified.' }, { status: 403 }),
    };
  }

  const role = membership.role as OrgRole;
  if (!allowedRoles.includes(role)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Insufficient role permissions for this AutoPilot operation.' },
        { status: 403 }
      ),
    };
  }

  return {
    ok: true,
    ctx: {
      supabase,
      user,
      organizationId: String(action.organization_id),
      websiteId: String(action.website_id),
      role,
    },
  };
}
