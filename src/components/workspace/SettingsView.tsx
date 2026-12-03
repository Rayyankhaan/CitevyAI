'use client';

import React, { useEffect, useState } from 'react';
import { INITIAL_TEAM_MEMBERS } from '../../data/mockData';
import { updateAutoPilotSafetyApi } from '../../services/cmsPublisher';
import { Organization, TeamMember, WebsiteProfile } from '../../types/rankpilot';
import { FigmaIcon } from '../ui/FigmaPrimitives';

interface SettingsViewProps {
  organization: Organization;
  selectedSiteId?: string;
  isReadOnlySample?: boolean;
  onUpdateOrgName: (name: string) => void;
  websites: WebsiteProfile[];
  onStartOnboarding: () => void;
  onNotify: (msg: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  organization,
  selectedSiteId,
  isReadOnlySample = true,
  onUpdateOrgName,
  websites,
  onStartOnboarding,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<'org' | 'sites' | 'team' | 'guardrails' | 'api'>('org');
  const [orgNameInput, setOrgNameInput] = useState(organization.name);
  const [team, setTeam] = useState<TeamMember[]>(INITIAL_TEAM_MEMBERS);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<TeamMember['role']>('Editor');
  const [requireManualApproval, setRequireManualApproval] = useState(true);
  const [confidenceFloor, setConfidenceFloor] = useState(85);
  const [webhookUrl, setWebhookUrl] = useState('https://hooks.apexgrowth.in/citevy-events');

  useEffect(() => {
    if (isReadOnlySample || !selectedSiteId) return;
    fetch(`/api/autopilot/safety?websiteId=${encodeURIComponent(selectedSiteId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.safetyPolicy) {
          setRequireManualApproval(Boolean(data.safetyPolicy.require_approval));
          setConfidenceFloor(Number(data.safetyPolicy.min_confidence ?? 75));
        }
      })
      .catch(() => {});
  }, [isReadOnlySample, selectedSiteId]);

  const handleSaveOrg = (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgNameInput.trim()) return;
    onUpdateOrgName(orgNameInput.trim());
    onNotify('Organization details saved.');
  };

  const handleInviteMember = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.includes('@')) return;
    const nameGuess = inviteEmail.split('@')[0].replace(/[._]/g, ' ');
    setTeam((prev) => [
      ...prev,
      {
        id: `tm-${Date.now()}`,
        name: nameGuess,
        email: inviteEmail.trim(),
        role: inviteRole,
        status: 'Invited',
        lastActive: 'Invite sent just now',
      },
    ]);
    onNotify(`Invitation sent to ${inviteEmail.trim()}.`);
    setInviteEmail('');
  };

  return (
    <div className="max-w-[1100px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
      <div>
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
          <span>Manage</span>
          <FigmaIcon name="chevron" size={11} />
          <span>Settings</span>
        </div>
        <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
          Settings &amp; Organization Management
        </h1>
        <p className="mt-1 text-[13px] text-[var(--muted)]">
          Configure workspace details, connected websites, team RBAC roles, AutoPilot guardrails, and API webhooks.
        </p>
      </div>

      <div className="flex flex-wrap gap-1 p-1 rounded-[10px] border border-[var(--line)] bg-[var(--glass)] w-fit">
        {[
          { id: 'org', label: 'Organization' },
          { id: 'sites', label: 'Websites' },
          { id: 'team', label: 'Team & Roles' },
          { id: 'guardrails', label: 'AutoPilot Guardrails' },
          { id: 'api', label: 'API & Webhooks' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id as typeof activeTab)}
            className={`px-3 py-1.5 rounded-[7px] text-[12px] font-medium transition-colors whitespace-nowrap ${
              activeTab === tab.id ? 'bg-[#5278ff] text-white' : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'org' && (
        <form onSubmit={handleSaveOrg} className="glass-card p-6 flex flex-col gap-4">
          <div>
            <label htmlFor="org-name-input" className="block text-[12px] font-medium text-[var(--muted)] mb-1.5">
              Organization Name
            </label>
            <input
              id="org-name-input"
              type="text"
              value={orgNameInput}
              onChange={(e) => setOrgNameInput(e.target.value)}
              className="w-full max-w-md h-10 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[13px] text-[var(--text)] focus:border-[#5278ff] focus:outline-none"
            />
          </div>
          <div>
            <span className="block text-[12px] font-medium text-[var(--muted)] mb-1">Workspace Slug</span>
            <p className="font-mono text-[12.5px] text-[var(--muted-2)]">{organization.slug}</p>
          </div>
          <div className="pt-3 border-t border-[var(--line)]">
            <button type="submit" className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold">
              Save Organization
            </button>
          </div>
        </form>
      )}

      {activeTab === 'sites' && (
        <div className="glass-card p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[15px] font-semibold text-[var(--text)]">
              Managed Websites ({websites.length})
            </h2>
            <button
              type="button"
              onClick={onStartOnboarding}
              className="h-8 px-3.5 rounded-lg rp-btn-primary text-[12px] font-semibold"
            >
              + Add Business / Website
            </button>
          </div>
          <div className="divide-y divide-[var(--line)]">
            {websites.map((w) => (
              <div key={w.id} className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="font-mono text-[13px] font-medium text-[var(--text)]">{w.domain}</p>
                  <p className="text-[12px] text-[var(--muted)]">
                    {w.businessName} · {w.industry} · {w.regionLabel}
                  </p>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                    w.isLiveConnected
                      ? 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]'
                      : 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]'
                  }`}
                >
                  {w.isLiveConnected ? 'Live Connected' : 'Sample Data'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'team' && (
        <div className="flex flex-col gap-4">
          <form onSubmit={handleInviteMember} className="glass-card p-3.5 flex flex-col sm:flex-row gap-2.5">
            <input
              type="email"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="teammate@company.com"
              className="flex-1 h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[13px] text-[var(--text)] placeholder:text-[var(--muted-2)] focus:border-[#5278ff] focus:outline-none"
            />
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as TeamMember['role'])}
              className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)] focus:outline-none"
            >
              <option value="Admin">Admin</option>
              <option value="Editor">Editor</option>
              <option value="Viewer">Viewer</option>
            </select>
            <button type="submit" className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold whitespace-nowrap">
              Invite Member
            </button>
          </form>

          <div className="glass-card overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                  <th className="px-4 py-3 font-medium">Member</th>
                  <th className="px-4 py-3 font-medium">Role</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Activity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {team.map((m) => (
                  <tr key={m.id} className="hover:bg-[var(--glass-hover)] transition-colors">
                    <td className="px-4 py-3">
                      <p className="text-[13px] font-medium text-[var(--text)]">{m.name}</p>
                      <p className="text-[11.5px] text-[var(--muted)]">{m.email}</p>
                    </td>
                    <td className="px-4 py-3 text-[12px] font-medium text-[var(--text)]">{m.role}</td>
                    <td className="px-4 py-3 text-[12px] text-[#4ade80]">{m.status}</td>
                    <td className="px-4 py-3 text-[12px] text-[var(--muted)]">{m.lastActive}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'guardrails' && (
        <div className="glass-card p-6 flex flex-col gap-5">
          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <p className="text-[14px] font-semibold text-[var(--text)]">
                Require human approval before CMS publish
              </p>
              <p className="text-[12.5px] text-[var(--muted)] mt-0.5">
                Hold all schema, meta title, and robots.txt edits in Awaiting Approval until explicitly approved.
              </p>
            </div>
            <input
              type="checkbox"
              checked={requireManualApproval}
              onChange={async () => {
                const next = !requireManualApproval;
                setRequireManualApproval(next);
                if (!isReadOnlySample && selectedSiteId) {
                  const res = await updateAutoPilotSafetyApi({
                    websiteId: selectedSiteId,
                    requireApproval: next,
                  });
                  if (!res.ok) {
                    onNotify(res.error);
                    return;
                  }
                }
                onNotify('Updated AutoPilot approval guardrail.');
              }}
              className="w-4 h-4 accent-[#5278ff]"
            />
          </label>

          <div className="pt-4 border-t border-[var(--line)]">
            <div className="flex justify-between text-[12.5px] font-medium text-[var(--text)] mb-2">
              <span>Minimum AI confidence threshold</span>
              <span className="font-mono text-[#8da6ff] tabular-nums">{confidenceFloor}%</span>
            </div>
            <input
              type="range"
              min={70}
              max={98}
              value={confidenceFloor}
              onChange={(e) => setConfidenceFloor(Number(e.target.value))}
              onMouseUp={async () => {
                if (!isReadOnlySample && selectedSiteId) {
                  await updateAutoPilotSafetyApi({
                    websiteId: selectedSiteId,
                    minConfidence: confidenceFloor,
                  });
                  onNotify(`Saved minimum confidence floor (${confidenceFloor}%).`);
                }
              }}
              className="w-full accent-[#5278ff]"
            />
          </div>
        </div>
      )}

      {activeTab === 'api' && (
        <div className="glass-card p-6 flex flex-col gap-5">
          <div>
            <span className="block text-[12px] font-medium text-[var(--muted)] mb-1.5">Workspace API Key</span>
            <div className="flex flex-wrap items-center gap-2.5">
              <code className="px-3 py-1.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[12px] text-[var(--text)]">
                rp_live_••••••••••••••••89a4
              </code>
              <button
                type="button"
                onClick={() => onNotify('API key rotation queued (backend endpoint ready).')}
                className="h-8 px-3.5 rounded-lg rp-btn-secondary text-[12px] font-medium"
              >
                Rotate Key
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="wh-url" className="block text-[12px] font-medium text-[var(--muted)] mb-1.5">
              AutoPilot Webhook Endpoint
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                id="wh-url"
                type="url"
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                className="flex-1 h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[12px] text-[var(--text)] focus:border-[#5278ff] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => onNotify('Saved AutoPilot webhook URL.')}
                className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
