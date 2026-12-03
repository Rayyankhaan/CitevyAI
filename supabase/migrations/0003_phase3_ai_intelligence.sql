-- RankPilot AI — Phase 3 Database Schema & Row Level Security
-- Target: Supabase PostgreSQL
-- Idempotent migration for AI Visibility Tracking, GEO, AEO, AIO, Citation Intelligence,
-- Content Studio Versioning, Business Knowledge Graph, and AI Provider Usage Accounting.

-- ============================================================================
-- 1. AI PROMPT GROUPS & TRACKED PROMPTS EXTENSIONS
-- ============================================================================
create table if not exists public.ai_prompt_groups (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 80),
  description text not null default '',
  color text not null default '#4888ff',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (website_id, name)
);

create index if not exists idx_ai_prompt_groups_org_site
  on public.ai_prompt_groups(organization_id, website_id);

alter table public.tracked_prompts
  add column if not exists group_id uuid references public.ai_prompt_groups(id) on delete set null,
  add column if not exists topic text not null default 'General',
  add column if not exists country text not null default 'IN',
  add column if not exists language text not null default 'en',
  add column if not exists target_brand text,
  add column if not exists competitors_json jsonb not null default '[]'::jsonb;

alter table public.tracked_prompts drop constraint if exists tracked_prompts_intent_check;
alter table public.tracked_prompts
  add constraint tracked_prompts_intent_check
  check (intent in ('Commercial', 'Transactional', 'Local', 'Informational', 'Comparison'));

-- ============================================================================
-- 2. AI VISIBILITY RUNS & SAMPLED RESPONSES + BRAND MENTIONS
-- ============================================================================
alter table public.ai_visibility_runs
  alter column prompt_id drop not null,
  alter column mention_status set default 'Not Cited',
  alter column sentiment set default 'Neutral',
  add column if not exists status text not null default 'completed'
    check (status in ('queued', 'running', 'completed', 'failed')),
  add column if not exists model_id text not null default 'gemini-4-hydrogen',
  add column if not exists country text not null default 'IN',
  add column if not exists language text not null default 'en',
  add column if not exists grounding_enabled boolean not null default false,
  add column if not exists total_prompts int not null default 0,
  add column if not exists completed_prompts int not null default 0,
  add column if not exists failed_prompts int not null default 0,
  add column if not exists brand_mention_rate numeric(5,2),
  add column if not exists methodology_version text not null default 'v1.0-sampled-ai',
  add column if not exists summary_json jsonb not null default '{}'::jsonb,
  add column if not exists error_message text,
  add column if not exists triggered_by uuid references auth.users(id) on delete set null,
  add column if not exists started_at timestamptz,
  add column if not exists completed_at timestamptz;

create table if not exists public.ai_visibility_responses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  run_id uuid not null references public.ai_visibility_runs(id) on delete cascade,
  prompt_id uuid not null references public.tracked_prompts(id) on delete cascade,
  prompt_text text not null,
  topic text not null default 'General',
  country text not null default 'IN',
  language text not null default 'en',
  provider text not null check (provider in ('gemini', 'chatgpt', 'perplexity', 'claude')),
  model_id text not null,
  grounding_used boolean not null default false,
  raw_response text not null default '',
  analysis_status text not null default 'completed' check (analysis_status in ('completed', 'failed', 'partial')),
  brand_mentioned boolean not null default false,
  brand_position_rank int,
  brand_context text,
  sentiment text not null default 'Absent' check (sentiment in ('Positive', 'Neutral', 'Absent', 'Negative')),
  competitor_mentions_json jsonb not null default '[]'::jsonb,
  urls_extracted text[] not null default '{}',
  grounded_sources_json jsonb not null default '[]'::jsonb,
  evidence_snippets jsonb not null default '[]'::jsonb,
  missing_info_notes text[] not null default '{}',
  error_message text,
  methodology_version text not null default 'v1.0-sampled-ai',
  sampled_at timestamptz not null default now()
);

create index if not exists idx_ai_visibility_responses_run
  on public.ai_visibility_responses(run_id, sampled_at desc);
create index if not exists idx_ai_visibility_responses_org_site
  on public.ai_visibility_responses(organization_id, website_id, sampled_at desc);

create table if not exists public.ai_brand_mentions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  response_id uuid not null references public.ai_visibility_responses(id) on delete cascade,
  run_id uuid not null references public.ai_visibility_runs(id) on delete cascade,
  entity_name text not null,
  entity_type text not null check (entity_type in ('brand', 'competitor')),
  matched_alias text not null,
  mention_count int not null default 1 check (mention_count >= 0),
  sentiment text not null default 'Neutral' check (sentiment in ('Positive', 'Neutral', 'Negative', 'Absent')),
  positioning_summary text,
  evidence_snippet text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_brand_mentions_run
  on public.ai_brand_mentions(run_id, entity_type);
