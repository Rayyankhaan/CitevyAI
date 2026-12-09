-- Citevy AI — Phase 5: AutoPilot & Intelligent Growth Automation
-- Target: Supabase PostgreSQL (safe, additive, idempotent after 0001..0013)

create extension if not exists pgcrypto;

-- ============================================================================
-- 1. EXTEND JOB_STATUS ENUM & ORGANIZATIONS GLOBAL KILL SWITCH
-- ============================================================================
do $$ begin
  alter type public.job_status add value if not exists 'cancelled';
exception when duplicate_object then null; end $$;

do $$ begin
  alter type public.job_status add value if not exists 'dead_letter';
exception when duplicate_object then null; end $$;

alter table public.organizations
  add column if not exists autopilot_global_enabled boolean not null default true,
  add column if not exists autopilot_kill_switch_active boolean not null default false,
  add column if not exists autopilot_kill_switch_reason text,
  add column if not exists autopilot_kill_switch_triggered_by uuid references auth.users(id) on delete set null,
  add column if not exists autopilot_kill_switch_at timestamptz,
  add column if not exists autopilot_paused_at timestamptz;

-- ============================================================================
-- 2. EXTEND AUTOPILOT_SAFETY_POLICIES WITH COMMAND CENTER CONFIG
-- ============================================================================
alter table public.autopilot_safety_policies
  add column if not exists automation_enabled boolean not null default true,
  add column if not exists monitored_engines text[] not null default array['seo', 'keywords', 'ai_visibility', 'content']::text[],
  add column if not exists monitoring_frequency text not null default 'daily',
  add column if not exists auto_create_recommendations boolean not null default true,
  add column if not exists auto_create_briefs boolean not null default false,
  add column if not exists auto_schedule_approved_content boolean not null default false,
  add column if not exists approval_policy_json jsonb not null default '{
    "require_for_cms_publish": true,
    "require_for_content_edits": true,
    "require_for_destructive": true,
    "auto_run_monitoring": true
  }'::jsonb;

alter table public.autopilot_safety_policies drop constraint if exists autopilot_safety_policies_monitoring_frequency_check;
alter table public.autopilot_safety_policies
  add constraint autopilot_safety_policies_monitoring_frequency_check
  check (monitoring_frequency in ('hourly', 'daily', 'weekly', 'manual'));

-- ============================================================================
-- 3. AUTOMATION RULES, CONDITIONS & SCHEDULES
-- ============================================================================
create table if not exists public.autopilot_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid references public.websites(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 160),
  description text not null default '',
  template_key text,
  engine_scope text not null default 'seo' check (
    engine_scope in ('seo', 'keywords', 'ai_visibility', 'content', 'system')
  ),
  trigger_type text not null check (
    trigger_type in (
      'critical_seo_finding',
      'technical_score_drop',
      'robots_sitemap_change',
      'keyword_opportunity_detected',
      'ranking_drop',
      'competitor_citation_gain',
      'brand_mention_drop',
      'content_draft_approved',
      'outdated_content',
      'missing_internal_links',
      'publishing_failure'
    )
  ),
  trigger_config jsonb not null default '{}'::jsonb,
  actions_json jsonb not null default '[]'::jsonb,
  frequency text not null default 'daily' check (
    frequency in ('realtime', 'hourly', 'daily', 'weekly', 'manual')
  ),
  priority int not null default 50 check (priority between 1 and 100),
  requires_approval boolean not null default true,
  max_executions_per_day int not null default 10 check (max_executions_per_day between 1 and 500),
  cooldown_minutes int not null default 60 check (cooldown_minutes between 0 and 43200),
  status text not null default 'active' check (status in ('active', 'paused', 'disabled')),
  last_evaluated_at timestamptz,
  last_triggered_at timestamptz,
  execution_count int not null default 0 check (execution_count >= 0),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_autopilot_rules_org_site
  on public.autopilot_rules(organization_id, website_id, status, priority desc);

