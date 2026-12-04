-- Citevy AI — Onboarding RPC Hardening, Explicit Execute Grants & PostgREST Reload
-- Target: Supabase PostgreSQL (safe and idempotent after 0001_initial_schema.sql .. 0007_phase5_role_helpers.sql)

create or replace function public.create_organization_with_website(
  p_org_name text,
  p_domain text,
  p_business_name text,
  p_industry text,
  p_region_label text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
  v_user_email text;
  v_org_id uuid;
  v_website_id uuid;
  v_base_slug text;
  v_slug text;
  v_clean_org text;
  v_clean_domain text;
  v_clean_business text;
  v_clean_industry text;
  v_clean_region text;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select coalesce(
    nullif(trim(email), ''),
    nullif(trim(raw_user_meta_data ->> 'email'), '')
  )
  into v_user_email
  from auth.users
  where id = v_user_id;

  if v_user_email is null then
    raise exception 'Authenticated user record or email not found' using errcode = 'P0001';
  end if;

  v_clean_org := trim(coalesce(p_org_name, ''));
  v_clean_domain := lower(trim(coalesce(p_domain, '')));
  v_clean_business := trim(coalesce(p_business_name, ''));
  v_clean_industry := coalesce(nullif(trim(p_industry), ''), 'General');
  v_clean_region := coalesce(nullif(trim(p_region_label), ''), 'Primary search market');

  if char_length(v_clean_org) < 2 or char_length(v_clean_org) > 120 then
    raise exception 'Organization name must be between 2 and 120 characters' using errcode = '22023';
  end if;

  if char_length(v_clean_domain) < 3 or char_length(v_clean_domain) > 253 then
    raise exception 'Domain must be between 3 and 253 characters' using errcode = '22023';
  end if;

  if char_length(v_clean_business) < 2 then
    raise exception 'Business name must be at least 2 characters' using errcode = '22023';
  end if;

  v_base_slug := regexp_replace(lower(v_clean_org), '[^a-z0-9]+', '-', 'g');
  v_base_slug := trim(both '-' from v_base_slug);
  if char_length(v_base_slug) < 2 then
    v_base_slug := 'workspace';
  end if;
  v_base_slug := left(v_base_slug, 90);
  v_slug := v_base_slug || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);

  insert into public.organizations (name, slug, plan_id, prompts_limit, pages_limit, created_by)
  values (v_clean_org, v_slug, 'free', 5, 50, v_user_id)
  returning id into v_org_id;

  insert into public.organization_members (organization_id, user_id, invited_email, role, status, last_active_at)
  values (v_org_id, v_user_id, v_user_email, 'owner', 'active', now());

  insert into public.subscriptions (organization_id, plan_id, billing_cycle, status)
  values (v_org_id, 'free', 'monthly', 'active');

  insert into public.websites (organization_id, domain, business_name, industry, region_label, data_mode)
  values (v_org_id, v_clean_domain, v_clean_business, v_clean_industry, v_clean_region, 'sample')
  returning id into v_website_id;

  insert into public.audit_logs (organization_id, actor_user_id, event_type, resource_type, resource_id, metadata)
  values (
    v_org_id,
    v_user_id,
    'organization.onboarded',
    'website',
    v_website_id,
    jsonb_build_object('domain', v_clean_domain, 'data_mode', 'sample')
  );

  return jsonb_build_object(
    'organization_id', v_org_id,
    'website_id', v_website_id,
    'slug', v_slug,
    'data_mode', 'sample'
  );
end;
$$;

revoke all on function public.create_organization_with_website(text, text, text, text, text) from public;
revoke all on function public.create_organization_with_website(text, text, text, text, text) from anon;
grant execute on function public.create_organization_with_website(text, text, text, text, text) to authenticated;
grant execute on function public.create_organization_with_website(text, text, text, text, text) to service_role;

do $$ begin
  grant execute on function public.is_org_member(uuid, public.org_role[]) to authenticated;
exception when undefined_function then null; end $$;

do $$ begin
  grant execute on function public.is_org_member_roles(uuid, text[]) to authenticated;
exception when undefined_function then null; end $$;

notify pgrst, 'reload schema';
