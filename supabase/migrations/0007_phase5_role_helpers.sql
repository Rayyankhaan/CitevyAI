-- Citevy AI — Update is_org_member default role set in separate transaction after 0006 enum commit
create or replace function public.is_org_member(
  target_org uuid,
  allowed_roles public.org_role[] default array['owner','admin','manager','analyst','editor','viewer']::public.org_role[]
)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.organization_members m
    where m.organization_id = target_org
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role = any(allowed_roles)
  );
$$;