create table if not exists public.autopilot_rule_conditions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  rule_id uuid not null references public.autopilot_rules(id) on delete cascade,
  field_path text not null check (char_length(trim(field_path)) between 1 and 120),
  operator text not null check (
    operator in ('eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'contains', 'in', 'exists')
  ),
  comparison_value jsonb not null default 'null'::jsonb,
  logical_group text not null default 'AND' check (logical_group in ('AND', 'OR')),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_autopilot_rule_conditions_rule
  on public.autopilot_rule_conditions(rule_id, sort_order asc);

create table if not exists public.automation_schedules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  rule_id uuid references public.autopilot_rules(id) on delete cascade,
  schedule_type text not null check (
    schedule_type in ('monitoring_scan', 'rule_evaluation', 'recrawl', 'report_generation', 'content_publish')
  ),
  cadence text not null default 'daily' check (cadence in ('hourly', 'daily', 'weekly')),
  next_run_at timestamptz not null default now(),
  last_run_at timestamptz,
  is_enabled boolean not null default true,
  metadata_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_automation_schedules_due
  on public.automation_schedules(is_enabled, next_run_at asc);

-- ============================================================================
-- 4. MONITORING EVENT LOG & APPROVAL RECORDS
-- ============================================================================
create table if not exists public.automation_event_log (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  engine text not null check (engine in ('seo', 'keywords', 'ai_visibility', 'content', 'system')),
  event_type text not null,
  severity text not null default 'info' check (severity in ('critical', 'high', 'medium', 'low', 'info')),
  entity_type text,
  entity_id text,
  title text not null,
  summary text not null,
  evidence_json jsonb not null default '{}'::jsonb,
  dedupe_key text,
  detected_at timestamptz not null default now()
);

create index if not exists idx_automation_event_log_org_site
  on public.automation_event_log(organization_id, website_id, detected_at desc);

create unique index if not exists uq_automation_event_dedupe
  on public.automation_event_log(website_id, dedupe_key)
  where dedupe_key is not null;

-- ============================================================================
-- 5. EXTEND AUTOPILOT_ACTIONS & AUTOPILOT_EXECUTIONS
-- ============================================================================
alter table public.autopilot_actions
  add column if not exists rule_id uuid references public.autopilot_rules(id) on delete set null,
  add column if not exists trigger_evidence jsonb not null default '{}'::jsonb,
  add column if not exists approval_status text not null default 'pending',
  add column if not exists changes_requested_reason text,
  add column if not exists initiating_identity text not null default 'user',
  add column if not exists initiated_by_user_id uuid references auth.users(id) on delete set null,
  add column if not exists started_at timestamptz,
  add column if not exists completed_at timestamptz;

alter table public.autopilot_actions drop constraint if exists autopilot_actions_approval_status_check;
alter table public.autopilot_actions
  add constraint autopilot_actions_approval_status_check
  check (approval_status in ('not_required', 'pending', 'approved', 'rejected', 'changes_requested'));

alter table public.autopilot_actions drop constraint if exists autopilot_actions_initiating_identity_check;
alter table public.autopilot_actions
  add constraint autopilot_actions_initiating_identity_check
  check (initiating_identity in ('user', 'automation_rule', 'worker', 'system'));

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
      'landing_page_copy',
      'create_recommendation',
      'create_content_brief',
      'generate_content_draft',
      'create_citation_opportunity',
      'create_notification',
      'schedule_content',
      'publish_cms_content',
      'trigger_recrawl',
      'generate_report'
    )
  );

create index if not exists idx_autopilot_actions_rule
  on public.autopilot_actions(rule_id) where rule_id is not null;

alter table public.autopilot_executions
  add column if not exists rule_id uuid references public.autopilot_rules(id) on delete set null,
  add column if not exists worker_id text,
  add column if not exists error_details jsonb,
  add column if not exists retry_count int not null default 0;

alter table public.autopilot_executions drop constraint if exists autopilot_executions_execution_type_check;
alter table public.autopilot_executions
  add constraint autopilot_executions_execution_type_check
  check (
    execution_type in (
      'plan',
      'approve',
      'reject',
      'request_changes',
      'execute',
      'verify',
      'rollback',
      'cancel',
      'rule_trigger',
      'monitoring_scan',
      'create_artifact'
    )
  );

