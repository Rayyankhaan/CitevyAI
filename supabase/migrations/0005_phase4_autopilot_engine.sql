-- RankPilot AI — Phase 4 Autonomous AutoPilot Engine Database Schema & RLS
-- Target: Supabase PostgreSQL
-- Idempotent migration adding AutoPilot 13-state lifecycle, Integration Adapter metadata,
-- Approval integrity hashes, Verification records, Safe Rollback tracking,
-- Safety Policies & Emergency Stop Kill Switch, and Immutable Audit Events.

-- ============================================================================
-- 1. EXTEND BACKGROUND_JOBS & INTEGRATIONS CONSTRAINTS
-- ============================================================================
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
      'autopilot_rollback'
    )
  );

alter table public.integrations drop constraint if exists integrations_provider_check;
alter table public.integrations
  add constraint integrations_provider_check
  check (
    provider in (
      'gsc',
      'ga4',
      'wordpress',
      'gbp',
      'shopify',
      'webflow',
      'webhook',
      'custom_cms'
    )
  );

alter table public.integrations
  add column if not exists endpoint_url text,
  add column if not exists capabilities text[] not null default '{}',
  add column if not exists adapter_metadata jsonb not null default '{}'::jsonb,
  add column if not exists last_error text;

-- ============================================================================
-- 2. EXTEND AUTOPILOT_ACTIONS (13-STATE LIFECYCLE, APPROVAL HASH, IDEMPOTENCY)
-- ============================================================================
alter table public.autopilot_actions
  add column if not exists lifecycle_state text not null default 'AWAITING_APPROVAL',
  add column if not exists action_type text not null default 'seo_metadata',
  add column if not exists readiness text not null default 'ready_for_approval',
  add column if not exists target_url text,
  add column if not exists adapter_provider text not null default 'manual_preview',
  add column if not exists change_hash text,
  add column if not exists approved_change_hash text,
  add column if not exists idempotency_key text,
  add column if not exists source_type text,
  add column if not exists source_id uuid,
  add column if not exists checkpoint_id uuid references public.seo_change_checkpoints(id) on delete set null,
  add column if not exists expires_at timestamptz,
  add column if not exists rejected_by uuid references auth.users(id) on delete set null,
  add column if not exists rejected_at timestamptz,
  add column if not exists rejected_reason text,
  add column if not exists cancelled_by uuid references auth.users(id) on delete set null,
  add column if not exists cancelled_at timestamptz,
  add column if not exists executed_at timestamptz,
  add column if not exists rollback_at timestamptz,
  add column if not exists last_error text,
  add column if not exists retry_count int not null default 0 check (retry_count >= 0),
  add column if not exists max_retries int not null default 3 check (max_retries >= 0);

alter table public.autopilot_actions drop constraint if exists autopilot_actions_lifecycle_state_check;
alter table public.autopilot_actions
  add constraint autopilot_actions_lifecycle_state_check
  check (
    lifecycle_state in (
      'DISCOVERED',
      'PLANNED',
      'AWAITING_APPROVAL',
      'APPROVED',
      'EXECUTING',
      'VERIFYING',
      'VERIFIED',
      'REJECTED',
      'FAILED',
      'ROLLBACK_PENDING',
      'ROLLED_BACK',
      'CANCELLED',
      'EXPIRED'
    )
  );

alter table public.autopilot_actions drop constraint if exists autopilot_actions_action_type_check;
alter table public.autopilot_actions
  add constraint autopilot_actions_action_type_check
  check (
    action_type in (
      'seo_metadata',
      'title_description',
      'canonical_change',
      'robots_directive',
      'json_ld_schema',
      'faq_content_update',
      'internal_linking',
      'cms_content_update',
      'landing_page_copy'
    )
  );

alter table public.autopilot_actions drop constraint if exists autopilot_actions_readiness_check;
alter table public.autopilot_actions
  add constraint autopilot_actions_readiness_check
  check (
    readiness in (
      'preview_only',
      'ready_for_approval',
      'supported_by_integration',
      'published',
      'verified'
    )
  );

create unique index if not exists uq_autopilot_actions_site_idempotency
  on public.autopilot_actions(website_id, idempotency_key)
  where idempotency_key is not null;

