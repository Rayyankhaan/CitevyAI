# Citevy AI — Production Deployment & Onboarding Setup Guide

This guide documents the exact Supabase PostgreSQL setup, Vercel environment variables, authentication URLs, verification queries, and onboarding troubleshooting steps for **Citevy AI** (`https://citevyai.vercel.app`).

---

## 1. Environment Variables Reference

Configure these in **Vercel Project Settings -> Environment Variables** (for Production, Preview, and Development as needed) and in `.env.local` for local development.

> **Important:** You do **not** need Gemini, Google OAuth, Razorpay, Stripe, or email provider keys to sign up and complete organization onboarding. Only `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (plus applied Supabase migrations) are required for initial workspace creation.

### A. Required for Authentication & Onboarding

| Variable | Exposure | Required? | Format / Rule | Where to Obtain |
|---|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Public (Browser + Server) | **Required** | Valid `https://...` URL | Supabase Dashboard -> **Project Settings -> Data API** (Project URL) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public (Browser + Server) | **Required** | Min 20 chars (anon / publishable key) | Supabase Dashboard -> **Project Settings -> API Keys** (`anon` / `public` key) |
| `NEXT_PUBLIC_APP_URL` | Public (Browser + Server) | Recommended | Full URL (`https://citevyai.vercel.app`) | Your deployed Vercel domain |
| `APP_URL` | **Server-side only** | Recommended | Full URL (`https://citevyai.vercel.app`) | Your deployed Vercel domain |

### B. Core Server-Side Configuration (Never expose to browser)

Never prefix any variable below with `NEXT_PUBLIC_`.

| Variable | Exposure | Required? | Format / Rule | Where to Obtain / Generate |
|---|---|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | **Server-side only** | Required for background workers, webhooks, admin APIs, OAuth token storage | Min 20 chars | Supabase Dashboard -> **Project Settings -> API Keys** (`service_role` / secret key) |
| `GEMINI_API_KEY` | **Server-side only** | Optional at onboarding; required for AI visibility sampling, GEO/AEO/AIO, and Content Studio | Min 10 chars | Google AI Studio -> **Get API Key** |
| `INTEGRATION_ENCRYPTION_KEY` | **Server-side only** | Optional at onboarding; required for encrypting CMS & Google OAuth tokens | Min 32 chars | Generate locally: `openssl rand -hex 32` |
| `CRON_SECRET` | **Server-side only** | Optional at onboarding; required for `/api/jobs/*` scheduled workers | Min 16 chars | Generate locally: `openssl rand -hex 24` |
| `AI_PROVIDER` | **Server-side only** | Optional (default: `gemini`) | `gemini` \| `openai` \| `anthropic` | Config value |
| `GEMINI_MODEL` | **Server-side only** | Optional (default: `gemini-4-hydrogen`) | Min 3 chars | Config value |
| `GEMINI_GROUNDING_ENABLED` | **Server-side only** | Optional (default: `true`) | `true` \| `false` | Config value |
| `PLATFORM_ADMIN_EMAILS` | **Server-side only** | Optional | Comma-separated verified emails | Operator email addresses |

### C. Optional Third-Party Integrations

| Variable | Exposure | Required? | Purpose | Where to Obtain |
|---|---|---|---|---|
| `GOOGLE_CLIENT_ID` | **Server-side only** | Optional | Google Search Console, GA4, Business Profile OAuth | Google Cloud Console -> APIs & Services -> Credentials |
| `GOOGLE_CLIENT_SECRET` | **Server-side only** | Optional | Google OAuth client secret | Google Cloud Console -> APIs & Services -> Credentials |
| `RAZORPAY_KEY_ID` | **Server-side only** | Optional | Razorpay checkout | Razorpay Dashboard -> Account & Settings -> API Keys |
| `RAZORPAY_KEY_SECRET` | **Server-side only** | Optional | Razorpay server signature verification | Razorpay Dashboard -> Account & Settings -> API Keys |
| `RAZORPAY_WEBHOOK_SECRET` | **Server-side only** | Optional | `/api/billing/webhook/razorpay` HMAC check | Razorpay Dashboard -> Webhooks |
| `STRIPE_SECRET_KEY` | **Server-side only** | Optional | Stripe checkout & portal | Stripe Dashboard -> Developers -> API keys |
| `STRIPE_WEBHOOK_SECRET` | **Server-side only** | Optional | `/api/billing/webhook/stripe` signature check | Stripe Dashboard -> Developers -> Webhooks |
| `EMAIL_PROVIDER` | **Server-side only** | Optional (default: `none`) | `none` \| `resend` \| `postmark` \| `webhook` | Selected transactional email provider |
| `EMAIL_PROVIDER_API_KEY` | **Server-side only** | Optional | API key for selected email provider | Resend / Postmark dashboard |
| `EMAIL_FROM_ADDRESS` | **Server-side only** | Optional | Sender address (default: `notifications@citevy.ai`) | Verified sender domain |

