'use client';

import React from 'react';
import { NavSectionId, Organization, UserProfile } from '../types/rankpilot';
import { BrandLogo, FigmaIcon, FigmaIconName } from './ui/FigmaPrimitives';

interface SidebarProps {
  activeSection: NavSectionId;
  onSelectSection: (section: NavSectionId) => void;
  onBackToLanding: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  awaitingApprovalCount: number;
  organization: Organization;
  user: UserProfile;
}

const WORKSPACE_NAV: { id: NavSectionId; label: string; icon: FigmaIconName }[] = [
  { id: 'overview', label: 'Overview', icon: 'grid' },
  { id: 'seo-engine', label: 'SEO Engine', icon: 'chart' },
  { id: 'seo-strategy', label: 'SEO Strategy', icon: 'search' },
  { id: 'search-intelligence', label: 'Search Intelligence', icon: 'target' },
  { id: 'landing-intelligence', label: 'Landing Intelligence', icon: 'spark' },
  { id: 'aeo-engine', label: 'AEO Engine', icon: 'target' },
  { id: 'geo-engine', label: 'GEO Engine', icon: 'globe' },
  { id: 'aio-engine', label: 'AIO Engine', icon: 'spark' },
  { id: 'local-seo', label: 'Local SEO', icon: 'location' },
  { id: 'competitors', label: 'Competitor Intelligence', icon: 'users' },
  { id: 'content-studio', label: 'Content Studio', icon: 'content' },
  { id: 'autopilot', label: 'AutoPilot', icon: 'bolt' },
  { id: 'citations', label: 'Citation Intelligence', icon: 'link' },
  { id: 'crawler-auditor', label: 'AI Crawler Auditor', icon: 'shield' },
];

