import type { NavSectionId } from '@/src/types/rankpilot';
import type { PlaygroundModuleId } from './playgroundData';

export interface AutomationMapNodeSpec {
  id:
    | 'website'
    | 'crawler'
    | 'seo_intelligence'
    | 'ai_visibility'
    | 'aeo_geo'
    | 'growth_strategy'
    | 'content_studio'
    | 'approval_gate'
    | 'autopilot'
    | 'verification'
    | 'reporting';
  step: number;
  title: string;
  layer: string;
  purpose: string;
  inputData: string;
  processingLogic: string;
  outputData: string;
  databaseRecords: string[];
  requiredIntegrations: string[];
  playgroundModule: PlaygroundModuleId;
  dashboardSection: NavSectionId;
}

export const AUTOMATION_MAP_NODES: AutomationMapNodeSpec[] = [
  {
    id: 'website',
    step: 1,
    title: 'Website',
    layer: 'Onboarding & Tenant Scope',
    purpose: 'Registers a verified domain inside a multi-tenant organization with RBAC and RLS isolation.',
    inputData: 'Public domain URL, business profile, industry, target country/language, competitor domains.',
    processingLogic: 'Normalizes hostname, checks subscription website quotas, and attaches organization safety policy.',
    outputData: 'Verified website tenant record and initialized AutoPilot safety boundaries.',
    databaseRecords: ['organizations', 'organization_members', 'websites', 'competitors', 'autopilot_safety_policies'],
    requiredIntegrations: ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY'],
    playgroundModule: 'website-audit',
    dashboardSection: 'settings',
  },
  {
    id: 'crawler',
    step: 2,
    title: 'Crawler',
    layer: 'SSRF-Hardened Fetch Engine',
    purpose: 'Discovers and fetches live HTML, robots.txt, AI bot rules, and XML sitemaps safely.',
    inputData: 'Website domain, crawl depth/page cap, robots.txt directives, sitemap index URLs.',
    processingLogic: 'Validates public DNS IPs against private/loopback ranges (SSRF guard), executes bounded BFS crawl, and parses DOM.',
    outputData: 'Crawled page snapshots, HTTP status matrix, canonical/link graph, and AI crawler permissions.',
    databaseRecords: ['crawl_jobs', 'crawled_pages', 'robots_analyses', 'sitemap_analyses', 'background_jobs'],
    requiredIntegrations: ['NEXT_PUBLIC_SUPABASE_URL', 'CRON_SECRET (for scheduled sweeps)'],
    playgroundModule: 'website-audit',
    dashboardSection: 'crawler-auditor',
  },
  {
    id: 'seo_intelligence',
    step: 3,
    title: 'SEO Intelligence',
    layer: 'Technical & Diff Analyzer',
    purpose: 'Transforms crawled HTML signals into deterministic technical health scores and prioritized findings.',
    inputData: 'Parsed title/meta/H1/canonical/JSON-LD, word counts, broken links, previous crawl snapshots.',
    processingLogic: 'Runs deterministic SEO rule checks, computes crawl-to-crawl diffs, and triggers monitoring events on regressions.',
    outputData: 'Technical SEO score (0–100), severity-ranked findings, recommendations, and monitoring events.',
    databaseRecords: ['seo_findings', 'seo_change_checkpoints', 'recommendations', 'automation_event_log'],
    requiredIntegrations: ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY'],
    playgroundModule: 'seo-explorer',
    dashboardSection: 'seo-engine',
  },
  {
    id: 'ai_visibility',
    step: 4,
    title: 'AI Visibility',
    layer: 'Multi-Model Prompt Sampling',
    purpose: 'Measures real brand presence and share-of-voice across commercial & informational AI prompts.',
    inputData: 'Tracked brand prompts, target brand aliases, competitor domains, target country/language.',
    processingLogic: 'Dispatches unfabricated queries to configured AI providers (Gemini, OpenAI, Anthropic, Perplexity) or fails gracefully if keys are absent.',
    outputData: 'Observed answer text, brand mention booleans, sentiment/rank signals, and provider run logs.',
    databaseRecords: ['ai_prompts', 'ai_visibility_runs', 'ai_visibility_observations', 'ai_mention_metrics'],
    requiredIntegrations: ['GEMINI_API_KEY (or OPENAI_API_KEY / ANTHROPIC_API_KEY / PERPLEXITY_API_KEY)'],
    playgroundModule: 'ai-visibility',
    dashboardSection: 'geo-engine',
  },
  {
    id: 'aeo_geo',
    step: 5,
    title: 'AEO/GEO',
    layer: 'Citation & Answer Gap Engine',
    purpose: 'Extracts cited source URLs from AI answers and detects competitor-only citation gaps.',
    inputData: 'AI visibility response citations, competitor domains, crawled site pages, existing FAQ/schema markup.',
    processingLogic: 'Separates self-owned citations from competitor-only sources and identifies missing answer blocks.',
    outputData: 'Prioritized citation opportunities, answer-engine readiness metrics, and schema recommendations.',
    databaseRecords: ['ai_citation_sources', 'ai_citation_opportunities', 'aeo_questions', 'geo_metrics'],
    requiredIntegrations: ['GEMINI_API_KEY (or configured AI visibility provider)'],
    playgroundModule: 'citation-map',
    dashboardSection: 'citations',
  },
  {
    id: 'growth_strategy',
    step: 6,
    title: 'Growth Strategy',
    layer: 'Keyword & Opportunity Engine',
    purpose: 'Synthesizes real keyword opportunities, competitor content gaps, and rule-based automation plans.',
    inputData: 'Seed keywords, optional SERP/keyword APIs, GSC performance metrics, SEO findings, AI citation gaps.',
    processingLogic: 'Clusters search intent and evaluates AutoPilot rules (AND/OR conditions, cooldowns, daily caps) against monitoring events.',
    outputData: 'Keyword clusters, prioritized content opportunities, and rule-triggered AutoPilot candidates.',
    databaseRecords: ['keywords', 'keyword_clusters', 'content_opportunities', 'autopilot_rules', 'autopilot_rule_conditions'],
    requiredIntegrations: ['Optional: DATAFORSEO_LOGIN / SERPER_API_KEY / SERPAPI_API_KEY / Google OAuth GSC'],
    playgroundModule: 'automation-workflow',
    dashboardSection: 'search-intelligence',
  },
  {
    id: 'content_studio',
    step: 7,
    title: 'Content Studio',
    layer: 'Briefs, Drafts & Scheduling',
    purpose: 'Builds structured SEO/AEO content briefs, generates AI drafts when connected, and manages publishing workflow.',
    inputData: 'Primary/secondary keywords, crawled context, citation gaps, optimization rubric, calendar slots.',
    processingLogic: 'Synthesizes deterministic briefs always; invokes Gemini for full drafts when configured, scores optimization, and tracks revisions.',
    outputData: 'Versioned content drafts, optimization scorecards, editorial approvals, and calendar queue items.',
    databaseRecords: ['content_briefs', 'content_drafts', 'content_versions', 'content_calendar_items', 'content_publishing_jobs'],
    requiredIntegrations: ['Optional: GEMINI_API_KEY for LLM synthesis (deterministic briefs always available)'],
    playgroundModule: 'content-studio',
    dashboardSection: 'content-studio',
  },
  {
    id: 'approval_gate',
    step: 8,
    title: 'Approval Gate',
    layer: 'RBAC & Cryptographic Hash Guard',
    purpose: 'Enforces human review, role permissions, before/after diffs, and SHA-256 payload integrity before execution.',
    inputData: 'Staged AutoPilot action, baseline previous_snapshot, proposed_payload, actor user & org role.',
    processingLogic: 'Blocks viewer approvals (403), computes change_hash, supports request_changes/reject, and invalidates approval if payload mutates.',
    outputData: 'Locked approved_change_hash, immutable approval decision record, and audit event.',
    databaseRecords: ['autopilot_actions', 'automation_approvals', 'autopilot_audit_events'],
    requiredIntegrations: ['NEXT_PUBLIC_SUPABASE_URL', 'Supabase Auth & RBAC organization_members'],
    playgroundModule: 'autopilot-approval',
    dashboardSection: 'autopilot',
  },
  {
    id: 'autopilot',
    step: 9,
    title: 'AutoPilot',
    layer: 'Kill-Switch-Protected Execution',
    purpose: 'Executes approved internal workflows and encrypted external CMS writes via durable background workers.',
    inputData: 'Approved action, decrypted CMS connector credentials, idempotency key, kill-switch & safety policy state.',
    processingLogic: 'Checks Global & Website Kill Switches (423 if active), claims queued jobs via SKIP LOCKED, and calls SSRF-safe CMS adapters.',
    outputData: 'CMS write response, internal workflow records, execution ledger row, and job completion status.',
    databaseRecords: ['integrations', 'background_jobs', 'background_job_attempts', 'autopilot_executions'],
    requiredIntegrations: ['SUPABASE_SERVICE_ROLE_KEY', 'INTEGRATION_ENCRYPTION_KEY', 'CRON_SECRET', 'WordPress/Webflow/Shopify/Webhook'],
    playgroundModule: 'kill-switch',
    dashboardSection: 'autopilot',
  },
  {
    id: 'verification',
    step: 10,
    title: 'Verification',
    layer: 'Live HTML Check & Safe Rollback',
    purpose: 'Re-fetches live deployed URLs to confirm applied changes match expectations and enables conflict-safe rollback.',
    inputData: 'Executed action in VERIFYING state, expected proposed_payload, baseline previous_snapshot.',
    processingLogic: 'Executes SSRF-safe GET fetch on live URL, parses title/meta/canonical/JSON-LD, and supports reverting if no third-party conflict exists.',
    outputData: 'Observed vs expected verification snapshot, VERIFIED or FAILED status, and rollback audit record.',
    databaseRecords: ['autopilot_verifications', 'autopilot_rollbacks', 'seo_change_checkpoints', 'autopilot_audit_events'],
    requiredIntegrations: ['SSRF-safe outbound HTTP + CMS adapter credentials for rollback'],
    playgroundModule: 'autopilot-approval',
    dashboardSection: 'autopilot',
  },
  {
    id: 'reporting',
    step: 11,
    title: 'Reporting',
    layer: 'Executive Reports & Notifications',
    purpose: 'Compiles white-label executive growth reports and delivers multi-category in-app and email notifications.',
    inputData: 'SEO checkpoints, AI visibility trends, content metrics, AutoPilot verifications, organization alert preferences.',
    processingLogic: 'Aggregates real measured workspace records (never fabricated savings) into shareable reports and dispatches configured notifications.',
    outputData: 'Saved executive report snapshots, notification center items, and optional transactional emails.',
    databaseRecords: ['reports', 'notifications', 'notification_preferences', 'audit_logs'],
    requiredIntegrations: ['NEXT_PUBLIC_SUPABASE_URL', 'Optional: EMAIL_PROVIDER (Resend / Postmark / SendGrid)'],
    playgroundModule: 'growth-analytics',
    dashboardSection: 'reports',
  },
];
