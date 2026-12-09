'use client';

import React from 'react';
import Link from 'next/link';
import type { NavSectionId } from '../types/rankpilot';
import { FigmaIcon } from './ui/FigmaPrimitives';

interface DashboardErrorBoundaryProps {
  children: React.ReactNode;
  section?: NavSectionId;
  onNavigateOverview?: () => void;
  onReset?: () => void;
}

interface DashboardErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class DashboardErrorBoundary extends React.Component<
  DashboardErrorBoundaryProps,
  DashboardErrorBoundaryState
> {
  constructor(props: DashboardErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): DashboardErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred in this section.',
    };
  }

  componentDidUpdate(prevProps: DashboardErrorBoundaryProps) {
    if (this.state.hasError && prevProps.section !== this.props.section) {
      this.setState({ hasError: false, message: '' });
    }
  }

  componentDidCatch(error: Error) {
    console.error('[Citevy Dashboard] Client section render error:', error);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="max-w-[780px] mx-auto px-4 sm:px-7 py-10">
        <div className="glass-card p-6 sm:p-7 border border-[rgba(239,68,68,0.3)] flex flex-col gap-4">
          <div className="flex items-start gap-3">
            <span className="w-9 h-9 rounded-lg bg-[rgba(239,68,68,0.14)] text-[#fca5a5] grid place-items-center shrink-0">
              <FigmaIcon name="shield" size={18} />
            </span>
            <div>
              <h2 className="text-[16px] font-semibold text-[var(--text)]">
                Unable to render this dashboard module
              </h2>
              <p className="mt-1 text-[13px] text-[var(--muted)]">
                {this.state.message}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                this.props.onReset?.();
              }}
              className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold"
            >
              Retry Section
            </button>
            {this.props.onNavigateOverview && (
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, message: '' });
                  this.props.onNavigateOverview?.();
                }}
                className="h-9 px-4 rounded-lg rp-btn-secondary text-[12px] font-semibold"
              >
                Back to Overview
              </button>
            )}
            <Link
              href="/dashboard?preview=sample"
              className="h-9 px-4 rounded-lg rp-btn-secondary text-[12px] font-semibold inline-flex items-center"
            >
              Open Sample Preview
            </Link>
          </div>
        </div>
      </div>
    );
  }
}
