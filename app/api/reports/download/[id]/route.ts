import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthenticatedSession } from '@/src/server/authContext';
import {
  renderReportAsHtml,
  verifyReportDownloadToken,
} from '@/src/server/reports/reportService';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: 'Invalid report id.' }, { status: 400 });
  }

  const session = await requireAuthenticatedSession();
  if (!session.ok) return session.response;

  // RLS on generated_reports strictly verifies organization membership
  const { data: report, error } = await session.ctx.supabase
    .from('generated_reports')
    .select('*')
    .eq('id', id)
    .maybeSingle();

  if (error || !report) {
    return NextResponse.json({ error: 'Report not found or access denied.' }, { status: 404 });
  }

  const token = request.nextUrl.searchParams.get('token');
  if (token) {
    const verification = verifyReportDownloadToken({
      reportId: String(report.id),
      organizationId: String(report.organization_id),
      token,
    });
    if (!verification.valid) {
      return NextResponse.json({ error: verification.reason ?? 'Invalid signed download token.' }, { status: 403 });
    }
  }

  const format = request.nextUrl.searchParams.get('format') ?? 'html';
  const payload = (report.report_payload_json ?? {}) as Record<string, unknown>;
  const safeFile = String(report.title ?? 'report')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-');

  if (format === 'csv') {
    const findings = Array.isArray(payload.findings) ? (payload.findings as Array<Record<string, unknown>>) : [];
    const lines = [
      'Section,Severity,Title,Target,Status',
      ...findings.map(
        (f) =>
          `"SEO Finding","${String(f.severity ?? '').replace(/"/g, '""')}","${String(f.title ?? '').replace(
            /"/g,
            '""'
          )}","${String(f.affected_url ?? '').replace(/"/g, '""')}","${String(f.status ?? '')}"`
      ),
    ];
    return new NextResponse(lines.join('\n'), {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${safeFile}.csv"`,
      },
    });
  }

  if (format === 'md') {
    const md = `# ${report.title}\n\n**Prepared by:** ${report.white_label_brand}\n**Domain:** ${String(
      payload.domain ?? ''
    )}\n**Period:** ${report.date_range_start} to ${report.date_range_end}\n\n## Methodology\n${
      report.methodology_note
    }\n\n## Limitations\n${report.limitations_note}\n`;
    return new NextResponse(md, {
      status: 200,
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': `attachment; filename="${safeFile}.md"`,
      },
    });
  }

  const html = renderReportAsHtml(report as Record<string, unknown>);
  return new NextResponse(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
