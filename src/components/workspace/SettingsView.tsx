'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { INITIAL_TEAM_MEMBERS } from '../../data/mockData';
import { updateAutoPilotSafetyApi } from '../../services/cmsPublisher';
import {
  ApiKeyRecord,
  Organization,
  TeamInvitationItem,
  TeamMember,
  WebsiteProfile,
  WebsiteVerificationMethod,
} from '../../types/rankpilot';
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

interface ManagedWebsiteRecord {
  id: string;
  domain: string;
  business_name: string;
  industry: string;
  region_label: string;
  verification_token?: string | null;
  verification_method?: WebsiteVerificationMethod | null;
  verification_status?: 'unverified' | 'verified' | 'failed' | null;
  verified_at?: string | null;
  verification_error?: string | null;
  crawl_config_json?: {
    maxPages?: number;
    maxDepth?: number;
    crawlFrequency?: 'manual' | 'daily' | 'weekly';
    respectRobotsTxt?: boolean;
    checkExternalLinks?: boolean;
  } | null;
  verification_instructions?: {
    dns_txt: { recordType: string; recordHost: string; expectedValue: string };
    html_meta: { tag: string; targetUrl: string };
    html_file: { targetUrl: string; expectedContent: string };
  };
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  organization,
  selectedSiteId,
  isReadOnlySample = false,
  onUpdateOrgName,
  websites,
  onStartOnboarding,
  onNotify,
}) => {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<'org' | 'sites' | 'team' | 'guardrails' | 'api'>('org');
  const [orgNameInput, setOrgNameInput] = useState(organization.name);
  const [team, setTeam] = useState<TeamMember[]>(isReadOnlySample ? INITIAL_TEAM_MEMBERS : []);
  const [invitations, setInvitations] = useState<TeamInvitationItem[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'admin' | 'manager' | 'analyst' | 'editor' | 'viewer'>('editor');
  const [requireManualApproval, setRequireManualApproval] = useState(true);
  const [confidenceFloor, setConfidenceFloor] = useState(85);
  const [webhookUrl, setWebhookUrl] = useState(
    isReadOnlySample ? 'https://hooks.apexgrowth.in/citevy-events' : ''
  );
  const [apiKeys, setApiKeys] = useState<ApiKeyRecord[]>([]);
  const [newRawKey, setNewRawKey] = useState('');
  const [savingOrg, setSavingOrg] = useState(false);
  const [savingWebhook, setSavingWebhook] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [creatingKey, setCreatingKey] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Phase 1: Website Management & Domain Verification state
  const [managedSites, setManagedSites] = useState<ManagedWebsiteRecord[]>(() =>
    websites.map((w) => ({
      id: w.id,
      domain: w.domain,
      business_name: w.businessName,
      industry: w.industry,
      region_label: w.regionLabel,
      verification_token: w.verificationToken ?? null,
      verification_method: w.verificationMethod ?? 'dns_txt',
      verification_status: w.verificationStatus ?? 'unverified',
      verified_at: w.verifiedAt ?? null,
      verification_error: w.verificationError ?? null,
      crawl_config_json: w.crawlConfig ?? {
        maxPages: 25,
        maxDepth: 3,
        crawlFrequency: 'manual',
        respectRobotsTxt: true,
        checkExternalLinks: true,
      },
    }))
  );
  const [addSiteOpen, setAddSiteOpen] = useState(false);
  const [newSiteDomain, setNewSiteDomain] = useState('');
  const [newSiteName, setNewSiteName] = useState('');
  const [newSiteIndustry, setNewSiteIndustry] = useState('SaaS & Technology');
  const [newSiteRegion, setNewSiteRegion] = useState('Global');
  const [newSiteFreq, setNewSiteFreq] = useState<'manual' | 'daily' | 'weekly'>('manual');
  const [addingSite, setAddingSite] = useState(false);

  const [selectedMethodsBySite, setSelectedMethodsBySite] = useState<
    Record<string, WebsiteVerificationMethod>
  >({});
  const [verifyingSiteId, setVerifyingSiteId] = useState<string | null>(null);
  const [editingSiteId, setEditingSiteId] = useState<string | null>(null);
  const [editBusinessName, setEditBusinessName] = useState('');
  const [editIndustry, setEditIndustry] = useState('');
  const [editRegion, setEditRegion] = useState('');
  const [editFreq, setEditFreq] = useState<'manual' | 'daily' | 'weekly'>('manual');
  const [editMaxPages, setEditMaxPages] = useState(25);
  const [editMaxDepth, setEditMaxDepth] = useState(3);
  const [savingSiteEdit, setSavingSiteEdit] = useState(false);
  const [confirmDeleteSiteId, setConfirmDeleteSiteId] = useState<string | null>(null);
  const [deletingSiteId, setDeletingSiteId] = useState<string | null>(null);

  useEffect(() => {
    setOrgNameInput(organization.name);
  }, [organization.name]);

  useEffect(() => {
    const orgFiltered = websites.filter((w) => w.orgId === organization.id);
    const source = orgFiltered.length > 0 ? orgFiltered : websites;
    setManagedSites(
      source.map((w) => ({
        id: w.id,
        domain: w.domain,
        business_name: w.businessName,
        industry: w.industry,
        region_label: w.regionLabel,
        verification_token: w.verificationToken ?? null,
        verification_method: w.verificationMethod ?? 'dns_txt',
        verification_status: w.verificationStatus ?? 'unverified',
        verified_at: w.verifiedAt ?? null,
        verification_error: w.verificationError ?? null,
        crawl_config_json: w.crawlConfig ?? {
          maxPages: 25,
          maxDepth: 3,
          crawlFrequency: 'manual',
          respectRobotsTxt: true,
          checkExternalLinks: true,
        },
      }))
    );
  }, [websites, organization.id]);

  const loadManagedWebsites = useCallback(async () => {
    if (isReadOnlySample || !organization.id) return;
    try {
      const res = await fetch(`/api/websites?organizationId=${encodeURIComponent(organization.id)}`, {
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as { websites?: ManagedWebsiteRecord[] };
      if (data.websites) {
        setManagedSites(data.websites);
      }
    } catch {
      // handled cleanly
    }
  }, [isReadOnlySample, organization.id]);

  const loadSettingsData = useCallback(async () => {
    if (isReadOnlySample || !organization.id) return;
    try {
      const [orgRes, teamRes, keysRes] = await Promise.all([
        fetch(`/api/org?organizationId=${encodeURIComponent(organization.id)}`),
        fetch(`/api/team?organizationId=${encodeURIComponent(organization.id)}`),
        fetch(`/api/developer/keys?organizationId=${encodeURIComponent(organization.id)}`),
      ]);
      if (orgRes.ok) {
        const orgData = (await orgRes.json()) as {
          organization?: { name?: string; webhook_url?: string | null };
        };
        if (orgData.organization?.name) setOrgNameInput(orgData.organization.name);
        setWebhookUrl(orgData.organization?.webhook_url ?? '');
      }
      if (teamRes.ok) {
        const teamData = (await teamRes.json()) as {
          members?: TeamMember[];
          invitations?: TeamInvitationItem[];
        };
        setTeam(teamData.members ?? []);
        setInvitations(teamData.invitations ?? []);
      }
      if (keysRes.ok) {
        const keysData = (await keysRes.json()) as { keys?: ApiKeyRecord[] };
        setApiKeys(keysData.keys ?? []);
      }
    } catch {
      // Errors surfaced per action
    }
  }, [isReadOnlySample, organization.id]);

  useEffect(() => {
    loadSettingsData();
    loadManagedWebsites();
  }, [loadSettingsData, loadManagedWebsites]);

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

  const handleAddWebsite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlySample) {
      onStartOnboarding();
      return;
    }
    setAddingSite(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/websites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationId: organization.id,
          domain: newSiteDomain.trim(),
          businessName: newSiteName.trim() || newSiteDomain.trim(),
          industry: newSiteIndustry.trim() || 'Business',
          regionLabel: newSiteRegion.trim() || 'Global',
          crawlConfig: {
            maxPages: 25,
            maxDepth: 3,
            crawlFrequency: newSiteFreq,
            respectRobotsTxt: true,
            checkExternalLinks: true,
          },
        }),
      });
      const data = (await res.json()) as { error?: string; website?: ManagedWebsiteRecord };
      if (!res.ok) {
        setErrorMsg(data.error ?? 'Failed to add website.');
        return;
      }
      setNewSiteDomain('');
      setNewSiteName('');
      setAddSiteOpen(false);
      await loadManagedWebsites();
      router.refresh();
      onNotify(`Added ${data.website?.domain ?? 'website'}. Complete verification below.`);
    } finally {
      setAddingSite(false);
    }
  };

  const handleVerifyDomain = async (siteId: string) => {
    if (isReadOnlySample) {
      onNotify('Sign in to verify domain ownership.');
      return;
    }
    const method = selectedMethodsBySite[siteId] ?? 'dns_txt';
    setVerifyingSiteId(siteId);
    setErrorMsg('');
    try {
      const res = await fetch('/api/websites/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ websiteId: siteId, method }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        result?: { error?: string | null; evidence?: string[] };
      };
      if (!res.ok && res.status !== 200) {
        setErrorMsg(data.error ?? 'Verification check failed.');
        return;
      }
      await loadManagedWebsites();
      router.refresh();
      if (data.ok) {
        onNotify('Domain ownership verified and saved to PostgreSQL.');
      } else {
        onNotify(data.result?.error ?? 'Verification record not detected yet.');
      }
    } finally {
      setVerifyingSiteId(null);
    }
  };

  const handleRegenerateToken = async (siteId: string) => {
    if (isReadOnlySample) return;
    setErrorMsg('');
    const res = await fetch('/api/websites', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ websiteId: siteId, regenerateToken: true }),
    });
    if (!res.ok) {
      const d = (await res.json()) as { error?: string };
      setErrorMsg(d.error ?? 'Failed regenerating verification token.');
      return;
    }
    await loadManagedWebsites();
    router.refresh();
    onNotify('Generated new domain verification token.');
  };

  const openEditSite = (site: ManagedWebsiteRecord) => {
    setEditingSiteId(site.id);
    setEditBusinessName(site.business_name);
    setEditIndustry(site.industry);
    setEditRegion(site.region_label);
    setEditFreq(site.crawl_config_json?.crawlFrequency ?? 'manual');
    setEditMaxPages(site.crawl_config_json?.maxPages ?? 25);
    setEditMaxDepth(site.crawl_config_json?.maxDepth ?? 3);
  };

  const handleSaveSiteEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSiteId || isReadOnlySample) return;
    setSavingSiteEdit(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/websites', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: editingSiteId,
          businessName: editBusinessName.trim(),
          industry: editIndustry.trim(),
          regionLabel: editRegion.trim(),
          crawlConfig: {
            maxPages: editMaxPages,
            maxDepth: editMaxDepth,
            crawlFrequency: editFreq,
            respectRobotsTxt: true,
            checkExternalLinks: true,
          },
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error ?? 'Failed saving website settings.');
        return;
      }
      setEditingSiteId(null);
      await loadManagedWebsites();
      router.refresh();
      onNotify('Saved website metadata and crawl schedule.');
    } finally {
      setSavingSiteEdit(false);
    }
  };

  const handleDeleteWebsite = async (siteId: string) => {
    if (isReadOnlySample) return;
    setDeletingSiteId(siteId);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/websites?websiteId=${encodeURIComponent(siteId)}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error ?? 'Failed to delete website.');
        return;
      }
      setConfirmDeleteSiteId(null);
      await loadManagedWebsites();
      router.refresh();
      onNotify('Website deleted from workspace.');
    } finally {
      setDeletingSiteId(null);
    }
  };

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgNameInput.trim()) return;
    if (isReadOnlySample) {
      onNotify('Sample Preview: Sign in to save organization settings.');
      return;
    }
    setSavingOrg(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/org', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationId: organization.id,
          name: orgNameInput.trim(),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error ?? 'Failed saving organization name.');
        return;
      }
      onUpdateOrgName(orgNameInput.trim());
      onNotify('Organization details saved to PostgreSQL.');
    } finally {
      setSavingOrg(false);
    }
  };

  const handleSaveWebhook = async () => {
    if (isReadOnlySample) {
      onNotify('Sample Preview: Sign in to save webhook endpoints.');
      return;
    }
    setSavingWebhook(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/org', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationId: organization.id,
          webhookUrl: webhookUrl.trim(),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error ?? 'Failed saving webhook URL.');
        return;
      }
      onNotify(webhookUrl.trim() ? 'Saved AutoPilot webhook URL.' : 'Cleared webhook URL.');
    } finally {
      setSavingWebhook(false);
    }
  };

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.includes('@')) return;
    if (isReadOnlySample) {
      onNotify('Sample Preview: Sign in to invite team members.');
      return;
    }
    setInviting(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/team', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationId: organization.id,
          email: inviteEmail.trim(),
          role: inviteRole,
        }),
      });
      const data = (await res.json()) as { error?: string; emailStatus?: string };
      if (!res.ok) {
        setErrorMsg(data.error ?? 'Failed sending invitation.');
        return;
      }
      onNotify(`Invitation created for ${inviteEmail.trim()} (${data.emailStatus ?? 'pending'}).`);
      setInviteEmail('');
      await loadSettingsData();
    } finally {
      setInviting(false);
    }
  };

  const handleCreateApiKey = async () => {
    if (isReadOnlySample) {
      onNotify('Sample Preview: Sign in to issue scoped API keys.');
      return;
    }
    setCreatingKey(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/developer/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationId: organization.id,
          name: `Settings Key (${new Date().toISOString().slice(0, 10)})`,
          scopes: ['read:workspace', 'read:reports', 'write:crawls'],
          rateLimitPerMin: 60,
        }),
      });
      const data = (await res.json()) as { error?: string; rawKey?: string };
      if (!res.ok) {
        setErrorMsg(data.error ?? 'Failed creating API key.');
        return;
      }
      setNewRawKey(data.rawKey ?? '');
      onNotify('Created new API key. Copy it now — it is only shown once.');
      await loadSettingsData();
    } finally {
      setCreatingKey(false);
    }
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
          Settings &amp; Website Management
        </h1>
        <p className="mt-1 text-[13px] text-[var(--muted)]">
          Configure workspace details, verify domain ownership, schedule crawls, manage RBAC roles, and set AutoPilot guardrails.
        </p>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-[rgba(239,68,68,0.3)] bg-[rgba(239,68,68,0.08)] px-4 py-3 text-[12.5px] text-[#fca5a5]">
          {errorMsg}
        </div>
      )}

      <div className="flex flex-wrap gap-1 p-1 rounded-[10px] border border-[var(--line)] bg-[var(--glass)] w-fit">
        {[
          { id: 'org', label: 'Organization' },
          { id: 'sites', label: `Websites & Verification (${managedSites.length})` },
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
            <button
              type="submit"
              disabled={savingOrg}
              className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold disabled:opacity-50"
            >
              {savingOrg ? 'Saving...' : 'Save Organization'}
            </button>
          </div>
        </form>
      )}

      {activeTab === 'sites' && (
        <div className="flex flex-col gap-4">
          <div className="glass-card p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-[var(--text)]">
                Managed Websites &amp; Domain Verification ({managedSites.length})
              </h2>
              <p className="text-[12px] text-[var(--muted)]">
                Add domains, configure scheduled daily/weekly crawls, and verify ownership via DNS TXT, HTML meta tag, or verification file.
              </p>
            </div>
            <button
              type="button"
              onClick={() => (isReadOnlySample ? onStartOnboarding() : setAddSiteOpen((v) => !v))}
              className="h-9 px-3.5 rounded-lg rp-btn-primary text-[12px] font-semibold"
            >
              {addSiteOpen ? 'Close Form' : '+ Add Website'}
            </button>
          </div>

          {addSiteOpen && !isReadOnlySample && (
            <form onSubmit={handleAddWebsite} className="glass-card p-5 border border-[rgba(82,120,255,0.3)] flex flex-col gap-3">
              <h3 className="text-[14px] font-semibold text-[var(--text)]">Add Website to {organization.name}</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <input
                  type="text"
                  required
                  value={newSiteDomain}
                  onChange={(e) => setNewSiteDomain(e.target.value)}
                  placeholder="example.com"
                  className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[12.5px] text-[var(--text)]"
                />
                <input
                  type="text"
                  required
                  value={newSiteName}
                  onChange={(e) => setNewSiteName(e.target.value)}
                  placeholder="Business Name"
                  className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
                />
                <input
                  type="text"
                  value={newSiteIndustry}
                  onChange={(e) => setNewSiteIndustry(e.target.value)}
                  placeholder="Industry"
                  className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
                />
                <input
                  type="text"
                  value={newSiteRegion}
                  onChange={(e) => setNewSiteRegion(e.target.value)}
                  placeholder="Region (e.g. Global, US)"
                  className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] text-[12.5px] text-[var(--text)]"
                />
                <select
                  value={newSiteFreq}
                  onChange={(e) => setNewSiteFreq(e.target.value as 'manual' | 'daily' | 'weekly')}
                  className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
                >
                  <option value="manual">Schedule: Manual</option>
                  <option value="daily">Schedule: Daily</option>
                  <option value="weekly">Schedule: Weekly</option>
                </select>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAddSiteOpen(false)}
                  className="h-8 px-3 rounded-lg rp-btn-secondary text-[12px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={addingSite}
                  className="h-8 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold disabled:opacity-50"
                >
                  {addingSite ? 'Adding...' : 'Add Website'}
                </button>
              </div>
            </form>
          )}

          <div className="flex flex-col gap-3">
            {managedSites.map((w) => {
              const method = selectedMethodsBySite[w.id] ?? w.verification_method ?? 'dns_txt';
              const token = w.verification_token ?? 'pending-token';
              const instr = w.verification_instructions;
              const verifyCls =
                w.verification_status === 'verified'
                  ? 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]'
                  : w.verification_status === 'failed'
                  ? 'bg-[rgba(239,68,68,0.14)] text-[#fca5a5]'
                  : 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]';

              const instructionSnippet =
                method === 'dns_txt'
                  ? `TXT ${instr?.dns_txt.recordHost ?? `_citevy-verification.${w.domain}`}  →  ${instr?.dns_txt.expectedValue ?? `citevy-verification=${token}`}`
                  : method === 'html_meta'
                  ? instr?.html_meta.tag ?? `<meta name="citevy-site-verification" content="${token}" />`
                  : `${instr?.html_file.targetUrl ?? `https://${w.domain}/.well-known/citevy-verification.txt`}  (body: ${
                      instr?.html_file.expectedContent ?? `citevy-verification=${token}`
                    })`;

              return (
                <article key={w.id} className="glass-card p-5 flex flex-col gap-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-mono text-[14px] font-semibold text-[var(--text)]">{w.domain}</p>
                        <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold uppercase ${verifyCls}`}>
                          {w.verification_status ?? 'unverified'}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10.5px] bg-[var(--glass)] border border-[var(--line)] text-[var(--muted)]">
                          Crawl: {w.crawl_config_json?.crawlFrequency ?? 'manual'} ({w.crawl_config_json?.maxPages ?? 25}p)
                        </span>
                      </div>
                      <p className="text-[12px] text-[var(--muted)] mt-0.5">
                        {w.business_name} · {w.industry} · {w.region_label}
                        {w.verified_at ? ` · Verified ${w.verified_at.slice(0, 10)}` : ''}
                      </p>
                    </div>

                    {!isReadOnlySample && (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditSite(w)}
                          className="h-8 px-3 rounded-lg rp-btn-secondary text-[11.5px] font-medium"
                        >
                          Edit &amp; Schedule
                        </button>
                        {confirmDeleteSiteId === w.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={deletingSiteId === w.id}
                              onClick={() => handleDeleteWebsite(w.id)}
                              className="h-8 px-2.5 rounded-lg bg-[rgba(239,68,68,0.2)] text-[#fca5a5] text-[11px] font-semibold"
                            >
                              {deletingSiteId === w.id ? 'Deleting...' : 'Confirm Delete'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSiteId(null)}
                              className="h-8 px-2 rounded-lg rp-btn-secondary text-[11px]"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteSiteId(w.id)}
                            className="h-8 px-2.5 rounded-lg border border-[rgba(239,68,68,0.3)] text-[#fca5a5] text-[11.5px]"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {editingSiteId === w.id && (
                    <form onSubmit={handleSaveSiteEdit} className="rounded-xl border border-[rgba(82,120,255,0.28)] bg-[var(--glass)] p-4 flex flex-col gap-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <input
                          type="text"
                          value={editBusinessName}
                          onChange={(e) => setEditBusinessName(e.target.value)}
                          placeholder="Business Name"
                          className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
                        />
                        <input
                          type="text"
                          value={editIndustry}
                          onChange={(e) => setEditIndustry(e.target.value)}
                          placeholder="Industry"
                          className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
                        />
                        <input
                          type="text"
                          value={editRegion}
                          onChange={(e) => setEditRegion(e.target.value)}
                          placeholder="Region"
                          className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <select
                          value={editFreq}
                          onChange={(e) => setEditFreq(e.target.value as 'manual' | 'daily' | 'weekly')}
                          className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)]"
                        >
                          <option value="manual">Manual crawls only</option>
                          <option value="daily">Daily automated crawl</option>
                          <option value="weekly">Weekly automated crawl</option>
                        </select>
                        <label className="flex items-center gap-2 text-[11.5px] text-[var(--muted)]">
                          <span>Max Pages:</span>
                          <input
                            type="number"
                            min={1}
                            max={100}
                            value={editMaxPages}
                            onChange={(e) => setEditMaxPages(Number(e.target.value) || 25)}
                            className="w-20 h-8 px-2 rounded-lg border border-[var(--line)] bg-[var(--elevated)] font-mono text-[var(--text)]"
                          />
                        </label>
                        <label className="flex items-center gap-2 text-[11.5px] text-[var(--muted)]">
                          <span>Max Depth:</span>
                          <input
                            type="number"
                            min={1}
                            max={5}
                            value={editMaxDepth}
                            onChange={(e) => setEditMaxDepth(Number(e.target.value) || 3)}
                            className="w-20 h-8 px-2 rounded-lg border border-[var(--line)] bg-[var(--elevated)] font-mono text-[var(--text)]"
                          />
                        </label>
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingSiteId(null)}
                          className="h-8 px-3 rounded-lg rp-btn-secondary text-[11.5px]"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={savingSiteEdit}
                          className="h-8 px-3.5 rounded-lg rp-btn-primary text-[11.5px] font-semibold"
                        >
                          {savingSiteEdit ? 'Saving...' : 'Save Website Settings'}
                        </button>
                      </div>
                    </form>
                  )}

                  {!isReadOnlySample && (
                    <div className="rounded-xl border border-[var(--line)] bg-[var(--glass)] p-3.5 flex flex-col gap-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-[11.5px] font-semibold text-[var(--text)]">
                            Ownership Verification:
                          </span>
                          <select
                            aria-label={`Verification method for ${w.domain}`}
                            value={method}
                            onChange={(e) =>
                              setSelectedMethodsBySite((prev) => ({
                                ...prev,
                                [w.id]: e.target.value as WebsiteVerificationMethod,
                              }))
                            }
                            className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[11.5px] text-[var(--text)]"
                          >
                            <option value="dns_txt">DNS TXT Record</option>
                            <option value="html_meta">HTML Meta Tag</option>
                            <option value="html_file">Well-Known Verification File</option>
                          </select>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleRegenerateToken(w.id)}
                            className="h-8 px-2.5 rounded-lg rp-btn-secondary text-[11px]"
                          >
                            Rotate Token
                          </button>
                          <button
                            type="button"
                            disabled={verifyingSiteId === w.id}
                            onClick={() => handleVerifyDomain(w.id)}
                            className="h-8 px-3.5 rounded-lg rp-btn-primary text-[11.5px] font-semibold disabled:opacity-50"
                          >
                            {verifyingSiteId === w.id ? 'Checking...' : 'Verify Domain Now'}
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--line)] bg-[#060913] px-3 py-2">
                        <code className="font-mono text-[11px] text-[#e2e8f0] break-all">
                          {instructionSnippet}
                        </code>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(instructionSnippet);
                            onNotify('Copied verification snippet.');
                          }}
                          className="text-[11px] text-[#8da6ff] hover:underline shrink-0"
                        >
                          Copy
                        </button>
                      </div>

                      {w.verification_error && (
                        <p className="text-[11.5px] text-[#fca5a5]">
                          Last check diagnostic: {w.verification_error}
                        </p>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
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
              onChange={(e) => setInviteRole(e.target.value as typeof inviteRole)}
              className="h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[12px] text-[var(--text)] focus:outline-none"
            >
              <option value="admin">Admin</option>
              <option value="manager">Manager</option>
              <option value="analyst">Analyst</option>
              <option value="editor">Editor</option>
              <option value="viewer">Viewer</option>
            </select>
            <button
              type="submit"
              disabled={inviting}
              className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold whitespace-nowrap disabled:opacity-50"
            >
              {inviting ? 'Sending...' : 'Invite Member'}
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
                {team.length === 0 && invitations.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-[12.5px] text-[var(--muted)]">
                      Loading workspace members...
                    </td>
                  </tr>
                ) : (
                  <>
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
                    {invitations.map((inv) => (
                      <tr key={inv.id}>
                        <td className="px-4 py-3 text-[12.5px] text-[var(--text)]">{inv.invited_email}</td>
                        <td className="px-4 py-3 text-[12px] uppercase text-[var(--muted)]">{inv.role}</td>
                        <td className="px-4 py-3 text-[12px] text-[#fbbf24] uppercase">{inv.status}</td>
                        <td className="px-4 py-3 text-[12px] text-[var(--muted)]">
                          Expires {inv.expires_at.slice(0, 10)}
                        </td>
                      </tr>
                    ))}
                  </>
                )}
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
            <span className="block text-[12px] font-medium text-[var(--muted)] mb-1.5">
              Workspace API Keys
            </span>
            <div className="flex flex-wrap items-center gap-2.5">
              {isReadOnlySample ? (
                <code className="px-3 py-1.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[12px] text-[var(--text)]">
                  rp_sample_••••••••••••••••89a4
                </code>
              ) : apiKeys.filter((k) => !k.revoked_at).length > 0 ? (
                apiKeys
                  .filter((k) => !k.revoked_at)
                  .slice(0, 3)
                  .map((k) => (
                    <code
                      key={k.id}
                      className="px-3 py-1.5 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[12px] text-[var(--text)]"
                    >
                      {k.key_prefix}•••••••• ({k.name})
                    </code>
                  ))
              ) : (
                <span className="text-[12.5px] text-[var(--muted-2)]">
                  No active API keys issued yet.
                </span>
              )}
              <button
                type="button"
                disabled={creatingKey}
                onClick={handleCreateApiKey}
                className="h-8 px-3.5 rounded-lg rp-btn-secondary text-[12px] font-medium disabled:opacity-50"
              >
                {creatingKey ? 'Generating...' : 'Generate New API Key'}
              </button>
            </div>
            {newRawKey && (
              <div className="mt-2.5 p-3 rounded-lg border border-[rgba(34,197,94,0.3)] bg-[rgba(34,197,94,0.08)] flex flex-wrap items-center justify-between gap-2">
                <code className="font-mono text-[12px] text-[#4ade80] break-all">{newRawKey}</code>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(newRawKey);
                    onNotify('Copied new API key.');
                  }}
                  className="h-7 px-2.5 rounded-md rp-btn-secondary text-[11px]"
                >
                  Copy
                </button>
              </div>
            )}
          </div>

          <div>
            <label htmlFor="wh-url" className="block text-[12px] font-medium text-[var(--muted)] mb-1.5">
              AutoPilot Webhook Endpoint (SSRF-validated public HTTPS URL)
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                id="wh-url"
                type="url"
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://your-domain.com/webhooks/citevy"
                className="flex-1 h-9 px-3 rounded-lg border border-[var(--line)] bg-[var(--glass)] font-mono text-[12px] text-[var(--text)] focus:border-[#5278ff] focus:outline-none"
              />
              <button
                type="button"
                disabled={savingWebhook}
                onClick={handleSaveWebhook}
                className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold disabled:opacity-50"
              >
                {savingWebhook ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
