'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[Citevy AI] Application error boundary caught:', error);
  }, [error]);

  return (
    <div className="min-h-screen bg-[#080b16] text-[#f5f7ff] flex items-center justify-center px-5 py-12">
      <div className="w-full max-w-[520px] rounded-2xl border border-[rgba(148,163,184,0.2)] bg-[#101629] p-6 sm:p-8 shadow-2xl">
        <h1 className="text-[20px] font-semibold text-white">Something went wrong</h1>
        <p className="mt-2 text-[13px] leading-relaxed text-[#929cb3]">
          Citevy AI encountered an unexpected runtime error. Retry the page or return home.
        </p>
        {error?.digest && (
          <p className="mt-2 text-[11px] font-mono text-[#64748b]">Reference: {error.digest}</p>
        )}
        <div className="mt-5 flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => reset()}
            className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold"
          >
            Try Again
          </button>
          <Link
            href="/dashboard?preview=sample"
            className="h-9 px-4 rounded-lg rp-btn-secondary text-[12px] font-semibold inline-flex items-center"
          >
            Sample Preview
          </Link>
          <Link
            href="/"
            className="h-9 px-4 rounded-lg border border-[rgba(148,163,184,0.18)] text-[#929cb3] hover:text-white text-[12px] font-medium inline-flex items-center"
          >
            Home
          </Link>
        </div>
      </div>
    </div>
  );
}
