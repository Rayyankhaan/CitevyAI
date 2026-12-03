-- RankPilot AI — Phase 4 Database Schema & Row Level Security
-- SEO Strategy Planner, Keyword Research Hygiene, Landing Page Intelligence,
-- SEO Change Management & 14/30-Day Performance Checkpoints.
-- Idempotent migration extending Phase 1–3 schema.

-- ============================================================================
-- 1. EXTEND AI_PROVIDER_USAGE FEATURE CONSTRAINT & CONTENT_DRAFTS FORMATS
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
      'landing_optimization'
    )
  );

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
      'Content Refresh'
    )
  );

-- ============================================================================
-- 2. KEYWORD RESEARCH RECORDS (DATA HYGIENE: NULL = UNKNOWN, NEVER INVENTED)
-- ============================================================================
create table if not exists public.keyword_research_records (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  tracked_keyword_id uuid references public.tracked_keywords(id) on delete set null,
  keyword text not null check (char_length(trim(keyword)) between 1 and 200),
  normalized_keyword text not null,
  search_intent text not null default 'Commercial' check (
    search_intent in ('Transactional', 'Commercial', 'Local', 'Informational', 'Navigational')
  ),
  monthly_volume int check (monthly_volume is null or monthly_volume >= 0),
  keyword_difficulty int check (keyword_difficulty is null or (keyword_difficulty between 0 and 100)),
  cpc_usd numeric(8,2) check (cpc_usd is null or cpc_usd >= 0),
  research_source text not null default 'Manual / Unresearched',
  country_database text not null default 'US',
  retrieved_at timestamptz,
  is_stale boolean not null default false,
  priority_score int not null default 0,
  notes text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (website_id, normalized_keyword, country_database)
);

create index if not exists idx_keyword_research_org_site
  on public.keyword_research_records(organization_id, website_id, priority_score desc);

-- ============================================================================
-- 3. SEO PAGE MAPS (1 PRIMARY QUERY PER PAGE, STATUS & REVIEW CADENCE)
-- ============================================================================
create table if not exists public.seo_page_maps (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  crawled_page_id uuid references public.crawled_pages(id) on delete set null,
  page_url text not null,
  page_type text not null default 'other' check (
    page_type in (
      'home',
      'service',
      'product',
      'pillar',
      'cluster_industry',
      'cluster_location',
      'cluster_use_case',
      'comparison',
      'calculator',
      'case_study',
      'article',
      'hub',
      'landing',
      'other'
    )
  ),
  primary_query text,
  normalized_primary_query text,
  primary_research_id uuid references public.keyword_research_records(id) on delete set null,
  supporting_queries_json jsonb not null default '[]'::jsonb,
  search_intent text not null default 'None' check (
    search_intent in ('Transactional', 'Commercial', 'Local', 'Informational', 'Navigational', 'None')
  ),
  monthly_volume int check (monthly_volume is null or monthly_volume >= 0),
  keyword_difficulty int check (keyword_difficulty is null or (keyword_difficulty between 0 and 100)),
  cpc_usd numeric(8,2) check (cpc_usd is null or cpc_usd >= 0),
  research_source text not null default 'None yet',
  research_country text not null default 'US',
  research_retrieved_at timestamptz,
  is_research_stale boolean not null default false,
  first_change text not null default 'None',
  status text not null default 'Proposed' check (
    status in ('Proposed', 'Shipped', 'Waiting', 'Hold', 'Done')
  ),
  shipped_at timestamptz,
  last_change_at timestamptz,
  next_review_date timestamptz,
  cannibalization_group text,
  redirect_plan text,
  internal_link_targets_json jsonb not null default '[]'::jsonb,
  commodity_evidence_json jsonb not null default '[]'::jsonb,
  checklist_json jsonb not null default '{}'::jsonb,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (website_id, page_url)
);

create index if not exists idx_seo_page_maps_org_site
  on public.seo_page_maps(organization_id, website_id, status);
create index if not exists idx_seo_page_maps_cannibal
  on public.seo_page_maps(website_id, normalized_primary_query)
  where normalized_primary_query is not null;