create index if not exists idx_autopilot_actions_lifecycle
  on public.autopilot_actions(organization_id, website_id, lifecycle_state, created_at desc);

-- ============================================================================
-- 3. EXTEND AUTOPILOT_EXECUTIONS
-- ============================================================================
alter table public.autopilot_executions drop constraint if exists autopilot_executions_execution_type_check;
alter table public.autopilot_executions
  add constraint autopilot_executions_execution_type_check
  check (
    execution_type in (
      'plan',
      'approve',
      'reject',
      'cancel',
      'execute',
      'publish',
      'verify',
      'rollback',
      'retry',
      'expire'
    )
  );

alter table public.autopilot_executions
  add column if not exists website_id uuid references public.websites(id) on delete cascade,
  add column if not exists idempotency_key text,
  add column if not exists adapter_provider text,
  add column if not exists adapter_capability text,
  add column if not exists request_summary jsonb not null default '{}'::jsonb,
  add column if not exists response_payload jsonb not null default '{}'::jsonb,
  add column if not exists attempt_number int not null default 1 check (attempt_number >= 1),
  add column if not exists started_at timestamptz not null default now(),
  add column if not exists completed_at timestamptz;

create unique index if not exists uq_autopilot_executions_idempotency
  on public.autopilot_executions(autopilot_action_id, execution_type, idempotency_key)
  where idempotency_key is not null;

-- ============================================================================
-- 4. AUTOPILOT SAFETY POLICIES & EMERGENCY STOP KILL SWITCH
-- ============================================================================
create table if not exists public.autopilot_safety_policies (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  emergency_stop_active boolean not null default false,
  emergency_stop_reason text,
  emergency_stop_triggered_by uuid references auth.users(id) on delete set null,
  emergency_stop_at timestamptz,
  require_approval boolean not null default true,
  min_approver_role public.org_role not null default 'editor',
  min_confidence int not null default 75 check (min_confidence between 0 and 100),
  max_daily_executions int not null default 15 check (max_daily_executions between 1 and 200),
  allowed_action_types text[] not null default array[
    'seo_metadata',
    'title_description',
    'canonical_change',
    'robots_directive',
    'json_ld_schema',
    'faq_content_update',
    'internal_linking',
    'cms_content_update',
    'landing_page_copy'
  ]::text[],
  blocked_action_types text[] not null default '{}'::text[],
  allowed_url_prefixes text[] not null default '{}'::text[],
  block_overlapping_changes boolean not null default true,
  require_safe_snapshot_for_rollback boolean not null default true,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (website_id)
);

create index if not exists idx_autopilot_safety_org_site
  on public.autopilot_safety_policies(organization_id, website_id);

-- ============================================================================
-- 5. AUTOPILOT VERIFICATIONS (SSRF-SAFE LIVE HTML VERIFICATION)
-- ============================================================================
create table if not exists public.autopilot_verifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  autopilot_action_id uuid not null references public.autopilot_actions(id) on delete cascade,
  execution_id uuid references public.autopilot_executions(id) on delete set null,
  live_url text not null,
  http_status int not null default 0,
  verified_matched boolean not null default false,
  expected_snapshot jsonb not null default '{}'::jsonb,
  observed_snapshot jsonb not null default '{}'::jsonb,
  evidence jsonb not null default '[]'::jsonb,
  mismatch_details text,
  verified_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz not null default now()
);

create index if not exists idx_autopilot_verifications_action
  on public.autopilot_verifications(autopilot_action_id, verified_at desc);

-- ============================================================================
-- 6. AUTOPILOT ROLLBACKS (SAFE ROLLBACK WITH 3P CONFLICT DETECTION)
-- ============================================================================
create table if not exists public.autopilot_rollbacks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  autopilot_action_id uuid not null references public.autopilot_actions(id) on delete cascade,
  execution_id uuid references public.autopilot_executions(id) on delete set null,
  checkpoint_id uuid references public.seo_change_checkpoints(id) on delete set null,
  previous_snapshot jsonb not null default '{}'::jsonb,
  live_state_before_rollback jsonb not null default '{}'::jsonb,
  third_party_conflict_detected boolean not null default false,
  conflict_details text,
  force_overwritten boolean not null default false,
  status text not null check (status in ('pending', 'completed', 'blocked_conflict', 'failed')),
  error_message text,
  rolled_back_by uuid references auth.users(id) on delete set null,
  rolled_back_at timestamptz not null default now()
);

