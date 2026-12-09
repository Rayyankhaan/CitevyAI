'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { NavSectionId } from '../types/rankpilot';
import { FigmaIcon, FigmaIconName } from './ui/FigmaPrimitives';

export interface CommandItem {
  id: NavSectionId;
  label: string;
  group: 'Workspace' | 'Engines' | 'Manage';
  icon: FigmaIconName;
}

export const COMMAND_ITEMS: CommandItem[] = [
  { id: 'overview', label: 'Overview', group: 'Workspace', icon: 'grid' },
  { id: 'seo-engine', label: 'SEO Engine', group: 'Engines', icon: 'chart' },
  { id: 'seo-strategy', label: 'SEO Strategy Planner', group: 'Engines', icon: 'search' },
  { id: 'search-intelligence', label: 'Search Intelligence & Rank Tracking', group: 'Engines', icon: 'target' },
  { id: 'landing-intelligence', label: 'Landing Page Intelligence', group: 'Engines', icon: 'spark' },
  { id: 'aeo-engine', label: 'AEO Engine', group: 'Engines', icon: 'target' },
  { id: 'geo-engine', label: 'GEO Engine', group: 'Engines', icon: 'globe' },
  { id: 'aio-engine', label: 'AIO Engine', group: 'Engines', icon: 'spark' },
  { id: 'local-seo', label: 'Local SEO', group: 'Engines', icon: 'location' },
  { id: 'competitors', label: 'Competitor Intelligence', group: 'Engines', icon: 'users' },
  { id: 'content-studio', label: 'Content Studio', group: 'Engines', icon: 'content' },
  { id: 'autopilot', label: 'AutoPilot', group: 'Engines', icon: 'bolt' },
  { id: 'citations', label: 'Citation Intelligence', group: 'Engines', icon: 'link' },
  { id: 'crawler-auditor', label: 'AI Crawler Auditor', group: 'Engines', icon: 'shield' },
  { id: 'reports', label: 'Reports', group: 'Manage', icon: 'chart' },
  { id: 'integrations', label: 'Integrations', group: 'Manage', icon: 'link' },
  { id: 'agency', label: 'Agency Workspace & Team', group: 'Manage', icon: 'users' },
  { id: 'developer-api', label: 'Developer API & Docs', group: 'Manage', icon: 'code' },
  { id: 'notifications', label: 'Notification Center', group: 'Manage', icon: 'bell' },
  { id: 'billing', label: 'Billing', group: 'Manage', icon: 'bolt' },
  { id: 'settings', label: 'Settings', group: 'Manage', icon: 'settings' },
  { id: 'playground', label: 'Interactive Playground (Simulated)', group: 'Workspace', icon: 'spark' },
  { id: 'automation-map', label: 'Visual Automation Map (11 Nodes)', group: 'Workspace', icon: 'code' },
  { id: 'admin', label: 'Platform Admin', group: 'Manage', icon: 'shield' },
];

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onSelect: (section: NavSectionId) => void;
  isPlatformAdmin?: boolean;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  onSelect,
  isPlatformAdmin = false,
}) => {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const visibleItems = isPlatformAdmin
      ? COMMAND_ITEMS
      : COMMAND_ITEMS.filter((item) => item.id !== 'admin');
    const q = query.trim().toLowerCase();
    if (!q) return visibleItems;
    return visibleItems.filter(
      (item) => item.label.toLowerCase().includes(q) || item.group.toLowerCase().includes(q)
    );
  }, [isPlatformAdmin, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[13vh] bg-[rgba(2,4,10,0.72)] backdrop-blur-sm px-4"
      onMouseDown={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Quick command navigation"
    >
      <div
        className="w-full max-w-[560px] overflow-hidden rounded-xl border border-[var(--line-strong)] bg-[var(--elevated)] shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="h-14 flex items-center gap-3 px-4 border-b border-[var(--line)]">
          <FigmaIcon name="search" size={17} className="text-[var(--muted)]" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && filtered[0]) {
                onSelect(filtered[0].id);
                onClose();
              }
            }}
            placeholder="Search engines, pages, reports, and settings..."
            className="flex-1 bg-transparent text-[14px] text-[var(--text)] placeholder:text-[var(--muted-2)] focus:outline-none"
          />
          <kbd className="px-2 py-0.5 text-[10px] text-[var(--muted-2)] border border-[var(--line)] rounded bg-[var(--glass)]">
            ESC
          </kbd>
        </div>

        <p className="px-4 pt-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
          Quick Navigation
        </p>

        <div className="px-2 pb-2 max-h-[320px] overflow-y-auto flex flex-col gap-0.5">
          {filtered.slice(0, 8).map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelect(item.id);
                onClose();
              }}
              className={`w-full h-10 px-3 rounded-lg flex items-center justify-between text-[13px] transition-colors ${
                idx === 0
                  ? 'bg-[rgba(82,120,255,0.14)] text-[var(--text)]'
                  : 'text-[var(--muted)] hover:bg-[var(--glass-hover)] hover:text-[var(--text)]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <FigmaIcon name={item.icon} size={16} />
                <span>{item.label}</span>
              </span>
              <span className="flex items-center gap-2 text-[11px] text-[var(--muted-2)]">
                <span>{item.group}</span>
                <FigmaIcon name="chevron" size={13} />
              </span>
            </button>
          ))}
          {filtered.length === 0 && (
            <div className="py-6 text-center text-[13px] text-[var(--muted-2)]">
              No matching sections found.
            </div>
          )}
        </div>

        <footer className="h-9 px-4 border-t border-[var(--line)] flex items-center gap-4 text-[11px] text-[var(--muted-2)]">
          <span>↵ Open first match</span>
          <span>ESC Close</span>
        </footer>
      </div>
    </div>
  );
};
