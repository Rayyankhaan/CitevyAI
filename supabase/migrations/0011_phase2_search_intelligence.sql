-- Citevy AI — Phase 2: Real Keyword Intelligence, Clustering, Competitor Pages, Content Gaps & Rank Tracking
-- Target: Supabase PostgreSQL (safe and idempotent after 0001..0010)

create extension if not exists pgcrypto;

-- ============================================================================
-- 1. EXTEND AI PROVIDER USAGE FEATURE CHECK FOR KEYWORD INTENT & CLUSTERING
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
      'keyword_opportunity_synthesis'
    )
  );

-- ============================================================================
-- 2. KEYWORD RESEARCH RUNS (PERSISTED DISCOVERY SESSIONS)
-- ============================================================================
create table if not exists public.keyword_research_runs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  seed_keyword text not null,
  domain text not null,
  country text not null default 'US',
  language text not null default 'en',
  target_intent text,
  competitor_domains text[] not null default '{}',
  provider_id text not null,
  provider_label text not null,
  metrics_available boolean not null default false,
  status text not null default 'completed' check (status in ('running', 'completed', 'partial', 'failed')),
  results_count int not null default 0,
  clusters_count int not null default 0,
  error_message text,
  metadata_json jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_keyword_research_runs_org_site
  on public.keyword_research_runs(organization_id, website_id, created_at desc);

-- ============================================================================
-- 3. EXTEND KEYWORD_RESEARCH_RECORDS WITH LANGUAGE, TRENDS, SOURCE & OVERRIDE
-- ============================================================================
alter table public.keyword_research_records
  add column if not exists run_id uuid references public.keyword_research_runs(id) on delete set null,
  add column if not exists language text not null default 'en',
  add column if not exists provider_id text not null default 'manual',
  add column if not exists intent_source text not null default 'provider'
    check (intent_source in ('provider', 'ai_gemini', 'heuristic', 'user_override')),
  add column if not exists user_corrected_intent text
    check (user_corrected_intent is null or user_corrected_intent in ('Transactional', 'Commercial', 'Local', 'Informational', 'Navigational')),
  add column if not exists trend_json jsonb,
  add column if not exists matching_page_urls text[] not null default '{}',
  add column if not exists serp_features_json jsonb not null default '[]'::jsonb;

create index if not exists idx_keyword_research_records_run
  on public.keyword_research_records(run_id)
  where run_id is not null;

-- ============================================================================
-- 4. KEYWORD TOPIC CLUSTERS (NON-OVERLAPPING SEMANTIC CLUSTERS)
-- ============================================================================
create table if not exists public.keyword_clusters (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  run_id uuid references public.keyword_research_runs(id) on delete set null,
  cluster_name text not null,
  main_topic text not null,
  primary_keyword text not null,
  normalized_primary_keyword text not null,
  primary_intent text not null default 'Informational'
    check (primary_intent in ('Transactional', 'Commercial', 'Local', 'Informational', 'Navigational')),
  supporting_keywords_json jsonb not null default '[]'::jsonb,
  intent_distribution_json jsonb not null default '{}'::jsonb,
  matching_pages_json jsonb not null default '[]'::jsonb,
  missing_content_opportunities_json jsonb not null default '[]'::jsonb,
  keyword_count int not null default 1 check (keyword_count >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (website_id, normalized_primary_keyword)
);

create index if not exists idx_keyword_clusters_org_site
  on public.keyword_clusters(organization_id, website_id, updated_at desc);

-- ============================================================================
-- 5. COMPETITOR CRAWLED PAGES (INDIVIDUAL SSRF-CRAWLED COMPETITOR URLS)
-- ============================================================================
create table if not exists public.competitor_crawled_pages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  competitor_id uuid not null references public.competitors(id) on delete cascade,
  competitor_domain text not null,
  url text not null,
  http_status int not null,
  title text,
  meta_description text,
  h1_texts text[] not null default '{}',
  headings_json jsonb not null default '[]'::jsonb,
  internal_links_count int not null default 0,
  internal_links_sample text[] not null default '{}',
  schema_types text[] not null default '{}',
  word_count int not null default 0,
  extracted_topics text[] not null default '{}',
  response_time_ms int,
  crawled_at timestamptz not null default now(),
  unique (competitor_id, url)
);

create index if not exists idx_competitor_crawled_pages_site_comp
  on public.competitor_crawled_pages(website_id, competitor_id, crawled_at desc);

