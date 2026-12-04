'use client';

import React from 'react';

/**
 * Lightweight CSS/SVG globe for the landing page.
 * Intentionally avoids WebGL so the marketing page remains reliable on
 * browsers and devices without GPU/WebGL support.
 */
export const EarthCommandCanvas: React.FC = () => {
  return (
    <div
      className="relative mx-auto flex h-full w-full items-center justify-center overflow-hidden"
      role="img"
      aria-label="Rotating Earth with an orbiting satellite and global AI discovery signal nodes"
    >
      <style>{`
        @keyframes citevy-earth-spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes citevy-map-drift {
          from { transform: translateX(0); }
          to { transform: translateX(-50%); }
        }
        @keyframes citevy-satellite-orbit {
          from { transform: rotate(-24deg) rotate(0deg); }
          to { transform: rotate(-24deg) rotate(360deg); }
        }
        @keyframes citevy-signal-pulse {
          0%, 100% { opacity: .35; transform: scale(.82); }
          50% { opacity: 1; transform: scale(1.18); }
        }
        @keyframes citevy-satellite-blink {
          0%, 100% { opacity: .65; }
          50% { opacity: 1; }
        }
        .citevy-earth-shell {
          transform-style: preserve-3d;
          animation: citevy-earth-spin 42s linear infinite;
        }
        .citevy-earth-map {
          animation: citevy-map-drift 28s linear infinite;
        }
        .citevy-orbit {
          animation: citevy-satellite-orbit 16s linear infinite;
        }
        .citevy-node {
          animation: citevy-signal-pulse 2.8s ease-in-out infinite;
        }
        .citevy-satellite {
          animation: citevy-satellite-blink 2s ease-in-out infinite;
        }
        @media (prefers-reduced-motion: reduce) {
          .citevy-earth-shell, .citevy-earth-map, .citevy-orbit,
          .citevy-node, .citevy-satellite { animation: none !important; }
        }
      `}</style>

      <div className="pointer-events-none absolute h-[88%] w-[88%] rounded-full bg-[radial-gradient(circle,rgba(56,189,248,0.16)_0%,rgba(59,130,246,0.08)_42%,transparent_72%)] blur-2xl" />

      <div className="relative aspect-square h-[min(72vw,390px)] max-h-[88%] max-w-[88%]">
        {/* Orbit rings */}
        <div className="absolute inset-[-13%] rounded-full border border-sky-300/15 [transform:rotateX(68deg)]" />
        <div className="absolute inset-[-22%] rounded-full border border-indigo-300/10 [transform:rotateX(68deg)]" />

        {/* Earth body */}
        <div className="citevy-earth-shell absolute inset-0 overflow-hidden rounded-full border border-sky-200/30 bg-[radial-gradient(circle_at_32%_27%,#6dd5ff_0%,#2476b9_20%,#123c78_48%,#07152f_76%,#020817_100%)] shadow-[inset_-28px_-12px_42px_rgba(0,0,0,0.72),inset_10px_8px_24px_rgba(147,220,255,0.28),0_0_45px_rgba(56,189,248,0.28)]">
          <div className="absolute inset-0 rounded-full bg-[radial-gradient(ellipse_at_30%_25%,rgba(255,255,255,0.28),transparent_36%),linear-gradient(110deg,transparent_38%,rgba(2,8,23,0.56)_88%)]" />
          <svg viewBox="0 0 640 320" className="citevy-earth-map absolute left-[-50%] top-[13%] h-[74%] w-[200%] opacity-90" aria-hidden="true">
            <defs>
              <linearGradient id="citevy-land" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#9be7dc" />
                <stop offset="1" stopColor="#3b9c9b" />
              </linearGradient>
            </defs>
            <g fill="url(#citevy-land)" stroke="#b8fff0" strokeOpacity=".2" strokeWidth="2">
              <path d="M38 62 68 42 105 48 126 69 116 91 93 99 83 126 59 119 48 96 27 88Z" />
              <path d="M112 133 143 145 156 174 148 211 132 248 116 225 119 190 103 166Z" />
              <path d="M211 65 235 48 267 54 281 71 271 91 244 94 231 113 207 99Z" />
              <path d="M250 111 280 103 302 124 298 158 279 190 267 228 249 207 242 171 228 143Z" />
              <path d="M304 61 344 43 382 54 402 73 439 70 457 91 439 111 407 109 390 130 358 120 338 101 313 103Z" />
              <path d="M348 126 382 119 407 142 401 183 379 214 357 198 343 163Z" />
              <path d="M448 189 479 178 507 190 516 211 492 225 464 215Z" />
              <path d="M532 95 557 86 578 101 570 122 546 125Z" />
            </g>
            <g fill="none" stroke="#a5eaff" strokeOpacity=".13" strokeWidth="1">
              <path d="M0 80H640M0 160H640M0 240H640" />
              <path d="M160 0V320M320 0V320M480 0V320" />
            </g>
          </svg>
          <div className="absolute inset-0 rounded-full bg-[repeating-linear-gradient(0deg,transparent_0px,transparent_17px,rgba(125,211,252,0.07)_18px)]" />
          <div className="citevy-node absolute left-[28%] top-[36%] h-2 w-2 rounded-full bg-cyan-200 shadow-[0_0_12px_4px_rgba(34,211,238,0.75)]" />
          <div className="citevy-node absolute left-[62%] top-[43%] h-1.5 w-1.5 rounded-full bg-blue-200 shadow-[0_0_10px_3px_rgba(96,165,250,0.8)] [animation-delay:.8s]" />
          <div className="citevy-node absolute left-[48%] top-[66%] h-1.5 w-1.5 rounded-full bg-violet-200 shadow-[0_0_10px_3px_rgba(167,139,250,0.8)] [animation-delay:1.4s]" />
        </div>

        {/* Inclined satellite orbit */}
        <div className="citevy-orbit pointer-events-none absolute inset-[-20%]">
          <div className="citevy-satellite absolute left-1/2 top-[-3%] -translate-x-1/2">
            <div className="relative flex h-8 w-12 items-center justify-center">
              <span className="absolute left-0 h-3 w-3 rounded-[2px] border border-cyan-200/70 bg-blue-500/80 shadow-[0_0_12px_rgba(56,189,248,.7)]" />
              <span className="absolute right-0 h-3 w-3 rounded-[2px] border border-cyan-200/70 bg-blue-500/80 shadow-[0_0_12px_rgba(56,189,248,.7)]" />
              <span className="z-10 h-4 w-4 rotate-45 rounded-[3px] border border-white/80 bg-slate-100 shadow-[0_0_16px_rgba(125,211,252,.9)]" />
              <span className="absolute -top-2 h-2 w-px bg-cyan-100" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default EarthCommandCanvas;
