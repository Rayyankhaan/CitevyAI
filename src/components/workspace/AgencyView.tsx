'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { INITIAL_TEAM_MEMBERS } from '../../data/mockData';
import type {
  AgencyClientSummary,
  CommercialOrgRole,
  Organization,
  TeamInvitationItem,
  TeamMember,
} from '../../types/rankpilot';
import { FigmaIcon } from '../ui/FigmaPrimitives';

interface AgencyViewProps {
  organization: Organization;
  isReadOnlySample?: boolean;
  onNotify: (msg: string) => void;
}

export const AgencyView: React.FC<AgencyViewProps> = ({
  organization,
  isReadOnlySample = false,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<'dashboard' | 'clients' | 'team'>('dashboard');
  const [clients, setClients] = useState<AgencyClientSummary[]>([]);
  const [activity, setActivity] = useState<
    Array<{ id: string; agency_client_id: string; activity_type: string; message: string; created_at: string }>
  >([]);
  const [unassignedSites, setUnassignedSites] = useState<
    Array<{ id: string; domain: string; business_name: string }>
  >([]);
  const [members, setMembers] = useState<TeamMember[]>(
    isReadOnlySample ? INITIAL_TEAM_MEMBERS : []
  );
  const [invitations, setInvitations] = useState<TeamInvitationItem[]>([]);
  const [errorMsg, setErrorMsg] = useState('');

  const [clientName, setClientName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [industry, setIndustry] = useState('SaaS');
  const [brandColor, setBrandColor] = useState('#5278FF');
  const [notes, setNotes] = useState('');

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<Exclude<CommercialOrgRole, 'owner'>>('analyst');
  const [latestInviteLink, setLatestInviteLink] = useState('');
  const [acceptToken, setAcceptToken] = useState('');

  const loadData = useCallback(async () => {
    if (isReadOnlySample || !organization.id) return;
    setErrorMsg('');
    const [cRes, tRes] = await Promise.all([
      fetch(`/api/agency/clients?organizationId=${encodeURIComponent(organization.id)}`),
      fetch(`/api/team?organizationId=${encodeURIComponent(organization.id)}`),
    ]);
    if (cRes.ok) {
      const cData = (await cRes.json()) as {
        clients: AgencyClientSummary[];
        activity: typeof activity;
        unassignedWebsites: typeof unassignedSites;
      };
      setClients(cData.clients ?? []);
      setActivity(cData.activity ?? []);
      setUnassignedSites(cData.unassignedWebsites ?? []);
    }
    if (tRes.ok) {
      const tData = (await tRes.json()) as { members: TeamMember[]; invitations: TeamInvitationItem[] };
      setMembers(tData.members ?? []);
      setInvitations(tData.invitations ?? []);
    }
  }, [isReadOnlySample, organization.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlySample) {
      onNotify('Sample Preview: Sign in with an Agency or Business Pro workspace to onboard clients.');
      return;
    }
    setErrorMsg('');
    const res = await fetch('/api/agency/clients', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        organizationId: organization.id,
        clientName,
        contactEmail,
        industry,
        brandColor,
        notes,
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setErrorMsg(data.error ?? 'Failed creating client workspace.');
      return;
    }
    onNotify(`Created agency client workspace "${clientName}".`);
    setClientName('');
    setContactEmail('');
    setNotes('');
    await loadData();
  };

  const handleBulkAudit = async (clientId: string, name: string) => {
    const res = await fetch(`/api/agency/clients/${clientId}/bulk-audit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ organizationId: organization.id, maxPagesPerSite: 15 }),
    });
    const data = (await res.json()) as { error?: string; queuedJobs?: Array<unknown> };
    if (!res.ok) {
      setErrorMsg(data.error ?? 'Bulk audit failed.');
      return;
    }
    onNotify(`Queued ${data.queuedJobs?.length ?? 0} crawl audit(s) for ${name}.`);
    await loadData();
  };

  const handleAssignWebsite = async (clientId: string, websiteId: string) => {
    if (!websiteId) return;
    const res = await fetch('/api/agency/clients', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'assign_website',
        organizationId: organization.id,
        clientId,
        websiteId,
      }),
    });
    if (res.ok) {
      onNotify('Assigned website to client workspace.');
      await loadData();
    }
  };

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlySample) {
      onNotify('Sample Preview: Sign in to invite team members.');
      return;
    }
    setErrorMsg('');
    const res = await fetch('/api/team', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        organizationId: organization.id,
        email: inviteEmail.trim(),
        role: inviteRole,
      }),
    });
    const data = (await res.json()) as { error?: string; inviteLink?: string; emailStatus?: string };
    if (!res.ok) {
      setErrorMsg(data.error ?? 'Failed sending invitation.');
      return;
    }
    setLatestInviteLink(data.inviteLink ?? '');
    onNotify(`Created invitation for ${inviteEmail} (Email delivery: ${data.emailStatus}).`);
    setInviteEmail('');
    await loadData();
  };

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/team/accept', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: acceptToken.trim() }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setErrorMsg(data.error ?? 'Failed accepting invitation.');
      return;
    }
    onNotify('Invitation accepted! Organization membership updated.');
    setAcceptToken('');
    await loadData();
  };

  return (
    <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
      <div>
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
          <span>Manage</span>
          <FigmaIcon name="chevron" size={11} />
          <span>Agency &amp; Team</span>
        </div>
        <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
          Agency Command Center &amp; Team RBAC
        </h1>
        <p className="mt-1 text-[13px] text-[var(--muted)]">
          Manage multi-client workspaces, bulk crawl audits, notes, and 6-tier team permissions for {organization.name}.
        </p>
      </div>

      <div className="flex flex-wrap gap-1 p-1 rounded-[10px] border border-[var(--line)] bg-[var(--glass)] w-fit">
        {[
          { id: 'dashboard', label: 'Agency Dashboard' },
          { id: 'clients', label: `Client Management (${clients.length})` },
          { id: 'team', label: `Team & Permissions (${members.length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id as typeof activeTab)}
            className={`px-3 py-1.5 rounded-[7px] text-[12px] font-medium whitespace-nowrap ${
              activeTab === tab.id ? 'bg-[#5278ff] text-white' : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-[rgba(239,68,68,0.3)] bg-[rgba(239,68,68,0.08)] px-4 py-3 text-[12.5px] text-[#fca5a5]">
          {errorMsg}
        </div>
      )}

      {activeTab === 'dashboard' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 glass-card p-5 flex flex-col gap-4">
            <h2 className="text-[15px] font-semibold text-[var(--text)]">Client Portfolio Overview</h2>
            {clients.length === 0 ? (
              <p className="text-[12.5px] text-[var(--muted)]">
                {isReadOnlySample
                  ? 'Sample Preview mode: Agency clients unlock on the Agency (₹3,999/mo) and Business Pro (₹7,999/mo) plans.'
                  : 'No client workspaces onboarded yet. Switch to Client Management to onboard your first client.'}
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {clients.map((c) => (
                  <div key={c.id} className="p-4 rounded-xl border border-[var(--line)] bg-[var(--glass)] flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[14px] text-[var(--text)]">{c.client_name}</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] uppercase bg-[rgba(82,120,255,0.14)] text-[#8da6ff]">
                        {c.status}
                      </span>
                    </div>
                    <span className="text-[12px] text-[var(--muted)]">{c.websites.length} assigned website(s) · {c.industry}</span>
                    {c.websites.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleBulkAudit(c.id, c.client_name)}
                        className="mt-1 self-start h-8 px-3 rounded-lg rp-btn-primary text-[11.5px] font-semibold"
                      >
                        Run Bulk Crawl Audit
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-4 glass-card p-5 flex flex-col gap-3">
            <h2 className="text-[15px] font-semibold text-[var(--text)]">Recent Client Activity</h2>
            {activity.length === 0 ? (
              <p className="text-[12px] text-[var(--muted-2)]">No client activity notes yet.</p>
            ) : (
              <div className="flex flex-col gap-2.5">
                {activity.slice(0, 8).map((a) => (
                  <div key={a.id} className="text-[12px] border-b border-[var(--line)] pb-2">
                    <p className="text-[var(--text)]">{a.message}</p>
                    <small className="text-[var(--muted-2)]">{a.created_at.slice(0, 16).replace('T', ' ')}</small>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'clients' && (
        <div className="flex flex-col gap-4">
          <form onSubmit={handleCreateClient} className="glass-card p-5 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <div>
              <label className="block text-[11.5px] font-medium text-[var(--muted)] mb-1">Client Name</label>
              <input
                type="text"
                required
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="Acme Health Clinics"
                className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
              />
            </div>
            <div>
              <label className="block text-[11.5px] font-medium text-[var(--muted)] mb-1">Contact Email</label>
              <input
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="marketing@client.com"
                className="w-full h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
              />
            </div>
            <div>
              <label className="block text-[11.5px] font-medium text-[var(--muted)] mb-1">Industry &amp; Color</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  className="flex-1 h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
                />
                <input
                  type="color"
                  value={brandColor}
                  onChange={(e) => setBrandColor(e.target.value)}
                  className="w-10 h-9 rounded-lg border border-[var(--line)] bg-transparent"
                />
              </div>
            </div>
            <button type="submit" className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold">
              + Onboard Client
            </button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {clients.map((c) => (
              <article key={c.id} className="glass-card p-5 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-[15px] font-semibold text-[var(--text)]">{c.client_name}</h3>
                    <p className="text-[12px] text-[var(--muted)]">{c.contact_email || 'No contact email'} · {c.industry}</p>
                  </div>
                  <span className="w-4 h-4 rounded-full border border-[var(--line)]" style={{ backgroundColor: c.brand_color }} />
                </div>
                <div className="text-[12px] text-[var(--muted)]">
                  Assigned Websites:{' '}
                  {c.websites.length > 0 ? c.websites.map((w) => w.domain).join(', ') : 'None yet'}
                </div>
                {unassignedSites.length > 0 && (
                  <select
                    defaultValue=""
                    onChange={(e) => handleAssignWebsite(c.id, e.target.value)}
                    className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
                  >
                    <option value="">+ Assign organization website...</option>
                    {unassignedSites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.domain} ({s.business_name})
                      </option>
                    ))}
                  </select>
                )}
              </article>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'team' && (
        <div className="flex flex-col gap-4">
          <form onSubmit={handleInviteMember} className="glass-card p-4 flex flex-col sm:flex-row gap-2.5">
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="teammate@company.com"
              className="flex-1 h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[13px] text-[var(--text)]"
            />
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as typeof inviteRole)}
              className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
            >
              <option value="admin">Admin</option>
              <option value="manager">Manager</option>
              <option value="analyst">Analyst</option>
              <option value="editor">Editor</option>
              <option value="viewer">Viewer</option>
            </select>
            <button type="submit" className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold">
              Invite Member
            </button>
          </form>

          {latestInviteLink && (
            <div className="rounded-xl border border-[rgba(82,120,255,0.3)] bg-[rgba(82,120,255,0.08)] p-3.5 text-[12px] text-[var(--text)] flex flex-wrap items-center justify-between gap-2">
              <span className="truncate font-mono">{latestInviteLink}</span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(latestInviteLink);
                  onNotify('Copied invitation link.');
                }}
                className="h-7 px-3 rounded-md rp-btn-secondary text-[11px]"
              >
                Copy Link
              </button>
            </div>
          )}

          <div className="glass-card overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                  <th className="px-4 py-3 font-medium">Member</th>
                  <th className="px-4 py-3 font-medium">Role (6-Tier RBAC)</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Activity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {members.map((m) => (
                  <tr key={m.id}>
                    <td className="px-4 py-3">
                      <p className="text-[13px] font-medium text-[var(--text)]">{m.name}</p>
                      <p className="text-[11.5px] text-[var(--muted)]">{m.email}</p>
                    </td>
                    <td className="px-4 py-3 text-[12px] font-medium text-[#8da6ff]">{m.role}</td>
                    <td className="px-4 py-3 text-[12px] text-[#4ade80]">{m.status}</td>
                    <td className="px-4 py-3 text-[12px] text-[var(--muted)]">{m.lastActive}</td>
                  </tr>
                ))}
                {invitations.map((inv) => (
                  <tr key={inv.id}>
                    <td className="px-4 py-3 text-[12.5px] text-[var(--text)]">{inv.invited_email}</td>
                    <td className="px-4 py-3 text-[12px] uppercase text-[var(--muted)]">{inv.role}</td>
                    <td className="px-4 py-3 text-[12px] text-[#fbbf24] uppercase">{inv.status}</td>
                    <td className="px-4 py-3 text-[12px] text-[var(--muted)]">Expires {inv.expires_at.slice(0, 10)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {!isReadOnlySample && (
            <form onSubmit={handleAcceptInvite} className="glass-card p-4 flex flex-col sm:flex-row gap-2.5 items-center">
              <input
                type="text"
                value={acceptToken}
                onChange={(e) => setAcceptToken(e.target.value)}
                placeholder="Paste invitation token (cvy_inv_...) to accept"
                className="flex-1 h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[12px] text-[var(--text)]"
              />
              <button type="submit" className="h-9 px-4 rounded-lg rp-btn-secondary text-[12px] font-semibold">
                Accept Invitation Token
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
};