create index if not exists idx_ai_brand_mentions_org_site
  on public.ai_brand_mentions(organization_id, website_id);

-- ============================================================================
-- 3. AI CITATION SOURCES (STRICT PROVENANCE TRACKING)
-- ============================================================================
create table if not exists public.ai_citation_sources (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  response_id uuid references public.ai_visibility_responses(id) on delete set null,
  run_id uuid references public.ai_visibility_runs(id) on delete set null,
  source_url text not null,
  normalized_url text not null,
  domain text not null,
  title text,
  provenance_type text not null check (
    provenance_type in (
      'grounded_provider_source',
      'model_response_url',
      'crawler_discovered_domain',
      'ai_inferred_suggestion'
    )
  ),
  source_type text not null default 'unknown' check (
    source_type in ('official_site', 'editorial', 'directory', 'social_community', 'docs', 'news', 'unknown')
  ),
  citation_count int not null default 1 check (citation_count >= 1),
  cited_for_brand boolean not null default false,
  cited_competitors text[] not null default '{}',
  discovered_at timestamptz not null default now()
);

create unique index if not exists uq_ai_citation_sources_resp_url_prov
  on public.ai_citation_sources(coalesce(response_id, '00000000-0000-0000-0000-000000000000'::uuid), normalized_url, provenance_type);
create index if not exists idx_ai_citation_sources_org_site
  on public.ai_citation_sources(organization_id, website_id, provenance_type, discovered_at desc);

-- ============================================================================
-- 4. AEO OPPORTUNITIES
-- ============================================================================
create table if not exists public.aeo_opportunities (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  crawl_job_id uuid references public.crawl_jobs(id) on delete set null,
  question text not null,
  topic text not null default 'General',
  relevant_url text,
  existing_answer_evidence text,
  answer_gap text not null,
  suggested_answer text not null,
  suggested_headings jsonb not null default '[]'::jsonb,
  recommended_schema text not null default 'FAQPage',
  confidence int not null default 75 check (confidence between 0 and 100),
  priority text not null default 'Medium' check (priority in ('Critical', 'High', 'Medium', 'Low')),
  supporting_source text not null default 'crawled_content',
  status text not null default 'open' check (status in ('open', 'drafted', 'dismissed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_aeo_opportunities_org_site
  on public.aeo_opportunities(organization_id, website_id, status, created_at desc);

-- ============================================================================
-- 5. RECOMMENDATIONS EXTENSIONS (CROSS-ENGINE AIO SUPPORT)
-- ============================================================================
alter table public.recommendations drop constraint if exists recommendations_engine_check;
alter table public.recommendations
  add constraint recommendations_engine_check
  check (engine in ('SEO', 'AEO', 'GEO', 'Local', 'AIO'));

alter table public.recommendations
  add column if not exists impact_category text not null default 'visibility',
  add column if not exists priority text not null default 'Medium',
  add column if not exists relevant_url text,
  add column if not exists supporting_analysis text,
  add column if not exists source_modules jsonb not null default '[]'::jsonb;

-- ============================================================================
-- 6. CONTENT STUDIO EXTENSIONS + VERSION HISTORY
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
      'Product Description',
      'FAQ Block',
      'Meta Tags',
      'Content Refresh'
    )
  );

alter table public.content_drafts
  add column if not exists title text not null default 'Untitled Draft',
  add column if not exists content_type text not null default 'seo_article',
  add column if not exists target_topic text,
  add column if not exists target_keyword text,
  add column if not exists search_intent text default 'Informational',
  add column if not exists metadata_json jsonb not null default '{}'::jsonb,
  add column if not exists model_id text not null default 'gemini-4-hydrogen',
  add column if not exists status text not null default 'draft' check (status in ('draft', 'approved', 'archived')),
  add column if not exists current_version int not null default 1;

create table if not exists public.content_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  draft_id uuid not null references public.content_drafts(id) on delete cascade,
  version_number int not null check (version_number >= 1),
  title text not null,
  body text not null,
  metadata_json jsonb not null default '{}'::jsonb,
  ai_provider text not null default 'gemini',
  model_id text not null default 'gemini-4-hydrogen',
  change_note text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (draft_id, version_number)
);

create index if not exists idx_content_versions_draft
  on public.content_versions(draft_id, version_number desc);

