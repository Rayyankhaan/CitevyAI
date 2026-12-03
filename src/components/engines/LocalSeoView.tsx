'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { LOCAL_LOCATIONS } from '../../data/mockData';
import type { LocalLocationExtended, WebsiteProfile } from '../../types/rankpilot';
import { EngineHeaderBanner, FigmaIcon, MiniBarsChart } from '../ui/FigmaPrimitives';

interface LocalSeoViewProps {
  site: WebsiteProfile;
  isReadOnlySample?: boolean;
  onSyncViaAutoPilot: () => void;
  onNotify: (msg: string) => void;
}

export const LocalSeoView: React.FC<LocalSeoViewProps> = ({
  site,
  isReadOnlySample = false,
  onSyncViaAutoPilot,
  onNotify,
}) => {
  const [locations, setLocations] = useState<LocalLocationExtended[]>(LOCAL_LOCATIONS);
  const [replyTarget, setReplyTarget] = useState<LocalLocationExtended | null>(null);
  const [replyText, setReplyText] = useState(
    'Thank you for visiting! We appreciate your feedback and look forward to seeing you again.'
  );
  const [showAddForm, setShowAddForm] = useState(false);
  const [locationName, setLocationName] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [phone, setPhone] = useState('');
  const [locationUrl, setLocationUrl] = useState('');
  const [primaryKeyword, setPrimaryKeyword] = useState('');
  const [localContentSummary, setLocalContentSummary] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const loadLocations = useCallback(async () => {
    if (isReadOnlySample || !site.id) return;
    const res = await fetch(`/api/locations?websiteId=${encodeURIComponent(site.id)}`);
    if (res.ok) {
      const data = (await res.json()) as { locations: LocalLocationExtended[] };
      setLocations(data.locations ?? []);
    }
  }, [isReadOnlySample, site.id]);

  useEffect(() => {
    loadLocations();
  }, [loadLocations]);

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlySample) {
      onNotify('Sample Preview: Sign in to persist multi-location SEO audits.');
      return;
    }
    setErrorMsg('');
    const res = await fetch('/api/locations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        websiteId: site.id,
        locationName,
        address,
        city,
        phone,
        locationUrl: locationUrl.trim(),
        primaryKeyword: primaryKeyword.trim(),
        localContentSummary: localContentSummary.trim(),
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setErrorMsg(data.error ?? 'Failed saving location.');
      return;
    }
    onNotify(`Saved location "${locationName}" & audited uniqueness across location pages.`);
    setShowAddForm(false);
    setLocationName('');
    setAddress('');
    setCity('');
    setPhone('');
    setLocationUrl('');
    setPrimaryKeyword('');
    setLocalContentSummary('');
    await loadLocations();
  };

  const handleSendReply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyTarget) return;
    setLocations((prev) =>
      prev.map((loc) => (loc.id === replyTarget.id ? { ...loc, unansweredReviews: 0 } : loc))
    );
    onNotify(`Queued review response draft for ${replyTarget.name}.`);
    setReplyTarget(null);
  };

  const duplicateCount = locations.filter((l) => l.duplicateContentFlag || l.thinContentFlag).length;

  return (
    <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
            <span>Growth Engines</span>
            <FigmaIcon name="chevron" size={11} />
            <span>Multi-Location SEO</span>
          </div>
          <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
            Multi-Location SEO &amp; Google Business Profile
          </h1>
          <p className="mt-1 text-[13px] text-[var(--muted)]">
            Location landing URLs, local keyword targets, cookie-cutter duplicate/thin page detection, and GBP health across {site.regionLabel}.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAddForm((p) => !p)}
            className="h-9 px-3.5 rounded-[9px] rp-btn-secondary text-[12px] font-semibold whitespace-nowrap"
          >
            + Add Location
          </button>
          <button
            type="button"
            onClick={onSyncViaAutoPilot}
            className="h-9 px-4 rounded-[9px] rp-btn-primary inline-flex items-center gap-2 text-[12px] font-semibold whitespace-nowrap shrink-0"
          >
            <FigmaIcon name="location" size={14} />
            <span>Sync GBP Updates</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-[rgba(239,68,68,0.3)] bg-[rgba(239,68,68,0.08)] px-4 py-3 text-[12.5px] text-[#fca5a5]">
          {errorMsg}
        </div>
      )}

      {showAddForm && (
        <form onSubmit={handleSaveLocation} className="glass-card p-5 grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            required
            value={locationName}
            onChange={(e) => setLocationName(e.target.value)}
            placeholder="Location Name (e.g. Pune Koregaon Clinic)"
            className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
          />
          <input
            required
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="City"
            className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
          />
          <input
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Local Phone"
            className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
          />
          <input
            required
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Street Address"
            className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
          />
          <input
            type="url"
            value={locationUrl}
            onChange={(e) => setLocationUrl(e.target.value)}
            placeholder="https://example.com/locations/pune"
            className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[12px] text-[var(--text)]"
          />
          <input
            value={primaryKeyword}
            onChange={(e) => setPrimaryKeyword(e.target.value)}
            placeholder="Primary Local Keyword"
            className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
          />
          <textarea
            rows={3}
            value={localContentSummary}
            onChange={(e) => setLocalContentSummary(e.target.value)}
            placeholder="Describe authentic local proof on this location page (team bios, local landmarks, city-specific case studies) — checked automatically for cookie-cutter duplication."
            className="md:col-span-3 p-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
          />
          <div className="md:col-span-3 flex justify-end gap-2">
            <button type="button" onClick={() => setShowAddForm(false)} className="h-8 px-3 rounded-lg rp-btn-secondary text-[12px]">
              Cancel
            </button>
            <button type="submit" className="h-8 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold">
              Save &amp; Audit Uniqueness
            </button>
          </div>
        </form>
      )}

      <EngineHeaderBanner
        icon="location"
        kicker="Multi-Location Command"
        title={`Local pack, uniqueness & profile health across ${site.regionLabel}`}
        subtitle={`${locations.length} location(s) tracked · ${duplicateCount} thin/duplicate page flag(s)`}
        isLiveConnected={site.isLiveConnected}
      />

      <section className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {[
          { label: 'Local Visibility', val: site.kpis.localVisibility.value, delta: site.kpis.localVisibility.delta, bars: [62, 68, 71, 75, 79, 82, 86, 88] },
          { label: 'Locations Tracked', val: `${locations.length}`, delta: `${duplicateCount} uniqueness alerts`, bars: [80, 82, 85, 84, 88, 90, 92, 95], warn: duplicateCount > 0 },
          { label: 'Cookie-Cutter Guard', val: duplicateCount === 0 ? 'Healthy' : `${duplicateCount} Flagged`, delta: 'Rejects doorway city clones', bars: [65, 68, 70, 72, 74, 75, 75, 75], warn: duplicateCount > 0 },
        ].map((stat) => (
          <article key={stat.label} className="glass-card relative overflow-hidden p-4 sm:p-5 h-[126px] flex flex-col justify-between">
            <span className="text-[12px] text-[var(--muted)]">{stat.label}</span>
            <div>
              <b className="block text-[26px] font-semibold tracking-[-0.04em] text-[var(--text)] tabular-nums leading-none">
                {stat.val}
              </b>
              <em className={`mt-1.5 inline-block text-[11px] not-italic font-medium ${stat.warn ? 'text-[#fbbf24]' : 'text-[#39cb70]'}`}>
                {stat.delta}
              </em>
            </div>
            <div className="absolute right-4 bottom-4 w-[40%]">
              <MiniBarsChart heights={stat.bars} className="h-[52px]" />
            </div>
          </article>
        ))}
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {locations.length === 0 ? (
          <div className="md:col-span-2 glass-card p-6 text-center text-[13px] text-[var(--muted)]">
            No business locations added yet for {site.domain}. Click &ldquo;+ Add Location&rdquo; to track local pages and audit uniqueness.
          </div>
        ) : (
          locations.map((loc) => (
            <article key={loc.id} className="glass-card p-5 flex flex-col justify-between gap-4">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-[15px] font-semibold text-[var(--text)]">{loc.name}</h2>
                  <span className="font-mono text-[12px] font-semibold text-[#8da6ff] tabular-nums">
                    {loc.uniquenessScore !== undefined ? `Uniqueness ${loc.uniquenessScore}%` : `Pack ${loc.packRank}`}
                  </span>
                </div>
                <p className="text-[12.5px] text-[var(--muted)]">
                  {loc.address}, {loc.city} · {loc.phone}
                </p>
                {loc.locationUrl && (
                  <p className="font-mono text-[11.5px] text-[#8da6ff] truncate">{loc.locationUrl}</p>
                )}
                {loc.primaryKeyword && (
                  <p className="text-[12px] text-[var(--text)]">Target Keyword: {loc.primaryKeyword}</p>
                )}
                <p className="font-mono text-[11.5px] text-[var(--muted-2)]">{loc.hoursSummary}</p>

                {(loc.duplicateContentFlag || loc.thinContentFlag) && (
                  <div className="mt-1 rounded-lg border border-[rgba(245,158,11,0.3)] bg-[rgba(245,158,11,0.08)] p-2.5 text-[11.5px] text-[#fbbf24]">
                    {loc.duplicateContentFlag ? 'Duplicate local content overlap detected. ' : ''}
                    {loc.thinContentFlag ? 'Thin local page (<40 words of local proof).' : ''}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--line)]">
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                    loc.napStatus === 'Consistent'
                      ? 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]'
                      : 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]'
                  }`}
                >
                  {loc.napStatus}
                </span>
                <div className="flex items-center gap-3">
                  {loc.unansweredReviews > 0 && (
                    <button
                      type="button"
                      onClick={() => setReplyTarget(loc)}
                      className="text-[12px] font-medium text-[#a78bfa] hover:underline"
                    >
                      Reply ({loc.unansweredReviews})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onSyncViaAutoPilot}
                    className="text-[12px] font-medium text-[#8da6ff] hover:underline"
                  >
                    AutoPilot Sync →
                  </button>
                </div>
              </div>
            </article>
          ))
        )}
      </div>

      {replyTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(2,4,10,0.72)] backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSendReply}
            className="w-full max-w-md rounded-2xl border border-[var(--line-strong)] bg-[var(--elevated)] p-6 shadow-2xl flex flex-col gap-4"
          >
            <h2 className="text-[16px] font-semibold text-[var(--text)]">
              Reply to {replyTarget.unansweredReviews} Reviews — {replyTarget.name}
            </h2>
            <textarea
              rows={4}
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              className="w-full p-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[13px] text-[var(--text)] focus:border-[#5278ff] focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReplyTarget(null)}
                className="h-9 px-3.5 rounded-lg rp-btn-secondary text-[12px] font-semibold"
              >
                Cancel
              </button>
              <button type="submit" className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold">
                Save Reply Draft
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
