'use client';

import React from 'react';
import { BRAND, BRAND_ASSETS } from '../config/brand';

export type BrandLogoVariant = 'full' | 'compact' | 'auth' | 'sidebar' | 'landing';

export interface BrandLogoProps {
  variant?: BrandLogoVariant;
  compact?: boolean;
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'full',
  compact = false,
  size = 'md',
  showTagline = false,
  className = '',
}) => {
  const isCompact = compact || variant === 'compact';

  const symbolDimensions =
    variant === 'auth'
      ? 36
      : variant === 'landing'
      ? 32
      : variant === 'sidebar'
      ? 26
      : size === 'sm'
      ? 26
      : size === 'lg'
      ? 52
      : 30;

  const textSizeClass =
    variant === 'auth'
      ? 'text-[18px]'
      : variant === 'landing'
      ? 'text-[16px]'
      : size === 'sm'
      ? 'text-[14px]'
      : size === 'lg'
      ? 'text-[20px]'
      : 'text-[15.5px]';

  const badgeSizeClass =
    variant === 'auth'
      ? 'px-1.5 py-0.5 text-[10px]'
      : size === 'sm'
      ? 'px-1.5 py-[1px] text-[9px]'
      : 'px-1.5 py-[2px] text-[9.5px]';

  return (
    <div className={`inline-flex items-center gap-2.5 whitespace-nowrap select-none ${className}`}>
      <span
        className={`relative inline-flex items-center justify-center shrink-0 ${
          size === 'lg' && isCompact
            ? 'w-16 h-16 rounded-2xl bg-[#101629] border border-[rgba(82,120,255,0.3)] shadow-[0_0_28px_rgba(82,120,255,0.22)]'
            : ''
        }`}
      >
        <img
          src={BRAND_ASSETS.symbol}
          alt={`${BRAND.name} logo`}
          width={symbolDimensions}
          height={symbolDimensions}
          className="object-contain shrink-0"
          style={{ width: symbolDimensions, height: symbolDimensions }}
        />
      </span>

      {!isCompact && (
        <span className="flex flex-col leading-none">
          <span className="inline-flex items-center gap-1.5">
            <strong
              className={`${textSizeClass} font-semibold tracking-[-0.03em] text-[var(--text)]`}
            >
              {BRAND.wordmark}
            </strong>
            <em
              className={`not-italic font-bold tracking-[0.04em] rounded-[5px] text-white bg-gradient-to-br from-[#22D3EE] via-[#5278FF] to-[#8B5CF6] shadow-[0_2px_10px_rgba(82,120,255,0.3)] ${badgeSizeClass}`}
            >
              {BRAND.badgeText}
            </em>
          </span>
          {showTagline && (
            <span className="mt-0.5 text-[10.5px] font-normal text-[var(--muted)]">
              {BRAND.tagline}
            </span>
          )}
        </span>
      )}
    </div>
  );
};