create table if not exists public.automation_approvals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  autopilot_action_id uuid not null references public.autopilot_actions(id) on delete cascade,
  decision text not null check (
    decision in ('submitted', 'approved', 'rejected', 'changes_requested', 'cancelled')
  ),
  reason text,
  proposed_diff_snapshot jsonb not null default '[]'::jsonb,
  evidence_snapshot jsonb not null default '[]'::jsonb,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_role text,
  created_at timestamptz not null default now()
);

create index if not exists idx_automation_approvals_action
  on public.automation_approvals(autopilot_action_id, created_at desc);

-- ============================================================================
-- 6. HARDENED POSTGRESQL BACKGROUND JOB QUEUE & ATTEMPTS
-- ============================================================================
alter table public.background_jobs
  add column if not exists rule_id uuid references public.autopilot_rules(id) on delete set null,
  add column if not exists schedule_id uuid references public.automation_schedules(id) on delete set null,
  add column if not exists priority int not null default 50 check (priority between 1 and 100),
  add column if not exists max_attempts int not null default 3 check (max_attempts between 1 and 10),
  add column if not exists locked_by text,
  add column if not exists locked_at timestamptz,
  add column if not exists lease_expires_at timestamptz,
  add column if not exists heartbeat_at timestamptz,
  add column if not exists backoff_seconds int not null default 30,
  add column if not exists started_at timestamptz,
  add column if not exists completed_at timestamptz,
  add column if not exists dead_lettered_at timestamptz,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid references auth.users(id) on delete set null,
  add column if not exists idempotency_key text;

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
      'notification_digest',
      'monitoring_scan',
      'rule_evaluation',
      'content_publish',
      'content_schedule',
      'report_generate',
      'citation_opportunity',
      'recommendation_sync',
      'content_brief_generate'
    )
  );

create unique index if not exists uq_background_jobs_org_idempotency
  on public.background_jobs(organization_id, idempotency_key)
  where idempotency_key is not null;

create index if not exists idx_background_jobs_priority_queue
  on public.background_jobs(status, priority desc, run_after asc, created_at asc);

create index if not exists idx_background_jobs_lease
  on public.background_jobs(status, lease_expires_at)
  where status = 'running';

create table if not exists public.background_job_attempts (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.background_jobs(id) on delete cascade,
  organization_id uuid references public.organizations(id) on delete cascade,
  attempt_number int not null check (attempt_number >= 1),
  worker_id text,
  status text not null check (status in ('started', 'completed', 'failed', 'lease_expired', 'cancelled')),
  error_message text,
  error_details jsonb,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  duration_ms int
);

create index if not exists idx_background_job_attempts_job
  on public.background_job_attempts(job_id, attempt_number desc);

-- Atomic job claiming with FOR UPDATE SKIP LOCKED + lease expiration recovery
create or replace function public.claim_next_background_jobs(
  p_worker_id text,
  p_job_types text[],
  p_limit int default 5,
  p_lease_seconds int default 120
)
returns setof public.background_jobs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_lease_until timestamptz := now() + make_interval(secs => greatest(30, p_lease_seconds));
begin
  -- 1. Recover stale running leases before claiming
  update public.background_jobs bj
     set status = case
                    when bj.attempts >= bj.max_attempts then 'dead_letter'::public.job_status
                    else 'queued'::public.job_status
                  end,
         dead_lettered_at = case
                              when bj.attempts >= bj.max_attempts then v_now
                              else bj.dead_lettered_at
                            end,
         run_after = case
                       when bj.attempts < bj.max_attempts
                         then v_now + make_interval(secs => least(3600, bj.backoff_seconds * power(2, greatest(0, bj.attempts - 1))::int))
                       else bj.run_after
                     end,
         locked_by = null,
         locked_at = null,
         lease_expires_at = null,
         last_error = coalesce(bj.last_error, 'Worker lease expired before completion.')
   where bj.status = 'running'
     and bj.lease_expires_at is not null
     and bj.lease_expires_at < v_now
     and bj.job_type = any(p_job_types);

  -- 2. Atomically lock and claim eligible queued jobs using SKIP LOCKED
  return query
  with candidate as (
    select bj.id
      from public.background_jobs bj
      left join public.organizations org on org.id = bj.organization_id
      left join public.autopilot_safety_policies asp on asp.website_id = bj.website_id
     where bj.status = 'queued'
       and bj.run_after <= v_now
       and bj.job_type = any(p_job_types)
       and (
         bj.job_type not in (
           'autopilot_execute', 'autopilot_verify', 'autopilot_rollback',
           'monitoring_scan', 'rule_evaluation', 'content_publish', 'content_schedule'
         )
         or (
           coalesce(org.autopilot_kill_switch_active, false) = false
           and coalesce(asp.emergency_stop_active, false) = false
         )
       )
     order by bj.priority desc, bj.run_after asc, bj.created_at asc
     for update of bj skip locked
     limit greatest(1, least(25, p_limit))
  )
  update public.background_jobs bj
     set status = 'running',
         locked_by = p_worker_id,
         locked_at = v_now,
         heartbeat_at = v_now,
         lease_expires_at = v_lease_until,
         started_at = coalesce(bj.started_at, v_now),
         attempts = bj.attempts + 1,
         updated_at = v_now
    from candidate c
   where bj.id = c.id
  returning bj.*;
