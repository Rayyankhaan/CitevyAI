-- RankPilot AI — Phase 1 Initial Database Schema & Row Level Security
-- Target: Supabase PostgreSQL

create extension if not exists pgcrypto;

-- ============================================================================
-- 1. ENUMS
-- ============================================================================
do $$ begin
  create type public.org_role as enum ('owner', 'admin', 'editor', 'viewer');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.plan_tier as enum ('free', 'starter', 'growth', 'agency', 'business_pro');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.autopilot_status as enum (
    'suggested',
    'awaiting_approval',
    'approved',
    'published',
    'verified',
    'failed',
    'rejected',
    'rolled_back'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.job_status as enum ('queued', 'running', 'completed', 'failed');
exception when duplicate_object then null; end $$;

-- ============================================================================
-- 2. TABLES
-- ============================================================================

-- Profiles (1:1 with auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default 'RankPilot User',
  email text not null unique,
  avatar_initials text not null default 'RP',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Organizations
create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  plan_id public.plan_tier not null default 'free',
  prompts_limit int not null default 5 check (prompts_limit >= 0),
  pages_limit int not null default 50 check (pages_limit >= 0),
  autopilot_require_approval boolean not null default true,
  autopilot_min_confidence int not null default 85 check (autopilot_min_confidence between 50 and 100),
  webhook_url text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Organization Memberships & Roles
create table if not exists public.organization_members (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  invited_email text not null,
  role public.org_role not null default 'viewer',
  status text not null default 'active' check (status in ('active', 'invited')),
  last_active_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, invited_email)
);
create index if not exists idx_org_members_user_id on public.organization_members(user_id);
create index if not exists idx_org_members_org_id on public.organization_members(organization_id);

-- Websites
create table if not exists public.websites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  domain text not null check (char_length(domain) between 3 and 253),
  business_name text not null,
  industry text not null default 'General',
  region_label text not null default 'Primary search market',
  data_mode text not null default 'sample' check (data_mode in ('sample', 'live')),
  last_crawled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, domain)
);
create index if not exists idx_websites_org_id on public.websites(organization_id);

-- Business Locations (Local SEO / GBP)
create table if not exists public.business_locations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  name text not null,
  address text not null,
  city text not null,
  phone text not null,
  gbp_place_id text,
  gbp_health int not null default 0 check (gbp_health between 0 and 100),
  rating numeric(2,1),
  review_count int not null default 0,
  unanswered_reviews int not null default 0,
  nap_status text not null default 'consistent' check (nap_status in ('consistent', 'phone_mismatch', 'hours_outdated')),
  pack_rank text,
  hours_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_business_locations_org_site on public.business_locations(organization_id, website_id);

-- Competitors
create table if not exists public.competitors (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  domain text not null,
  google_visibility numeric(5,2),
  ai_mention_rate numeric(5,2),
  local_visibility numeric(5,2),
  schema_coverage numeric(5,2),
  domain_authority int,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (website_id, domain)
);
create index if not exists idx_competitors_org_site on public.competitors(organization_id, website_id);

-- Tracked Keywords
create table if not exists public.tracked_keywords (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  keyword text not null,
  search_volume int,
  current_position int,
  target_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (website_id, keyword)
);
create index if not exists idx_tracked_keywords_org_site on public.tracked_keywords(organization_id, website_id);

-- Tracked AI Prompts
create table if not exists public.tracked_prompts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  prompt_text text not null,
  intent text not null check (intent in ('Commercial', 'Transactional', 'Local', 'Informational')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_tracked_prompts_org_site on public.tracked_prompts(organization_id, website_id);

-- Crawl Jobs
create table if not exists public.crawl_jobs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  status public.job_status not null default 'queued',
  pages_discovered int not null default 0,
  pages_crawled int not null default 0,
  technical_score int check (technical_score between 0 and 100),
  error_message text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_crawl_jobs_org_site on public.crawl_jobs(organization_id, website_id, created_at desc);

-- Crawled Pages
create table if not exists public.crawled_pages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  crawl_job_id uuid not null references public.crawl_jobs(id) on delete cascade,
  url text not null,
  http_status int not null,
  title text,
  meta_description text,
  canonical_url text,
  is_indexable boolean not null default true,
  lcp_ms int,
  cls numeric(4,3),
  inp_ms int,
  schema_types text[] not null default '{}',
  crawled_at timestamptz not null default now()
);
create index if not exists idx_crawled_pages_job on public.crawled_pages(crawl_job_id);
create index if not exists idx_crawled_pages_org_site on public.crawled_pages(organization_id, website_id);