---

## 2. Supabase Authentication URL Settings

In **Supabase Dashboard -> Authentication -> URL Configuration**:

1. **Site URL**:
   ```
   https://citevyai.vercel.app
   ```
2. **Redirect URLs** (add all of the following):
   ```
   https://citevyai.vercel.app/auth/callback
   https://citevyai.vercel.app/**
   http://localhost:3000/auth/callback
   http://localhost:3000/**
   ```
3. If using Google Sign-In via Supabase Auth, ensure the Supabase callback URL (`https://epiobgacfncksxaaszjh.supabase.co/auth/v1/callback`) is registered in your Google OAuth Client authorized redirect URIs, and `https://citevyai.vercel.app` is listed in Authorized JavaScript origins.
4. For Phase 5 Google Search Console / GA4 / GBP workspace integrations, also add:
   ```
   https://citevyai.vercel.app/api/google/oauth/callback
   http://localhost:3000/api/google/oauth/callback
   ```

---

## 3. Supabase Database Migration Execution Order

Apply the SQL migration files from `supabase/migrations/` **in strict numerical order** via the Supabase CLI (`supabase db push`) or the Supabase Dashboard **SQL Editor**:

1. `supabase/migrations/0001_initial_schema.sql` — Core enums, tables (`profiles`, `organizations`, `organization_members`, `websites`, `subscriptions`, `audit_logs`, etc.), RLS policies, `handle_new_user()` trigger, and `create_organization_with_website` RPC.
2. `supabase/migrations/0002_phase2_crawler_seo.sql` — Crawler jobs, pages, findings, robots/sitemap analyses, recommendations.
3. `supabase/migrations/0003_phase3_ai_intelligence.sql` — AI prompt groups, visibility runs/responses/mentions, citations, AEO, content versions, knowledge graph.
4. `supabase/migrations/0004_phase4_strategy_landing_checkpoints.sql` — SEO strategy planner, keyword hygiene, landing page audits, 14/30-day checkpoints.
5. `supabase/migrations/0005_phase4_autopilot_engine.sql` — AutoPilot 13-state lifecycle, safety policies, verifications, rollbacks, immutable audit trail.
6. `supabase/migrations/0006_phase5_commercial_saas.sql` — Commercial billing, usage ledger, Google OAuth telemetry, agency clients, reports, API keys, notifications, and `org_role` enum extension (`manager`, `analyst`).
7. `supabase/migrations/0007_phase5_role_helpers.sql` — Updates `public.is_org_member` default role array.
   - **CRITICAL:** Run `0006` and `0007` in **separate SQL Editor executions / transactions**. PostgreSQL forbids referencing newly added enum values (`manager`, `analyst`) in a typed enum array within the same transaction (`SQLSTATE 55P04`).
8. `supabase/migrations/0008_onboarding_rpc_hardening.sql` — Hardens `public.create_organization_with_website(text,text,text,text,text)`, sets explicit `GRANT EXECUTE` to `authenticated`, revokes from `public`/`anon`, and reloads the PostgREST schema cache (`NOTIFY pgrst, 'reload schema'`).
9. `supabase/migrations/0009_real_competitors_and_job_locks.sql` — Real competitor crawl diagnostics and job lock columns.
10. `supabase/migrations/0010_phase1_seo_os_foundation.sql` — Domain verification columns (`verification_token`, `verification_status`, etc.) and `crawl_config_json` on `websites`.
11. `supabase/migrations/0011_phase2_search_intelligence.sql` — Keyword research, rank tracking, and content gap intelligence tables.
12. `supabase/migrations/0012_phase3_ai_visibility.sql` — AI visibility observations, citations, and opportunity tables.
13. `supabase/migrations/0013_phase4_content_intelligence.sql` — Content strategy plans, briefs, optimization scores, and publishing jobs.
14. `supabase/migrations/0014_phase5_autopilot_automation.sql` — Phase 5 automation rules, monitoring events, background job queue, and claiming RPCs.

---

## 4. Verifying the Onboarding RPC in Supabase SQL Editor

