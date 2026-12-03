-- Citevy AI — Phase 5 Complete Commercial SaaS Platform Schema & RLS
-- Target: Supabase PostgreSQL
-- Idempotent migration extending Phase 1-4 architecture without breaking existing tables.

create extension if not exists pgcrypto;

-- ============================================================================
-- 1. EXTEND ROLES, PROFILES, AND CONSTRAINTS
-- ============================================================================
do $$ begin
  alter type public.org_role add value if not exists 'manager';
exception when duplicate_object then null; end $$;

do $$ begin
  alter type public.org_role add value if not exists 'analyst';
exception when duplicate_object then null; end $$;

alter table public.profiles
  add column if not exists is_platform_admin boolean not null default false;

alter table public.background_jobs drop constraint if exists background_jobs_job_type_check;
alter table public.background_jobs
  add constraint background_jobs_job_type_check
  check (
    job_type in (
      'scheduled_crawl',
      'manual_crawl',
      'ai_visibility_batch',
      'gbp_sync',
      'weekly_digest',
      'autopilot_execute',
      'autopilot_verify',
      'autopilot_rollback',
      'scheduled_report',
      'gsc_sync',
      'ga4_sync',
      'billing_reconcile',
      'usage_rollup',
      'notification_digest'
    )
  );

-- ============================================================================
-- 2. CONFIGURABLE SUBSCRIPTION PLANS, ENTITLEMENTS & BILLING ENGINE
-- ============================================================================
create table if not exists public.subscription_plans (
  id text primary key check (id in ('free', 'starter', 'growth', 'agency', 'business_pro')),
  name text not null,
  tagline text not null default '',
  audience text not null default '',
  monthly_price_inr int not null default 0 check (monthly_price_inr >= 0),
  annual_price_inr int not null default 0 check (annual_price_inr >= 0),
  monthly_price_usd int not null default 0 check (monthly_price_usd >= 0),
  annual_price_usd int not null default 0 check (annual_price_usd >= 0),
  trial_days int not null default 0 check (trial_days >= 0),
  grace_period_days int not null default 7 check (grace_period_days >= 0),
  highlighted boolean not null default false,
  is_active boolean not null default true,
  sort_order int not null default 0,
  quotas_json jsonb not null default '{}'::jsonb,
  entitlements_json jsonb not null default '{}'::jsonb,
  features_json jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

insert into public.subscription_plans (
  id, name, tagline, audience, monthly_price_inr, annual_price_inr, monthly_price_usd, annual_price_usd,
  trial_days, grace_period_days, highlighted, sort_order, quotas_json, entitlements_json, features_json
)
values
  (
    'free', 'Free Audit', 'Diagnostic baseline', 'Beginners & solo evaluation',
    0, 0, 0, 0, 0, 3, false, 1,
    '{"websites":1,"crawl_pages":50,"ai_prompts":5,"ai_provider_calls":15,"content_generations":10,"competitors":2,"tracked_keywords":25,"reports":2,"api_requests":0,"team_members":1,"client_workspaces":0,"business_locations":1,"autopilot_executions":5}'::jsonb,
    '{"autoPilotCms":false,"whiteLabelReports":false,"developerApi":false,"agencyMode":false,"scheduledReports":false,"overageAllowed":false}'::jsonb,
    '["1 website baseline","50 crawl pages / month","5 tracked AI prompts","AI crawler robots.txt check"]'::jsonb
  ),
  (
    'starter', 'Starter', 'Focused search growth', 'Small businesses & local shops',
    499, 4790, 9, 86, 7, 7, false, 2,
    '{"websites":1,"crawl_pages":500,"ai_prompts":25,"ai_provider_calls":100,"content_generations":25,"competitors":5,"tracked_keywords":150,"reports":10,"api_requests":0,"team_members":3,"client_workspaces":0,"business_locations":3,"autopilot_executions":30}'::jsonb,
    '{"autoPilotCms":false,"whiteLabelReports":false,"developerApi":false,"agencyMode":false,"scheduledReports":true,"overageAllowed":false}'::jsonb,
    '["1 website · 500 pages / month","25 tracked AI prompts","3 team seats · 3 locations","GSC & GA4 telemetry sync"]'::jsonb
  ),
  (
    'growth', 'Growth', 'Autonomous AI visibility', 'Growing businesses & D2C teams',
    1499, 14390, 29, 278, 14, 7, true, 3,
    '{"websites":3,"crawl_pages":2500,"ai_prompts":100,"ai_provider_calls":400,"content_generations":100,"competitors":15,"tracked_keywords":500,"reports":30,"api_requests":2500,"team_members":6,"client_workspaces":0,"business_locations":10,"autopilot_executions":150}'::jsonb,
    '{"autoPilotCms":true,"whiteLabelReports":false,"developerApi":true,"agencyMode":false,"scheduledReports":true,"overageAllowed":true}'::jsonb,
    '["3 websites · 2,500 pages / month","100 tracked AI prompts","AutoPilot CMS publishing","Developer API (2,500 req/mo)"]'::jsonb
  ),
  (
    'agency', 'Agency', 'Multi-client command center', 'SEO agencies & consultants',
    3999, 38390, 79, 758, 14, 10, false, 4,
    '{"websites":15,"crawl_pages":15000,"ai_prompts":500,"ai_provider_calls":2000,"content_generations":300,"competitors":50,"tracked_keywords":2500,"reports":150,"api_requests":25000,"team_members":15,"client_workspaces":15,"business_locations":50,"autopilot_executions":600}'::jsonb,
    '{"autoPilotCms":true,"whiteLabelReports":true,"developerApi":true,"agencyMode":true,"scheduledReports":true,"overageAllowed":true}'::jsonb,
    '["15 client workspaces & websites","500 tracked AI prompts","White-label branded PDF reports","Developer API (25,000 req/mo)"]'::jsonb
  ),
  (
    'business_pro', 'Business Pro', 'Enterprise search autonomy', 'Larger organizations & multi-location brands',
    7999, 76790, 149, 1430, 14, 14, false, 5,
    '{"websites":50,"crawl_pages":50000,"ai_prompts":2000,"ai_provider_calls":8000,"content_generations":1000,"competitors":150,"tracked_keywords":10000,"reports":500,"api_requests":100000,"team_members":50,"client_workspaces":50,"business_locations":200,"autopilot_executions":2500}'::jsonb,
    '{"autoPilotCms":true,"whiteLabelReports":true,"developerApi":true,"agencyMode":true,"scheduledReports":true,"overageAllowed":true}'::jsonb,
    '["50 websites · 50,000 pages / month","2,000 tracked AI prompts","200 business locations","Dedicated API & 50 team seats"]'::jsonb
  )
on conflict (id) do nothing;

alter table public.subscriptions
  add column if not exists provider text not null default 'none' check (provider in ('none', 'razorpay', 'stripe')),
  add column if not exists payment_customer_id text,
  add column if not exists currency text not null default 'INR' check (currency in ('INR', 'USD')),
  add column if not exists trial_ends_at timestamptz,
  add column if not exists grace_period_ends_at timestamptz,
  add column if not exists past_due_since timestamptz,
  add column if not exists cancel_at_period_end boolean not null default false,
  add column if not exists canceled_at timestamptz,
  add column if not exists current_period_start timestamptz,
  add column if not exists last_payment_error text,
  add column if not exists metadata_json jsonb not null default '{}'::jsonb;

create table if not exists public.payment_customers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  provider text not null check (provider in ('razorpay', 'stripe')),
  provider_customer_id text not null,
  billing_email text,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, provider)
);

