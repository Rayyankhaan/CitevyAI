-- RankPilot AI — Phase 2 Database Schema Extensions
-- Target: Supabase PostgreSQL
-- Idempotent migration extending Phase 1 crawler, SEO findings, crawler auditor, and recommendations tables.

-- ============================================================================
-- 1. EXTEND CRAWL_JOBS
-- ============================================================================
alter table public.crawl_jobs
  add column if not exists triggered_by uuid references auth.users(id) on delete set null,
  add column if not exists config_json jsonb not null default '{}'::jsonb,
  add column if not exists pages_queued int not null default 0,
  add column if not exists errors_count int not null default 0,
  add column if not exists critical_count int not null default 0,
  add column if not exists high_count int not null default 0,
  add column if not exists medium_count int not null default 0,
  add column if not exists low_count int not null default 0,
  add column if not exists robots_summary jsonb not null default '{}'::jsonb,
  add column if not exists sitemap_summary jsonb not null default '{}'::jsonb;

-- ============================================================================
-- 2. EXTEND CRAWLED_PAGES (REAL HTML SIGNALS, NO FAKE CWV)
-- ============================================================================
alter table public.crawled_pages
  add column if not exists depth int not null default 0,
  add column if not exists response_time_ms int,
  add column if not exists html_size_bytes int,
  add column if not exists content_type text,
  add column if not exists robots_meta text,
  add column if not exists x_robots_tag text,
  add column if not exists blocked_by_robots boolean not null default false,
  add column if not exists redirect_chain jsonb not null default '[]'::jsonb,
  add column if not exists final_url text,
  add column if not exists h1_texts text[] not null default '{}',
  add column if not exists headings_json jsonb not null default '[]'::jsonb,
  add column if not exists internal_links_count int not null default 0,
  add column if not exists external_links_count int not null default 0,
  add column if not exists incoming_internal_links int not null default 0,
  add column if not exists broken_links_json jsonb not null default '[]'::jsonb,
  add column if not exists images_total int not null default 0,
  add column if not exists images_missing_alt int not null default 0,
  add column if not exists images_empty_alt int not null default 0,
  add column if not exists images_missing_dimensions int not null default 0,
  add column if not exists html_lang text,
  add column if not exists has_viewport boolean not null default false,
  add column if not exists has_mixed_content boolean not null default false,
  add column if not exists json_ld_valid boolean,
  add column if not exists script_count int not null default 0,
  add column if not exists stylesheet_count int not null default 0,
  add column if not exists word_count int not null default 0,
  add column if not exists error_message text;

create unique index if not exists uq_crawled_pages_job_url
  on public.crawled_pages(crawl_job_id, url);

-- ============================================================================
-- 3. EXTEND SEO_FINDINGS (RULE IDS, EVIDENCE, DEDUP, SEVERITIES)
-- ============================================================================
alter table public.seo_findings
  add column if not exists crawl_job_id uuid references public.crawl_jobs(id) on delete cascade,
  add column if not exists rule_id text not null default 'legacy',
  add column if not exists category text not null default 'technical',
  add column if not exists affected_url text,
  add column if not exists evidence jsonb not null default '[]'::jsonb,
  add column if not exists recommended_fix text not null default '',
  add column if not exists confidence int not null default 95 check (confidence between 0 and 100),
  add column if not exists detected_at timestamptz not null default now();

-- Expand severity check constraint to support Critical, High, Medium, Low, Warning, Info
alter table public.seo_findings drop constraint if exists seo_findings_severity_check;
alter table public.seo_findings
  add constraint seo_findings_severity_check
  check (severity in ('Critical', 'High', 'Medium', 'Low', 'Warning', 'Info'));

create index if not exists idx_seo_findings_job
  on public.seo_findings(crawl_job_id, severity, category);

create unique index if not exists uq_seo_findings_dedup
  on public.seo_findings(crawl_job_id, rule_id, coalesce(affected_url, ''))
  where crawl_job_id is not null;

-- ============================================================================
-- 4. ROBOTS_ANALYSES & SITEMAP_ANALYSES
-- ============================================================================
create table if not exists public.robots_analyses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  crawl_job_id uuid references public.crawl_jobs(id) on delete set null,
  robots_url text not null,
  fetch_status int not null default 0,
  found boolean not null default false,
  raw_content text,
  parse_errors jsonb not null default '[]'::jsonb,
  sitemaps_declared text[] not null default '{}',
  rules_json jsonb not null default '[]'::jsonb,
  blocked_paths_sample text[] not null default '{}',
  analyzed_at timestamptz not null default now()
);

create index if not exists idx_robots_analyses_org_site
  on public.robots_analyses(organization_id, website_id, analyzed_at desc);

create table if not exists public.sitemap_analyses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  crawl_job_id uuid references public.crawl_jobs(id) on delete set null,
  sitemap_url text not null,
  sitemap_type text not null default 'unknown' check (sitemap_type in ('urlset', 'sitemapindex', 'unknown')),
  fetch_status int not null default 0,
  valid boolean not null default false,
  total_urls int not null default 0,
  sample_urls jsonb not null default '[]'::jsonb,
  child_sitemaps text[] not null default '{}',
  errors jsonb not null default '[]'::jsonb,
  missing_from_crawl_count int not null default 0,
  non_200_sample jsonb not null default '[]'::jsonb,
  analyzed_at timestamptz not null default now()
);