create index if not exists idx_autopilot_rollbacks_action
  on public.autopilot_rollbacks(autopilot_action_id, rolled_back_at desc);

-- ============================================================================
-- 7. AUTOPILOT AUDIT EVENTS (IMMUTABLE APPEND-ONLY AUDIT TRAIL)
-- ============================================================================
create table if not exists public.autopilot_audit_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  autopilot_action_id uuid references public.autopilot_actions(id) on delete set null,
  actor_user_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  from_state text,
  to_state text,
  change_hash text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_autopilot_audit_events_org_site
  on public.autopilot_audit_events(organization_id, website_id, created_at desc);
create index if not exists idx_autopilot_audit_events_action
  on public.autopilot_audit_events(autopilot_action_id, created_at desc);

-- ============================================================================
-- 8. TRIGGERS & STRICT ORGANIZATION RLS
-- ============================================================================
drop trigger if exists trg_autopilot_safety_policies_updated_at on public.autopilot_safety_policies;
create trigger trg_autopilot_safety_policies_updated_at
  before update on public.autopilot_safety_policies
  for each row execute function public.set_updated_at();

alter table public.autopilot_safety_policies enable row level security;
alter table public.autopilot_verifications enable row level security;
alter table public.autopilot_rollbacks enable row level security;
alter table public.autopilot_audit_events enable row level security;

-- Safety Policies (members read, admin/owner write)
drop policy if exists "autopilot_safety_select_member" on public.autopilot_safety_policies;
create policy "autopilot_safety_select_member" on public.autopilot_safety_policies
  for select to authenticated using (public.is_org_member(organization_id));

drop policy if exists "autopilot_safety_insert_admin" on public.autopilot_safety_policies;
create policy "autopilot_safety_insert_admin" on public.autopilot_safety_policies
  for insert to authenticated
  with check (public.is_org_member(organization_id, array['owner','admin']::public.org_role[]));

drop policy if exists "autopilot_safety_update_admin" on public.autopilot_safety_policies;
create policy "autopilot_safety_update_admin" on public.autopilot_safety_policies
  for update to authenticated
  using (public.is_org_member(organization_id, array['owner','admin']::public.org_role[]))
  with check (public.is_org_member(organization_id, array['owner','admin']::public.org_role[]));

-- Verifications (members read, editor+ insert)
drop policy if exists "autopilot_verifications_select_member" on public.autopilot_verifications;
create policy "autopilot_verifications_select_member" on public.autopilot_verifications
  for select to authenticated using (public.is_org_member(organization_id));

drop policy if exists "autopilot_verifications_insert_editor" on public.autopilot_verifications;
create policy "autopilot_verifications_insert_editor" on public.autopilot_verifications
  for insert to authenticated
  with check (public.is_org_member(organization_id, array['owner','admin','editor']::public.org_role[]));

-- Rollbacks (members read, editor+ insert)
drop policy if exists "autopilot_rollbacks_select_member" on public.autopilot_rollbacks;
create policy "autopilot_rollbacks_select_member" on public.autopilot_rollbacks
  for select to authenticated using (public.is_org_member(organization_id));

drop policy if exists "autopilot_rollbacks_insert_editor" on public.autopilot_rollbacks;
create policy "autopilot_rollbacks_insert_editor" on public.autopilot_rollbacks
  for insert to authenticated
  with check (public.is_org_member(organization_id, array['owner','admin','editor']::public.org_role[]));

-- Immutable Audit Events (members read, editor+ insert, NO update or delete)
drop policy if exists "autopilot_audit_events_select_member" on public.autopilot_audit_events;
create policy "autopilot_audit_events_select_member" on public.autopilot_audit_events
  for select to authenticated using (public.is_org_member(organization_id));

drop policy if exists "autopilot_audit_events_insert_editor" on public.autopilot_audit_events;
create policy "autopilot_audit_events_insert_editor" on public.autopilot_audit_events
  for insert to authenticated
  with check (public.is_org_member(organization_id, array['owner','admin','editor']::public.org_role[]));