-- ============================================================================
-- 7. BUSINESS KNOWLEDGE GRAPH (ENTITIES & PROVENANCE-TRACKED FACTS)
-- ============================================================================
create table if not exists public.knowledge_entities (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  entity_type text not null check (
    entity_type in (
      'business',
      'product_service',
      'location',
      'contact',
      'terminology',
      'service_area',
      'faq',
      'other_entity'
    )
  ),
  name text not null,
  canonical_value text not null,
  description text not null default '',
  attributes_json jsonb not null default '{}'::jsonb,
  source_url text,
  source_origin text not null default 'crawled_page' check (
    source_origin in ('crawled_page', 'website_profile', 'business_location', 'user_provided')
  ),
  verification_status text not null default 'pending_review' check (
    verification_status in ('verified', 'pending_review', 'corrected', 'rejected')
  ),
  confidence int not null default 70 check (confidence between 0 and 100),
  last_verified_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_knowledge_entities_org_site
  on public.knowledge_entities(organization_id, website_id, entity_type, verification_status);

create table if not exists public.knowledge_facts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  entity_id uuid not null references public.knowledge_entities(id) on delete cascade,
  fact_key text not null,
  fact_value text not null,
  source_url text,
  source_origin text not null default 'crawled_page' check (
    source_origin in ('crawled_page', 'website_profile', 'business_location', 'user_provided')
  ),
  verification_status text not null default 'pending_review' check (
    verification_status in ('verified', 'pending_review', 'corrected', 'rejected')
  ),
  confidence int not null default 70 check (confidence between 0 and 100),
  last_verified_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_knowledge_facts_org_site
  on public.knowledge_facts(organization_id, website_id, verification_status);
create index if not exists idx_knowledge_facts_entity
  on public.knowledge_facts(entity_id);

-- ============================================================================
-- 8. AI PROVIDER USAGE ACCOUNTING
-- ============================================================================
create table if not exists public.ai_provider_usage (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid references public.websites(id) on delete set null,
  feature text not null check (
    feature in (
      'visibility_sampling',
      'geo_analysis',
      'aeo_analysis',
      'aio_synthesis',
      'content_generation',
      'knowledge_extraction'
    )
  ),
  provider text not null,
  model_id text not null,
  prompt_tokens int not null default 0 check (prompt_tokens >= 0),
  completion_tokens int not null default 0 check (completion_tokens >= 0),
  total_tokens int not null default 0 check (total_tokens >= 0),
  estimated_cost_usd numeric(10,6) not null default 0 check (estimated_cost_usd >= 0),
  latency_ms int not null default 0 check (latency_ms >= 0),
  status text not null check (status in ('success', 'error', 'rate_limited', 'timeout')),
  error_code text,
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_provider_usage_org
  on public.ai_provider_usage(organization_id, created_at desc);

-- ============================================================================
-- 9. TRIGGERS & ROW LEVEL SECURITY
-- ============================================================================
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'ai_prompt_groups',
    'aeo_opportunities',
    'knowledge_entities',
    'knowledge_facts'
  ] loop
    execute format(
      'drop trigger if exists trg_%I_updated_at on public.%I;
       create trigger trg_%I_updated_at before update on public.%I
       for each row execute function public.set_updated_at();',
      tbl, tbl, tbl, tbl
    );
  end loop;
end $$;

alter table public.ai_prompt_groups enable row level security;
alter table public.ai_visibility_responses enable row level security;
alter table public.ai_brand_mentions enable row level security;
alter table public.ai_citation_sources enable row level security;
alter table public.aeo_opportunities enable row level security;
alter table public.content_versions enable row level security;
alter table public.knowledge_entities enable row level security;
alter table public.knowledge_facts enable row level security;
alter table public.ai_provider_usage enable row level security;

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'ai_prompt_groups',
    'ai_visibility_responses',
    'ai_brand_mentions',
    'ai_citation_sources',
    'aeo_opportunities',
    'content_versions',
    'knowledge_entities',
    'knowledge_facts'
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

drop policy if exists "ai_provider_usage_select_member" on public.ai_provider_usage;
create policy "ai_provider_usage_select_member" on public.ai_provider_usage
  for select to authenticated using (public.is_org_member(organization_id));

drop policy if exists "ai_provider_usage_insert_editor" on public.ai_provider_usage;
create policy "ai_provider_usage_insert_editor" on public.ai_provider_usage
  for insert to authenticated
  with check (public.is_org_member(organization_id, array['owner','admin','editor']::public.org_role[]));