-- SEO Findings
create table if not exists public.seo_findings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  crawled_page_id uuid references public.crawled_pages(id) on delete set null,
  engine text not null check (engine in ('SEO', 'AEO', 'GEO', 'AIO', 'Local', 'Crawler')),
  severity text not null check (severity in ('Critical', 'Warning', 'Info')),
  title text not null,
  description text not null,
  status text not null default 'open' check (status in ('open', 'queued', 'resolved', 'dismissed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_seo_findings_org_site on public.seo_findings(organization_id, website_id, status);

-- AI Visibility Runs (Mentions & Citations)
create table if not exists public.ai_visibility_runs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  prompt_id uuid not null references public.tracked_prompts(id) on delete cascade,
  provider text not null check (provider in ('gemini', 'chatgpt', 'perplexity', 'claude')),
  mention_status text not null check (mention_status in ('Cited #1', 'Mentioned', 'Not Cited')),
  sentiment text not null check (sentiment in ('Positive', 'Neutral', 'Absent', 'Negative')),
  response_excerpt text,
  cited_urls text[] not null default '{}',
  top_competitor_domain text,
  run_at timestamptz not null default now()
);
create index if not exists idx_ai_visibility_org_site on public.ai_visibility_runs(organization_id, website_id, run_at desc);

-- Directory Citations
create table if not exists public.directory_citations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  directory_name text not null,
  category text not null,
  listing_status text not null check (listing_status in ('Consistent', 'Mismatch', 'Missing')),
  nap_match_pct int not null default 0 check (nap_match_pct between 0 and 100),
  authority_score int not null default 0 check (authority_score between 0 and 100),
  detected_issue text,
  checked_at timestamptz not null default now(),
  unique (website_id, directory_name)
);
create index if not exists idx_directory_citations_org_site on public.directory_citations(organization_id, website_id);

-- AI Crawler Policies
create table if not exists public.crawler_policies (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  bot_name text not null,
  vendor text not null,
  purpose text not null default '',
  allowed boolean not null default true,
  last_crawled_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (website_id, bot_name)
);
create index if not exists idx_crawler_policies_org_site on public.crawler_policies(organization_id, website_id);