create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  provider text not null check (provider in ('razorpay', 'stripe')),
  provider_order_id text,
  provider_payment_id text,
  provider_session_id text,
  plan_id text not null,
  billing_cycle text not null check (billing_cycle in ('monthly', 'annual')),
  amount_minor int not null check (amount_minor >= 0),
  currency text not null default 'INR',
  status text not null check (status in ('created', 'pending', 'succeeded', 'failed', 'refunded')),
  failure_reason text,
  verified_at timestamptz,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_payment_tx_org on public.payment_transactions(organization_id, created_at desc);

create table if not exists public.payment_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('razorpay', 'stripe')),
  provider_event_id text not null,
  event_type text not null,
  organization_id uuid references public.organizations(id) on delete set null,
  signature_verified boolean not null default false,
  processing_status text not null default 'received' check (processing_status in ('received', 'processed', 'ignored', 'failed')),
  payload_json jsonb not null default '{}'::jsonb,
  error_message text,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (provider, provider_event_id)
);

alter table public.invoices
  add column if not exists currency text not null default 'INR',
  add column if not exists provider text,
  add column if not exists provider_invoice_id text,
  add column if not exists billing_cycle text default 'monthly',
  add column if not exists period_start timestamptz,
  add column if not exists period_end timestamptz,
  add column if not exists metadata_json jsonb not null default '{}'::jsonb;

