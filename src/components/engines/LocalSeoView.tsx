'use client';

import React, { useState } from 'react';
import { LOCAL_LOCATIONS } from '../../data/mockData';
import { LocalLocationItem, WebsiteProfile } from '../../types/rankpilot';
import { EngineHeaderBanner, FigmaIcon, MiniBarsChart } from '../ui/FigmaPrimitives';

interface LocalSeoViewProps {
  site: WebsiteProfile;
  onSyncViaAutoPilot: () => void;
  onNotify: (msg: string) => void;
}

export const LocalSeoView: React.FC<LocalSeoViewProps> = ({
  site,
  onSyncViaAutoPilot,
  onNotify,
}) => {
  const [locations, setLocations] = useState<LocalLocationItem[]>(LOCAL_LOCATIONS);
  const [replyTarget, setReplyTarget] = useState<LocalLocationItem | null>(null);
  const [replyText, setReplyText] = useState(
    'Thank you for visiting! We appreciate your feedback and look forward to seeing you again.'
  );

  const handleSendReply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyTarget) return;
    setLocations((prev) =>
      prev.map((loc) => (loc.id === replyTarget.id ? { ...loc, unansweredReviews: 0 } : loc))
    );
    onNotify(`Published review responses for ${replyTarget.name}.`);
    setReplyTarget(null);
  };

  return (
    <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
            <span>Growth Engines</span>
            <FigmaIcon name="chevron" size={11} />
            <span>Local SEO</span>
          </div>
          <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
            Local SEO &amp; Google Business Profile
          </h1>
          <p className="mt-1 text-[13px] text-[var(--muted)]">
            Multi-location map pack rankings, review velocity, and NAP health across {site.regionLabel}.
          </p>
        </div>
        <button
          type="button"
          onClick={onSyncViaAutoPilot}
          className="h-9 px-4 rounded-[9px] rp-btn-primary inline-flex items-center gap-2 text-[12px] font-semibold whitespace-nowrap shrink-0"
        >
          <FigmaIcon name="location" size={14} />
          <span>Sync GBP Updates</span>
        </button>
      </div>

      <EngineHeaderBanner
        icon="location"
        kicker="Multi-Location Command"
        title={`Local pack & profile health across ${site.regionLabel}`}
        subtitle={`${locations.length} profiles tracked · Avg 4.83★ rating · 90/100 GBP health`}
        isLiveConnected={site.isLiveConnected}
      />

      <section className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {[
          { label: 'Local Visibility', val: site.kpis.localVisibility.value, delta: site.kpis.localVisibility.delta, bars: [62, 68, 71, 75, 79, 82, 86, 88] },
          { label: 'Average Rating', val: '4.83 ★', delta: '1,200 total reviews', bars: [80, 82, 85, 84, 88, 90, 92, 95] },
          { label: 'NAP Accuracy', val: '75%', delta: '1 hours sync pending', bars: [65, 68, 70, 72, 74, 75, 75, 75], warn: true },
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
        {locations.map((loc) => (
          <article
            key={loc.id}
            className="glass-card p-5 flex flex-col justify-between gap-4"
          >
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-semibold text-[var(--text)]">{loc.name}</h2>
                <span className="font-mono text-[12px] font-semibold text-[#8da6ff] tabular-nums">
                  Pack {loc.packRank}
                </span>
              </div>
              <p className="text-[12.5px] text-[var(--muted)]">
                {loc.address}, {loc.city} · {loc.phone}
              </p>
              <p className="text-[12.5px] text-[var(--text)]">
                {loc.rating} ★ ({loc.reviews} reviews) · GBP Health {loc.gbpHealth}/100
              </p>
              <p className="font-mono text-[11.5px] text-[var(--muted-2)]">{loc.hoursSummary}</p>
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
        ))}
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
              <button
                type="submit"
                className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold"
              >
                Publish Replies
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
