'use client';

import React from 'react';
import { MaterialIcon } from '../MaterialIcon';

export const TableSkeleton: React.FC<{ rows?: number; cols?: number }> = ({ rows = 4, cols = 5 }) => (
  <div className="glass-card p-4 flex flex-col gap-3 animate-pulse">
    {Array.from({ length: rows }).map((_, rIdx) => (
      <div
        key={rIdx}
        className="grid gap-4"
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: cols }).map((__, cIdx) => (
          <div key={cIdx} className="h-5 rounded bg-[var(--line)]" />
        ))}
      </div>
    ))}
  </div>
);

export const LoadingCard: React.FC<{ title?: string }> = ({ title = 'Loading...' }) => (
  <div className="glass-card p-6 flex flex-col gap-3 animate-pulse">
    <div className="flex items-center gap-2.5 text-[13px] text-[var(--muted)]">
      <MaterialIcon name="hourglass_top" className="text-[18px] text-[#8da6ff]" />
      <span>{title}</span>
    </div>
    <div className="h-4 w-3/4 rounded bg-[var(--line)]" />
    <div className="h-4 w-1/2 rounded bg-[var(--line)]" />
  </div>
);

export const EmptyStateCard: React.FC<{
  icon?: string;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ icon = 'inbox', title, description, actionLabel, onAction }) => (
  <div className="glass-card p-8 text-center flex flex-col items-center gap-3">
    <MaterialIcon name={icon} className="text-[32px] text-[var(--muted-2)]" />
    <h3 className="text-[15px] font-semibold text-[var(--text)]">{title}</h3>
    <p className="text-[13px] text-[var(--muted)] max-w-md">{description}</p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="mt-1 px-4 py-2 rounded-lg rp-btn-primary text-[12px] font-semibold"
      >
        {actionLabel}
      </button>
    )}
  </div>
);

export const ErrorBanner: React.FC<{
  message: string;
  onRetry?: () => void;
}> = ({ message, onRetry }) => (
  <div
    role="alert"
    className="rounded-xl border border-[rgba(239,68,68,0.35)] bg-[rgba(239,68,68,0.1)] px-4 py-3 flex items-center justify-between gap-4 text-[#fca5a5]"
  >
    <div className="flex items-center gap-2.5">
      <MaterialIcon name="error" className="text-[20px] shrink-0 text-[#ef4444]" />
      <span className="text-[13px]">{message}</span>
    </div>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="px-3 py-1 rounded-md border border-[rgba(239,68,68,0.4)] text-[12px] font-medium hover:bg-[rgba(239,68,68,0.15)] shrink-0"
      >
        Retry
      </button>
    )}
  </div>
);