create index if not exists idx_sitemap_analyses_org_site
  on public.sitemap_analyses(organization_id, website_id, analyzed_at desc);

alter table public.robots_analyses enable row level security;
alter table public.sitemap_analyses enable row level security;

do $$ begin
  create policy "robots_analyses_select_member" on public.robots_analyses
    for select to authenticated using (public.is_org_member(organization_id));
exception when duplicate_object then null; end $$;

do $$ begin
  create policy "robots_analyses_insert_editor" on public.robots_analyses
    for insert to authenticated
    with check (public.is_org_member(organization_id, array['owner','admin','editor']::public.org_role[]));
exception when duplicate_object then null; end $$;

do $$ begin
  create policy "robots_analyses_update_editor" on public.robots_analyses
    for update to authenticated
    using (public.is_org_member(organization_id, array['owner','admin','editor']::public.org_role[]))
    with check (public.is_org_member(organization_id, array['owner','admin','editor']::public.org_role[]));
exception when duplicate_object then null; end $$;

do $$ begin
  create policy "robots_analyses_delete_admin" on public.robots_analyses
    for delete to authenticated
    using (public.is_org_member(organization_id, array['owner','admin']::public.org_role[]));
exception when duplicate_object then null; end $$;

do $$ begin
  create policy "sitemap_analyses_select_member" on public.sitemap_analyses
    for select to authenticated using (public.is_org_member(organization_id));
exception when duplicate_object then null; end $$;

do $$ begin
  create policy "sitemap_analyses_insert_editor" on public.sitemap_analyses
    for insert to authenticated
    with check (public.is_org_member(organization_id, array['owner','admin','editor']::public.org_role[]));
exception when duplicate_object then null; end $$;

do $$ begin
  create policy "sitemap_analyses_update_editor" on public.sitemap_analyses
    for update to authenticated
    using (public.is_org_member(organization_id, array['owner','admin','editor']::public.org_role[]))
    with check (public.is_org_member(organization_id, array['owner','admin','editor']::public.org_role[]));
exception when duplicate_object then null; end $$;

do $$ begin
  create policy "sitemap_analyses_delete_admin" on public.sitemap_analyses
    for delete to authenticated
    using (public.is_org_member(organization_id, array['owner','admin']::public.org_role[]));
exception when duplicate_object then null; end $$;

-- ============================================================================
-- 5. EXTEND CRAWLER_POLICIES (AI CRAWLER AUDITOR EVIDENCE)
-- ============================================================================
alter table public.crawler_policies
  add column if not exists crawl_job_id uuid references public.crawl_jobs(id) on delete set null,
  add column if not exists explicit_policy boolean not null default false,
  add column if not exists policy_status text not null default 'allowed',
  add column if not exists bot_category text not null default 'search_crawler',
  add column if not exists matched_rules jsonb not null default '[]'::jsonb,
  add column if not exists source_evidence text,
  add column if not exists explanation text,
  add column if not exists analyzed_at timestamptz not null default now();

alter table public.crawler_policies drop constraint if exists crawler_policies_policy_status_check;
alter table public.crawler_policies
  add constraint crawler_policies_policy_status_check
  check (policy_status in ('allowed', 'blocked', 'partially_restricted', 'unspecified'));

alter table public.crawler_policies drop constraint if exists crawler_policies_bot_category_check;
alter table public.crawler_policies
  add constraint crawler_policies_bot_category_check
  check (bot_category in ('search_crawler', 'user_fetcher', 'model_training', 'dual_purpose'));

-- ============================================================================
-- 6. EXTEND RECOMMENDATIONS
-- ============================================================================
alter table public.recommendations
  add column if not exists crawl_job_id uuid references public.crawl_jobs(id) on delete set null,
  add column if not exists rule_id text,
  add column if not exists problem text,
  add column if not exists affected_pages jsonb not null default '[]'::jsonb,
  add column if not exists severity text not null default 'Medium',
  add column if not exists estimated_impact text,
  add column if not exists suggested_action text,
  add column if not exists implementation_guidance text;

alter table public.recommendations drop constraint if exists recommendations_status_check;
alter table public.recommendations
  add constraint recommendations_status_check
  check (status in ('pending', 'approved', 'dismissed', 'completed', 'new', 'queued'));

alter table public.recommendations alter column status set default 'pending';

create index if not exists idx_recommendations_job
  on public.recommendations(crawl_job_id, status);

-- ============================================================================
-- 7. ALLOW USAGE_RECORDS INSERT BY ORG EDITORS (FOR PHASE 2 CRAWL QUOTA LOGGING)
-- ============================================================================
do $$ begin
  create policy "usage_records_insert_editor" on public.usage_records
    for insert to authenticated
    with check (public.is_org_member(organization_id, array['owner','admin','editor']::public.org_role[]));
exception when duplicate_object then null; end $$;

-- ============================================================================
-- 8. EXPAND BACKGROUND_JOBS TYPES FOR MANUAL & ON-DEMAND CRAWLS
-- ============================================================================
alter table public.background_jobs drop constraint if exists background_jobs_job_type_check;
alter table public.background_jobs
  add constraint background_jobs_job_type_check
  check (job_type in ('scheduled_crawl', 'manual_crawl', 'ai_visibility_batch', 'gbp_sync', 'weekly_digest'));
