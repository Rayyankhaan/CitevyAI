-- Citevy AI — Phase 1 SEO Growth Operating System Schema Extensions
-- Target: Supabase PostgreSQL (safe and idempotent after 0001..0009)

-- 1. Support cooperative cancellation for crawl jobs
alter type public.job_status add value if not exists 'cancelled';

-- 2. Website ownership verification & per-site crawl schedule/config
alter table public.websites
  add column if not exists verification_token text not null default encode(gen_random_bytes(16), 'hex'),
  add column if not exists verification_method text
    check (verification_method in ('dns_txt', 'html_meta', 'html_file')),
  add column if not exists verification_status text not null default 'unverified'
    check (verification_status in ('unverified', 'verified', 'failed')),
  add column if not exists verified_at timestamptz,
  add column if not exists last_verification_checked_at timestamptz,
  add column if not exists verification_error text,
  add column if not exists crawl_config_json jsonb not null default '{"maxPages":25,"maxDepth":3,"crawlFrequency":"manual","respectRobotsTxt":true,"checkExternalLinks":true}'::jsonb;

create index if not exists idx_websites_verification_status
  on public.websites(organization_id, verification_status);

-- 3. Crawl job HTTP distribution, duration, category scores & baseline comparison
alter table public.crawl_jobs
  add column if not exists pages_failed int not null default 0,
  add column if not exists duration_ms int,
  add column if not exists status_distribution_json jsonb not null default '{}'::jsonb,
  add column if not exists category_scores_json jsonb not null default '{}'::jsonb,
  add column if not exists previous_score int;

-- 4. Finding verification tracking across sequential crawls
alter table public.seo_findings
  add column if not exists verification_status text not null default 'unverified'
    check (verification_status in ('unverified', 'verified_open', 'verified_fixed', 'uninspected_in_latest_crawl')),
  add column if not exists resolved_in_crawl_job_id uuid references public.crawl_jobs(id) on delete set null;

-- 5. Recommendations workflow lifecycle (assignment, rejection note, verification)
alter table public.recommendations
  add column if not exists assigned_to uuid references auth.users(id) on delete set null,
  add column if not exists rejected_reason text,
  add column if not exists verification_status text not null default 'unverified'
    check (verification_status in ('unverified', 'verified_fixed', 'still_failing', 'manual_completed')),
  add column if not exists verified_by_crawl_id uuid references public.crawl_jobs(id) on delete set null;

-- 6. Reload PostgREST schema cache
notify pgrst, 'reload schema';