-- ============================================================================
-- 3. CENTRALIZED USAGE & QUOTA METERING (ATOMIC RPC + LEDGER)
-- ============================================================================
alter table public.usage_records drop constraint if exists usage_records_metric_check;
alter table public.usage_records
  add constraint usage_records_metric_check
  check (
    metric in (
      'websites',
      'crawl_pages',
      'pages_crawled',
      'ai_prompts',
      'ai_provider_calls',
      'content_generations',
      'competitors',
      'tracked_keywords',
      'reports',
      'api_requests',
      'team_members',
      'client_workspaces',
      'business_locations',
      'autopilot_executions'
    )
  );

create table if not exists public.usage_periods (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  period_month text not null check (period_month ~ '^[0-9]{4}-[0-9]{2}$'),
  counters_json jsonb not null default '{}'::jsonb,
  overage_json jsonb not null default '{}'::jsonb,
  overage_policy text not null default 'block' check (overage_policy in ('block', 'soft_warn', 'allow_overage')),
  last_alert_pct int not null default 0,
  updated_at timestamptz not null default now(),
  unique (organization_id, period_month)
);

create table if not exists public.usage_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid references public.websites(id) on delete set null,
  metric text not null,
  units int not null check (units > 0),
  included_units int not null default 0,
  overage_units int not null default 0,
  period_month text not null check (period_month ~ '^[0-9]{4}-[0-9]{2}$'),
  actor_user_id uuid references auth.users(id) on delete set null,
  source_route text,
  created_at timestamptz not null default now()
);
create index if not exists idx_usage_events_org_period on public.usage_events(organization_id, period_month, metric, created_at desc);

