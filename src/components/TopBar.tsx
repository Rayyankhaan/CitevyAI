'use client';

import React, { useState } from 'react';
import { NavSectionId, Organization, UserProfile, WebsiteProfile } from '../types/rankpilot';
import { FigmaIcon } from './ui/FigmaPrimitives';

interface TopBarProps {
  organizations: Organization[];
  selectedOrgId: string;
  onSelectOrg: (orgId: string) => void;
  websites: WebsiteProfile[];
  selectedSite: WebsiteProfile;
  onSelectSite: (siteId: string) => void;
  onStartOnboarding: () => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  activeSection: NavSectionId;
  onOpenMobileMenu: () => void;
  onBackToLanding: () => void;
  onNavigate: (section: NavSectionId) => void;
  onOpenCommandPalette: () => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  user: UserProfile;
  onSignOut: () => void;
  isReadOnlySample?: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  organizations,
  selectedOrgId,
  onSelectOrg,
  websites,
  selectedSite,
  onSelectSite,
  onStartOnboarding,
  searchQuery,
  onSearchChange,
  onOpenMobileMenu,
  onBackToLanding,
  onNavigate,
  onOpenCommandPalette,
  theme,
  onToggleTheme,
  user,
  onSignOut,
  isReadOnlySample = false,
}) => {
  const [openMenu, setOpenMenu] = useState<'org' | 'site' | 'notifications' | 'profile' | null>(null);

  const selectedOrg = organizations.find((o) => o.id === selectedOrgId) ?? organizations[0];
  const orgInitials =
    (selectedOrg?.name ?? 'Citevy')
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('') || 'CY';

  return (
    <header
      className="sticky top-0 z-20 h-[58px] px-4 lg:px-6 border-b border-[var(--line)] flex items-center justify-between gap-3 backdrop-blur-md"
      style={{ background: 'color-mix(in srgb, var(--bg) 88%, transparent)' }}
    >
      {/* Left: Mobile menu + Org / Website selectors */}
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden w-8 h-8 rounded-lg border border-[var(--line)] bg-[var(--glass)] flex items-center justify-center text-[var(--text)] shrink-0"
        >
          <FigmaIcon name="menu" size={17} />
        </button>

        {/* Organization Dropdown */}
        <div className="relative hidden sm:block">
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'org' ? null : 'org'))}
            className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-[var(--glass)] transition-colors text-left"
          >
            <span className="w-6 h-6 rounded-[6px] bg-[rgba(82,120,255,0.14)] text-[#abc0ff] text-[10px] font-semibold grid place-items-center shrink-0">
              {orgInitials}
            </span>
            <span className="flex flex-col leading-tight">
              <small className="text-[9px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                Organization
              </small>
              <b className="text-[12px] font-semibold text-[var(--text)] max-w-[130px] truncate">
                {selectedOrg?.name}
              </b>
            </span>
            <FigmaIcon name="chevron" size={13} className="text-[var(--muted-2)] rotate-90" />
          </button>

          {openMenu === 'org' && (
            <div className="absolute left-0 top-[calc(100%+8px)] min-w-[210px] p-1.5 z-50 rounded-xl border border-[var(--line-strong)] bg-[var(--elevated)] shadow-2xl">
              {organizations.map((org) => (
                <button
                  key={org.id}
                  type="button"
                  onClick={() => {
                    onSelectOrg(org.id);
                    setOpenMenu(null);
                  }}
                  className="w-full h-8 px-2.5 rounded-md flex items-center justify-between text-[12px] text-[var(--text)] hover:bg-[var(--glass)]"
                >
                  <span className="truncate">{org.name}</span>
                  {org.id === selectedOrgId && <FigmaIcon name="check" size={14} className="text-[#5278ff]" />}
                </button>
              ))}
              <div className="mt-1 pt-1 border-t border-[var(--line)]">
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onStartOnboarding();
                  }}
                  className="w-full h-8 px-2.5 rounded-md flex items-center text-[12px] text-[#7b98ff] hover:bg-[var(--glass)]"
                >
                  + Add Organization / Site
                </button>
              </div>
            </div>
          )}
        </div>

        <span className="hidden sm:inline text-[var(--line-strong)] text-[14px]">/</span>

        {/* Website Dropdown */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'site' ? null : 'site'))}
            className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-[var(--glass)] transition-colors text-left"
          >
            <FigmaIcon name="globe" size={15} className="text-[#8da6ff] shrink-0" />
            <span className="flex flex-col leading-tight">
              <small className="text-[9px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                Website
              </small>
              <b className="text-[12px] font-semibold font-mono text-[var(--text)] max-w-[140px] sm:max-w-[200px] truncate">
                {selectedSite?.domain ?? 'No website'}
              </b>
            </span>
            <FigmaIcon name="chevron" size={13} className="text-[var(--muted-2)] rotate-90 shrink-0" />
          </button>

          {openMenu === 'site' && (
            <div className="absolute left-0 top-[calc(100%+8px)] min-w-[220px] p-1.5 z-50 rounded-xl border border-[var(--line-strong)] bg-[var(--elevated)] shadow-2xl">
              {(websites.filter((w) => !selectedOrgId || w.orgId === selectedOrgId).length > 0
                ? websites.filter((w) => !selectedOrgId || w.orgId === selectedOrgId)
                : websites
              ).map((site) => (
                <button
                  key={site.id}
                  type="button"
                  onClick={() => {
                    onSelectSite(site.id);
                    setOpenMenu(null);
                  }}
                  className="w-full h-8 px-2.5 rounded-md flex items-center justify-between text-[12px] font-mono text-[var(--text)] hover:bg-[var(--glass)]"
                >
                  <span className="truncate">{site.domain}</span>
                  {site.id === selectedSite.id && (
                    <FigmaIcon name="check" size={14} className="text-[#5278ff]" />
                  )}
                </button>
              ))}
              <div className="mt-1 pt-1 border-t border-[var(--line)]">
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onStartOnboarding();
                  }}
                  className="w-full h-8 px-2.5 rounded-md flex items-center text-[12px] text-[#7b98ff] hover:bg-[var(--glass)]"
                >
                  + Add Website / Business
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Center: Command Palette + Inline Filter */}
      <div className="hidden md:flex items-center gap-2 flex-1 max-w-[360px] mx-auto">
        <button
          type="button"
          onClick={onOpenCommandPalette}
          className="flex-1 h-8 px-3 rounded-[8px] border border-[var(--line)] bg-[var(--glass)] hover:border-[var(--line-strong)] flex items-center gap-2 text-[12px] text-[var(--muted)] transition-colors"
        >
          <FigmaIcon name="search" size={14} className="text-[var(--muted-2)]" />
          <span className="flex-1 text-left truncate">Search or jump to...</span>
          <kbd className="px-1.5 py-0.5 text-[10px] text-[var(--muted-2)] border border-[var(--line)] rounded bg-[var(--glass)]">
            ⌘ K
          </kbd>
        </button>

        <input
          type="search"
          aria-label="Filter current view"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Filter..."
          className="w-28 focus:w-40 transition-all h-8 px-2.5 rounded-[8px] border border-[var(--line)] bg-[var(--glass)] text-[12px] text-[var(--text)] placeholder:text-[var(--muted-2)] focus:outline-none focus:border-[#5278ff]"
        />
      </div>

      {/* Right: Telemetry badge, Theme toggle, Notifications, User */}
      <div className="flex items-center gap-2 shrink-0">
        <span
          className={`hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10px] font-semibold uppercase tracking-[0.08em] ${
            selectedSite.isLiveConnected
              ? 'border-[rgba(34,197,94,0.28)] bg-[rgba(34,197,94,0.1)] text-[#4ade80]'
              : 'border-[var(--line)] bg-[var(--glass)] text-[var(--muted)]'
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              selectedSite.isLiveConnected
                ? 'bg-[#22c55e] shadow-[0_0_6px_#22c55e]'
                : 'bg-[#f59e0b] shadow-[0_0_6px_#f59e0b]'
            }`}
          />
          {selectedSite.isLiveConnected
            ? 'LIVE CONNECTED'
            : isReadOnlySample
            ? 'SAMPLE PREVIEW'
            : 'AWAITING CRAWL'}
        </span>

        {/* Theme Switcher */}
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="w-8 h-8 rounded-[8px] border border-[var(--line)] bg-[var(--glass)] hover:bg-[var(--glass-hover)] flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)] transition-colors"
        >
          <FigmaIcon name={theme === 'dark' ? 'sun' : 'moon'} size={15} />
        </button>

        {/* Notifications */}
        <div className="relative">
          <button
            type="button"
            aria-label="Notifications"
            onClick={() => setOpenMenu((m) => (m === 'notifications' ? null : 'notifications'))}
            className="relative w-8 h-8 rounded-[8px] border border-[var(--line)] bg-[var(--glass)] hover:bg-[var(--glass-hover)] flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)] transition-colors"
          >
            <FigmaIcon name="bell" size={15} />
            {isReadOnlySample && (
              <span className="absolute right-1.5 top-1.5 w-1.5 h-1.5 rounded-full bg-[#5278ff]" />
            )}
          </button>

          {openMenu === 'notifications' && (
            <div className="absolute right-0 top-[calc(100%+10px)] w-[300px] z-50 rounded-xl border border-[var(--line-strong)] bg-[var(--elevated)] shadow-2xl overflow-hidden">
              <div className="h-10 px-3.5 flex items-center justify-between border-b border-[var(--line)]">
                <b className="text-[12px] font-semibold text-[var(--text)]">Notifications</b>
                <button
                  type="button"
                  onClick={() => setOpenMenu(null)}
                  className="text-[var(--muted)] hover:text-[var(--text)]"
                >
                  <FigmaIcon name="close" size={14} />
                </button>
              </div>
              {isReadOnlySample ? (
                <div className="divide-y divide-[var(--line)]">
                  {[
                    {
                      icon: 'spark' as const,
                      title: 'FAQPage JSON-LD ready for approval',
                      desc: 'AutoPilot • Sample preview • 14m ago',
                      target: 'autopilot' as NavSectionId,
                    },
                    {
                      icon: 'shield' as const,
                      title: 'Crawler policy changed',
                      desc: 'AI Crawler Auditor • Sample preview • 2h ago',
                      target: 'crawler-auditor' as NavSectionId,
                    },
                    {
                      icon: 'link' as const,
                      title: 'GBP connector attention needed',
                      desc: 'Integrations • Sample baseline status',
                      target: 'integrations' as NavSectionId,
                    },
                  ].map((item) => (
                    <button
                      key={item.title}
                      type="button"
                      onClick={() => {
                        setOpenMenu(null);
                        onNavigate(item.target);
                      }}
                      className="w-full p-3 flex items-start gap-2.5 text-left hover:bg-[var(--glass)] transition-colors"
                    >
                      <span className="w-7 h-7 rounded-lg bg-[rgba(82,120,255,0.12)] text-[#8da5ff] grid place-items-center shrink-0">
                        <FigmaIcon name={item.icon} size={14} />
                      </span>
                      <div className="min-w-0">
                        <b className="block text-[12px] font-medium text-[var(--text)] truncate">
                          {item.title}
                        </b>
                        <p className="text-[11px] text-[var(--muted)] truncate">{item.desc}</p>
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="p-3.5 text-[12px] text-[var(--muted)]">
                  Live workspace notifications and delivery preferences are managed in the Notification Center.
                </div>
              )}
              <div className="p-2 border-t border-[var(--line)] bg-[var(--surface)]">
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onNavigate('notifications');
                  }}
                  className="w-full h-8 rounded-lg text-[11.5px] font-medium text-[#8da6ff] hover:bg-[var(--glass)] flex items-center justify-center gap-1.5 transition-colors"
                >
                  Open Notification Center (All 13 Categories)
                  <FigmaIcon name="arrow" size={12} />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* User Avatar Menu */}
        <div className="relative">
          <button
            type="button"
            title={user.name}
            onClick={() => setOpenMenu((m) => (m === 'profile' ? null : 'profile'))}
            className="w-8 h-8 rounded-full bg-gradient-to-br from-[#35466f] to-[#1d2947] border border-[var(--line-strong)] text-[#cbd6fd] flex items-center justify-center text-[11px] font-semibold"
          >
            {user.initials}
          </button>

          {openMenu === 'profile' && (
            <div className="absolute right-0 top-[calc(100%+10px)] w-60 p-1.5 z-50 rounded-xl border border-[var(--line-strong)] bg-[var(--elevated)] shadow-2xl flex flex-col gap-0.5">
              <div className="px-2.5 py-2 border-b border-[var(--line)] mb-1">
                <p className="text-[12.5px] font-semibold text-[var(--text)] truncate">{user.name}</p>
                <p className="text-[11px] text-[var(--muted-2)] truncate">{user.email}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  onStartOnboarding();
                }}
                className="text-left px-2.5 py-1.5 rounded-md text-[12px] text-[var(--text)] hover:bg-[var(--glass)]"
              >
                + Add Website / Business
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  onNavigate('billing');
                }}
                className="text-left px-2.5 py-1.5 rounded-md text-[12px] text-[var(--text)] hover:bg-[var(--glass)]"
              >
                Billing &amp; Subscription
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  onNavigate('agency');
                }}
                className="text-left px-2.5 py-1.5 rounded-md text-[12px] text-[var(--text)] hover:bg-[var(--glass)]"
              >
                Agency &amp; Team
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  onNavigate('developer-api');
                }}
                className="text-left px-2.5 py-1.5 rounded-md text-[12px] text-[var(--text)] hover:bg-[var(--glass)]"
              >
                Developer API
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  onNavigate('settings');
                }}
                className="text-left px-2.5 py-1.5 rounded-md text-[12px] text-[var(--text)] hover:bg-[var(--glass)]"
              >
                Workspace Settings
              </button>
              {user.isPlatformAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onNavigate('admin');
                  }}
                  className="text-left px-2.5 py-1.5 rounded-md text-[12px] text-[#c4b5fd] hover:bg-[var(--glass)]"
                >
                  Platform Admin
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  onBackToLanding();
                }}
                className="text-left px-2.5 py-1.5 rounded-md text-[12px] text-[#7b98ff] hover:bg-[var(--glass)]"
              >
                Marketing Website
              </button>
              <div className="border-t border-[var(--line)] mt-1 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onSignOut();
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-md text-[12px] text-[#f87171] hover:bg-[rgba(239,68,68,0.1)]"
                >
                  {isReadOnlySample ? 'Sign in to Save Workspace' : 'Sign out'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