end;
$$;

-- ============================================================================
-- 7. UPDATED_AT TRIGGERS & STRICT ORGANIZATION RLS + RBAC
-- ============================================================================
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'autopilot_rules',
    'automation_schedules'
  ] loop
    execute format(
      'drop trigger if exists trg_%I_updated_at on public.%I;
       create trigger trg_%I_updated_at before update on public.%I
       for each row execute function public.set_updated_at();',
      tbl, tbl, tbl, tbl
    );
  end loop;
end $$;

alter table public.autopilot_rules enable row level security;
alter table public.autopilot_rule_conditions enable row level security;
alter table public.automation_schedules enable row level security;
alter table public.automation_event_log enable row level security;
alter table public.automation_approvals enable row level security;
alter table public.background_job_attempts enable row level security;

-- Rules & Schedules & Approvals: select by member, write by editor+, delete by admin+
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'autopilot_rules',
    'autopilot_rule_conditions',
    'automation_schedules',
    'automation_approvals'
  ] loop
    execute format(
      'drop policy if exists "%s_select_member" on public.%I;
       create policy "%s_select_member" on public.%I for select to authenticated
         using (public.is_org_member(organization_id));
       drop policy if exists "%s_insert_editor" on public.%I;
       create policy "%s_insert_editor" on public.%I for insert to authenticated
         with check (public.is_org_member(organization_id, array[''owner'',''admin'',''manager'',''editor'']::public.org_role[]));
       drop policy if exists "%s_update_editor" on public.%I;
       create policy "%s_update_editor" on public.%I for update to authenticated
         using (public.is_org_member(organization_id, array[''owner'',''admin'',''manager'',''editor'']::public.org_role[]))
         with check (public.is_org_member(organization_id, array[''owner'',''admin'',''manager'',''editor'']::public.org_role[]));
       drop policy if exists "%s_delete_admin" on public.%I;
       create policy "%s_delete_admin" on public.%I for delete to authenticated
         using (public.is_org_member(organization_id, array[''owner'',''admin'']::public.org_role[]));',
      tbl, tbl, tbl, tbl, tbl, tbl, tbl, tbl, tbl, tbl, tbl, tbl, tbl, tbl, tbl, tbl
    );
  end loop;
end $$;

-- Monitoring event logs & background job attempts: member read, editor+ insert
drop policy if exists "automation_event_log_select_member" on public.automation_event_log;
create policy "automation_event_log_select_member" on public.automation_event_log
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "automation_event_log_insert_editor" on public.automation_event_log;
create policy "automation_event_log_insert_editor" on public.automation_event_log
  for insert to authenticated
  with check (public.is_org_member(organization_id, array['owner','admin','manager','editor']::public.org_role[]));

drop policy if exists "background_job_attempts_select_member" on public.background_job_attempts;
create policy "background_job_attempts_select_member" on public.background_job_attempts
  for select to authenticated
  using (organization_id is not null and public.is_org_member(organization_id));

notify pgrst, 'reload schema';
