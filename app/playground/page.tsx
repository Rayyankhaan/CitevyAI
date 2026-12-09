'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { InteractivePlaygroundView } from '@/src/components/playground/InteractivePlaygroundView';
import { VisualAutomationMapView } from '@/src/components/playground/VisualAutomationMapView';
import type { PlaygroundModuleId } from '@/src/components/playground/playgroundData';
import { BrandLogo, FigmaIcon } from '@/src/components/ui/FigmaPrimitives';

export default function PublicPlaygroundPage() {
  const [activeTab, setActiveTab] = useState<'playground' | 'map'>('playground');
  const [initialModule, setInitialModule] = useState<PlaygroundModuleId>('website-audit');

  return (
    <div className="min-h-screen bg-[#080b16] text-[#f8fafc] font-sans antialiased">
      <header className="sticky top-0 z-30 border-b border-[rgba(148,163,184,0.12)] bg-[rgba(8,11,22,0.88)] backdrop-blur-md">
        <div className="shell h-[64px] flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Link href="/" aria-label="Back to Citevy AI homepage">
              <BrandLogo variant="landing" size="sm" />
            </Link>
            <div className="hidden sm:flex items-center gap-1 p-1 rounded-lg border border-[var(--line)] bg-[var(--surface)]">
              <button
                type="button"
                onClick={() => setActiveTab('playground')}
                className={`h-7 px-3 rounded-md text-[12px] font-medium transition-colors ${
                  activeTab === 'playground'
                    ? 'bg-[rgba(82,120,255,0.18)] text-[var(--text)]'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                Interactive Playground (9 Modules)
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('map')}
                className={`h-7 px-3 rounded-md text-[12px] font-medium transition-colors ${
                  activeTab === 'map'
                    ? 'bg-[rgba(82,120,255,0.18)] text-[var(--text)]'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                Visual Automation Map (11 Nodes)
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <Link
              href="/dashboard?preview=sample"
              className="rp-btn-secondary h-8 px-3 rounded-lg text-[12px] font-medium inline-flex items-center gap-1.5"
            >
              <span>Sample Dashboard</span>
            </Link>
            <Link
              href="/auth?mode=signup"
              className="rp-btn-primary h-8 px-3.5 rounded-lg text-[12px] font-semibold inline-flex items-center gap-1.5"
            >
              <span>Start Free</span>
              <FigmaIcon name="arrow" size={13} />
            </Link>
          </div>
        </div>
      </header>

      <main className="shell py-6">
        <div className="sm:hidden mb-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('playground')}
            className={`h-9 rounded-lg text-[12px] font-medium border ${
              activeTab === 'playground'
                ? 'border-[#5278ff] bg-[rgba(82,120,255,0.16)] text-[var(--text)]'
                : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)]'
            }`}
          >
            9-Module Playground
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('map')}
            className={`h-9 rounded-lg text-[12px] font-medium border ${
              activeTab === 'map'
                ? 'border-[#5278ff] bg-[rgba(82,120,255,0.16)] text-[var(--text)]'
                : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)]'
            }`}
          >
            11-Node Automation Map
          </button>
        </div>

        {activeTab === 'playground' ? (
          <InteractivePlaygroundView
            initialModule={initialModule}
            onOpenAutomationMap={() => setActiveTab('map')}
          />
        ) : (
          <VisualAutomationMapView
            onOpenPlaygroundModule={(modId) => {
              setInitialModule(modId);
              setActiveTab('playground');
            }}
          />
        )}
      </main>
    </div>
  );
}
