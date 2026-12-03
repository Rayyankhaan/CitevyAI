import { createServerClient } from '@supabase/ssr';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { getPublicEnv, getServerEnv, isSupabasePublicConfigured } from '../env';

export async function createSupabaseServerClient(): Promise<SupabaseClient | null> {
  if (!isSupabasePublicConfigured()) {
    return null;
  }

  const env = getPublicEnv();
  const cookieStore = await cookies();

  return createServerClient(
    env.NEXT_PUBLIC_SUPABASE_URL!,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set(name, value, options);
            });
          } catch {
            // Cookie writes are ignored in read-only Server Components; middleware refreshes tokens.
          }
        },
      },
    }
  );
}

export function createSupabaseAdminClient(): SupabaseClient | null {
  if (typeof window !== 'undefined') {
    throw new Error('createSupabaseAdminClient() must only be called on the server.');
  }
  const pub = getPublicEnv();
  const srv = getServerEnv();
  if (!pub.NEXT_PUBLIC_SUPABASE_URL || !srv.SUPABASE_SERVICE_ROLE_KEY) {
    return null;
  }
  return createClient(pub.NEXT_PUBLIC_SUPABASE_URL, srv.SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export async function getAuthenticatedServerUser(): Promise<{
  user: User | null;
  supabaseConfigured: boolean;
}> {
  if (!isSupabasePublicConfigured()) {
    return { user: null, supabaseConfigured: false };
  }
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { user: null, supabaseConfigured: false };
  }
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return { user: null, supabaseConfigured: true };
  }
  return { user: data.user, supabaseConfigured: true };
}