-- Recommendations (AIO Engine)
create table if not exists public.recommendations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  engine text not null check (engine in ('SEO', 'AEO', 'GEO', 'Local')),
  title text not null,
  summary text not null,
  evidence jsonb not null default '[]'::jsonb,
  estimated_uplift text,
  confidence int not null check (confidence between 0 and 100),
  effort text not null check (effort in ('Low', 'Medium', 'High')),
  status text not null default 'new' check (status in ('new', 'queued', 'dismissed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_recommendations_org_site on public.recommendations(organization_id, website_id, status);

-- Content Drafts (Content Studio)
create table if not exists public.content_drafts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  topic text not null,
  format text not null check (format in ('FAQPage Schema', 'AEO Direct Answer', 'SEO Page Brief')),
  target_url text not null,
  body text not null,
  aeo_score int check (aeo_score between 0 and 100),
  word_count int check (word_count >= 0),
  ai_provider text not null default 'gemini',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_content_drafts_org_site on public.content_drafts(organization_id, website_id);

-- AutoPilot Actions
create table if not exists public.autopilot_actions (
  id uuid primary key default gen_random_uuid(),
  action_code text not null,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  finding_id uuid references public.seo_findings(id) on delete set null,
  recommendation_id uuid references public.recommendations(id) on delete set null,
  status public.autopilot_status not null default 'awaiting_approval',
  category text not null,
  impact text not null check (impact in ('High Impact', 'Medium Impact', 'Low Impact')),
  confidence int not null check (confidence between 0 and 100),
  title text not null,
  inspector_title text not null,
  description text not null,
  target_connector text not null,
  evidence jsonb not null default '[]'::jsonb,
  diff_lines jsonb not null default '[]'::jsonb,
  previous_snapshot jsonb,
  proposed_payload jsonb,
  error_note text,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  published_at timestamptz,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (website_id, action_code)
);
create index if not exists idx_autopilot_actions_org_site on public.autopilot_actions(organization_id, website_id, status);

-- AutoPilot Executions
create table if not exists public.autopilot_executions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  autopilot_action_id uuid not null references public.autopilot_actions(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  execution_type text not null check (execution_type in ('approve', 'reject', 'publish', 'verify', 'rollback', 'retry')),
  http_status int,
  response_summary text,
  succeeded boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_autopilot_exec_action on public.autopilot_executions(autopilot_action_id, created_at desc);

-- Audit Logs
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  resource_type text not null,
  resource_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_audit_logs_org on public.audit_logs(organization_id, created_at desc);

-- Integrations (Server-encrypted OAuth/CMS credentials)
create table if not exists public.integrations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid references public.websites(id) on delete cascade,
  provider text not null check (provider in ('gsc', 'ga4', 'wordpress', 'gbp', 'shopify', 'webflow')),
  status text not null default 'not_connected' check (status in ('connected', 'token_expired', 'not_connected')),
  account_detail text,
  encrypted_credentials text,
  token_expires_at timestamptz,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, website_id, provider)
);
create index if not exists idx_integrations_org_site on public.integrations(organization_id, website_id);

-- Subscriptions
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations(id) on delete cascade,
  provider_customer_id text,
  provider_subscription_id text,
  plan_id public.plan_tier not null default 'free',
  billing_cycle text not null default 'monthly' check (billing_cycle in ('monthly', 'annual')),
  status text not null default 'active' check (status in ('active', 'past_due', 'canceled', 'trialing')),
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Invoices
create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  invoice_number text not null unique,
  amount_inr int not null check (amount_inr >= 0),
  plan_name text not null,
  status text not null check (status in ('paid', 'pending', 'failed')),
  pdf_url text,
  issued_at timestamptz not null default now()
);
create index if not exists idx_invoices_org on public.invoices(organization_id, issued_at desc);

-- Usage Records
create table if not exists public.usage_records (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  metric text not null check (metric in ('ai_prompts', 'pages_crawled', 'content_generations')),
  quantity int not null check (quantity >= 0),
  period_month text not null check (period_month ~ '^[0-9]{4}-[0-9]{2}$'),
  recorded_at timestamptz not null default now()
);
create index if not exists idx_usage_records_org_period on public.usage_records(organization_id, period_month, metric);

-- Notifications
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  title text not null,
  subtitle text not null,
  severity text not null default 'info' check (severity in ('info', 'warning', 'error', 'success')),
  target_section text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_notifications_org_user on public.notifications(organization_id, user_id, created_at desc);

-- Background Jobs
create table if not exists public.background_jobs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  website_id uuid references public.websites(id) on delete cascade,
  job_type text not null check (job_type in ('scheduled_crawl', 'ai_visibility_batch', 'gbp_sync', 'weekly_digest')),
  payload jsonb not null default '{}'::jsonb,
  status public.job_status not null default 'queued',
  attempts int not null default 0,
  run_after timestamptz not null default now(),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_background_jobs_queue on public.background_jobs(status, run_after);

-- ============================================================================
-- 3. UPDATED_AT & AUTH USER PROFILE TRIGGERS
-- ============================================================================
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'profiles', 'organizations', 'organization_members', 'websites',
    'business_locations', 'competitors', 'tracked_keywords', 'tracked_prompts',
    'crawl_jobs', 'seo_findings', 'crawler_policies', 'recommendations',
    'content_drafts', 'autopilot_actions', 'integrations', 'subscriptions',
    'background_jobs'
  ] loop
    execute format(
      'drop trigger if exists trg_%I_updated_at on public.%I;
       create trigger trg_%I_updated_at before update on public.%I
       for each row execute function public.set_updated_at();',
      tbl, tbl, tbl, tbl
    );
  end loop;
end $$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  display_name text;
  initials_text text;
begin
  display_name := coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), split_part(new.email, '@', 1), 'RankPilot User');
  initials_text := upper(left(display_name, 2));
  insert into public.profiles (id, full_name, email, avatar_initials)
  values (new.id, display_name, new.email, initials_text)
  on conflict (id) do update
    set full_name = excluded.full_name,
        email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================================
