import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { getPublicEnv, getServerEnv, isSupabasePublicConfigured } from '@/src/lib/env';
import { createSupabaseAdminClient, createSupabaseServerClient } from '@/src/lib/supabase/server';

export type OrgRole = 'owner' | 'admin' | 'manager' | 'analyst' | 'editor' | 'viewer';

export const ALL_ORG_ROLES: OrgRole[] = ['owner', 'admin', 'manager', 'analyst', 'editor', 'viewer'];

export interface AuthSessionResult {
  supabase: SupabaseClient;
  user: User;
  accessToken: string | null;
}

export interface OrgAccessContext extends AuthSessionResult {
  organization: {
    id: string;
    name: string;
    slug?: string;
    plan_id: string;
    pages_limit: number;
    prompts_limit: number;
  };
  role: OrgRole;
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

export async function requireOrgAccess(params: {
  organizationId: string;
  allowedRoles?: OrgRole[];
}): Promise<{ ok: true; ctx: OrgAccessContext } | { ok: false; response: NextResponse }> {
  const sessionRes = await requireAuthenticatedSession();
  if (!sessionRes.ok) return sessionRes;

  const { supabase, user, accessToken } = sessionRes.ctx;
  const allowedRoles = params.allowedRoles ?? ALL_ORG_ROLES;

  const { data: membership, error: memErr } = await supabase
    .from('organization_members')
    .select('role, organizations(id, name, slug, plan_id, pages_limit, prompts_limit)')
    .eq('organization_id', params.organizationId)
    .eq('user_id', user.id)
    .eq('status', 'active')
    .maybeSingle();

  if (memErr || !membership) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Organization access denied or membership missing.' }, { status: 403 }),
    };
  }

  const role = membership.role as OrgRole;
  if (!allowedRoles.includes(role)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: `Insufficient role permissions (${role}) for this action.` },
        { status: 403 }
      ),
    };
  }

  const orgRaw = Array.isArray(membership.organizations)
    ? membership.organizations[0]
    : membership.organizations;
  const org = orgRaw as OrgAccessContext['organization'] | null;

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
      organization: org,
      role,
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
  const allowedRoles = params.allowedRoles ?? ALL_ORG_ROLES;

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
        { error: 'Insufficient role permissions for this action.' },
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

export function isPlatformAdminEmail(email: string | null | undefined, allowlistRaw?: string): boolean {
  if (!email) return false;
  const raw = allowlistRaw ?? getServerEnv().PLATFORM_ADMIN_EMAILS ?? '';
  const allowlist = raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return allowlist.includes(email.trim().toLowerCase());
}

export async function isPlatformAdminUser(
  supabase: SupabaseClient,
  user: { id: string; email?: string | null }
): Promise<boolean> {
  if (isPlatformAdminEmail(user.email)) {
    return true;
  }
  const { data } = await supabase
    .from('profiles')
    .select('is_platform_admin')
    .eq('id', user.id)
    .maybeSingle();

  return Boolean(data?.is_platform_admin === true);
}

export async function requirePlatformAdmin(): Promise<
  | {
      ok: true;
      ctx: {
        supabase: SupabaseClient;
        adminClient: SupabaseClient;
        user: User;
      };
    }
  | { ok: false; response: NextResponse }
> {
  const sessionRes = await requireAuthenticatedSession();
  if (!sessionRes.ok) return sessionRes;

  const { supabase, user } = sessionRes.ctx;
  const authorized = await isPlatformAdminUser(supabase, user);

  if (!authorized) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Platform administrator privileges are required for this endpoint.' },
        { status: 403 }
      ),
    };
  }

  const adminClient = createSupabaseAdminClient();
  if (!adminClient) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'SUPABASE_SERVICE_ROLE_KEY is required for platform administration operations.' },
        { status: 503 }
      ),
    };
  }

  return {
    ok: true,
    ctx: { supabase, adminClient, user },
  };
}