-- Atomic concurrency-safe quota check & consume function
create or replace function public.consume_org_quota(
  p_org_id uuid,
  p_metric text,
  p_units int,
  p_limit int,
  p_allow_overage boolean default false,
  p_website_id uuid default null,
  p_actor_user_id uuid default null,
  p_source_route text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_period text := to_char(now() at time zone 'utc', 'YYYY-MM');
  v_row public.usage_periods%rowtype;
  v_current int := 0;
  v_next int := 0;
  v_overage int := 0;
  v_included int := 0;
begin
  if p_units <= 0 then
    return jsonb_build_object('allowed', true, 'used', 0, 'limit', p_limit, 'overage', 0);
  end if;

  insert into public.usage_periods (organization_id, period_month)
  values (p_org_id, v_period)
  on conflict (organization_id, period_month) do nothing;

  select * into v_row
  from public.usage_periods
  where organization_id = p_org_id and period_month = v_period
  for update;

  v_current := coalesce((v_row.counters_json->>p_metric)::int, 0);
  v_next := v_current + p_units;

  if p_limit >= 0 and v_next > p_limit and not p_allow_overage and v_row.overage_policy <> 'allow_overage' then
    return jsonb_build_object(
      'allowed', false,
      'used', v_current,
      'limit', p_limit,
      'remaining', greatest(0, p_limit - v_current),
      'overage', 0
    );
  end if;

  if p_limit >= 0 and v_next > p_limit then
    v_overage := greatest(0, v_next - greatest(p_limit, v_current));
    v_included := greatest(0, p_units - v_overage);
  else
    v_included := p_units;
    v_overage := 0;
  end if;

  update public.usage_periods
  set
    counters_json = jsonb_set(coalesce(counters_json, '{}'::jsonb), array[p_metric], to_jsonb(v_next), true),
    overage_json = case
      when v_overage > 0 then jsonb_set(
        coalesce(overage_json, '{}'::jsonb),
        array[p_metric],
        to_jsonb(coalesce((overage_json->>p_metric)::int, 0) + v_overage),
        true
      )
      else overage_json
    end,
    updated_at = now()
  where id = v_row.id;

  insert into public.usage_events (
    organization_id, website_id, metric, units, included_units, overage_units, period_month, actor_user_id, source_route
  ) values (
    p_org_id, p_website_id, p_metric, p_units, v_included, v_overage, v_period, p_actor_user_id, p_source_route
  );

  return jsonb_build_object(
    'allowed', true,
    'used', v_next,
    'limit', p_limit,
    'remaining', case when p_limit < 0 then -1 else greatest(0, p_limit - v_next) end,
    'overage', v_overage
  );
end;
$$;

-- ============================================================================
-- 4. GOOGLE OAUTH CONNECTIONS, CSRF STATES & TELEMETRY SNAPSHOTS
-- ============================================================================
create table if not exists public.oauth_states (
  id uuid primary key default gen_random_uuid(),
  state_hash text not null unique,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  service text not null check (service in ('gsc', 'ga4', 'gbp')),
  return_path text not null default '/dashboard?section=integrations',
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.oauth_connections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  provider text not null default 'google' check (provider in ('google')),
  service text not null check (service in ('gsc', 'ga4', 'gbp')),
  status text not null default 'not_connected' check (status in ('connected', 'pending_property', 'token_expired', 'insufficient_permissions', 'not_connected', 'error')),
  account_email text,
  selected_property text,
  selected_property_label text,
  scopes text[] not null default '{}',
  encrypted_tokens text,
  token_expires_at timestamptz,
  eligibility_status text not null default 'unknown' check (eligibility_status in ('unknown', 'eligible', 'approval_required', 'missing_scope')),
  last_synced_at timestamptz,
  last_error text,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (website_id, service)
);

create table if not exists public.google_telemetry_snapshots (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  service text not null check (service in ('gsc', 'ga4', 'gbp')),
  property_identifier text not null,
  date_range_start date not null,
  date_range_end date not null,
  summary_json jsonb not null default '{}'::jsonb,
  rows_json jsonb not null default '[]'::jsonb,
  retrieved_at timestamptz not null default now()
);
create index if not exists idx_google_snapshots_site on public.google_telemetry_snapshots(website_id, service, retrieved_at desc);

-- ============================================================================
-- 5. AGENCY CLIENTS, TEAM INVITATIONS & COLLABORATION
-- ============================================================================
create table if not exists public.agency_clients (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  client_name text not null check (char_length(trim(client_name)) between 2 and 120),
  contact_name text default '',
  contact_email text default '',
  industry text default 'General',
  status text not null default 'active' check (status in ('onboarding', 'active', 'paused', 'archived')),
  brand_color text not null default '#5278FF',
  logo_url text,
  notes text not null default '',
  monthly_prompt_cap int,
  monthly_page_cap int,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_agency_clients_org on public.agency_clients(organization_id, created_at desc);

create table if not exists public.agency_client_websites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  agency_client_id uuid not null references public.agency_clients(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (agency_client_id, website_id),
  unique (website_id)
);

create table if not exists public.agency_client_activity (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  agency_client_id uuid not null references public.agency_clients(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  activity_type text not null,
  message text not null,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.team_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  agency_client_id uuid references public.agency_clients(id) on delete set null,
  invited_email text not null,
  role public.org_role not null default 'viewer',
  token_hash text not null unique,
  invited_by uuid references auth.users(id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked', 'expired')),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_team_invitations_org on public.team_invitations(organization_id, status);

-- ============================================================================
-- 6. WHITE-LABEL REPORTS & SCHEDULED DELIVERY
-- ============================================================================
create table if not exists public.report_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  agency_client_id uuid references public.agency_clients(id) on delete set null,
  name text not null,
  agency_name text not null,
  logo_url text,
  primary_color text not null default '#5278FF',
  accent_color text not null default '#8B5CF6',
  sections_json jsonb not null default '["executive_summary","technical_seo","ai_visibility","citations","keywords","competitors","landing_intelligence","autopilot_history","checkpoints"]'::jsonb,
  footer_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.generated_reports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  agency_client_id uuid references public.agency_clients(id) on delete set null,
  template_id uuid references public.report_templates(id) on delete set null,
  title text not null,
  date_range_start date not null,
  date_range_end date not null,
  white_label_brand text not null,
  primary_color text not null default '#5278FF',
  logo_url text,
  report_payload_json jsonb not null default '{}'::jsonb,
  methodology_note text not null,
  limitations_note text not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_generated_reports_org_site on public.generated_reports(organization_id, website_id, created_at desc);

create table if not exists public.scheduled_reports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  template_id uuid references public.report_templates(id) on delete set null,
  cadence text not null check (cadence in ('weekly', 'biweekly', 'monthly')),
  recipient_emails text[] not null default '{}',
  is_active boolean not null default true,
  next_run_at timestamptz not null,
  last_sent_at timestamptz,
  last_status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ============================================================================
-- 7. MULTI-LOCATION SEO EXTENSIONS
-- ============================================================================
alter table public.business_locations
  add column if not exists location_url text,
  add column if not exists primary_keyword text,
  add column if not exists secondary_keywords text[] not null default '{}',
  add column if not exists local_content_summary text not null default '',
  add column if not exists uniqueness_score int not null default 100 check (uniqueness_score between 0 and 100),
  add column if not exists thin_content_flag boolean not null default false,
  add column if not exists duplicate_content_flag boolean not null default false,
  add column if not exists local_recommendations_json jsonb not null default '[]'::jsonb,
  add column if not exists last_audited_at timestamptz;

-- ============================================================================
-- 8. DEVELOPER API PLATFORM
-- ============================================================================
create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 80),
  key_prefix text not null,
  key_hash text not null unique,
  scopes text[] not null default array['read:audits','read:visibility','read:citations','read:content','read:reports','read:autopilot']::text[],
  rate_limit_per_min int not null default 60 check (rate_limit_per_min between 5 and 1000),
  created_by uuid references auth.users(id) on delete set null,
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_api_keys_org on public.api_keys(organization_id, created_at desc);

create table if not exists public.api_request_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  api_key_id uuid references public.api_keys(id) on delete set null,
  method text not null,
  endpoint text not null,
  status_code int not null,
  latency_ms int not null default 0,
  ip_hash text,
  error_code text,
  created_at timestamptz not null default now()
);
create index if not exists idx_api_req_logs_org on public.api_request_logs(organization_id, created_at desc);

-- ============================================================================
-- 9. NOTIFICATION CENTER & EMAIL PROVIDER LOGS
-- ============================================================================
alter table public.notifications
  add column if not exists category text not null default 'seo_alert',
  add column if not exists email_sent_at timestamptz,
  add column if not exists email_status text;

create table if not exists public.notification_preferences (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  in_app_enabled boolean not null default true,
  email_enabled boolean not null default false,
  digest_frequency text not null default 'weekly' check (digest_frequency in ('off', 'daily', 'weekly')),
  categories_json jsonb not null default '{
    "seo_alert": true,
    "ai_visibility_change": true,
    "citation_change": true,
    "crawl_failure": true,
    "gsc_anomaly": true,
    "quota_warning": true,
    "billing_event": true,
    "payment_failure": true,
    "integration_failure": true,
    "autopilot_approval": true,
    "autopilot_execution": true,
    "rollback_event": true,
    "scheduled_report": true
  }'::jsonb,
  whatsapp_enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (organization_id, user_id)
);

create table if not exists public.email_delivery_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete set null,
  recipient_email text not null,
  subject text not null,
  category text not null,
  provider text not null,
  status text not null check (status in ('sent', 'skipped_unconfigured', 'failed')),
  provider_message_id text,
  error_message text,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- 10. PLATFORM ADMINISTRATION AUDIT LOGS
-- ============================================================================
create table if not exists public.platform_admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  admin_user_id uuid references auth.users(id) on delete set null,
  admin_email text not null,
  action text not null,
  target_type text not null,
  target_id text,
  details_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- 11. TRIGGERS & STRICT ORGANIZATION RLS FOR PHASE 5 TABLES
-- ============================================================================
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'subscription_plans', 'payment_customers', 'payment_transactions',
    'usage_periods', 'oauth_connections', 'agency_clients',
    'report_templates', 'scheduled_reports', 'notification_preferences'
  ] loop
    execute format(
      'drop trigger if exists trg_%I_updated_at on public.%I;
       create trigger trg_%I_updated_at before update on public.%I
       for each row execute function public.set_updated_at();',
      tbl, tbl, tbl, tbl
    );
  end loop;
end $$;

alter table public.subscription_plans enable row level security;
alter table public.payment_customers enable row level security;
alter table public.payment_transactions enable row level security;
alter table public.payment_webhook_events enable row level security;
alter table public.usage_periods enable row level security;
alter table public.usage_events enable row level security;
alter table public.oauth_states enable row level security;
alter table public.oauth_connections enable row level security;
alter table public.google_telemetry_snapshots enable row level security;
alter table public.agency_clients enable row level security;
alter table public.agency_client_websites enable row level security;
alter table public.agency_client_activity enable row level security;
alter table public.team_invitations enable row level security;
alter table public.report_templates enable row level security;
alter table public.generated_reports enable row level security;
alter table public.scheduled_reports enable row level security;
alter table public.api_keys enable row level security;
alter table public.api_request_logs enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.email_delivery_logs enable row level security;
alter table public.platform_admin_audit_logs enable row level security;

-- Publicly readable active plan catalog (writes restricted to service role / platform admin API)
drop policy if exists "subscription_plans_read" on public.subscription_plans;
create policy "subscription_plans_read" on public.subscription_plans
  for select to authenticated, anon using (is_active = true);

create or replace function public.is_org_member_roles(
  target_org uuid,
  allowed_roles text[] default array['owner','admin','manager','analyst','editor','viewer']
)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.organization_members m
    where m.organization_id = target_org
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role::text = any(allowed_roles)
  );