-- 4. ROW LEVEL SECURITY & TENANT ISOLATION HELPERS
-- ============================================================================
create or replace function public.is_org_member(
  target_org uuid,
  allowed_roles public.org_role[] default array['owner','admin','editor','viewer']::public.org_role[]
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

-- Atomic server-verified onboarding RPC: creates Organization + Owner Membership + Subscription + Website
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
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select email into v_user_email from auth.users where id = v_user_id;
  if v_user_email is null then
    raise exception 'Authenticated user record not found';
  end if;

  v_base_slug := regexp_replace(lower(trim(p_org_name)), '[^a-z0-9]+', '-', 'g');
  v_base_slug := trim(both '-' from v_base_slug);
  if char_length(v_base_slug) < 2 then
    v_base_slug := 'workspace';
  end if;
  v_slug := v_base_slug || '-' || substr(gen_random_uuid()::text, 1, 6);

  insert into public.organizations (name, slug, plan_id, prompts_limit, pages_limit, created_by)
  values (trim(p_org_name), v_slug, 'free', 5, 50, v_user_id)
  returning id into v_org_id;

  insert into public.organization_members (organization_id, user_id, invited_email, role, status, last_active_at)
  values (v_org_id, v_user_id, v_user_email, 'owner', 'active', now());

  insert into public.subscriptions (organization_id, plan_id, billing_cycle, status)
  values (v_org_id, 'free', 'monthly', 'active');

  insert into public.websites (organization_id, domain, business_name, industry, region_label, data_mode)
  values (v_org_id, lower(trim(p_domain)), trim(p_business_name), trim(p_industry), trim(p_region_label), 'sample')
  returning id into v_website_id;

  insert into public.audit_logs (organization_id, actor_user_id, event_type, resource_type, resource_id, metadata)
  values (
    v_org_id,
    v_user_id,
    'organization.onboarded',
    'website',
    v_website_id,
    jsonb_build_object('domain', lower(trim(p_domain)), 'data_mode', 'sample')
  );

  return jsonb_build_object(
    'organization_id', v_org_id,
    'website_id', v_website_id,
    'slug', v_slug,
    'data_mode', 'sample'
  );
end;
$$;

-- Enable RLS across all tables
alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.websites enable row level security;
alter table public.business_locations enable row level security;
alter table public.competitors enable row level security;
alter table public.tracked_keywords enable row level security;
alter table public.tracked_prompts enable row level security;
alter table public.crawl_jobs enable row level security;
alter table public.crawled_pages enable row level security;
alter table public.seo_findings enable row level security;
alter table public.ai_visibility_runs enable row level security;
alter table public.directory_citations enable row level security;
alter table public.crawler_policies enable row level security;
alter table public.recommendations enable row level security;
alter table public.content_drafts enable row level security;
alter table public.autopilot_actions enable row level security;
alter table public.autopilot_executions enable row level security;
alter table public.audit_logs enable row level security;
alter table public.integrations enable row level security;
alter table public.subscriptions enable row level security;
alter table public.invoices enable row level security;
alter table public.usage_records enable row level security;
alter table public.notifications enable row level security;
alter table public.background_jobs enable row level security;

-- Profiles Policies
create policy "profiles_select_self" on public.profiles
  for select to authenticated using (id = auth.uid());
create policy "profiles_update_self" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Organizations Policies
create policy "orgs_select_members" on public.organizations
  for select to authenticated using (public.is_org_member(id));
create policy "orgs_insert_creator" on public.organizations
  for insert to authenticated with check (created_by = auth.uid());
create policy "orgs_update_admins" on public.organizations
  for update to authenticated
  using (public.is_org_member(id, array['owner','admin']::public.org_role[]))
  with check (public.is_org_member(id, array['owner','admin']::public.org_role[]));

-- Organization Members Policies
create policy "members_select_org" on public.organization_members
  for select to authenticated using (public.is_org_member(organization_id));
create policy "members_insert_admins" on public.organization_members
  for insert to authenticated
  with check (
    public.is_org_member(organization_id, array['owner','admin']::public.org_role[])
    or (
      user_id = auth.uid()
      and role = 'owner'
      and exists (
        select 1 from public.organizations o
        where o.id = organization_id and o.created_by = auth.uid()
      )
    )
  );
create policy "members_update_admins" on public.organization_members
  for update to authenticated
  using (public.is_org_member(organization_id, array['owner','admin']::public.org_role[]))
  with check (public.is_org_member(organization_id, array['owner','admin']::public.org_role[]));
create policy "members_delete_owners" on public.organization_members
  for delete to authenticated
  using (public.is_org_member(organization_id, array['owner','admin']::public.org_role[]));

-- Tenant-scoped Read/Write Policies for Engine & Workspace Tables
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'websites', 'business_locations', 'competitors', 'tracked_keywords',
    'tracked_prompts', 'crawl_jobs', 'crawled_pages', 'seo_findings',
    'ai_visibility_runs', 'directory_citations', 'crawler_policies',
    'recommendations', 'content_drafts', 'autopilot_actions', 'background_jobs'
  ] loop
    execute format(
      'create policy "%s_select_member" on public.%I for select to authenticated
         using (public.is_org_member(organization_id));
       create policy "%s_insert_editor" on public.%I for insert to authenticated
         with check (public.is_org_member(organization_id, array[''owner'',''admin'',''editor'']::public.org_role[]));
       create policy "%s_update_editor" on public.%I for update to authenticated
         using (public.is_org_member(organization_id, array[''owner'',''admin'',''editor'']::public.org_role[]))
         with check (public.is_org_member(organization_id, array[''owner'',''admin'',''editor'']::public.org_role[]));
       create policy "%s_delete_admin" on public.%I for delete to authenticated
         using (public.is_org_member(organization_id, array[''owner'',''admin'']::public.org_role[]));',
      tbl, tbl, tbl, tbl, tbl, tbl, tbl, tbl
    );
  end loop;
