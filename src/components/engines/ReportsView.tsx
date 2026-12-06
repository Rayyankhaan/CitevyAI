'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { BRAND } from '../../config/brand';
import type {
  GeneratedReportSummary,
  Organization,
  ScheduledReportItem,
  WebsiteProfile,
} from '../../types/rankpilot';
import { FigmaIcon } from '../ui/FigmaPrimitives';

interface ReportsViewProps {
  site: WebsiteProfile;
  organization: Organization;
  isReadOnlySample?: boolean;
  onNotify: (msg: string) => void;
}

const REPORT_SECTIONS = [
  { id: 'executive_summary', label: 'Executive Summary' },
  { id: 'technical_seo', label: 'Technical SEO' },
  { id: 'ai_visibility', label: 'AI Visibility' },
  { id: 'citations', label: 'Citations' },
  { id: 'keywords', label: 'Keywords & Strategy' },
  { id: 'competitors', label: 'Competitors' },
  { id: 'landing_intelligence', label: 'Landing Intelligence' },
  { id: 'autopilot_history', label: 'AutoPilot History' },
  { id: 'checkpoints', label: '14/30d Checkpoints' },
] as const;

export const ReportsView: React.FC<ReportsViewProps> = ({
  site,
  organization,
  isReadOnlySample = false,
  onNotify,
}) => {
  const today = new Date().toISOString().slice(0, 10);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);

  const [title, setTitle] = useState(`${site.businessName} — Monthly Search & AI Visibility Report`);
  const [whiteLabelBrand, setWhiteLabelBrand] = useState(organization.name);
  const [primaryColor, setPrimaryColor] = useState('#5278FF');
  const [logoUrl, setLogoUrl] = useState('');
  const [dateRangeStart, setDateRangeStart] = useState(thirtyDaysAgo);
  const [dateRangeEnd, setDateRangeEnd] = useState(today);
  const [selectedSections, setSelectedSections] = useState<string[]>(REPORT_SECTIONS.map((s) => s.id));

  useEffect(() => {
    setTitle(`${site.businessName} — Monthly Search & AI Visibility Report`);
    setWhiteLabelBrand(organization.name);
  }, [site.id, site.businessName, organization.name]);

  const [reports, setReports] = useState<GeneratedReportSummary[]>([]);
  const [schedules, setSchedules] = useState<ScheduledReportItem[]>([]);
  const [cadence, setCadence] = useState<'weekly' | 'biweekly' | 'monthly'>('weekly');
  const [recipientEmail, setRecipientEmail] = useState('client-lead@example.com');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const loadReports = useCallback(async () => {
    if (isReadOnlySample || !site.id) return;
    const res = await fetch(`/api/reports?websiteId=${encodeURIComponent(site.id)}`);
    if (res.ok) {
      const data = (await res.json()) as {
        reports: GeneratedReportSummary[];
        schedules: ScheduledReportItem[];
      };
      setReports(data.reports ?? []);
      setSchedules(data.schedules ?? []);
    }
  }, [isReadOnlySample, site.id]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const handleGenerateReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlySample) {
      onNotify('Sample Preview: Downloading sample report summary locally.');
      const md = `# ${title}\nPrepared by: ${whiteLabelBrand}\nDomain: ${site.domain}\nTelemetry Mode: Sample Preview\n`;
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${site.domain}-sample-report.md`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }

    setBusy(true);
    setErrorMsg('');
    const res = await fetch('/api/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        websiteId: site.id,
        title,
        whiteLabelBrand: whiteLabelBrand.trim() || undefined,
        primaryColor,
        logoUrl: logoUrl.trim() || null,
        dateRangeStart,
        dateRangeEnd,
        sections: selectedSections,
      }),
    });
    const data = (await res.json()) as { error?: string };
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(data.error ?? 'Failed generating report.');
      return;
    }
    onNotify('Generated persisted white-label report with HMAC-signed download URLs.');
    await loadReports();
  };

  const handleSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlySample) {
      onNotify('Sample Preview: Sign in to persist recurring report schedules.');
      return;
    }
    const res = await fetch('/api/reports/schedules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        websiteId: site.id,
        cadence,
        recipientEmails: recipientEmail.split(',').map((s) => s.trim()).filter(Boolean),
        isActive: true,
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setErrorMsg(data.error ?? 'Failed creating report schedule.');
      return;
    }
    onNotify(`Scheduled ${cadence} delivery to ${recipientEmail}.`);
    await loadReports();
  };

  return (
    <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
      <div>
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
          <span>Manage</span>
          <FigmaIcon name="chevron" size={11} />
          <span>White-Label Reporting</span>
        </div>
        <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
          Executive &amp; White-Label Report Builder
        </h1>
        <p className="mt-1 text-[13px] text-[var(--muted)]">
          Generate custom-branded PDF-ready HTML, Markdown, and CSV reports with mandatory methodology disclosures and signed URLs.
        </p>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-[rgba(239,68,68,0.3)] bg-[rgba(239,68,68,0.08)] px-4 py-3 text-[12.5px] text-[#fca5a5]">
          {errorMsg}
        </div>
      )}

      <form onSubmit={handleGenerateReport} className="glass-card p-5 flex flex-col gap-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11.5px] font-medium text-[var(--muted)] mb-1">Report Title</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
            />
          </div>
          <div>
            <label className="block text-[11.5px] font-medium text-[var(--muted)] mb-1">
              Agency Brand Header (White-Label on Agency+)
            </label>
            <input
              type="text"
              value={whiteLabelBrand}
              onChange={(e) => setWhiteLabelBrand(e.target.value)}
              placeholder={BRAND.name}
              className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className="block text-[11.5px] font-medium text-[var(--muted)] mb-1">Logo HTTPS URL</label>
              <input
                type="url"
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="https://agency.com/logo.png"
                className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[11.5px] text-[var(--text)]"
              />
            </div>
            <div>
              <label className="block text-[11.5px] font-medium text-[var(--muted)] mb-1">Color</label>
              <input
                type="color"
                value={primaryColor}
                onChange={(e) => setPrimaryColor(e.target.value)}
                className="w-full h-9 rounded-lg border border-[var(--line)] bg-transparent"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={dateRangeStart}
              onChange={(e) => setDateRangeStart(e.target.value)}
              className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12px] text-[var(--text)]"
            />
            <span className="text-[12px] text-[var(--muted)]">to</span>
            <input
              type="date"
              value={dateRangeEnd}
              onChange={(e) => setDateRangeEnd(e.target.value)}
              className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12px] text-[var(--text)]"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {REPORT_SECTIONS.map((sec) => {
              const active = selectedSections.includes(sec.id);
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() =>
                    setSelectedSections((prev) =>
                      prev.includes(sec.id) ? prev.filter((x) => x !== sec.id) : [...prev, sec.id]
                    )
                  }
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium border ${
                    active
                      ? 'border-[#5278ff] bg-[rgba(82,120,255,0.14)] text-[#9bb0ff]'
                      : 'border-[var(--line)] text-[var(--muted)]'
                  }`}
                >
                  {sec.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={busy} className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold">
            {busy ? 'Generating Report...' : 'Build Persisted Report'}
          </button>
        </div>
      </form>

      {/* Persisted Reports List */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {reports.map((rep) => (
          <article key={rep.id} className="glass-card p-5 flex flex-col gap-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-[rgba(82,120,255,0.14)] text-[#9bb0ff]">
                  {rep.white_label_brand}
                </span>
                <h2 className="mt-1.5 text-[15px] font-semibold text-[var(--text)]">{rep.title}</h2>
                <p className="text-[11.5px] text-[var(--muted)]">
                  {rep.date_range_start} to {rep.date_range_end} · Created {rep.created_at.slice(0, 10)}
                </p>
              </div>
            </div>
            <p className="text-[11.5px] text-[var(--muted-2)] leading-relaxed">{rep.methodology_note}</p>
            <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--line)]">
              <a
                href={rep.signedDownloadUrls?.html ?? `/api/reports/download/${rep.id}?format=html`}
                target="_blank"
                rel="noreferrer"
                className="h-8 px-3 rounded-lg rp-btn-primary inline-flex items-center text-[11.5px] font-semibold"
              >
                Printable PDF / HTML
              </a>
              <a
                href={rep.signedDownloadUrls?.markdown ?? `/api/reports/download/${rep.id}?format=md`}
                className="h-8 px-3 rounded-lg rp-btn-secondary inline-flex items-center text-[11.5px] font-semibold"
              >
                Markdown
              </a>
              <a
                href={rep.signedDownloadUrls?.csv ?? `/api/reports/download/${rep.id}?format=csv`}
                className="h-8 px-3 rounded-lg rp-btn-secondary inline-flex items-center text-[11.5px] font-semibold"
              >
                CSV
              </a>
            </div>
          </article>
        ))}
      </div>

      {/* Scheduled Delivery */}
      <form onSubmit={handleSchedule} className="glass-card p-5 flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="flex-1">
          <label className="block text-[12px] font-semibold text-[var(--text)] mb-1">Scheduled Report Delivery</label>
          <input
            type="email"
            required
            value={recipientEmail}
            onChange={(e) => setRecipientEmail(e.target.value)}
            className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
          />
        </div>
        <select
          value={cadence}
          onChange={(e) => setCadence(e.target.value as typeof cadence)}
          className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12.5px] text-[var(--text)]"
        >
          <option value="weekly">Weekly</option>
          <option value="biweekly">Biweekly</option>
          <option value="monthly">Monthly</option>
        </select>
        <button type="submit" className="h-9 px-4 rounded-lg rp-btn-secondary text-[12px] font-semibold">
          Add Schedule ({schedules.length})
        </button>
      </form>
    </div>
  );
};
