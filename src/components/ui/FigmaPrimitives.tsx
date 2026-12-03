'use client';

import React from 'react';

export type FigmaIconName =
  | 'arrow'
  | 'bell'
  | 'bolt'
  | 'chart'
  | 'check'
  | 'chevron'
  | 'close'
  | 'code'
  | 'command'
  | 'content'
  | 'globe'
  | 'grid'
  | 'link'
  | 'location'
  | 'lock'
  | 'menu'
  | 'moon'
  | 'refresh'
  | 'search'
  | 'settings'
  | 'shield'
  | 'spark'
  | 'sun'
  | 'target'
  | 'users';

export const FigmaIcon: React.FC<{
  name: FigmaIconName;
  size?: number;
  className?: string;
}> = ({ name, size = 18, className = '' }) => {
  const paths: Record<FigmaIconName, React.ReactNode> = {
    arrow: (
      <>
        <path d="M5 12h14" />
        <path d="m13 6 6 6-6 6" />
      </>
    ),
    bell: (
      <>
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
        <path d="M10 21h4" />
      </>
    ),
    bolt: <path d="m13 2-9 12h7l-1 8 9-12h-7z" />,
    chart: (
      <>
        <path d="M4 19V9" />
        <path d="M10 19V5" />
        <path d="M16 19v-7" />
        <path d="M22 19H2" />
      </>
    ),
    check: <path d="m5 12 4 4L19 6" />,
    chevron: <path d="m9 18 6-6-6-6" />,
    close: (
      <>
        <path d="m6 6 12 12" />
        <path d="M18 6 6 18" />
      </>
    ),
    code: (
      <>
        <polyline points="16 18 22 12 16 6" />
        <polyline points="8 6 2 12 8 18" />
      </>
    ),
    command: (
      <path d="M9 6V5a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v14a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z" />
    ),
    content: (
      <>
        <path d="M4 4h16v16H4z" />
        <path d="M8 8h8M8 12h8M8 16h5" />
      </>
    ),
    globe: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
      </>
    ),
    grid: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="3" width="7" height="7" rx="1" />
        <rect x="3" y="14" width="7" height="7" rx="1" />
        <rect x="14" y="14" width="7" height="7" rx="1" />
      </>
    ),
    link: (
      <>
        <path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1.1 1.1" />
        <path d="M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1.1-1.1" />
      </>
    ),
    location: (
      <>
        <path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z" />
        <circle cx="12" cy="11" r="2" />
      </>
    ),
    lock: (
      <>
        <rect x="4" y="11" width="16" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      </>
    ),
    menu: <path d="M4 7h16M4 12h16M4 17h16" />,
    moon: <path d="M20 15.5A8.5 8.5 0 0 1 8.5 4 8.5 8.5 0 1 0 20 15.5z" />,
    refresh: (
      <>
        <path d="M21 12a9 9 0 0 0-15.5-6.3L3 8" />
        <path d="M3 3v5h5" />
        <path d="M3 12a9 9 0 0 0 15.5 6.3L21 16" />
        <path d="M16 16h5v5" />
      </>
    ),
    search: (
      <>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-4-4" />
      </>
    ),
    settings: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.6v-.2h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1z" />
      </>
    ),
    shield: (
      <>
        <path d="M12 3 4 6v5c0 5 3.4 8.5 8 10 4.6-1.5 8-5 8-10V6z" />
        <path d="m9 12 2 2 4-4" />
      </>
    ),
    spark: (
      <>
        <path d="m12 3 1.4 4.1L17.5 8.5l-4.1 1.4L12 14l-1.4-4.1-4.1-1.4 4.1-1.4z" />
        <path d="m18 15 .8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8z" />
      </>
    ),
    sun: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </>
    ),
    target: (
      <>
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="12" r="5" />
        <circle cx="12" cy="12" r="1" />
      </>
    ),
    users: (
      <>
        <path d="M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M19 8v6M22 11h-6" />
      </>
    ),
  };

  return (
    <svg
      className={`shrink-0 ${className}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
};

export const BrandLogo: React.FC<{ compact?: boolean; size?: 'sm' | 'md' | 'lg' }> = ({
  compact = false,
  size = 'md',
}) => {
  const boxSize = size === 'sm' ? 'w-6 h-6 rounded-[7px]' : size === 'lg' ? 'w-12 h-12 rounded-[14px]' : 'w-7 h-7 rounded-[8px]';
  return (
    <div className="flex items-center gap-2.5 whitespace-nowrap select-none">
      <span className={`rp-logo-mark ${boxSize}`}>
        <span />
      </span>
      {!compact && (
        <strong className="text-[15px] font-semibold tracking-[-0.03em] text-[var(--text)]">
          RankPilot <em className="not-italic text-[#7b98ff] font-semibold">AI</em>
        </strong>
      )}
    </div>
  );
};

export const ScoreRing: React.FC<{
  value: number;
  label?: string;
  size?: 'small' | 'large';
}> = ({ value, label = 'Excellent', size = 'large' }) => {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div
      className={`score-ring ${size}`}
      style={{ '--score': `${clamped * 3.6}deg` } as React.CSSProperties}
    >
      <div className="relative z-10 flex flex-col items-center text-center">
        <strong
          className={`font-semibold tracking-[-0.05em] tabular-nums ${
            size === 'small' ? 'text-[13px] text-white' : 'text-[30px] text-[var(--text)] leading-none'
          }`}
        >
          {value}
        </strong>
        {size === 'large' && (
          <span className="mt-1 text-[10px] font-medium uppercase tracking-[0.08em] text-[#4ade80]">
            {label}
          </span>
        )}
      </div>
    </div>
  );
};

export const MiniLineChart: React.FC<{
  className?: string;
  gradientId?: string;
  secondaryPath?: string;
}> = ({ className = 'w-full h-[120px]', gradientId = 'rpChartFill', secondaryPath }) => (
  <svg
    className={`${className} overflow-visible`}
    viewBox="0 0 500 170"
    preserveAspectRatio="none"
    aria-label="Visibility trend chart"
  >
    <defs>
      <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#5278ff" stopOpacity="0.32" />
        <stop offset="1" stopColor="#5278ff" stopOpacity="0" />
      </linearGradient>
    </defs>
    <path
      fill={`url(#${gradientId})`}
      opacity="0.75"
      d="M0 145 C42 138 55 112 93 118 S150 94 182 101 S233 61 272 71 S327 46 360 52 S416 22 500 31 L500 170 L0 170Z"
    />
    <path
      className="chart-line-anim"
      fill="none"
      stroke="#6686ff"
      strokeWidth="2.2"
      vectorEffect="non-scaling-stroke"
      d="M0 145 C42 138 55 112 93 118 S150 94 182 101 S233 61 272 71 S327 46 360 52 S416 22 500 31"
    />
    {secondaryPath && (
      <path
        className="chart-line-anim"
        fill="none"
        stroke="#8b5cf6"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
        d={secondaryPath}
      />
    )}
    <circle cx="360" cy="52" r="4" fill="#8b5cf6" />
  </svg>
);

export const MiniBarsChart: React.FC<{ heights?: number[]; className?: string }> = ({
  heights = [46, 72, 58, 88, 66, 94, 82, 100],
  className = 'h-[48px]',
}) => (
  <div className={`flex items-end gap-1 ${className}`} aria-hidden="true">
    {heights.map((height, i) => (
      <i
        key={i}
        className="flex-1 rounded-t-[3px] bg-gradient-to-b from-[#6f8bfb] to-[rgba(82,120,255,0.14)] mini-bar-anim"
        style={{ height: `${height}%`, animationDelay: `${i * 65}ms` }}
      />
    ))}
  </div>
);

export const EngineHeaderBanner: React.FC<{
  icon: FigmaIconName;
  kicker: string;
  title: string;
  subtitle: string;
  isLiveConnected: boolean;
}> = ({ icon, kicker, title, subtitle, isLiveConnected }) => (
  <div className="glass-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
    <div className="flex items-center gap-3.5 min-w-0">
      <span className="w-10 h-10 rounded-[10px] border border-[rgba(82,120,255,0.24)] bg-[rgba(82,120,255,0.1)] text-[#8da6ff] flex items-center justify-center shrink-0">
        <FigmaIcon name={icon} size={19} />
      </span>
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#718bdf]">
          {kicker}
        </p>
        <h2 className="text-[15px] font-semibold text-[var(--text)] truncate">{title}</h2>
        <p className="text-[12px] text-[var(--muted)] truncate">{subtitle}</p>
      </div>
    </div>
    <span
      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-[11px] font-medium uppercase tracking-[0.08em] shrink-0 ${
        isLiveConnected
          ? 'border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.1)] text-[#4ade80]'
          : 'border-[rgba(245,158,11,0.28)] bg-[rgba(245,158,11,0.1)] text-[#fbbf24]'
      }`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          isLiveConnected ? 'bg-[#22c55e] shadow-[0_0_6px_#22c55e]' : 'bg-[#f59e0b] shadow-[0_0_6px_#f59e0b]'
        }`}
      />
      {isLiveConnected ? 'LIVE MONITORING' : 'SAMPLE DATA'}
    </span>
  </div>
);