end $$;

-- Append-only / Admin-restricted Sensitive Tables
create policy "autopilot_exec_select_member" on public.autopilot_executions
  for select to authenticated using (public.is_org_member(organization_id));
create policy "autopilot_exec_insert_editor" on public.autopilot_executions
  for insert to authenticated
  with check (public.is_org_member(organization_id, array['owner','admin','editor']::public.org_role[]));

create policy "audit_logs_select_admin" on public.audit_logs
  for select to authenticated using (public.is_org_member(organization_id, array['owner','admin']::public.org_role[]));
create policy "audit_logs_insert_member" on public.audit_logs
  for insert to authenticated with check (public.is_org_member(organization_id));

-- Integrations (Note: encrypted_credentials must only be read/written via server-side service role)
create policy "integrations_select_admin" on public.integrations
  for select to authenticated using (public.is_org_member(organization_id, array['owner','admin']::public.org_role[]));
create policy "integrations_write_admin" on public.integrations
  for all to authenticated
  using (public.is_org_member(organization_id, array['owner','admin']::public.org_role[]))
  with check (public.is_org_member(organization_id, array['owner','admin']::public.org_role[]));

-- Subscriptions, Invoices & Usage
create policy "subscriptions_select_member" on public.subscriptions
  for select to authenticated using (public.is_org_member(organization_id));
create policy "subscriptions_update_owner" on public.subscriptions
  for update to authenticated
  using (public.is_org_member(organization_id, array['owner']::public.org_role[]))
  with check (public.is_org_member(organization_id, array['owner']::public.org_role[]));

create policy "invoices_select_admin" on public.invoices
  for select to authenticated using (public.is_org_member(organization_id, array['owner','admin']::public.org_role[]));

create policy "usage_records_select_member" on public.usage_records
  for select to authenticated using (public.is_org_member(organization_id));

-- Notifications
create policy "notifications_select_user_or_org" on public.notifications
  for select to authenticated
  using (
    public.is_org_member(organization_id)
    and (user_id is null or user_id = auth.uid())
  );
create policy "notifications_update_self" on public.notifications
  for update to authenticated
  using (
    public.is_org_member(organization_id)
    and (user_id is null or user_id = auth.uid())
  )
  with check (
    public.is_org_member(organization_id)
    and (user_id is null or user_id = auth.uid())
  );