-- ============================================================================
-- 4. SEO CONTENT PLANS (NEW PAGE OPPORTUNITIES, CLUSTERS, PRODUCTION QUEUE)
-- ============================================================================
create table if not exists public.seo_content_plans (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  plan_kind text not null default 'new_page' check (
    plan_kind in ('new_page', 'cluster_page', 'content_queue')
  ),
  page_name text not null,
  target_url text not null,
  pillar_url text,
  cluster_type text default 'service' check (
    cluster_type in (
      'service',
      'industry',
      'use_case',
      'location',
      'comparison',
      'calculator',
      'case_study',
      'how_to',
      'other'
    )
  ),
  primary_query text,
  supporting_queries_json jsonb not null default '[]'::jsonb,
  search_intent text not null default 'Commercial' check (
    search_intent in ('Transactional', 'Commercial', 'Local', 'Informational', 'Navigational', 'None')
  ),
  monthly_volume int check (monthly_volume is null or monthly_volume >= 0),
  keyword_difficulty int check (keyword_difficulty is null or (keyword_difficulty between 0 and 100)),
  cpc_usd numeric(8,2) check (cpc_usd is null or cpc_usd >= 0),
  priority_rank int not null default 50,
  sub_questions_json jsonb not null default '[]'::jsonb,
  first_party_proof_needed jsonb not null default '[]'::jsonb,
  first_party_evidence_supplied jsonb not null default '[]'::jsonb,
  commodity_test_passed boolean not null default false,
  serp_live_check_notes text not null default '',
  ships_only_if text not null default '',
  must_not_target_json jsonb not null default '[]'::jsonb,
  internal_links_to_add jsonb not null default '[]'::jsonb,
  thin_cluster_warning text,
  status text not null default 'Proposed' check (
    status in ('Proposed', 'Waiting for Data', 'Blocked', 'Draft', 'Ready for Approval', 'Approved', 'Shipped', 'Hold')
  ),
  linked_draft_id uuid references public.content_drafts(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_seo_content_plans_org_site
  on public.seo_content_plans(organization_id, website_id, priority_rank asc, created_at desc);

-- ============================================================================
-- 5. LANDING PAGE AUDITS & RECOMMENDATIONS
-- ============================================================================
create table if not exists public.landing_page_audits (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  crawled_page_id uuid references public.crawled_pages(id) on delete set null,
  page_url text not null,
  audience text not null default '',
  offer text not null default '',
  conversion_goal text not null default 'demo',
  traffic_source text not null default 'search',
  brand_voice text not null default 'professional',
  recommended_layout text not null default 'A' check (recommended_layout in ('A', 'B', 'C', 'D')),
  layout_rationale text not null default '',
  overall_score int not null default 0 check (overall_score between 0 and 100),
  section_scores_json jsonb not null default '{}'::jsonb,
  analysis_json jsonb not null default '{}'::jsonb,
  missing_proof_items jsonb not null default '[]'::jsonb,
  gsc_baseline_json jsonb,
  ai_provider text not null default 'deterministic',
  model_id text not null default 'rule-based',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_landing_page_audits_org_site
  on public.landing_page_audits(organization_id, website_id, created_at desc);

create table if not exists public.landing_page_recommendations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  audit_id uuid not null references public.landing_page_audits(id) on delete cascade,
  category text not null check (
    category in (
      'hero',
      'cta',
      'benefits',
      'how_it_works',
      'social_proof',
      'faq',
      'risk_reversal',
      'seo_meta',
      'aeo',
      'section_order',
      'mobile_ux',
      'typography_spacing'
    )
  ),
  priority text not null default 'High' check (priority in ('Critical', 'High', 'Medium', 'Low')),
  title text not null,
  current_evidence text not null,
  proposed_recommendation text not null,
  alternatives_json jsonb not null default '[]'::jsonb,
  requires_proof boolean not null default false,
  missing_proof_placeholder text,
  status text not null default 'open' check (status in ('open', 'drafted', 'approved', 'dismissed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_landing_recs_audit
  on public.landing_page_recommendations(audit_id, status);

-- ============================================================================
-- 6. SEO CHANGE CHECKPOINTS (14 & 30 DAY REVIEW + ROLLBACK RULES)
-- ============================================================================
create table if not exists public.seo_change_checkpoints (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  page_map_id uuid references public.seo_page_maps(id) on delete set null,
  draft_id uuid references public.content_drafts(id) on delete set null,
  autopilot_action_id uuid references public.autopilot_actions(id) on delete set null,
  affected_url text not null,
  change_type text not null check (
    change_type in (
      'title_meta',
      'copy_section',
      'internal_link',
      'new_page',
      'landing_optimization',
      'redirect',
      'schema'
    )
  ),
  original_value text not null,
  proposed_value text not null,
  reason text not null,
  evidence jsonb not null default '[]'::jsonb,
  expected_outcome text not null,
  redirect_plan text,
  approval_status text not null default 'pending_approval' check (
    approval_status in (
      'pending_approval',
      'approved',
      'rejected',
      'deployed',
      'measured_pass',
      'rollback_recommended',
      'rolled_back'
    )
  ),
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  deployed_at timestamptz,
  checkpoint_14d_at timestamptz,
  checkpoint_30d_at timestamptz,
  measurement_metric text not null,
  rollback_condition text not null,
  revert_order int not null default 1,
  overlaps_checkpoint_id uuid references public.seo_change_checkpoints(id) on delete set null,
  baseline_metrics_json jsonb,
  measured_14d_json jsonb,
  measured_30d_json jsonb,
  gsc_connected_at_measure boolean not null default false,
  google_update_detected boolean not null default false,
  evaluation_outcome text not null default 'awaiting_deploy' check (
    evaluation_outcome in (
      'awaiting_deploy',
      'monitoring',
      'hold_google_update',
      'healthy_pass',
      'rollback_recommended',
      'rolled_back'
    )
  ),
  rollback_recommendation_note text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_seo_checkpoints_org_site
  on public.seo_change_checkpoints(organization_id, website_id, approval_status, created_at desc);

-- ============================================================================
-- 7. UPDATED_AT TRIGGERS & STRICT ORGANIZATION RLS
-- ============================================================================
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'keyword_research_records',
    'seo_page_maps',
    'seo_content_plans',
    'landing_page_audits',
    'landing_page_recommendations',
    'seo_change_checkpoints'
  ] loop
    execute format(
      'drop trigger if exists trg_%I_updated_at on public.%I;
       create trigger trg_%I_updated_at before update on public.%I
       for each row execute function public.set_updated_at();',
      tbl, tbl, tbl, tbl
    );
  end loop;
end $$;

alter table public.keyword_research_records enable row level security;
alter table public.seo_page_maps enable row level security;
alter table public.seo_content_plans enable row level security;
alter table public.landing_page_audits enable row level security;
alter table public.landing_page_recommendations enable row level security;
alter table public.seo_change_checkpoints enable row level security;

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'keyword_research_records',
    'seo_page_maps',
    'seo_content_plans',
    'landing_page_audits',
    'landing_page_recommendations',
    'seo_change_checkpoints'
  ] loop
    execute format(
      'drop policy if exists "%s_select_member" on public.%I;
       create policy "%s_select_member" on public.%I for select to authenticated
         using (public.is_org_member(organization_id));
       drop policy if exists "%s_insert_editor" on public.%I;
       create policy "%s_insert_editor" on public.%I for insert to authenticated
         with check (public.is_org_member(organization_id, array[''owner'',''admin'',''editor'']::public.org_role[]));
       drop policy if exists "%s_update_editor" on public.%I;
       create policy "%s_update_editor" on public.%I for update to authenticated
         using (public.is_org_member(organization_id, array[''owner'',''admin'',''editor'']::public.org_role[]))
         with check (public.is_org_member(organization_id, array[''owner'',''admin'',''editor'']::public.org_role[]));
       drop policy if exists "%s_delete_admin" on public.%I;
       create policy "%s_delete_admin" on public.%I for delete to authenticated
         using (public.is_org_member(organization_id, array[''owner'',''admin'']::public.org_role[]));',
      tbl, tbl, tbl, tbl, tbl, tbl, tbl, tbl, tbl, tbl, tbl, tbl, tbl, tbl, tbl, tbl
    );
  end loop;
end $$;
