'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[Citevy Dashboard] Route error boundary caught:', error);
  }, [error]);

  return (
    <div className="min-h-screen bg-[#080b16] text-[#f5f7ff] flex items-center justify-center px-5 py-12">
      <div className="w-full max-w-[560px] rounded-2xl border border-[rgba(239,68,68,0.28)] bg-[#101629] p-6 sm:p-8 shadow-2xl">
        <span className="inline-block px-2.5 py-1 rounded-full bg-[rgba(239,68,68,0.14)] text-[#fca5a5] text-[11px] font-semibold uppercase tracking-[0.08em]">
          Dashboard Recovery
        </span>
        <h1 className="mt-3 text-[22px] font-semibold tracking-[-0.03em] text-white">
          Unable to load your Citevy AI workspace
        </h1>
        <p className="mt-2 text-[13px] leading-relaxed text-[#929cb3]">
          A temporary connection or workspace data issue prevented the dashboard from loading.
          Your organization and website records remain safe.
        </p>
        {error?.digest && (
          <p className="mt-2 text-[11px] font-mono text-[#64748b]">
            Reference: {error.digest}
          </p>
        )}

        <div className="mt-6 flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => reset()}
            className="h-10 px-4 rounded-lg rp-btn-primary text-[13px] font-semibold"
          >
            Retry Loading Dashboard
          </button>
          <Link
            href="/onboarding"
            className="h-10 px-4 rounded-lg rp-btn-secondary text-[13px] font-semibold inline-flex items-center"
          >
            Workspace Setup
          </Link>
          <Link
            href="/dashboard?preview=sample"
            className="h-10 px-4 rounded-lg rp-btn-secondary text-[13px] font-semibold inline-flex items-center"
          >
            Open Sample Preview
          </Link>
          <Link
            href="/auth"
            className="h-10 px-4 rounded-lg border border-[rgba(148,163,184,0.18)] text-[#929cb3] hover:text-white text-[13px] font-medium inline-flex items-center"
          >
            Sign In Again
          </Link>
        </div>
      </div>
    </div>
  );
}