-- ============================================================================
-- 6. CONTENT GAPS & PRIORITIZED CONTENT OPPORTUNITIES
-- ============================================================================
create table if not exists public.content_gaps (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  gap_type text not null check (
    gap_type in (
      'missing_topic',
      'missing_supporting_article',
      'missing_landing_page',
      'weak_existing_page',
      'content_improvement'
    )
  ),
  severity text not null default 'Medium' check (severity in ('Critical', 'High', 'Medium', 'Low')),
  title text not null,
  topic text not null,
  target_url text,
  competitor_domain text,
  recommended_page_type text not null default 'article',
  source_pages_json jsonb not null default '[]'::jsonb,
  crawl_evidence_json jsonb not null default '[]'::jsonb,
  status text not null default 'open' check (status in ('open', 'in_progress', 'addressed', 'dismissed')),
  detected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_content_gaps_org_site
  on public.content_gaps(organization_id, website_id, status, detected_at desc);

create table if not exists public.content_opportunities (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  title text not null,
  primary_keyword text not null,
  normalized_primary_keyword text not null,
  supporting_keywords_json jsonb not null default '[]'::jsonb,
  search_intent text not null default 'Commercial'
    check (search_intent in ('Transactional', 'Commercial', 'Local', 'Informational', 'Navigational')),
  recommended_page_type text not null default 'article',
  target_url text not null,
  content_brief text not null,
  internal_link_suggestions_json jsonb not null default '[]'::jsonb,
  evidence_source_json jsonb not null default '{}'::jsonb,
  priority_score int not null default 0,
  status text not null default 'open' check (status in ('open', 'sent_to_studio', 'drafted', 'dismissed')),
  linked_draft_id uuid references public.content_drafts(id) on delete set null,
  linked_gap_id uuid references public.content_gaps(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (website_id, normalized_primary_keyword)
);

create index if not exists idx_content_opportunities_org_site
  on public.content_opportunities(organization_id, website_id, priority_score desc);

-- ============================================================================
-- 7. KEYWORD RANK TRACKING EXTENSIONS & POSITION HISTORY
-- ============================================================================
alter table public.tracked_keywords
  add column if not exists country text not null default 'US',
  add column if not exists language text not null default 'en',
  add column if not exists device text not null default 'desktop' check (device in ('desktop', 'mobile')),
  add column if not exists previous_position numeric(6,1),
  add column if not exists position_change numeric(6,1),
  add column if not exists ranking_url text,
  add column if not exists serp_features_json jsonb not null default '[]'::jsonb,
  add column if not exists provider_id text,
  add column if not exists is_measured boolean not null default false,
  add column if not exists last_checked_at timestamptz,
  add column if not exists last_error text;

alter table public.tracked_keywords
  alter column current_position type numeric(6,1);

create table if not exists public.rank_tracking_history (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  tracked_keyword_id uuid not null references public.tracked_keywords(id) on delete cascade,
  keyword text not null,
  country text not null default 'US',
  device text not null default 'desktop' check (device in ('desktop', 'mobile')),
  ranking_url text,
  organic_position numeric(6,1),
  previous_position numeric(6,1),
  position_delta numeric(6,1),
  serp_features_json jsonb not null default '[]'::jsonb,
  provider_id text not null,
  provider_label text not null,
  is_measured boolean not null default false,
  measured_at timestamptz not null default now(),
  raw_metadata_json jsonb not null default '{}'::jsonb
);

create index if not exists idx_rank_tracking_history_kw_date
  on public.rank_tracking_history(tracked_keyword_id, measured_at desc);
create index if not exists idx_rank_tracking_history_site
  on public.rank_tracking_history(organization_id, website_id, measured_at desc);

-- ============================================================================
-- 8. TRIGGERS & STRICT ORGANIZATION RLS FOR PHASE 2 TABLES
-- ============================================================================
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'keyword_research_runs',
    'keyword_clusters',
    'content_gaps',
    'content_opportunities'
  ] loop
    execute format(
      'drop trigger if exists trg_%I_updated_at on public.%I;
       create trigger trg_%I_updated_at before update on public.%I
       for each row execute function public.set_updated_at();',
      tbl, tbl, tbl, tbl
    );
  end loop;
end $$;

alter table public.keyword_research_runs enable row level security;
alter table public.keyword_clusters enable row level security;
alter table public.competitor_crawled_pages enable row level security;
alter table public.content_gaps enable row level security;
alter table public.content_opportunities enable row level security;
alter table public.rank_tracking_history enable row level security;

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'keyword_research_runs',
    'keyword_clusters',
    'competitor_crawled_pages',
    'content_gaps',
    'content_opportunities',
    'rank_tracking_history'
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