const MANAGE_NAV: { id: NavSectionId; label: string; icon: FigmaIconName }[] = [
  { id: 'reports', label: 'Reports', icon: 'chart' },
  { id: 'integrations', label: 'Integrations', icon: 'link' },
  { id: 'agency', label: 'Agency & Team', icon: 'users' },
  { id: 'developer-api', label: 'Developer API', icon: 'code' },
  { id: 'notifications', label: 'Notifications', icon: 'bell' },
  { id: 'billing', label: 'Billing & Plan', icon: 'bolt' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

const EXPLORE_NAV: { id: NavSectionId; label: string; icon: FigmaIconName }[] = [
  { id: 'playground', label: 'Interactive Playground', icon: 'spark' },
  { id: 'automation-map', label: 'Visual Automation Map', icon: 'code' },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeSection,
  onSelectSection,
  onBackToLanding,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  awaitingApprovalCount,
  organization,
  user,
}) => {
  const usagePercent = Math.min(
    100,
    Math.round(((organization?.promptsUsed ?? 0) / Math.max(1, organization?.promptsLimit || 1)) * 100)
  );
  const orgInitials =
    (organization?.name ?? 'Citevy')
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('') || 'CY';

  const renderNavButton = (
    item: { id: NavSectionId; label: string; icon: FigmaIconName },
    isCollapsed: boolean,
    isMobile: boolean
  ) => {
    const isActive = activeSection === item.id;
    const isAutoPilot = item.id === 'autopilot';
    return (
      <button
        key={item.id}
        type="button"
        title={isCollapsed ? item.label : undefined}
        aria-current={isActive ? 'page' : undefined}
        onClick={() => {
          onSelectSection(item.id);
          if (isMobile) onCloseMobile();
        }}
        className={`w-full h-[34px] flex items-center ${
          isCollapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5'
        } rounded-[8px] text-[12.5px] font-medium transition-all text-left ${
          isActive
            ? 'text-[var(--text)] bg-[rgba(82,120,255,0.13)] shadow-[inset_2px_0_#5278ff]'
            : 'text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--glass)]'
        }`}
      >
        <FigmaIcon
          name={item.icon}
          size={16}
          className={isActive ? 'text-[#7894ff]' : 'text-[var(--muted)]'}
        />
        {!isCollapsed && <span className="flex-1 truncate">{item.label}</span>}
        {isAutoPilot && !isCollapsed && (
          <em className="not-italic px-1.5 py-0.5 rounded-full bg-[rgba(82,120,255,0.16)] text-[#9bb0ff] text-[10px] font-semibold tabular-nums">
            {awaitingApprovalCount}
          </em>
        )}
      </button>
    );
  };

  const renderSidebarBody = (isMobile: boolean) => {
    const isCollapsed = !isMobile && collapsed;
    return (
      <div className="flex flex-col justify-between h-full px-3 pt-4 pb-3 overflow-y-auto">
        <div>
          {/* Brand Header */}
          <div className="h-9 px-1.5 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onBackToLanding}
              title="Back to Marketing Website"
              className="text-left overflow-hidden"
            >
              <BrandLogo variant="sidebar" compact={isCollapsed} size="sm" />
            </button>
            {isMobile ? (
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={onCloseMobile}
                className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--glass)]"
              >
                <FigmaIcon name="close" size={16} />
              </button>
            ) : (
              <button
                type="button"
                aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                onClick={onToggleCollapse}
                className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--glass)] shrink-0"
              >
                <FigmaIcon name="chevron" size={14} className={isCollapsed ? '' : 'rotate-180'} />
              </button>
            )}
          </div>

          {/* Workspace Pill */}
          {!isCollapsed && (
            <button
              type="button"
              onClick={() => {
                onSelectSection('settings');
                if (isMobile) onCloseMobile();
              }}
              className="w-full flex items-center gap-2.5 p-2.5 my-4 rounded-[9px] border border-[var(--line)] bg-[var(--glass)] hover:border-[var(--line-strong)] text-left transition-colors"
            >
              <span className="w-7 h-7 rounded-[7px] bg-[rgba(82,120,255,0.16)] text-[#b8c6fa] text-[10px] font-semibold grid place-items-center shrink-0">
                {orgInitials}
              </span>
              <div className="flex-1 min-w-0">
                <b className="block text-[12px] font-semibold text-[var(--text)] truncate">
                  {organization.name}
                </b>
                <small className="block text-[10px] text-[var(--muted-2)] truncate">
                  {organization.planName}
                </small>
              </div>
              <FigmaIcon name="chevron" size={13} className="text-[var(--muted-2)] rotate-90 shrink-0" />
            </button>
          )}

          {/* Navigation Groups */}
          <nav className={`flex flex-col gap-0.5 ${isCollapsed ? 'mt-5' : ''}`} aria-label="Main navigation">
            {!isCollapsed && (
              <small className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
                Workspace
              </small>
            )}
            {WORKSPACE_NAV.map((item) => renderNavButton(item, isCollapsed, isMobile))}

            {!isCollapsed && (
              <small className="px-2.5 pt-4 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
                Manage
              </small>
            )}
            {MANAGE_NAV.map((item) => renderNavButton(item, isCollapsed, isMobile))}

            {!isCollapsed && (
              <small className="px-2.5 pt-4 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
                Sandbox &amp; Architecture
              </small>
            )}
            {EXPLORE_NAV.map((item) => renderNavButton(item, isCollapsed, isMobile))}

            {user.isPlatformAdmin &&
              renderNavButton(
                { id: 'admin', label: 'Platform Admin', icon: 'shield' },
                isCollapsed,
                isMobile
              )}
          </nav>
        </div>

        {/* Plan Usage & User Footer */}
        {!isCollapsed && (
          <div className="mt-4 pt-3 flex flex-col gap-2.5">
            <div className="p-3 rounded-[9px] border border-[var(--line)] bg-[var(--glass)]">
              <div className="flex items-center justify-between text-[11px] text-[var(--muted)]">
                <span>Monthly usage</span>
                <b className="text-[var(--text)] tabular-nums">{usagePercent}%</b>
              </div>
              <div className="h-[3px] my-2 rounded-full bg-[var(--line)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#5278ff] to-[#8b5cf6]"
                  style={{ width: `${usagePercent}%` }}
                />
              </div>
              <small className="block text-[10px] text-[var(--muted-2)] tabular-nums">
                {organization.promptsUsed} of {organization.promptsLimit} AI prompts
              </small>
              <button
                type="button"
                onClick={() => {
                  onSelectSection('billing');
                  if (isMobile) onCloseMobile();
                }}
                className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-[#849cf0] hover:underline"
              >
                Manage plan <FigmaIcon name="arrow" size={12} />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                onSelectSection('settings');
                if (isMobile) onCloseMobile();
              }}
              className="flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-[var(--glass)] text-left transition-colors"
            >
              <span className="w-7 h-7 rounded-full bg-gradient-to-br from-[#35466f] to-[#1d2947] text-[#cbd6fd] text-[10px] font-semibold grid place-items-center shrink-0">
                {user.initials}
              </span>
              <div className="flex-1 min-w-0">
                <b className="block text-[12px] font-medium text-[var(--text)] truncate">{user.name}</b>
                <small className="block text-[10px] text-[var(--muted-2)] truncate">{user.email}</small>
              </div>
              <FigmaIcon name="settings" size={14} className="text-[var(--muted-2)] shrink-0" />
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <aside
        className={`hidden lg:flex shrink-0 min-h-screen sticky top-0 h-screen bg-[var(--surface)] border-r border-[var(--line)] flex-col justify-between transition-all duration-200 ${
          collapsed ? 'w-[68px]' : 'w-[224px]'
        }`}
      >
        {renderSidebarBody(false)}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[rgba(2,4,10,0.65)] backdrop-blur-sm"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[240px] max-w-[85vw] min-h-screen bg-[var(--surface)] border-r border-[var(--line)] flex flex-col justify-between">
            {renderSidebarBody(true)}
          </aside>
        </div>
      )}
    </>
  );
};
