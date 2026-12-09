-- Citevy AI — Phase 3: AI Visibility & Citation Intelligence Extensions + Audit RLS Fixes
-- Target: Supabase PostgreSQL (safe and idempotent after 0001..0011)

create extension if not exists pgcrypto;

-- ============================================================================
-- 1. EXTEND AI PROVIDER USAGE FEATURE CHECK & CONSTRAINTS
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
      'citation_opportunity_generation'
    )
  );

-- ============================================================================
-- 2. EXTEND TRACKED PROMPTS (CATEGORIZATION, SUGGESTION ORIGIN & TIMESTAMPS)
-- ============================================================================
alter table public.tracked_prompts
  add column if not exists prompt_type text not null default 'general'
    check (prompt_type in ('branded', 'non_branded', 'competitor_comparison', 'general')),
  add column if not exists prompt_category text not null default 'industry',
  add column if not exists source_origin text not null default 'manual'
    check (source_origin in ('manual', 'keyword_suggestion', 'website_suggestion')),
  add column if not exists source_keyword_id uuid references public.keyword_research_records(id) on delete set null,
  add column if not exists notes text not null default '',
  add column if not exists last_run_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

create index if not exists idx_tracked_prompts_site_type_active
  on public.tracked_prompts(website_id, prompt_type, is_active);

-- ============================================================================
-- 3. EXTEND AI VISIBILITY RUNS & OBSERVATIONS (EXISTING ai_visibility_responses)
-- ============================================================================
alter table public.ai_visibility_runs drop constraint if exists ai_visibility_runs_provider_check;
alter table public.ai_visibility_runs
  add constraint ai_visibility_runs_provider_check
  check (provider in ('gemini', 'chatgpt', 'perplexity', 'claude', 'openai', 'anthropic', 'multi'));

alter table public.ai_visibility_runs
  add column if not exists providers_json jsonb not null default '[]'::jsonb,
  add column if not exists request_metadata_json jsonb not null default '{}'::jsonb,
  add column if not exists visibility_score numeric(5,2),
  add column if not exists sample_size_status text not null default 'insufficient_data'
    check (sample_size_status in ('sufficient', 'insufficient_data')),
  add column if not exists filters_json jsonb not null default '{}'::jsonb;

alter table public.ai_visibility_responses drop constraint if exists ai_visibility_responses_provider_check;
alter table public.ai_visibility_responses
  add constraint ai_visibility_responses_provider_check
  check (provider in ('gemini', 'chatgpt', 'perplexity', 'claude', 'openai', 'anthropic'));

alter table public.ai_visibility_responses
  add column if not exists request_id text,
  add column if not exists latency_ms int not null default 0 check (latency_ms >= 0),
  add column if not exists extraction_method text not null default 'deterministic'
    check (extraction_method in ('deterministic', 'ai_assisted')),
  add column if not exists cited_domains text[] not null default '{}',
  add column if not exists citation_count int not null default 0 check (citation_count >= 0),
  add column if not exists score_eligible boolean not null default true,
  add column if not exists provider_metadata_json jsonb not null default '{}'::jsonb,
  add column if not exists updated_at timestamptz not null default now();

create index if not exists idx_ai_visibility_responses_site_provider_sampled
  on public.ai_visibility_responses(website_id, provider, sampled_at desc);

create index if not exists idx_ai_visibility_responses_prompt_sampled
  on public.ai_visibility_responses(prompt_id, sampled_at desc);

-- ============================================================================
-- 4. EXTEND BRAND MENTIONS & CITATION SOURCES (PROVENANCE, PATHS, LINKING)
-- ============================================================================
alter table public.ai_brand_mentions
  add column if not exists prompt_id uuid references public.tracked_prompts(id) on delete set null,
  add column if not exists provider text,
  add column if not exists mention_type text not null default 'direct_brand'
    check (mention_type in ('direct_brand', 'domain_url', 'competitor')),
  add column if not exists answer_position int,
  add column if not exists sentiment_confidence text not null default 'low'
    check (sentiment_confidence in ('reliable', 'low')),
  add column if not exists updated_at timestamptz not null default now();

create index if not exists idx_ai_brand_mentions_site_type_provider
  on public.ai_brand_mentions(website_id, entity_type, provider, created_at desc);

alter table public.ai_citation_sources
  add column if not exists prompt_id uuid references public.tracked_prompts(id) on delete set null,
  add column if not exists provider text,
  add column if not exists cited_page_path text not null default '/',
  add column if not exists is_user_site boolean not null default false,
  add column if not exists first_seen_at timestamptz not null default now(),
  add column if not exists last_seen_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

create index if not exists idx_ai_citation_sources_site_domain_user
  on public.ai_citation_sources(website_id, domain, is_user_site);

create index if not exists idx_ai_citation_sources_site_prompt
  on public.ai_citation_sources(website_id, prompt_id)
  where prompt_id is not null;

