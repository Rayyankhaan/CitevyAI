import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getServerEnv } from '@/src/lib/env';
import { timingSafeHexCompare } from '@/src/server/billing/paymentProviders';
import {
  checkPlanEntitlement,
  loadPlanCatalog,
  resolvePlanFromCatalog,
} from '@/src/server/billing/plansAndEntitlements';
import { consumeOrgQuota } from '@/src/server/usage/quotaService';

export type ReportSectionKey =
  | 'executive_summary'
  | 'technical_seo'
  | 'ai_visibility'
  | 'citations'
  | 'keywords'
  | 'competitors'
  | 'landing_intelligence'
  | 'autopilot_history'
  | 'checkpoints';

export function sanitizeReportLogoUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('data:image/')) {
    // Allow strictly PNG, JPEG, WEBP base64 images — NEVER SVG (XSS vector)
    const allowedData = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i;
    return allowedData.test(trimmed) && trimmed.length < 300_000 ? trimmed : null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function sanitizeHexColor(raw: string | null | undefined, fallback = '#5278FF'): string {
  const val = (raw ?? '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(val) ? val : fallback;
}

function resolveSigningSecret(explicitSecret?: string): string {
  const env = explicitSecret ? null : getServerEnv();
  const secret =
    explicitSecret ||
    env?.INTEGRATION_ENCRYPTION_KEY ||
    env?.CRON_SECRET ||
    env?.SUPABASE_SERVICE_ROLE_KEY ||
    '';
  if (!secret || secret.length < 16) {
    throw new Error('Server signing secret (INTEGRATION_ENCRYPTION_KEY or CRON_SECRET) is required for signed report downloads.');
  }
  return secret;
}

export function signReportDownloadToken(
  params: { reportId: string; organizationId: string; expiresAtEpochSec: number },
  explicitSecret?: string
): string {
  const secret = resolveSigningSecret(explicitSecret);
  const payload = `${params.reportId}.${params.organizationId}.${params.expiresAtEpochSec}`;
  const sig = crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
  return `${params.expiresAtEpochSec}.${sig}`;
}

export function verifyReportDownloadToken(
  params: { reportId: string; organizationId: string; token: string; nowEpochSec?: number },
  explicitSecret?: string
): { valid: boolean; reason?: string } {
  const parts = params.token.split('.');
  if (parts.length !== 2) {
    return { valid: false, reason: 'Malformed signed download token.' };
  }
  const exp = Number(parts[0]);
  const sig = parts[1];
  const now = params.nowEpochSec ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(exp) || exp <= now) {
    return { valid: false, reason: 'Report download link has expired.' };
  }
  try {
    const secret = resolveSigningSecret(explicitSecret);
    const payload = `${params.reportId}.${params.organizationId}.${exp}`;
    const expected = crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
    return timingSafeHexCompare(expected, sig)
      ? { valid: true }
      : { valid: false, reason: 'Invalid signed report token.' };
  } catch (err) {
    return { valid: false, reason: err instanceof Error ? err.message : 'Token verification error.' };
  }
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function generateWhiteLabelReport(params: {
  supabase: SupabaseClient;
  organizationId: string;
  organizationName: string;
  planId: string;
  websiteId: string;
  userId: string;
  input: {
    title: string;
    whiteLabelBrand?: string;
    primaryColor?: string;
    logoUrl?: string | null;
    dateRangeStart: string;
    dateRangeEnd: string;
    sections: ReportSectionKey[];
  };
}): Promise<{ ok: true; reportId: string } | { ok: false; statusCode: number; error: string }> {
  const plans = await loadPlanCatalog(params.supabase);
  const plan = resolvePlanFromCatalog(plans, params.planId);

  const whiteLabelBrand = params.input.whiteLabelBrand?.trim() || params.organizationName;
  const isCustomBrand = Boolean(params.input.whiteLabelBrand?.trim() || params.input.logoUrl);
  if (isCustomBrand) {
    const wlCheck = checkPlanEntitlement(plan, 'whiteLabelReports');
    if (!wlCheck.allowed) {
      return { ok: false, statusCode: 403, error: wlCheck.reason ?? 'White-label reporting requires Agency or Business Pro plan.' };
    }
  }

  const quota = await consumeOrgQuota({
    supabase: params.supabase,
    organizationId: params.organizationId,
    metric: 'reports',
    units: 1,
    planId: params.planId,
    websiteId: params.websiteId,
    actorUserId: params.userId,
    sourceRoute: '/api/reports',
  });
  if (!quota.allowed) {
    return {
      ok: false,
      statusCode: 429,
      error: `Monthly report quota reached (${quota.used}/${quota.limit}).`,
    };
  }

  const [
    { data: site },
    { data: latestCrawl },
    { data: findings },
    { data: aiRuns },
    { data: citations },
    { data: keywords },
    { data: competitors },
    { data: landingAudits },
    { data: autopilotActions },
    { data: checkpoints },
    { data: gscSnap },
  ] = await Promise.all([
    params.supabase.from('websites').select('*').eq('id', params.websiteId).maybeSingle(),
    params.supabase
      .from('crawl_jobs')
      .select('id, status, pages_crawled, technical_score, critical_count, high_count, completed_at')
      .eq('website_id', params.websiteId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    params.supabase
      .from('seo_findings')
      .select('severity, category, title, affected_url, status')
      .eq('website_id', params.websiteId)
      .order('detected_at', { ascending: false })
      .limit(15),
    params.supabase
      .from('ai_visibility_runs')
      .select('provider, brand_mention_rate, completed_prompts, run_at')
      .eq('website_id', params.websiteId)
      .order('run_at', { ascending: false })
      .limit(5),
    params.supabase
      .from('ai_citation_sources')
      .select('domain, source_url, citation_count')
      .eq('website_id', params.websiteId)
      .limit(15),
    params.supabase
      .from('keyword_research_records')
      .select('keyword, search_intent, monthly_volume, keyword_difficulty, research_source, retrieved_at')
      .eq('website_id', params.websiteId)
      .limit(20),
    params.supabase.from('competitors').select('domain').eq('website_id', params.websiteId),
    params.supabase
      .from('landing_page_audits')
      .select('page_url, overall_score, recommended_layout, created_at')
      .eq('website_id', params.websiteId)
      .order('created_at', { ascending: false })
      .limit(5),
    params.supabase
      .from('autopilot_actions')
      .select('action_code, title, lifecycle_state, target_url, verified_at')
      .eq('website_id', params.websiteId)
      .order('created_at', { ascending: false })
      .limit(15),
    params.supabase
      .from('seo_change_checkpoints')
      .select('affected_url, change_type, evaluation_outcome, checkpoint_14d_at, checkpoint_30d_at')
      .eq('website_id', params.websiteId)
      .limit(15),
    params.supabase
      .from('google_telemetry_snapshots')
      .select('summary_json, retrieved_at')
      .eq('website_id', params.websiteId)
      .eq('service', 'gsc')
      .order('retrieved_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const methodologyNote =
    'Data derived strictly from persisted SSRF-validated website crawls, verified keyword research sources, provider-sampled AI visibility prompts, AutoPilot execution audit trails, and connected Google Search Console/GA4 snapshots where authorized.';
  const limitationsNote =
    'AI engine visibility checks reflect sampled prompt runs rather than proprietary ChatGPT/Perplexity production rankings. Unconnected Google telemetry or unexecuted crawls are labeled as unavailable.';

  const payload = {
    domain: site?.domain ?? 'unknown',
    businessName: site?.business_name ?? 'Website',
    generatedAt: new Date().toISOString(),
    includedSections: params.input.sections,
    technicalSeo: latestCrawl ?? null,
    findings: findings ?? [],
    aiVisibility: aiRuns ?? [],
    citations: citations ?? [],
    keywords: keywords ?? [],
    competitors: competitors ?? [],
    landingAudits: landingAudits ?? [],
    autopilotHistory: autopilotActions ?? [],
    checkpoints: checkpoints ?? [],
    gscSummary: gscSnap?.summary_json ?? null,
    gscRetrievedAt: gscSnap?.retrieved_at ?? null,
  };

  const { data: created, error } = await params.supabase
    .from('generated_reports')
    .insert({
      organization_id: params.organizationId,
      website_id: params.websiteId,
      title: params.input.title.trim(),
      date_range_start: params.input.dateRangeStart,
      date_range_end: params.input.dateRangeEnd,
      white_label_brand: whiteLabelBrand,
      primary_color: sanitizeHexColor(params.input.primaryColor),
      logo_url: sanitizeReportLogoUrl(params.input.logoUrl),
      report_payload_json: payload,
      methodology_note: methodologyNote,
      limitations_note: limitationsNote,
      created_by: params.userId,
    })
    .select('id')
    .single();

  if (error || !created) {
    return { ok: false, statusCode: 500, error: error?.message ?? 'Failed saving generated report.' };
  }

  return { ok: true, reportId: String(created.id) };
}

export function renderReportAsHtml(row: Record<string, unknown>): string {
  const brand = escapeHtml(String(row.white_label_brand ?? 'Citevy AI'));
  const title = escapeHtml(String(row.title ?? 'Visibility Report'));
  const color = sanitizeHexColor(String(row.primary_color ?? '#5278FF'));
  const logoUrl = sanitizeReportLogoUrl(row.logo_url ? String(row.logo_url) : null);
  const payload = (row.report_payload_json ?? {}) as Record<string, unknown>;
  const tech = (payload.technicalSeo ?? null) as Record<string, unknown> | null;
  const findings = Array.isArray(payload.findings) ? (payload.findings as Array<Record<string, unknown>>) : [];
  const aiRuns = Array.isArray(payload.aiVisibility) ? (payload.aiVisibility as Array<Record<string, unknown>>) : [];

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${title} — ${brand}</title>
<style>
  body { font-family: Inter, -apple-system, sans-serif; color: #0f172a; max-width: 960px; margin: 32px auto; padding: 0 24px; line-height: 1.5; }
  header { border-bottom: 3px solid ${color}; padding-bottom: 16px; margin-bottom: 24px; display: flex; align-items: center; justify-content: space-between; }
  .badge { display: inline-block; padding: 3px 10px; border-radius: 999px; background: ${color}18; color: ${color}; font-size: 12px; font-weight: 600; }
  h1 { margin: 4px 0; font-size: 24px; }
  h2 { font-size: 16px; margin-top: 28px; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 13px; }
  th, td { border-bottom: 1px solid #e2e8f0; padding: 8px 6px; text-align: left; }
  .note { margin-top: 24px; padding: 14px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 12px; color: #475569; }
  @media print { body { margin: 0; } }
</style>
</head>
<body>
<header>
  <div>
    <span class="badge">${brand}</span>
    <h1>${title}</h1>
    <div>Domain: <strong>${escapeHtml(String(payload.domain ?? ''))}</strong> · Period: ${escapeHtml(String(row.date_range_start))} to ${escapeHtml(String(row.date_range_end))}</div>
  </div>
  ${logoUrl ? `<img src="${escapeHtml(logoUrl)}" alt="${brand}" style="max-height:48px;max-width:160px;object-fit:contain;" />` : ''}
</header>
<h2>1. Technical SEO Summary</h2>
<p>${tech ? `Technical Score: <strong>${escapeHtml(String(tech.technical_score ?? 'N/A'))}/100</strong> · Pages Crawled: ${escapeHtml(String(tech.pages_crawled ?? 0))} · Critical: ${escapeHtml(String(tech.critical_count ?? 0))}` : 'No completed crawl persisted for this domain yet.'}</p>
<h2>2. Top Technical &amp; SEO Findings (${findings.length})</h2>
<table><thead><tr><th>Severity</th><th>Category</th><th>Finding</th><th>URL</th></tr></thead><tbody>
${findings.map((f) => `<tr><td>${escapeHtml(String(f.severity ?? ''))}</td><td>${escapeHtml(String(f.category ?? ''))}</td><td>${escapeHtml(String(f.title ?? ''))}</td><td>${escapeHtml(String(f.affected_url ?? ''))}</td></tr>`).join('') || '<tr><td colspan="4">No findings recorded.</td></tr>'}
</tbody></table>
<h2>3. AI Visibility Sampling (${aiRuns.length})</h2>
<table><thead><tr><th>Provider</th><th>Mention Rate</th><th>Sampled Prompts</th><th>Run Timestamp</th></tr></thead><tbody>
${aiRuns.map((r) => `<tr><td>${escapeHtml(String(r.provider ?? ''))}</td><td>${escapeHtml(String(r.brand_mention_rate ?? 0))}%</td><td>${escapeHtml(String(r.completed_prompts ?? 0))}</td><td>${escapeHtml(String(r.run_at ?? ''))}</td></tr>`).join('') || '<tr><td colspan="4">No AI sampling runs recorded.</td></tr>'}
</tbody></table>
<div class="note">
  <strong>Methodology &amp; Verification:</strong> ${escapeHtml(String(row.methodology_note ?? ''))}<br /><br />
  <strong>Limitations:</strong> ${escapeHtml(String(row.limitations_note ?? ''))}
</div>
</body>
</html>`;
}
