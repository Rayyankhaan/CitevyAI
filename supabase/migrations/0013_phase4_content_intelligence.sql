-- Citevy AI — Phase 4: Advanced Content Intelligence & Content Studio
-- Target: Supabase PostgreSQL (safe and idempotent after 0001..0012)

create extension if not exists pgcrypto;

-- ============================================================================
-- 1. EXTEND AI_PROVIDER_USAGE FEATURE CONSTRAINT
-- ============================================================================
alter table public.ai_provider_usage drop constraint if exists ai_provider_usage_feature_check;
alter table public.ai_provider_usage
  add constraint ai_provider_usage_feature_check
  check (
    feature in (
      'visibility_sampling',
      'geo_analysis',
      'aeo_analysis',
      'aio_synthesis',
      'content_generation',
      'knowledge_extraction',
      'seo_strategy_analysis',
      'landing_audit',
      'landing_optimization',
      'keyword_intent_classification',
      'keyword_opportunity_synthesis',
      'prompt_suggestion',
      'citation_opportunity_generation',
      'content_strategy',
      'content_brief',
      'content_rewrite',
      'content_optimization'
    )
  );

-- ============================================================================
-- 2. CONTENT CAMPAIGNS & EVIDENCE-DRIVEN STRATEGY PLANS
-- ============================================================================
create table if not exists public.content_campaigns (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 140),
  objective text not null default '',
  target_audience text not null default '',
  primary_topic text not null default '',
  start_date date,
  end_date date,
  status text not null default 'active' check (status in ('planned', 'active', 'paused', 'completed', 'archived')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_content_campaigns_org_site
  on public.content_campaigns(organization_id, website_id, created_at desc);

create table if not exists public.content_strategy_plans (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  campaign_id uuid references public.content_campaigns(id) on delete set null,
  recommendation_type text not null check (
    recommendation_type in (
      'new_pillar_page',
      'supporting_cluster_article',
      'comparison_page',
      'faq_aeo_expansion',
      'refresh_existing_page',
      'product_or_service_page',
      'tutorial_guide'
    )
  ),
  title text not null,
  target_keyword text not null,
  secondary_keywords text[] not null default '{}',
  cluster_name text,
  search_intent text not null default 'Commercial' check (
    search_intent in ('Transactional', 'Commercial', 'Local', 'Informational', 'Navigational')
  ),
  recommended_format text not null default 'SEO Article',
  target_url text not null default '/',
  priority_level text not null default 'High' check (priority_level in ('Critical', 'High', 'Medium', 'Low')),
  priority_score int not null default 70 check (priority_score between 0 and 100),
  rationale text not null default '',
  evidence_sources_json jsonb not null default '[]'::jsonb,
  linked_keyword_id uuid references public.keyword_research_records(id) on delete set null,
  linked_cluster_id uuid references public.keyword_clusters(id) on delete set null,
  linked_gap_id uuid references public.content_gaps(id) on delete set null,
  linked_citation_opportunity_id uuid references public.ai_citation_opportunities(id) on delete set null,
  ai_provider text not null default 'deterministic',
  status text not null default 'proposed' check (status in ('proposed', 'brief_created', 'scheduled', 'in_progress', 'completed', 'dismissed')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_content_strategy_org_site
  on public.content_strategy_plans(organization_id, website_id, priority_score desc, created_at desc);

-- ============================================================================
-- 3. ADVANCED CONTENT BRIEFS
-- ============================================================================
create table if not exists public.content_briefs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  strategy_plan_id uuid references public.content_strategy_plans(id) on delete set null,
  campaign_id uuid references public.content_campaigns(id) on delete set null,
  seo_title text not null,
  slug text not null,
  target_url text not null default '/',
  meta_description text not null default '',
  search_intent text not null default 'Informational' check (
    search_intent in ('Transactional', 'Commercial', 'Local', 'Informational', 'Navigational')
  ),
  primary_keyword text not null,
  secondary_keywords text[] not null default '{}',
  h1 text not null,
  outline_json jsonb not null default '[]'::jsonb,
  questions_to_answer jsonb not null default '[]'::jsonb,
  recommended_sections jsonb not null default '[]'::jsonb,
  internal_linking_suggestions jsonb not null default '[]'::jsonb,
  external_references_json jsonb not null default '[]'::jsonb,
  schema_recommendations jsonb not null default '[]'::jsonb,
  competitor_observations jsonb not null default '[]'::jsonb,
  ai_citation_opportunities jsonb not null default '[]'::jsonb,
  quality_requirements jsonb not null default '[]'::jsonb,
  target_word_count int not null default 1200 check (target_word_count between 100 and 15000),
  ai_provider text not null default 'deterministic',
  model_id text not null default 'rule-based',
  status text not null default 'draft' check (status in ('draft', 'approved', 'in_production', 'completed', 'archived')),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_content_briefs_org_site
  on public.content_briefs(organization_id, website_id, updated_at desc);

-- ============================================================================
-- 4. EXTEND CONTENT_DRAFTS & CONTENT_VERSIONS
-- ============================================================================
alter table public.content_drafts drop constraint if exists content_drafts_format_check;
alter table public.content_drafts
  add constraint content_drafts_format_check
  check (
    format in (
      'FAQPage Schema',
      'AEO Direct Answer',
      'SEO Page Brief',
      'SEO Article',
      'Landing Page Copy',
      'Landing Page Optimization',
      'Product Description',
      'FAQ Block',
      'Meta Tags',
      'Content Refresh',
      'Comparison Article',
      'Tutorial Guide'
    )
  );

alter table public.content_drafts drop constraint if exists content_drafts_status_check;
alter table public.content_drafts
  add constraint content_drafts_status_check
  check (status in ('draft', 'in_review', 'approved', 'scheduled', 'published', 'archived'));

alter table public.content_drafts
  add column if not exists brief_id uuid references public.content_briefs(id) on delete set null,
  add column if not exists campaign_id uuid references public.content_campaigns(id) on delete set null,
  add column if not exists assignee_user_id uuid references auth.users(id) on delete set null,
  add column if not exists reading_time_minutes int not null default 1 check (reading_time_minutes >= 0),
  add column if not exists optimization_score int check (optimization_score is null or (optimization_score between 0 and 100)),
  add column if not exists last_autosaved_at timestamptz,
  add column if not exists published_at timestamptz,
  add column if not exists published_url text,
  add column if not exists remote_cms_id text,
  add column if not exists updated_by uuid references auth.users(id) on delete set null;

create index if not exists idx_content_drafts_brief
  on public.content_drafts(brief_id) where brief_id is not null;
create index if not exists idx_content_drafts_campaign
  on public.content_drafts(campaign_id) where campaign_id is not null;

alter table public.content_versions
  add column if not exists source_action text not null default 'manual_save',
  add column if not exists brief_id uuid references public.content_briefs(id) on delete set null,
  add column if not exists optimization_score int check (optimization_score is null or (optimization_score between 0 and 100));

-- ============================================================================
-- 5. CONTENT CALENDAR ITEMS & APPROVAL WORKFLOW
-- ============================================================================
create table if not exists public.content_calendar_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  campaign_id uuid references public.content_campaigns(id) on delete set null,
  brief_id uuid references public.content_briefs(id) on delete set null,
  draft_id uuid references public.content_drafts(id) on delete set null,
  title text not null check (char_length(trim(title)) between 2 and 200),
  topic text not null default '',
  target_keyword text,
  target_url text not null default '/',
  assignee_user_id uuid references auth.users(id) on delete set null,
  assignee_email text,
  workflow_state text not null default 'planned' check (
    workflow_state in ('planned', 'drafting', 'review', 'approved', 'published')
  ),
  scheduled_publish_at timestamptz,
  due_at timestamptz,
  published_at timestamptz,
  notes text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_content_calendar_org_site
  on public.content_calendar_items(organization_id, website_id, workflow_state, due_at);

create table if not exists public.content_approvals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  draft_id uuid not null references public.content_drafts(id) on delete cascade,
  version_number int not null default 1 check (version_number >= 1),
  decision text not null check (decision in ('submitted_for_review', 'approved', 'changes_requested', 'rejected')),
  comment text not null default '',
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_email text,
  created_at timestamptz not null default now()
);

create index if not exists idx_content_approvals_draft
  on public.content_approvals(draft_id, created_at desc);

-- ============================================================================
-- 6. CONTENT PUBLISHING JOBS & OPTIMIZATION RUNS & PERFORMANCE SNAPSHOTS
-- ============================================================================
create table if not exists public.content_publishing_jobs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  draft_id uuid not null references public.content_drafts(id) on delete cascade,
  integration_id uuid references public.integrations(id) on delete set null,
  provider text not null check (provider in ('wordpress', 'webflow', 'shopify', 'custom_cms', 'webhook')),
  target_status text not null default 'draft' check (target_status in ('draft', 'scheduled', 'publish')),
  scheduled_for timestamptz,
  job_status text not null default 'queued' check (
    job_status in ('queued', 'publishing', 'published', 'draft_pushed', 'scheduled', 'failed', 'retry_scheduled')
  ),
  approved_by uuid not null references auth.users(id) on delete restrict,
  approved_at timestamptz not null default now(),
  remote_post_id text,
  remote_url text,
  http_status int,
  attempt_count int not null default 0 check (attempt_count >= 0),
  max_attempts int not null default 3 check (max_attempts >= 1),
  error_message text,
  request_summary_json jsonb not null default '{}'::jsonb,
  response_summary_json jsonb not null default '{}'::jsonb,
  published_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_content_pub_jobs_org_site
  on public.content_publishing_jobs(organization_id, website_id, created_at desc);
create index if not exists idx_content_pub_jobs_draft
  on public.content_publishing_jobs(draft_id, created_at desc);

create table if not exists public.content_optimization_runs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  draft_id uuid references public.content_drafts(id) on delete set null,
  brief_id uuid references public.content_briefs(id) on delete set null,
  target_url text not null default '/',
  primary_keyword text not null default '',
  overall_score int not null check (overall_score between 0 and 100),
  sub_scores_json jsonb not null default '{}'::jsonb,
  checks_json jsonb not null default '[]'::jsonb,
  keyword_density_pct numeric(5,2) not null default 0,
  stuffing_warning boolean not null default false,
  readability_grade text not null default 'Standard',
  word_count int not null default 0,
  recommendations_json jsonb not null default '[]'::jsonb,
  duplicate_risk_json jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_content_opt_runs_org_site
  on public.content_optimization_runs(organization_id, website_id, created_at desc);

create table if not exists public.content_performance_snapshots (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  draft_id uuid references public.content_drafts(id) on delete set null,
  page_url text not null,
  gsc_available boolean not null default false,
  ga4_available boolean not null default false,
  index_available boolean not null default false,
  ai_citations_available boolean not null default false,
  impressions int,
  clicks int,
  ctr numeric(6,4),
  avg_position numeric(6,2),
  organic_sessions int,
  indexed_status text not null default 'Unavailable',
  ai_citation_count int not null default 0,
  optimization_score int,
  provenance_notes text[] not null default '{}',
  measured_at timestamptz not null default now()
);

create index if not exists idx_content_perf_org_site
  on public.content_performance_snapshots(organization_id, website_id, measured_at desc);

-- ============================================================================
-- 7. UPDATED_AT TRIGGERS & STRICT ORGANIZATION RLS + RBAC
-- ============================================================================
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'content_campaigns',
    'content_strategy_plans',
    'content_briefs',
    'content_calendar_items',
    'content_publishing_jobs'
  ] loop
    execute format(
      'drop trigger if exists trg_%I_updated_at on public.%I;
       create trigger trg_%I_updated_at before update on public.%I
       for each row execute function public.set_updated_at();',
      tbl, tbl, tbl, tbl
    );
  end loop;
end $$;

alter table public.content_campaigns enable row level security;
alter table public.content_strategy_plans enable row level security;
alter table public.content_briefs enable row level security;
alter table public.content_calendar_items enable row level security;
alter table public.content_approvals enable row level security;
alter table public.content_publishing_jobs enable row level security;
alter table public.content_optimization_runs enable row level security;
alter table public.content_performance_snapshots enable row level security;

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'content_campaigns',
    'content_strategy_plans',
    'content_briefs',
    'content_calendar_items',
    'content_approvals',
    'content_publishing_jobs',
    'content_optimization_runs',
    'content_performance_snapshots'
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

notify pgrst, 'reload schema';