$$;

-- Billing / Usage policies (org-scoped)
drop policy if exists "payment_tx_select_admin" on public.payment_transactions;
create policy "payment_tx_select_admin" on public.payment_transactions
  for select to authenticated using (public.is_org_member_roles(organization_id, array['owner','admin']));

drop policy if exists "payment_cust_select_admin" on public.payment_customers;
create policy "payment_cust_select_admin" on public.payment_customers
  for select to authenticated using (public.is_org_member_roles(organization_id, array['owner','admin']));

drop policy if exists "usage_periods_select_member" on public.usage_periods;
create policy "usage_periods_select_member" on public.usage_periods
  for select to authenticated using (public.is_org_member_roles(organization_id));

drop policy if exists "usage_events_select_member" on public.usage_events;
create policy "usage_events_select_member" on public.usage_events
  for select to authenticated using (public.is_org_member_roles(organization_id));

-- Google Telemetry & OAuth metadata (encrypted_tokens excluded in API projections; admin+ write)
drop policy if exists "oauth_conn_select_admin" on public.oauth_connections;
create policy "oauth_conn_select_admin" on public.oauth_connections
  for select to authenticated using (public.is_org_member_roles(organization_id, array['owner','admin','manager']));

drop policy if exists "google_snapshots_select_member" on public.google_telemetry_snapshots;
create policy "google_snapshots_select_member" on public.google_telemetry_snapshots
  for select to authenticated using (public.is_org_member_roles(organization_id));