-- ============================================================================
-- 5. AI CITATION OPPORTUNITIES (EVIDENCE-BACKED RECOMMENDATIONS + STUDIO LINK)
-- ============================================================================
create table if not exists public.ai_citation_opportunities (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  website_id uuid not null references public.websites(id) on delete cascade,
  opportunity_type text not null check (
    opportunity_type in (
      'missing_brand_mention',
      'competitor_only_citation',
      'missing_answer_page',
      'missing_comparison_page',
      'outdated_cited_page',
      'weak_schema_citation'
    )
  ),
  title text not null,
  description text not null,
  priority text not null default 'Medium' check (priority in ('Critical', 'High', 'Medium', 'Low')),
  confidence_level text not null default 'medium' check (confidence_level in ('high', 'medium', 'low')),
  related_prompt_ids uuid[] not null default '{}',
  related_prompts_json jsonb not null default '[]'::jsonb,
  competitor_evidence_json jsonb not null default '[]'::jsonb,
  supporting_citation_ids uuid[] not null default '{}',
  supporting_observation_ids uuid[] not null default '{}',
  target_url text not null default '/',
  suggested_improvement text not null default '',
  status text not null default 'open' check (status in ('open', 'sent_to_studio', 'drafted', 'addressed', 'dismissed')),
  linked_draft_id uuid references public.content_drafts(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_ai_citation_opportunities_org_site
  on public.ai_citation_opportunities(organization_id, website_id, status, created_at desc);

-- ============================================================================
-- 6. UPDATED_AT TRIGGERS
-- ============================================================================
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'tracked_prompts',
    'ai_visibility_responses',
    'ai_brand_mentions',
    'ai_citation_sources',
    'ai_citation_opportunities'
  ] loop
    execute format(
      'drop trigger if exists trg_%I_updated_at on public.%I;
       create trigger trg_%I_updated_at before update on public.%I
       for each row execute function public.set_updated_at();',
      tbl, tbl, tbl, tbl
    );
  end loop;
end $$;

-- ============================================================================
-- 7. STRICT ORGANIZATION RLS POLICIES + AUDIT SECURITY FIXES
-- ============================================================================
alter table public.ai_citation_opportunities enable row level security;

drop policy if exists "ai_citation_opportunities_select_member" on public.ai_citation_opportunities;
create policy "ai_citation_opportunities_select_member" on public.ai_citation_opportunities
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "ai_citation_opportunities_insert_editor" on public.ai_citation_opportunities;
create policy "ai_citation_opportunities_insert_editor" on public.ai_citation_opportunities
  for insert to authenticated
  with check (public.is_org_member(organization_id, array['owner','admin','manager','editor']::public.org_role[]));

drop policy if exists "ai_citation_opportunities_update_editor" on public.ai_citation_opportunities;
create policy "ai_citation_opportunities_update_editor" on public.ai_citation_opportunities
  for update to authenticated
  using (public.is_org_member(organization_id, array['owner','admin','manager','editor']::public.org_role[]))
  with check (public.is_org_member(organization_id, array['owner','admin','manager','editor']::public.org_role[]));

drop policy if exists "ai_citation_opportunities_delete_admin" on public.ai_citation_opportunities;
create policy "ai_citation_opportunities_delete_admin" on public.ai_citation_opportunities
  for delete to authenticated
  using (public.is_org_member(organization_id, array['owner','admin']::public.org_role[]));

-- Fix audit RLS gap: team_invitations missing INSERT/UPDATE/DELETE policies for owner/admin/manager
drop policy if exists "team_invites_insert_manager" on public.team_invitations;
create policy "team_invites_insert_manager" on public.team_invitations
  for insert to authenticated
  with check (public.is_org_member_roles(organization_id, array['owner','admin','manager']));

drop policy if exists "team_invites_update_manager" on public.team_invitations;
create policy "team_invites_update_manager" on public.team_invitations
  for update to authenticated
  using (public.is_org_member_roles(organization_id, array['owner','admin','manager']))
  with check (public.is_org_member_roles(organization_id, array['owner','admin','manager']));

drop policy if exists "team_invites_delete_admin" on public.team_invitations;
create policy "team_invites_delete_admin" on public.team_invitations
  for delete to authenticated
  using (public.is_org_member_roles(organization_id, array['owner','admin','manager']));

-- Fix audit RLS gap: notifications missing INSERT policy for authorized org members
drop policy if exists "notifications_insert_member" on public.notifications;
create policy "notifications_insert_member" on public.notifications
  for insert to authenticated
  with check (
    public.is_org_member(organization_id, array['owner','admin','manager','editor','analyst']::public.org_role[])
    and (user_id is null or public.is_org_member(organization_id))
  );

-- Align earlier Phase 3 AI / Content tables so 'manager' role is permitted alongside owner/admin/editor
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'tracked_prompts',
    'ai_prompt_groups',
    'ai_visibility_runs',
    'ai_visibility_responses',
    'ai_brand_mentions',
    'ai_citation_sources',
    'aeo_opportunities',
    'content_drafts',
    'content_versions',
    'knowledge_entities',
    'knowledge_facts'
  ] loop
    execute format(
      'drop policy if exists "%s_insert_editor" on public.%I;
       create policy "%s_insert_editor" on public.%I for insert to authenticated
         with check (public.is_org_member(organization_id, array[''owner'',''admin'',''manager'',''editor'']::public.org_role[]));
       drop policy if exists "%s_update_editor" on public.%I;
       create policy "%s_update_editor" on public.%I for update to authenticated
         using (public.is_org_member(organization_id, array[''owner'',''admin'',''manager'',''editor'']::public.org_role[]))
         with check (public.is_org_member(organization_id, array[''owner'',''admin'',''manager'',''editor'']::public.org_role[]));',
      tbl, tbl, tbl, tbl, tbl, tbl, tbl, tbl
    );
  end loop;
end $$;

drop policy if exists "ai_provider_usage_insert_editor" on public.ai_provider_usage;
create policy "ai_provider_usage_insert_editor" on public.ai_provider_usage
  for insert to authenticated
  with check (public.is_org_member(organization_id, array['owner','admin','manager','editor']::public.org_role[]));

notify pgrst, 'reload schema';
