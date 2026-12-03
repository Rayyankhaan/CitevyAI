import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireWebsiteAccess } from '@/src/server/authContext';
import {
  generateWhiteLabelReport,
  signReportDownloadToken,
  type ReportSectionKey,
} from '@/src/server/reports/reportService';

const createReportSchema = z.object({
  websiteId: z.string().uuid(),
  title: z.string().trim().min(3).max(160),
  whiteLabelBrand: z.string().trim().max(120).optional(),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  logoUrl: z.string().max(300000).nullable().optional(),
  dateRangeStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dateRangeEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sections: z
    .array(
      z.enum([
        'executive_summary',
        'technical_seo',
        'ai_visibility',
        'citations',
        'keywords',
        'competitors',
        'landing_intelligence',
        'autopilot_history',
        'checkpoints',
      ])
    )
    .min(1),
});

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  const [{ data: reports }, { data: schedules }] = await Promise.all([
    access.ctx.supabase
      .from('generated_reports')
      .select('id, website_id, organization_id, title, date_range_start, date_range_end, white_label_brand, primary_color, logo_url, methodology_note, limitations_note, created_at')
      .eq('website_id', websiteId)
      .order('created_at', { ascending: false })
      .limit(20),
    access.ctx.supabase
      .from('scheduled_reports')
      .select('id, website_id, cadence, recipient_emails, is_active, next_run_at, last_sent_at, last_status')
      .eq('website_id', websiteId)
      .order('created_at', { ascending: false }),
  ]);

  const exp = Math.floor(Date.now() / 1000) + 3600;
  const enriched = (reports ?? []).map((r) => {
    let signedDownloadUrls: { html: string; markdown: string; csv: string } | undefined;
    try {
      const token = signReportDownloadToken({
        reportId: String(r.id),
        organizationId: String(r.organization_id),
        expiresAtEpochSec: exp,
      });
      const base = `/api/reports/download/${r.id}?token=${encodeURIComponent(token)}`;
      signedDownloadUrls = {
        html: `${base}&format=html`,
        markdown: `${base}&format=md`,
        csv: `${base}&format=csv`,
      };
    } catch {
      // Signing secret not configured on server; fallback to session-authenticated direct link without signed token
      signedDownloadUrls = undefined;
    }

    return {
      ...r,
      signedDownloadUrls,
    };
  });

  return NextResponse.json({ reports: enriched, schedules: schedules ?? [] }, { status: 200 });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = createReportSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid report builder payload.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'analyst', 'editor'],
  });
  if (!access.ok) return access.response;

  const res = await generateWhiteLabelReport({
    supabase: access.ctx.supabase,
    organizationId: access.ctx.organization.id,
    organizationName: access.ctx.organization.name,
    planId: access.ctx.organization.plan_id,
    websiteId: parsed.data.websiteId,
    userId: access.ctx.user.id,
    input: {
      title: parsed.data.title,
      whiteLabelBrand: parsed.data.whiteLabelBrand,
      primaryColor: parsed.data.primaryColor,
      logoUrl: parsed.data.logoUrl,
      dateRangeStart: parsed.data.dateRangeStart,
      dateRangeEnd: parsed.data.dateRangeEnd,
      sections: parsed.data.sections as ReportSectionKey[],
    },
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.statusCode });
  }
  return NextResponse.json({ ok: true, reportId: res.reportId }, { status: 201 });
}