drop policy if exists "google_snapshots_insert_editor" on public.google_telemetry_snapshots;
create policy "google_snapshots_insert_editor" on public.google_telemetry_snapshots
  for insert to authenticated with check (public.is_org_member_roles(organization_id, array['owner','admin','manager','editor']));

-- Agency, Reports & API platform policies
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'agency_clients', 'agency_client_websites', 'agency_client_activity',
    'report_templates', 'generated_reports', 'scheduled_reports'
  ] loop
    execute format(
      'drop policy if exists "%s_select_member" on public.%I;
       create policy "%s_select_member" on public.%I for select to authenticated
         using (public.is_org_member_roles(organization_id));
       drop policy if exists "%s_write_manager" on public.%I;
       create policy "%s_write_manager" on public.%I for all to authenticated
         using (public.is_org_member_roles(organization_id, array[''owner'',''admin'',''manager'']))
         with check (public.is_org_member_roles(organization_id, array[''owner'',''admin'',''manager'']));',
      tbl, tbl, tbl, tbl, tbl, tbl, tbl, tbl
    );
  end loop;
end $$;

drop policy if exists "team_invites_select_admin" on public.team_invitations;
create policy "team_invites_select_admin" on public.team_invitations
  for select to authenticated using (public.is_org_member_roles(organization_id, array['owner','admin','manager']));

drop policy if exists "api_keys_select_admin" on public.api_keys;
create policy "api_keys_select_admin" on public.api_keys
  for select to authenticated using (public.is_org_member_roles(organization_id, array['owner','admin']));

drop policy if exists "api_keys_write_admin" on public.api_keys;
create policy "api_keys_write_admin" on public.api_keys
  for all to authenticated
  using (public.is_org_member_roles(organization_id, array['owner','admin']))
  with check (public.is_org_member_roles(organization_id, array['owner','admin']));

drop policy if exists "api_req_logs_select_admin" on public.api_request_logs;
create policy "api_req_logs_select_admin" on public.api_request_logs
  for select to authenticated using (public.is_org_member_roles(organization_id, array['owner','admin']));

drop policy if exists "notif_prefs_self" on public.notification_preferences;
create policy "notif_prefs_self" on public.notification_preferences
  for all to authenticated
  using (user_id = auth.uid() and public.is_org_member_roles(organization_id))
  with check (user_id = auth.uid() and public.is_org_member_roles(organization_id));

drop policy if exists "email_logs_select_admin" on public.email_delivery_logs;
create policy "email_logs_select_admin" on public.email_delivery_logs
  for select to authenticated using (public.is_org_member_roles(organization_id, array['owner','admin']));
