import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { getPublicEnv, isSupabasePublicConfigured } from '@/src/lib/env';
import { createSupabaseServerClient } from '@/src/lib/supabase/server';

export type OrgRole = 'owner' | 'admin' | 'editor' | 'viewer';

export interface AuthSessionResult {
  supabase: SupabaseClient;
  user: User;
  accessToken: string | null;
}

export interface WebsiteAccessContext extends AuthSessionResult {
  website: {
    id: string;
    organization_id: string;
    domain: string;
    business_name: string;
    industry: string;
  };
  organization: {
    id: string;
    name: string;
    plan_id: string;
    pages_limit: number;
    prompts_limit: number;
  };
  role: OrgRole;
}

export function createUserScopedTokenClient(accessToken: string): SupabaseClient | null {
  const pub = getPublicEnv();
  if (!pub.NEXT_PUBLIC_SUPABASE_URL || !pub.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return null;
  }
  return createClient(pub.NEXT_PUBLIC_SUPABASE_URL, pub.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export async function requireAuthenticatedSession(): Promise<
  { ok: true; ctx: AuthSessionResult } | { ok: false; response: NextResponse }
> {
  if (!isSupabasePublicConfigured()) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Supabase is not configured. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.' },
        { status: 503 }
      ),
    };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Unable to initialize database client.' }, { status: 503 }),
    };
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Authentication required.' }, { status: 401 }),
    };
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();

  return {
    ok: true,
    ctx: {
      supabase,
      user,
      accessToken: session?.access_token ?? null,
    },
  };
}

export async function requireWebsiteAccess(params: {
  websiteId: string;
  allowedRoles?: OrgRole[];
}): Promise<{ ok: true; ctx: WebsiteAccessContext } | { ok: false; response: NextResponse }> {
  const sessionRes = await requireAuthenticatedSession();
  if (!sessionRes.ok) return sessionRes;

  const { supabase, user, accessToken } = sessionRes.ctx;
  const allowedRoles = params.allowedRoles ?? ['owner', 'admin', 'editor', 'viewer'];

  // RLS on websites ensures caller is a member of the owning organization
  const { data: website, error: siteErr } = await supabase
    .from('websites')
    .select('id, organization_id, domain, business_name, industry')
    .eq('id', params.websiteId)
    .maybeSingle();

  if (siteErr) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Failed to verify website access.' }, { status: 500 }),
    };
  }

  if (!website) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Website not found or access denied.' }, { status: 404 }),
    };
  }

  const { data: membership, error: memErr } = await supabase
    .from('organization_members')
    .select('role, organizations(id, name, plan_id, pages_limit, prompts_limit)')
    .eq('organization_id', website.organization_id)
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
        { error: 'Insufficient role permissions for this action (requires Editor, Admin, or Owner).' },
        { status: 403 }
      ),
    };
  }

  const orgRaw = Array.isArray(membership.organizations)
    ? membership.organizations[0]
    : membership.organizations;
  const org = orgRaw as {
    id: string;
    name: string;
    plan_id: string;
    pages_limit: number;
    prompts_limit: number;
  } | null;

  if (!org) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Organization record missing.' }, { status: 404 }),
    };
  }

  return {
    ok: true,
    ctx: {
      supabase,
      user,
      accessToken,
      website,
      organization: org,
      role,
    },
  };
}
