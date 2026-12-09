import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getEnvDiagnostics } from '@/src/lib/env';
import { requireWebsiteAccess } from '@/src/server/authContext';

export const dynamic = 'force-dynamic';

export type NodeConnectionStatus = 'connected' | 'partial' | 'not_configured';

export interface AutomationMapNodeStatus {
  nodeId: string;
  status: NodeConnectionStatus;
  statusLabel: string;
  detail: string;
}

export async function GET(request: NextRequest) {
  const diag = getEnvDiagnostics();
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';

  let authenticatedUser = false;
  let connectedCmsProviders: string[] = [];
  let gscConnected = false;
  let ga4Connected = false;
  let gbpConnected = false;

  if (websiteId && z.string().uuid().safeParse(websiteId).success && diag.supabaseConfigured) {
    const access = await requireWebsiteAccess({ websiteId });
    if (access.ok) {
      authenticatedUser = true;
      const { data: rows } = await access.ctx.supabase
        .from('integrations')
        .select('provider, status')
        .eq('website_id', websiteId)
        .eq('status', 'connected');

      for (const row of rows ?? []) {
        const provider = String(row.provider ?? '');
        if (['wordpress', 'webflow', 'shopify', 'custom_cms', 'webhook'].includes(provider)) {
          connectedCmsProviders.push(provider);
        } else if (provider === 'gsc') {
          gscConnected = true;
        } else if (provider === 'ga4') {
          ga4Connected = true;
        } else if (provider === 'gbp') {
          gbpConnected = true;
        }
      }
    }
  }

  const anyAiKey =
    diag.geminiConfigured ||
    diag.openaiConfigured ||
    diag.anthropicConfigured ||
    diag.perplexityConfigured;

  const anyKeywordProvider =
    diag.dataforseoConfigured || diag.serperConfigured || diag.serpapiConfigured || gscConnected;

  const nodeStatuses: Record<string, AutomationMapNodeStatus> = {
    website: {
      nodeId: 'website',
      status: diag.supabaseConfigured ? 'connected' : 'not_configured',
      statusLabel: diag.supabaseConfigured ? 'Connected' : 'Supabase Required',
      detail: diag.supabaseConfigured
        ? 'Multi-tenant websites table and domain verification active.'
        : 'Configure NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.',
    },
    crawler: {
      nodeId: 'crawler',
      status: diag.supabaseConfigured ? 'connected' : 'partial',
      statusLabel: diag.supabaseConfigured ? 'Ready' : 'Engine Ready (DB Offline)',
      detail: diag.cronSecretConfigured
        ? 'SSRF-hardened crawler + scheduled worker authentication active.'
        : 'On-demand SSRF crawler ready; CRON_SECRET required for scheduled cron sweeps.',
    },
    seo_intelligence: {
      nodeId: 'seo_intelligence',
      status: diag.supabaseConfigured ? 'connected' : 'not_configured',
      statusLabel: diag.supabaseConfigured ? 'Connected' : 'Supabase Required',
      detail: diag.supabaseConfigured
        ? 'Technical SEO analyzer, crawl diff engine, and checkpoints active.'
        : 'Requires PostgreSQL database connection to store crawl findings.',
    },
    ai_visibility: {
      nodeId: 'ai_visibility',
      status: anyAiKey ? (diag.supabaseConfigured ? 'connected' : 'partial') : 'not_configured',
      statusLabel: anyAiKey ? 'AI Provider Configured' : 'API Key Required',
      detail: anyAiKey
        ? `Configured AI engines: ${[
            diag.geminiConfigured && 'Gemini',
            diag.openaiConfigured && 'OpenAI',
            diag.anthropicConfigured && 'Anthropic',
            diag.perplexityConfigured && 'Perplexity',
          ]
            .filter(Boolean)
            .join(', ')}.`
        : 'Configure GEMINI_API_KEY (or OpenAI / Anthropic / Perplexity keys) server-side.',
    },
    aeo_geo: {
      nodeId: 'aeo_geo',
      status: diag.geminiConfigured || anyAiKey ? 'connected' : 'not_configured',
      statusLabel: anyAiKey ? 'Connected' : 'AI Key Required',
      detail: anyAiKey
        ? 'Citation extraction, answer-gap detection, and competitor benchmarking active.'
        : 'Awaiting AI provider key for answer-engine sampling.',
    },
    growth_strategy: {
      nodeId: 'growth_strategy',
      status: anyKeywordProvider && diag.supabaseConfigured ? 'connected' : diag.supabaseConfigured ? 'partial' : 'not_configured',
      statusLabel: anyKeywordProvider
        ? 'SERP Provider Configured'
        : diag.supabaseConfigured
        ? 'Keyword Provider Optional'
        : 'Supabase Required',
      detail: anyKeywordProvider
        ? 'Real keyword & SERP intelligence provider active.'
        : 'Optional DATAFORSEO_LOGIN / SERPER_API_KEY / SERPAPI_API_KEY or Google Search Console adds live search volumes.',
    },
    content_studio: {
      nodeId: 'content_studio',
      status: diag.geminiConfigured && diag.supabaseConfigured ? 'connected' : diag.supabaseConfigured ? 'partial' : 'not_configured',
      statusLabel: diag.geminiConfigured ? 'AI Studio Ready' : 'Brief Engine Only',
      detail: diag.geminiConfigured
        ? 'Gemini draft generation, deterministic briefs, optimization scoring, and calendar active.'
        : 'Deterministic briefs active; configure GEMINI_API_KEY for AI draft synthesis.',
    },
    approval_gate: {
      nodeId: 'approval_gate',
      status: diag.supabaseConfigured ? 'connected' : 'not_configured',
      statusLabel: diag.supabaseConfigured ? 'Active' : 'Supabase Required',
      detail: diag.supabaseConfigured
        ? 'RBAC approval ledger, change-hash verification, and request-changes gate active.'
        : 'Requires PostgreSQL for persistent approval audit trail.',
    },
    autopilot: {
      nodeId: 'autopilot',
      status:
        diag.supabaseConfigured && diag.serviceRoleConfigured && diag.cronSecretConfigured
          ? connectedCmsProviders.length > 0
            ? 'connected'
            : 'partial'
          : 'not_configured',
      statusLabel:
        diag.supabaseConfigured && diag.serviceRoleConfigured && diag.cronSecretConfigured
          ? connectedCmsProviders.length > 0
            ? `${connectedCmsProviders.length} CMS Connected`
            : 'Internal Engine Ready (CMS Disconnected)'
          : 'Worker & Encryption Setup Needed',
      detail:
        connectedCmsProviders.length > 0
          ? `Connected adapters: ${connectedCmsProviders.join(', ')}. Kill switch & worker active.`
          : 'Connect WordPress/Webflow/Shopify/Webhook in Integrations (requires INTEGRATION_ENCRYPTION_KEY, CRON_SECRET, SUPABASE_SERVICE_ROLE_KEY).',
    },
    verification: {
      nodeId: 'verification',
      status: diag.supabaseConfigured ? 'connected' : 'partial',
      statusLabel: diag.supabaseConfigured ? 'Active' : 'Engine Ready (DB Offline)',
      detail:
        'Live HTTP SSRF verification fetches deployed URL, parses title/meta/canonical/JSON-LD, and supports rollback.',
    },
    reporting: {
      nodeId: 'reporting',
      status: diag.supabaseConfigured ? (diag.emailProviderConfigured ? 'connected' : 'partial') : 'not_configured',
      statusLabel: diag.supabaseConfigured
        ? diag.emailProviderConfigured
          ? 'Reports & Email Active'
          : 'In-App Reports Only'
        : 'Supabase Required',
      detail: diag.emailProviderConfigured
        ? 'White-label reporting + scheduled transactional email delivery active.'
        : 'White-label reports active in PostgreSQL; configure EMAIL_PROVIDER for scheduled email delivery.',
    },
  };

  return NextResponse.json(
    {
      ok: true,
      timestamp: new Date().toISOString(),
      authenticatedContext: authenticatedUser,
      environmentSummary: {
        supabaseConfigured: diag.supabaseConfigured,
        serviceRoleConfigured: diag.serviceRoleConfigured,
        encryptionKeyConfigured: diag.encryptionKeyConfigured,
        cronSecretConfigured: diag.cronSecretConfigured,
        geminiConfigured: diag.geminiConfigured,
        openaiConfigured: diag.openaiConfigured,
        anthropicConfigured: diag.anthropicConfigured,
        perplexityConfigured: diag.perplexityConfigured,
        googleOAuthConfigured: diag.googleOAuthConfigured,
        emailProviderConfigured: diag.emailProviderConfigured,
        razorpayConfigured: diag.razorpayConfigured,
        stripeConfigured: diag.stripeConfigured,
        dataforseoConfigured: diag.dataforseoConfigured,
        serperConfigured: diag.serperConfigured,
        serpapiConfigured: diag.serpapiConfigured,
      },
      workspaceIntegrations: {
        gscConnected,
        ga4Connected,
        gbpConnected,
        connectedCmsProviders,
      },
      nodeStatuses,
    },
    { status: 200 }
  );
}
