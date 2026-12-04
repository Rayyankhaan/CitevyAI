'use client';

import React, { useId } from 'react';

export type SearchPlatformName =
  | 'Google'
  | 'Bing'
  | 'ChatGPT'
  | 'Claude'
  | 'Perplexity'
  | 'Gemini'
  | 'Copilot'
  | 'You.com';

interface PlatformLogoProps {
  name: SearchPlatformName | string;
  size?: number;
  className?: string;
}

export const PlatformLogo: React.FC<PlatformLogoProps> = ({
  name,
  size = 18,
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');

  switch (name) {
    case 'Google':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          className={`shrink-0 ${className}`}
          aria-hidden="true"
        >
          <path
            fill="#4285F4"
            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
          />
          <path
            fill="#34A853"
            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
          />
          <path
            fill="#FBBC05"
            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
          />
          <path
            fill="#EA4335"
            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
          />
        </svg>
      );

    case 'Bing': {
      const gradId = `bing-${uid}`;
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          className={`shrink-0 ${className}`}
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={gradId} x1="4" y1="2" x2="20" y2="22" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#35D0BA" />
              <stop offset="55%" stopColor="#008AD7" />
              <stop offset="100%" stopColor="#0B5CAD" />
            </linearGradient>
          </defs>
          <path
            fill={`url(#${gradId})`}
            d="M5.5 2.5L9.7 4v11.6l5.9-3.4-2.9-1.4-1.8-4.5 9.1 3.2v4.6l-10.3 6L5.5 17.7V2.5z"
          />
        </svg>
      );
    }

    case 'ChatGPT':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={`shrink-0 ${className}`}
          aria-hidden="true"
        >
          <path
            fill="#19C37D"
            d="M22.28 9.82a5.98 5.98 0 0 0-.52-4.91 6.05 6.05 0 0 0-6.51-2.9A6.07 6.07 0 0 0 4.98 4.18a5.98 5.98 0 0 0-4 2.9 6.05 6.05 0 0 0 .74 7.1 5.98 5.98 0 0 0 .51 4.91 6.05 6.05 0 0 0 6.51 2.9A5.98 5.98 0 0 0 13.26 24a6.06 6.06 0 0 0 5.77-4.21 5.99 5.99 0 0 0 4-2.9 6.06 6.06 0 0 0-.75-7.07zM13.26 22.43a4.48 4.48 0 0 1-2.88-1.04l.14-.08 4.78-2.76a.79.79 0 0 0 .4-.68v-6.74l2.02 1.17a.07.07 0 0 1 .04.05v5.58a4.5 4.5 0 0 1-4.5 4.5zM3.6 18.3a4.47 4.47 0 0 1-.54-3.01l.14.09 4.78 2.76a.77.77 0 0 0 .78 0l5.84-3.37v2.33a.08.08 0 0 1-.03.06L9.74 19.95a4.5 4.5 0 0 1-6.14-1.65zM2.34 7.9A4.49 4.49 0 0 1 4.68 5.92v5.68a.77.77 0 0 0 .39.67l5.82 3.36-2.02 1.17a.08.08 0 0 1-.07 0L3.99 14A4.5 4.5 0 0 1 2.34 7.9zm16.6 3.85l-5.83-3.38 2.02-1.16a.08.08 0 0 1 .07 0l4.83 2.79a4.5 4.5 0 0 1-.7 8.12v-5.68a.79.79 0 0 0-.39-.69zm2.01-3.02l-.14-.09-4.78-2.78a.78.78 0 0 0-.79 0L9.4 9.23V6.9a.07.07 0 0 1 .03-.06l4.83-2.79a4.5 4.5 0 0 1 6.69 4.66zM8.31 12.86l-2.02-1.16a.08.08 0 0 1-.04-.06V6.07a4.5 4.5 0 0 1 7.38-3.45l-.14.08-4.78 2.76a.79.79 0 0 0-.4.68v6.72zm1.1-2.37l2.6-1.5 2.6 1.5v3l-2.6 1.5-2.6-1.5v-3z"
          />
        </svg>
      );

    case 'Claude':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          className={`shrink-0 ${className}`}
          aria-hidden="true"
        >
          <path
            fill="#D97757"
            d="M12 1.5l1.55 6.85 5.65-4.12-2.78 6.42 6.83 1.35-6.83 1.35 2.78 6.42-5.65-4.12L12 22.5l-1.55-6.85-5.65 4.12 2.78-6.42L.75 12l6.83-1.35L4.8 4.23l5.65 4.12L12 1.5z"
          />
        </svg>
      );

    case 'Perplexity':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke="#22B8CF"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`shrink-0 ${className}`}
          aria-hidden="true"
        >
          <path d="M12 2v20" />
          <path d="M5.5 5.5L12 10l6.5-4.5" />
          <path d="M5.5 5.5V11h13V5.5" />
          <path d="M4 11h16v6H4z" />
          <path d="M12 10l-5.5 8.5" />
          <path d="M12 10l5.5 8.5" />
        </svg>
      );

    case 'Gemini': {
      const gradId = `gemini-${uid}`;
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          className={`shrink-0 ${className}`}
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={gradId} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#1BA1E3" />
              <stop offset="50%" stopColor="#8E75FF" />
              <stop offset="100%" stopColor="#D96570" />
            </linearGradient>
          </defs>
          <path
            fill={`url(#${gradId})`}
            d="M12 1.5C12.7 7.1 16.9 11.3 22.5 12c-5.6.7-9.8 4.9-10.5 10.5C11.3 16.9 7.1 12.7 1.5 12 7.1 11.3 11.3 7.1 12 1.5z"
          />
        </svg>
      );
    }

    case 'Copilot': {
      const gradA = `copA-${uid}`;
      const gradB = `copB-${uid}`;
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          className={`shrink-0 ${className}`}
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={gradA} x1="2" y1="4" x2="15" y2="20" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#38BDF8" />
              <stop offset="55%" stopColor="#3B82F6" />
              <stop offset="100%" stopColor="#8B5CF6" />
            </linearGradient>
            <linearGradient id={gradB} x1="9" y1="4" x2="22" y2="20" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#2DD4BF" />
              <stop offset="55%" stopColor="#38BDF8" />
              <stop offset="100%" stopColor="#EC4899" />
            </linearGradient>
          </defs>
          <path
            fill={`url(#${gradA})`}
            d="M8.5 5.2C5.2 5.2 2.5 8 2.5 11.4v3.4c0 1.9 1.5 3.4 3.4 3.4h3.5c1.8 0 3.4-1.3 3.7-3.1l1-5.6C14.5 7 12.6 5.2 10 5.2H8.5z"
          />
          <path
            fill={`url(#${gradB})`}
            d="M15.5 5.2c3.3 0 6 2.8 6 6.2v3.4c0 1.9-1.5 3.4-3.4 3.4h-3.5c-1.8 0-3.4-1.3-3.7-3.1l-1-5.6C9.5 7 11.4 5.2 14 5.2h1.5z"
            opacity="0.92"
          />
        </svg>
      );
    }

    case 'You.com': {
      const gradId = `you-${uid}`;
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          className={`shrink-0 ${className}`}
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={gradId} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FF5B7F" />
              <stop offset="50%" stopColor="#8B5CF6" />
              <stop offset="100%" stopColor="#22D3EE" />
            </linearGradient>
          </defs>
          <circle cx="12" cy="12" r="9.2" fill="none" stroke={`url(#${gradId})`} strokeWidth="2.4" />
          <path
            fill="#FFFFFF"
            d="M8.7 8.4l3.3 4.6 3.3-4.6h1.8l-4.2 5.9v3.3h-1.8v-3.3L6.9 8.4h1.8z"
          />
        </svg>
      );
    }

    default:
      return (
        <span
          className={`inline-block w-2 h-2 rounded-full bg-[#7c8cb5] shrink-0 ${className}`}
          aria-hidden="true"
        />
      );
  }
};