Run this read-only verification query in **Supabase Dashboard -> SQL Editor** to confirm the function exists with the exact signature, `SECURITY DEFINER`, fixed `search_path`, and `authenticated` execute privilege:

```sql
select
  n.nspname as schema_name,
  p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as identity_args,
  p.prosecdef as is_security_definer,
  p.proconfig as config_settings,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_execute,
  has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'create_organization_with_website';
```

Expected result:
- `schema_name`: `public`
- `function_name`: `create_organization_with_website`
- `identity_args`: `p_org_name text, p_domain text, p_business_name text, p_industry text, p_region_label text`
- `is_security_definer`: `true`
- `config_settings`: `{search_path=public}`
- `authenticated_can_execute`: `true`
- `anon_can_execute`: `false`

Also verify core (`0001`–`0008`) and extended (`0009`–`0014`) tables and RPCs exist before deploying:

```sql
select tablename
from pg_tables
where schemaname = 'public'
  and tablename in (
    'profiles',
    'organizations',
    'organization_members',
    'subscriptions',
    'websites',
    'audit_logs',
    'competitors',
    'tracked_prompts',
    'competitor_comparisons',
    'keyword_research_runs',
    'ai_citation_opportunities',
    'content_calendar_items',
    'autopilot_rules',
    'background_job_attempts'
  )
order by tablename;

select column_name
from information_schema.columns
where table_schema = 'public'
  and table_name = 'websites'
  and column_name in ('verification_token', 'verification_status', 'crawl_config_json')
order by column_name;

select proname
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and proname in ('create_organization_with_website', 'claim_next_background_jobs')
order by proname;
```

> **Status note:** All 14 migration files (`0001`–`0014`) exist under `supabase/migrations/`. Read-only application status on live Supabase project `epiobgacfncksxaaszjh` must be verified directly in Supabase SQL Editor (`supabase_migrations.schema_migrations` or the query above) — never blindly reapply migrations without checking first. `Dashboard` remains backwards-compatible via `0001` column fallback even if `0010` website verification columns are pending.

If you just applied migrations and PostgREST still reports a stale schema cache, run:

```sql
notify pgrst, 'reload schema';
```

---

## 5. Verifying `/api/health`

After deploying on Vercel (or running locally), request:

```bash
curl -s https://citevyai.vercel.app/api/health
```

Confirm:
- HTTP status is `200`.
- `onboardingReady` is `true`.
- `environment.requiredForOnboarding.NEXT_PUBLIC_SUPABASE_URL` and `environment.requiredForOnboarding.NEXT_PUBLIC_SUPABASE_ANON_KEY` are both `true`.
- `environment.invalidVariableNames` is `[]` (empty).
- No secret values appear in the response—only boolean presence flags.

---

## 6. Troubleshooting `POST /api/onboarding` Failures

When onboarding fails, the UI displays a safe error message with a reference ID, e.g.:

`Failed to create organization and website in database. (Ref: <correlationId>)`

1. Open **Vercel Dashboard -> Project -> Logs** and filter by the `<correlationId>` (or event `onboarding.rpc_failed` / `onboarding.unexpected_exception`).
2. Inspect the structured JSON log fields (`code`, `message`, `details`, `hint`, `httpStatus`, `userId`):

| PostgREST / Postgres `code` | Likely Cause | Resolution |
|---|---|---|
| `PGRST202` (HTTP 404) | `create_organization_with_website` function has not been created or PostgREST schema cache is stale. | Run migrations `0001`–`0008` in order and execute `NOTIFY pgrst, 'reload schema';`. |
| `42501` (HTTP 401/403) | `authenticated` role lacks `EXECUTE` permission on the function, or `auth.uid()` was null. | Run `0008_onboarding_rpc_hardening.sql` and verify the user session cookie is valid. |
| `42P01` / `42703` | Core tables or columns from `0001`–`0006` are missing on the live database. | Apply missing migrations in numerical order `0001` -> `0008`. |
| `P0001` | Custom `raise exception` inside RPC (for example, `Authenticated user record or email not found`). | Verify the signed-in user exists in **Authentication -> Users** with a valid email. |
| `23505` / `23514` / `23502` | Unique, check, or NOT NULL constraint violation (e.g., slug/domain constraint). | Check the logged `details` and `hint` fields and apply `0008_onboarding_rpc_hardening.sql`. |
| HTTP `503` from `/api/onboarding` | `NEXT_PUBLIC_SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_ANON_KEY` is missing or malformed in Vercel. | Check `/api/health` (`invalidVariableNames`), fix the variables in Vercel, and **Redeploy**. |
