-- Citevy AI — Real Competitor Crawl Snapshots, Comparisons & Active Job Concurrency Locks
-- Target: Supabase PostgreSQL (safe and idempotent after 0001..0008)

-- ============================================================================
-- 1. EXTEND COMPETITORS WITH REAL CRAWLED TELEMETRY METADATA
-- ============================================================================
alter table public.competitors
  add column if not exists crawl_status text not null default 'not_crawled'
    check (crawl_status in ('not_crawled', 'crawling', 'completed', 'failed')),
  add column if not exists last_crawled_at timestamptz,
  add column if not exists pages_crawled int not null default 0,
  add column if not exists indexable_pages int not null default 0,
  add column if not exists avg_response_time_ms int,
  add column if not exists title_coverage_pct numeric(5,2),
  add column if not exists meta_description_coverage_pct numeric(5,2),
  add column if not exists h1_coverage_pct numeric(5,2),
  add column if not exists avg_word_count int,
  add column if not exists schema_types text[] not null default '{}',
  add column if not exists robots_found boolean,
  add column if not exists sitemap_found boolean,
  add column if not exists last_error text;

-- ============================================================================
-- 2. COMPETITOR CRAWL SNAPSHOTS & EVIDENCE-BACKED GAP COMPARISONS
-- ============================================================================
create table if not exists public.competitor_comparisons (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  competitor_id uuid not null references public.competitors(id) on delete cascade,
  competitor_domain text not null,
  pages_sampled_json jsonb not null default '[]'::jsonb,
  extracted_topics_json jsonb not null default '[]'::jsonb,
  gaps_json jsonb not null default '[]'::jsonb,
  own_snapshot_summary jsonb not null default '{}'::jsonb,
  competitor_snapshot_summary jsonb not null default '{}'::jsonb,
  compared_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_competitor_comparisons_site_comp
  on public.competitor_comparisons(website_id, competitor_id, compared_at desc);

alter table public.competitor_comparisons enable row level security;

drop policy if exists "comp_comp_select_member" on public.competitor_comparisons;
create policy "comp_comp_select_member" on public.competitor_comparisons
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "comp_comp_insert_editor" on public.competitor_comparisons;
create policy "comp_comp_insert_editor" on public.competitor_comparisons
  for insert to authenticated
  with check (public.is_org_member(organization_id, array['owner','admin','manager','editor']::public.org_role[]));

drop policy if exists "comp_comp_update_editor" on public.competitor_comparisons;
create policy "comp_comp_update_editor" on public.competitor_comparisons
  for update to authenticated
  using (public.is_org_member(organization_id, array['owner','admin','manager','editor']::public.org_role[]))
  with check (public.is_org_member(organization_id, array['owner','admin','manager','editor']::public.org_role[]));

drop policy if exists "comp_comp_delete_admin" on public.competitor_comparisons;
create policy "comp_comp_delete_admin" on public.competitor_comparisons
  for delete to authenticated
  using (public.is_org_member(organization_id, array['owner','admin']::public.org_role[]));

-- ============================================================================
-- 3. DB-LEVEL CONCURRENCY LOCKS FOR CRAWL JOBS & AI VISIBILITY RUNS
-- Prevents duplicate active jobs on the same website across serverless instances
-- ============================================================================
create unique index if not exists uq_crawl_jobs_active_site
  on public.crawl_jobs(website_id)
  where status in ('queued', 'running');

create unique index if not exists uq_ai_runs_active_site
  on public.ai_visibility_runs(website_id)
  where status in ('queued', 'running');

notify pgrst, 'reload schema';
