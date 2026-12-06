'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LandingAuditRecord,
  LandingRecommendationItem,
  WebsiteProfile,
} from '../../types/rankpilot';
import { EmptyStateCard, ErrorBanner, TableSkeleton } from '../ui/AsyncStates';
import { EngineHeaderBanner, FigmaIcon, ScoreRing } from '../ui/FigmaPrimitives';

interface LandingDraftRow {
  id: string;
  title: string;
  topic: string;
  target_url: string;
  body: string;
  status: 'draft' | 'approved' | 'archived';
  current_version: number;
  metadata_json?: {
    metaTitle?: string;
    metaDescription?: string;
    heroHeadline?: string;
    heroSubheadline?: string;
    primaryCta?: string;
    taglineReveal?: string;
    missingProofPlaceholders?: string[];
    originalCopySnapshot?: string;
  };
  updated_at?: string;
}

interface DraftVersionEntry {
  id: string;
  version_number: number;
  title: string;
  body: string;
  change_note: string | null;
  created_at: string;
}

interface LandingIntelligenceViewProps {
  site: WebsiteProfile;
  isReadOnlySample: boolean;
  onNotify: (msg: string) => void;
}

const SAMPLE_AUDIT: LandingAuditRecord = {
  id: 'smp-audit-1',
  page_url: 'https://koradental.in/treatments/aligners',
  audience: 'Working professionals aged 24–42 comparing clear aligners in Bangalore',
  offer: 'Free 3D iTero smile scan + transparent EMI treatment plan',
  conversion_goal: 'consultation',
  traffic_source: 'search',
  brand_voice: 'professional',
  recommended_layout: 'B',
  layout_rationale:
    'Layout B (Warm & Human with centered trust strip + before/after scan story) suits high-consideration dental consultations.',
  overall_score: 74,
  section_scores_json: { hero: 72, clarity: 80, proof: 55, conversion: 76, seo_aeo: 82 },
  analysis_json: {
    dimensions: [
      { key: 'audience_clarity', label: '1. Audience Clarity', status: 'strong', score: 85, finding: 'Target demographic named in first fold.', recommendation: 'Keep specific city & patient context visible.' },
      { key: 'offer_clarity', label: '2. Offer Clarity', status: 'needs_work', score: 65, finding: 'Consultation scope vague above the fold.', recommendation: 'State Free 3D Smile Scan in hero subheadline.' },
      { key: 'headline_subheadline', label: '3. Headline & Subheadline', status: 'needs_work', score: 70, finding: 'Title case drift and generic tagline.', recommendation: 'Lead with specific outcome, remove filler adjectives.' },
      { key: 'primary_cta', label: '4. Primary CTA Quality', status: 'needs_work', score: 62, finding: '2 competing hero buttons detected ("Book Scan" vs "Learn More").', recommendation: 'Keep a single primary CTA: "Book free 3D smile scan".' },
      { key: 'above_the_fold', label: '5. Above-the-Fold Composition', status: 'strong', score: 82, finding: 'Headline, CTA, and clinic preview fit within desktop viewport.', recommendation: 'Add 1 short trust proof strip beneath CTA.' },
      { key: 'hero_visual', label: '6. Hero Visual Fit', status: 'strong', score: 84, finding: 'Authentic 3D aligner scan visual detected.', recommendation: 'Ensure crisp aspect ratio on 390px mobile.' },
      { key: 'benefits', label: '7. Benefit-Led Value Props', status: 'strong', score: 80, finding: 'Structured 4 benefit cards.', recommendation: 'Tie each benefit to verified clinical protocol.' },
      { key: 'how_it_works', label: '8. How It Works (3 Steps)', status: 'strong', score: 85, finding: '3-step consultation flow present.', recommendation: 'Include visit duration placeholder {{visit_duration}}.' },
      { key: 'social_proof', label: '9. Social Proof & Evidence', status: 'missing', score: 35, finding: 'No patient video/quote or verified rating badge on page.', recommendation: 'Insert verified {{testimonial}} + Google rating embed without fabricating numbers.' },
      { key: 'faqs', label: '10. FAQ Objection Coverage', status: 'needs_work', score: 68, finding: 'Only 3 FAQs found (target 6–12).', recommendation: 'Add transparent EMI, pain, and timeline Q&As.' },
      { key: 'risk_reversal', label: '11. Risk Reversal', status: 'missing', score: 40, finding: 'No cancellation or consultation fee guarantee stated.', recommendation: 'Add honest policy placeholder {{consultation_guarantee}}.' },
      { key: 'final_cta', label: '12. Final CTA Consistency', status: 'strong', score: 85, finding: 'Matches top offer.', recommendation: 'Mirror exact CTA label across top & bottom.' },
      { key: 'mobile_responsiveness', label: '13. Mobile (390px) Responsiveness', status: 'strong', score: 90, finding: 'Valid viewport meta detected.', recommendation: 'Verify horizontal overflow = 0 in browser QA.' },
      { key: 'typography', label: '14. Typography & Anti-Slop', status: 'strong', score: 88, finding: 'Zero banned AI hype phrases detected.', recommendation: 'Keep sentence case headings and eliminate mid-sentence hyphens.' },
      { key: 'spacing', label: '15. Rhythm & Breathing Room', status: 'strong', score: 82, finding: 'Consistent section spacing.', recommendation: 'Preserve tagline reveal section between Benefits & How It Works.' },
      { key: 'visual_hierarchy', label: '16. One-Offer Visual Hierarchy', status: 'strong', score: 80, finding: 'Single treatment focus.', recommendation: 'Remove secondary header nav distractions on ad variants.' },
      { key: 'page_speed_signals', label: '17. Measured Page Speed Signals', status: 'not_measured', score: null, finding: 'Sample preview does not measure live server response.', recommendation: 'Run live audit or PageSpeed check to measure TTFB & LCP.' },
      { key: 'seo_metadata', label: '18. SEO Title, Meta & Indexability', status: 'strong', score: 86, finding: 'Title and meta description present within limits.', recommendation: 'Align title tag with primary buyer query.' },
      { key: 'aeo_coverage', label: '19. AEO Direct Q&A + FAQPage Schema', status: 'needs_work', score: 64, finding: 'Missing FAQPage JSON-LD markup.', recommendation: 'Add concise 40–60 word answers with valid FAQPage schema.' },
    ],
    headlineAlternatives: [
      'Straighten your teeth in Indiranagar without metal brackets',
      'Preview your post-aligner smile with a free 3D digital scan',
    ],
    subheadlineAlternatives: [
      'Clinically supervised clear aligners for Bangalore adults. Book a 20 minute iTero scan and get an exact timeline before you decide.',
    ],
    ctaRecommendations: ['Book free 3D smile scan', 'Check your aligner timeline'],
    seoMeta: {
      indexRecommendation: 'index',
      rationale: 'Primary evergreen search treatment page.',
      proposedTitle: 'Clear Aligners in Indiranagar, Bangalore | Kora Dental',
      proposedMetaDescription:
        'Clinically supervised clear aligners with 3D iTero scan preview. Compare duration and transparent plans at Kora Dental Indiranagar.',
    },
  },
  missing_proof_items: ['{{testimonial}}', '{{price}}', '{{consultation_guarantee}}'],
  gsc_baseline_json: {
    connected: false,
    note: 'Sample Preview: Connect Google Search Console in Integrations for live page clicks & CTR.',
  },
  ai_provider: 'sample',
  model_id: 'sample-preview',
  created_at: '2026-12-01T10:00:00.000Z',
};

const SAMPLE_RECS: LandingRecommendationItem[] = [
  {
    id: 'smp-rec-1',
    audit_id: 'smp-audit-1',
    category: 'cta',
    priority: 'Critical',
    title: 'Remove competing secondary hero CTA',
    current_evidence: 'Hero currently shows both "Book Scan" and "Learn More".',
    proposed_recommendation: 'Use a single primary action ("Book free 3D smile scan") and demote navigation links.',
    alternatives_json: ['Book free 3D smile scan', 'Reserve 20 min scan slot'],
    requires_proof: false,
    missing_proof_placeholder: null,
    status: 'open',
  },
  {
    id: 'smp-rec-2',
    audit_id: 'smp-audit-1',
    category: 'social_proof',
    priority: 'High',
    title: 'Attach verified patient quote & rating strip',
    current_evidence: 'No first-party testimonial detected in audited page HTML.',
    proposed_recommendation: 'Insert verified patient quote placeholder {{testimonial}} rather than inventing numbers.',
    alternatives_json: [],
    requires_proof: true,
    missing_proof_placeholder: '{{testimonial}}',
    status: 'open',
  },
];

const SAMPLE_DIFF_ORIGINAL = `# Straighten Your Smile Effortlessly
Book Scan | Learn More

Our world-class aligners revolutionize your smile with cutting-edge care.`;

const SAMPLE_DIFF_PROPOSED = `# Straighten your teeth in Indiranagar without metal brackets
Clinically supervised clear aligners for Bangalore adults. Preview your projected alignment with a free 3D digital scan before committing.

[Primary CTA: Book free 3D smile scan]
Verified Proof Strip: {{testimonial}} · {{metric}}

## Tagline Reveal
Precision orthodontics built for working schedules.
Zero metal brackets, transparent timelines from day one.

## How It Works
1. Complete a 20 minute digital 3D scan at our Indiranagar clinic.
2. Review your clinician approved movement simulation and exact cost ({{price}}).
3. Collect custom trays with bi-monthly check-ins.

## Risk Reversal
{{consultation_guarantee}}

## Final CTA
[Primary CTA: Book free 3D smile scan]`;

export const LandingIntelligenceView: React.FC<LandingIntelligenceViewProps> = ({
  site,
  isReadOnlySample,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<'audit' | 'recommendations' | 'optimizer' | 'history'>('audit');
  const [loading, setLoading] = useState(false);
  const [runningAudit, setRunningAudit] = useState(false);
  const [optimizing, setOptimizing] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [stagingCheckpoint, setStagingCheckpoint] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Audit Intake State
  const [pageUrl, setPageUrl] = useState(`https://${site.domain}/`);
  const [audience, setAudience] = useState('');
  const [offer, setOffer] = useState('');
  const [conversionGoal, setConversionGoal] = useState<'trial' | 'demo' | 'buy' | 'waitlist' | 'download' | 'consultation'>('demo');
  const [trafficSource, setTrafficSource] = useState<'ads' | 'search' | 'social' | 'email' | 'direct'>('search');
  const [brandVoice, setBrandVoice] = useState<'professional' | 'casual'>('professional');
  const [fetchLiveIfMissing, setFetchLiveIfMissing] = useState(true);
  const [useAiEnrichment, setUseAiEnrichment] = useState(true);

  // Persisted Workspace State
  const [audits, setAudits] = useState<LandingAuditRecord[]>(isReadOnlySample ? [SAMPLE_AUDIT] : []);
  const [selectedAuditId, setSelectedAuditId] = useState<string>(isReadOnlySample ? SAMPLE_AUDIT.id : '');
  const [recommendations, setRecommendations] = useState<LandingRecommendationItem[]>(
    isReadOnlySample ? SAMPLE_RECS : []
  );
  const [drafts, setDrafts] = useState<LandingDraftRow[]>([]);
  const [gscConnected, setGscConnected] = useState(false);

  // Optimizer & Side-by-Side Diff State
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const activeDraftIdRef = useRef<string | null>(activeDraftId);
  useEffect(() => {
    activeDraftIdRef.current = activeDraftId;
  }, [activeDraftId]);
  const [draftTitle, setDraftTitle] = useState('Optimized Landing Copy');
  const [originalCopy, setOriginalCopy] = useState(isReadOnlySample ? SAMPLE_DIFF_ORIGINAL : '');
  const [proposedCopy, setProposedCopy] = useState(isReadOnlySample ? SAMPLE_DIFF_PROPOSED : '');
  const [optimizerInstructions, setOptimizerInstructions] = useState('');
  const [versions, setVersions] = useState<DraftVersionEntry[]>([]);

  const selectedAudit = useMemo(
    () => audits.find((a) => a.id === selectedAuditId) ?? audits[0] ?? null,
    [audits, selectedAuditId]
  );

  const selectedAuditRecs = useMemo(() => {
    if (!selectedAudit) return [];
    return recommendations.filter((r) => r.audit_id === selectedAudit.id);
  }, [recommendations, selectedAudit]);

  const loadAuditsData = useCallback(async () => {
    if (isReadOnlySample) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/landing/audits?websiteId=${encodeURIComponent(site.id)}`, {
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error ?? 'Failed loading landing audits.');
        return;
      }
      const loadedAudits: LandingAuditRecord[] = json.audits ?? [];
      const loadedDrafts: LandingDraftRow[] = json.drafts ?? [];
      setAudits(loadedAudits);
      setRecommendations(json.recommendations ?? []);
      setDrafts(loadedDrafts);
      setGscConnected(Boolean(json.gscConnected));

      if (loadedAudits.length > 0) {
        setSelectedAuditId((prev) => prev || loadedAudits[0].id);
      }
      if (loadedDrafts.length > 0 && !activeDraftIdRef.current) {
        const d = loadedDrafts[0];
        setActiveDraftId(d.id);
        setDraftTitle(d.title);
        setProposedCopy(d.body);
        setOriginalCopy(d.metadata_json?.originalCopySnapshot ?? '');
      }
    } catch {
      setErrorMsg('Network error loading Landing Intelligence workspace.');
    } finally {
      setLoading(false);
    }
  }, [isReadOnlySample, site.id]);

  useEffect(() => {
    setPageUrl(`https://${site.domain}/`);
    if (isReadOnlySample) {
      setAudits([SAMPLE_AUDIT]);
      setSelectedAuditId(SAMPLE_AUDIT.id);
      setRecommendations(SAMPLE_RECS);
      setOriginalCopy(SAMPLE_DIFF_ORIGINAL);
      setProposedCopy(SAMPLE_DIFF_PROPOSED);
      return;
    }
    activeDraftIdRef.current = null;
    setSelectedAuditId('');
    setActiveDraftId(null);
    loadAuditsData();
  }, [isReadOnlySample, site.id, site.domain, loadAuditsData]);

  const loadDraftVersions = async (draftId: string) => {
    if (isReadOnlySample) return;
    try {
      const res = await fetch(`/api/content/${encodeURIComponent(draftId)}`);
      if (res.ok) {
        const json = await res.json();
        setVersions(json.versions ?? []);
      }
    } catch {
      // ignore non-critical
    }
  };

  const handleRunAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnlySample) {
      onNotify('Read-Only Sample Preview: Sign in to run live SSRF-protected landing page audits.');
      return;
    }
    setRunningAudit(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/landing/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: site.id,
          pageUrl,
          audience,
          offer,
          conversionGoal,
          trafficSource,
          brandVoice,
          fetchLiveIfMissing,
          useAiEnrichment,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error ?? 'Landing page audit failed.');
        return;
      }
      if (json.audit) {
        setAudits((prev) => [json.audit, ...prev]);
        setSelectedAuditId(json.audit.id);
      }
      if (Array.isArray(json.recommendations)) {
        setRecommendations((prev) => [...json.recommendations, ...prev]);
      }
      onNotify(`Audit complete for ${pageUrl} (Score ${json.audit?.overall_score ?? 0}/100).`);
    } catch {
      setErrorMsg('Network error running landing page audit.');
    } finally {
      setRunningAudit(false);
    }
  };

  const handleRecStatusChange = async (
    recommendationId: string,
    status: 'open' | 'drafted' | 'approved' | 'dismissed'
  ) => {
    if (isReadOnlySample) {
      onNotify('Sign in to update recommendation status.');
      return;
    }
    const res = await fetch('/api/landing/audits', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recommendationId, status }),
    });
    if (res.ok) {
      setRecommendations((prev) =>
        prev.map((r) => (r.id === recommendationId ? { ...r, status } : r))
      );
      onNotify(`Recommendation marked ${status}.`);
    }
  };

  const handleGenerateOptimizedCopy = async () => {
    if (isReadOnlySample) {
      onNotify('Read-Only Sample Preview: Sign in to generate Gemini landing copy versions.');
      return;
    }
    if (!audience.trim() || !offer.trim()) {
      setErrorMsg('Enter both Target Audience and Specific Offer before running the Landing Copy Optimizer.');
      return;
    }
    setOptimizing(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/landing/optimize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: site.id,
          auditId: selectedAudit?.id,
          pageUrl,
          audience,
          offer,
          conversionGoal,
          trafficSource,
          brandVoice,
          originalCopy,
          instructions: optimizerInstructions,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error ?? 'Failed generating landing page copy.');
        return;
      }
      if (json.draft) {
        const d = json.draft as LandingDraftRow;
        setDrafts((prev) => [d, ...prev]);
        setActiveDraftId(d.id);
        setDraftTitle(d.title);
        setProposedCopy(d.body);
        await loadDraftVersions(d.id);
        onNotify('Generated Landing Page Optimization v1 (Proof placeholders preserved).');
      }
    } catch {
      setErrorMsg('Network error generating optimized copy.');
    } finally {
      setOptimizing(false);
    }
  };

  const handleSaveDraftRevision = async (statusOverride?: 'draft' | 'approved') => {
    if (isReadOnlySample || !activeDraftId) {
      onNotify('Generate or select a persisted draft first.');
      return;
    }
    setSavingDraft(true);
    try {
      const res = await fetch(`/api/content/${encodeURIComponent(activeDraftId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update',
          title: draftTitle,
          body: proposedCopy,
          ...(statusOverride ? { status: statusOverride } : {}),
          changeNote: statusOverride === 'approved' ? 'Approved in Landing Intelligence' : 'Manual copy refinement',
        }),
      });
      if (res.ok) {
        await loadDraftVersions(activeDraftId);
        onNotify(statusOverride === 'approved' ? 'Draft approved for staging.' : 'Saved new draft version.');
      }
    } finally {
      setSavingDraft(false);
    }
  };

  const handleRestoreVersion = async (versionNumber: number) => {
    if (!activeDraftId || isReadOnlySample) return;
    const res = await fetch(`/api/content/${encodeURIComponent(activeDraftId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'restore', restoreVersionNumber: versionNumber }),
    });
    const json = await res.json();
    if (res.ok && json.draft) {
      setProposedCopy(json.draft.body);
      setDraftTitle(json.draft.title);
      await loadDraftVersions(activeDraftId);
      onNotify(`Restored v${versionNumber}.`);
    }
  };

  const handleStageCheckpointAndAutopilot = async () => {
    if (isReadOnlySample) {
      onNotify('Sign in to stage landing page changes into SEO Checkpoints & AutoPilot.');
      return;
    }
    setStagingCheckpoint(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/seo/checkpoints', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          websiteId: site.id,
          draftId: activeDraftId ?? undefined,
          affectedUrl: pageUrl,
          changeType: 'landing_optimization',
          originalValue: originalCopy.trim() || 'Existing page copy before Landing Page Intelligence optimization',
          proposedValue: proposedCopy.trim().slice(0, 5800),
          reason: `Landing Page Optimization for ${audience || 'target buyer'} (${conversionGoal})`,
          evidence: [
            `Landing Page Audit score ${selectedAudit?.overall_score ?? 0}/100`,
            `Recommended Layout ${selectedAudit?.recommended_layout ?? 'A'}`,
          ],
          expectedOutcome: `Clarify one-offer -> one-audience -> one-action conversion flow (evaluated at 14d & 30d GSC checkpoints).`,
          measurementMetric: 'GSC clicks, CTR, and conversion rate on landing URL',
          rollbackCondition: 'Rollback if clicks drop > 30% vs 14d baseline or conversion rate drops.',
          stageInAutopilot: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error ?? 'Failed staging checkpoint.');
        return;
      }
      onNotify('Staged in SEO Checkpoints & AutoPilot queue (human approval required — never auto-published).');
    } catch {
      setErrorMsg('Network error staging checkpoint.');
    } finally {
      setStagingCheckpoint(false);
    }
  };

  const handleExportCopy = (fmt: 'md' | 'json') => {
    const content =
      fmt === 'json'
        ? JSON.stringify(
            {
              pageUrl,
              title: draftTitle,
              audience,
              offer,
              conversionGoal,
              originalCopy,
              proposedCopy,
            },
            null,
            2
          )
        : `# ${draftTitle}\nURL: ${pageUrl}\n\n${proposedCopy}`;
    const blob = new Blob([content], { type: fmt === 'json' ? 'application/json' : 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `landing-optimization.${fmt}`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`Exported landing copy as .${fmt}`);
  };

  return (
    <div className="p-4 sm:p-6 lg:p-7 flex flex-col gap-5 page-enter">
      <EngineHeaderBanner
        icon="target"
        kicker="Landing Page Intelligence · 19-Dimension Conversion & Copy Workspace"
        title={`Landing Page Auditor & Copy Optimizer — ${site.domain}`}
        subtitle="One offer → one audience → one primary action. Proof placeholders prevent fabricated testimonials or stats."
        isLiveConnected={!isReadOnlySample}
      />

      {errorMsg && <ErrorBanner message={errorMsg} onRetry={loadAuditsData} />}

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'audit', label: '19-Dimension Audit' },
            { id: 'recommendations', label: `Recommendations (${selectedAuditRecs.length})` },
            { id: 'optimizer', label: 'Copy Optimizer & Side-by-Side Diff' },
            { id: 'history', label: `Audit History (${audits.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className={`px-3.5 py-2 rounded-lg text-[12px] font-medium border transition-colors ${
                activeTab === tab.id
                  ? 'border-[rgba(82,120,255,0.4)] bg-[rgba(82,120,255,0.14)] text-[var(--text)]'
                  : 'border-[var(--line)] bg-[var(--glass)] text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <span
          className={`px-3 py-1 rounded-full border text-[11px] font-medium ${
            gscConnected
              ? 'border-[rgba(34,197,94,0.3)] bg-[rgba(34,197,94,0.08)] text-[#4ade80]'
              : 'border-[rgba(245,158,11,0.3)] bg-[rgba(245,158,11,0.08)] text-[#fbbf24]'
          }`}
        >
          {gscConnected ? 'Search Console Connected' : 'Search Console Disconnected'}
        </span>
      </div>

      {loading ? (
        <TableSkeleton rows={5} />
      ) : (
        <>
          {/* TAB 1: AUDIT INTAKE & 19-DIMENSION SCORECARD */}
          {activeTab === 'audit' && (
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-start">
              {/* Audit Intake Form */}
              <form onSubmit={handleRunAudit} className="glass-card p-4 flex flex-col gap-3">
                <h3 className="text-[13.5px] font-semibold text-[var(--text)]">Run Landing Page Audit</h3>
                <label className="text-[11.5px] text-[var(--muted)]">
                  Target Landing Page URL
                  <input
                    required
                    value={pageUrl}
                    onChange={(e) => setPageUrl(e.target.value)}
                    placeholder={`https://${site.domain}/pricing`}
                    className="mt-1 w-full h-9 px-3 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] font-mono text-[var(--text)]"
                  />
                </label>

                <label className="text-[11.5px] text-[var(--muted)]">
                  Target Audience
                  <input
                    value={audience}
                    onChange={(e) => setAudience(e.target.value)}
                    placeholder="e.g. Ops leaders at 50–250 person SaaS companies"
                    className="mt-1 w-full h-9 px-3 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                  />
                </label>

                <label className="text-[11.5px] text-[var(--muted)]">
                  Core Offer (One Offer Rule)
                  <input
                    value={offer}
                    onChange={(e) => setOffer(e.target.value)}
                    placeholder="e.g. 14-day guided pilot + architecture review"
                    className="mt-1 w-full h-9 px-3 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                  />
                </label>

                <div className="grid grid-cols-3 gap-2">
                  <label className="text-[11px] text-[var(--muted)]">
                    Goal
                    <select
                      value={conversionGoal}
                      onChange={(e) => setConversionGoal(e.target.value as typeof conversionGoal)}
                      className="mt-1 w-full h-9 px-2 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                    >
                      <option value="demo">Demo</option>
                      <option value="trial">Trial</option>
                      <option value="buy">Buy</option>
                      <option value="consultation">Consult</option>
                      <option value="waitlist">Waitlist</option>
                      <option value="download">Download</option>
                    </select>
                  </label>
                  <label className="text-[11px] text-[var(--muted)]">
                    Traffic
                    <select
                      value={trafficSource}
                      onChange={(e) => setTrafficSource(e.target.value as typeof trafficSource)}
                      className="mt-1 w-full h-9 px-2 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                    >
                      <option value="search">Search</option>
                      <option value="ads">Paid Ads</option>
                      <option value="social">Social</option>
                      <option value="email">Email</option>
                      <option value="direct">Direct</option>
                    </select>
                  </label>
                  <label className="text-[11px] text-[var(--muted)]">
                    Voice
                    <select
                      value={brandVoice}
                      onChange={(e) => setBrandVoice(e.target.value as typeof brandVoice)}
                      className="mt-1 w-full h-9 px-2 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                    >
                      <option value="professional">Professional</option>
                      <option value="casual">Casual</option>
                    </select>
                  </label>
                </div>

                <label className="flex items-center gap-2 text-[11.5px] text-[var(--muted)]">
                  <input
                    type="checkbox"
                    checked={fetchLiveIfMissing}
                    onChange={(e) => setFetchLiveIfMissing(e.target.checked)}
                  />
                  Fetch live HTML via SSRF-hardened fetcher
                </label>

                <label className="flex items-center gap-2 text-[11.5px] text-[var(--muted)]">
                  <input
                    type="checkbox"
                    checked={useAiEnrichment}
                    onChange={(e) => setUseAiEnrichment(e.target.checked)}
                  />
                  Enrich copy & layout rationale with Gemini
                </label>

                <button
                  type="submit"
                  disabled={runningAudit}
                  className="h-9 rounded-lg rp-btn-primary text-[12px] font-semibold disabled:opacity-50"
                >
                  {runningAudit ? 'Auditing 19 Dimensions...' : 'Run 19-Dimension Audit'}
                </button>
              </form>

              {/* Audit Output */}
              <div className="xl:col-span-2 flex flex-col gap-4">
                {!selectedAudit ? (
                  <EmptyStateCard
                    title="No landing page audits yet"
                    description="Enter a landing page URL, audience, and offer on the left to inspect all 19 conversion, UX, SEO, and AEO dimensions."
                  />
                ) : (
                  <>
                    {/* Summary Banner */}
                    <div className="glass-card p-5 flex flex-wrap items-center gap-5">
                      <ScoreRing
                        value={selectedAudit.overall_score}
                        label={selectedAudit.overall_score >= 80 ? 'Strong' : selectedAudit.overall_score >= 60 ? 'Needs Work' : 'Weak'}
                      />
                      <div className="flex-1 min-w-[240px]">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <span className="px-2.5 py-0.5 rounded-full bg-[rgba(82,120,255,0.16)] text-[#9bb0ff] text-[11px] font-semibold">
                            Recommended Layout {selectedAudit.recommended_layout}
                          </span>
                          <span className="text-[11px] font-mono text-[var(--muted-2)] truncate max-w-[300px]">
                            {selectedAudit.page_url}
                          </span>
                        </div>
                        <p className="text-[12.5px] text-[var(--text)] mb-2">{selectedAudit.layout_rationale}</p>
                        {selectedAudit.missing_proof_items.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="text-[#fbbf24] font-medium">Missing Proof Placeholders:</span>
                            {selectedAudit.missing_proof_items.map((item) => (
                              <code
                                key={item}
                                className="px-2 py-0.5 rounded bg-[rgba(245,158,11,0.12)] border border-[rgba(245,158,11,0.28)] text-[#fbbf24]"
                              >
                                {item}
                              </code>
                            ))}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('optimizer')}
                        className="px-3.5 py-2 rounded-lg rp-btn-primary text-[12px] font-semibold"
                      >
                        Open Copy Optimizer
                      </button>
                    </div>

                    {/* 19 Dimensions Grid */}
                    <div className="glass-card p-4">
                      <h4 className="text-[13px] font-semibold text-[var(--text)] mb-3">
                        19-Dimension Audit Breakdown
                      </h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {(selectedAudit.analysis_json?.dimensions ?? []).map((dim) => {
                          const badgeCls =
                            dim.status === 'strong'
                              ? 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]'
                              : dim.status === 'needs_work'
                              ? 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]'
                              : dim.status === 'not_measured'
                              ? 'bg-[rgba(148,163,184,0.14)] text-[var(--muted)]'
                              : 'bg-[rgba(239,68,68,0.16)] text-[#fca5a5]';
                          return (
                            <div
                              key={dim.key}
                              className="p-3 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[11.5px]"
                            >
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <strong className="text-[var(--text)]">{dim.label}</strong>
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${badgeCls}`}>
                                  {dim.score !== null ? `${dim.score}/100` : 'Not Measured'}
                                </span>
                              </div>
                              <p className="text-[var(--muted)] mb-1">{dim.finding}</p>
                              <p className="text-[#8da6ff]">{dim.recommendation}</p>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Alternatives + SEO/AEO Box */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="glass-card p-4 text-[12px]">
                        <h4 className="text-[13px] font-semibold text-[var(--text)] mb-2">
                          Headline & CTA Alternatives
                        </h4>
                        <ul className="space-y-1.5 text-[var(--muted)] list-disc pl-4">
                          {(selectedAudit.analysis_json?.headlineAlternatives ?? []).map((h, i) => (
                            <li key={i} className="text-[var(--text)]">{h}</li>
                          ))}
                        </ul>
                        <div className="mt-3 pt-2.5 border-t border-[var(--line)] flex flex-wrap gap-1.5">
                          {(selectedAudit.analysis_json?.ctaRecommendations ?? []).map((cta) => (
                            <span
                              key={cta}
                              className="px-2.5 py-1 rounded-lg bg-[rgba(82,120,255,0.14)] text-[#9bb0ff] text-[11px] font-medium"
                            >
                              CTA: {cta}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="glass-card p-4 text-[12px]">
                        <h4 className="text-[13px] font-semibold text-[var(--text)] mb-2">
                          SEO Meta & Indexability Decision
                        </h4>
                        {selectedAudit.analysis_json?.seoMeta && (
                          <div className="space-y-1.5">
                            <div className="text-[#4ade80] font-semibold uppercase text-[11px]">
                              Directive: {selectedAudit.analysis_json.seoMeta.indexRecommendation}
                            </div>
                            <div className="text-[var(--text)] font-medium">
                              {selectedAudit.analysis_json.seoMeta.proposedTitle}
                            </div>
                            <p className="text-[var(--muted)]">
                              {selectedAudit.analysis_json.seoMeta.proposedMetaDescription}
                            </p>
                            <p className="text-[11px] text-[var(--muted-2)]">
                              {selectedAudit.analysis_json.seoMeta.rationale}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: CONVERSION RECOMMENDATIONS */}
          {activeTab === 'recommendations' && (
            <div className="flex flex-col gap-3">
              {selectedAuditRecs.length === 0 ? (
                <EmptyStateCard
                  title="No recommendations for this audit"
                  description="Run a landing page audit to generate prioritized conversion, SEO, and AEO recommendations."
                />
              ) : (
                selectedAuditRecs.map((rec) => (
                  <div key={rec.id} className="glass-card p-4 flex flex-wrap items-start justify-between gap-4">
                    <div className="flex-1 min-w-[260px]">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            rec.priority === 'Critical'
                              ? 'bg-[rgba(239,68,68,0.16)] text-[#fca5a5]'
                              : rec.priority === 'High'
                              ? 'bg-[rgba(249,115,22,0.16)] text-[#fdba74]'
                              : 'bg-[rgba(82,120,255,0.14)] text-[#9bb0ff]'
                          }`}
                        >
                          {rec.priority}
                        </span>
                        <span className="text-[11px] uppercase tracking-[0.06em] text-[var(--muted-2)]">
                          {rec.category}
                        </span>
                        {rec.requires_proof && (
                          <span className="px-2 py-0.5 rounded bg-[rgba(245,158,11,0.14)] text-[#fbbf24] text-[10.5px]">
                            Needs Real Proof: {rec.missing_proof_placeholder ?? '{{proof}}'}
                          </span>
                        )}
                      </div>
                      <h4 className="text-[14px] font-semibold text-[var(--text)]">{rec.title}</h4>
                      <p className="text-[12px] text-[var(--muted)] mt-1">
                        <strong className="text-[var(--text)]">Observed:</strong> {rec.current_evidence}
                      </p>
                      <p className="text-[12px] text-[#8da6ff] mt-1">
                        <strong className="text-[var(--text)]">Recommended Change:</strong> {rec.proposed_recommendation}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {(['open', 'drafted', 'approved', 'dismissed'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => handleRecStatusChange(rec.id, st)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] border capitalize transition-colors ${
                            rec.status === st
                              ? 'border-[rgba(82,120,255,0.45)] bg-[rgba(82,120,255,0.16)] text-[var(--text)] font-semibold'
                              : 'border-[var(--line)] bg-[var(--glass)] text-[var(--muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* TAB 3: COPY OPTIMIZER & SIDE-BY-SIDE DIFF */}
          {activeTab === 'optimizer' && (
            <div className="flex flex-col gap-4">
              <div className="glass-card p-4 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                <label className="text-[11.5px] text-[var(--muted)]">
                  Target Audience (Required)
                  <input
                    value={audience}
                    onChange={(e) => setAudience(e.target.value)}
                    placeholder="High-intent B2B buyers"
                    className="mt-1 w-full h-9 px-3 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                  />
                </label>
                <label className="text-[11.5px] text-[var(--muted)]">
                  Single Core Offer (Required)
                  <input
                    value={offer}
                    onChange={(e) => setOffer(e.target.value)}
                    placeholder="Free 3D scan / Guided demo"
                    className="mt-1 w-full h-9 px-3 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                  />
                </label>
                <label className="text-[11.5px] text-[var(--muted)]">
                  Copywriting Notes
                  <input
                    value={optimizerInstructions}
                    onChange={(e) => setOptimizerInstructions(e.target.value)}
                    placeholder="Optional angle or objections"
                    className="mt-1 w-full h-9 px-3 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12px] text-[var(--text)]"
                  />
                </label>
                <button
                  type="button"
                  disabled={optimizing}
                  onClick={handleGenerateOptimizedCopy}
                  className="h-9 rounded-lg rp-btn-primary text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <FigmaIcon name="spark" size={14} />
                  {optimizing ? 'Generating Copy...' : 'Generate Optimized Copy'}
                </button>
              </div>

              {/* Side-by-Side Diff Workspace */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="glass-card p-4 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-[13px] font-semibold text-[var(--text)]">Original Page Copy (Baseline)</h4>
                    <span className="text-[11px] text-[var(--muted-2)]">Paste or compare live text</span>
                  </div>
                  <textarea
                    rows={15}
                    value={originalCopy}
                    onChange={(e) => setOriginalCopy(e.target.value)}
                    placeholder="Paste current landing page copy to compare side-by-side..."
                    className="w-full p-3 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-[12.5px] font-mono text-[var(--muted)] leading-relaxed"
                  />
                </div>

                <div className="glass-card p-4 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <input
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      className="text-[13px] font-semibold text-[var(--text)] bg-transparent border-b border-[var(--line)] focus:outline-none min-w-[200px]"
                    />
                    <span className="text-[11px] text-[#4ade80]">
                      Editable Draft {activeDraftId ? `(${versions.length || 1} versions)` : '(Preview)'}
                    </span>
                  </div>
                  <textarea
                    rows={15}
                    value={proposedCopy}
                    onChange={(e) => setProposedCopy(e.target.value)}
                    placeholder="Proposed conversion copy with explicit {{testimonial}} / {{price}} placeholders..."
                    className="w-full p-3 rounded-lg bg-[var(--surface)] border border-[rgba(82,120,255,0.28)] text-[12.5px] font-mono text-[var(--text)] leading-relaxed"
                  />
                </div>
              </div>

              {/* Action Toolbar (Save Version, Approve, Export, Stage Checkpoint) */}
              <div className="glass-card p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={savingDraft || !activeDraftId}
                    onClick={() => handleSaveDraftRevision()}
                    className="px-3.5 py-2 rounded-lg rp-btn-secondary text-[12px] font-medium disabled:opacity-50"
                  >
                    Save Version
                  </button>
                  <button
                    type="button"
                    disabled={savingDraft || !activeDraftId}
                    onClick={() => handleSaveDraftRevision('approved')}
                    className="px-3.5 py-2 rounded-lg rp-btn-secondary text-[12px] font-medium disabled:opacity-50"
                  >
                    Approve Draft
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportCopy('md')}
                    className="px-3 py-2 rounded-lg rp-btn-secondary text-[12px]"
                  >
                    Export .MD
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportCopy('json')}
                    className="px-3 py-2 rounded-lg rp-btn-secondary text-[12px]"
                  >
                    Export .JSON
                  </button>
                </div>

                <button
                  type="button"
                  disabled={stagingCheckpoint}
                  onClick={handleStageCheckpointAndAutopilot}
                  className="px-4 py-2 rounded-lg rp-btn-primary text-[12px] font-semibold disabled:opacity-50"
                >
                  {stagingCheckpoint
                    ? 'Staging...'
                    : 'Stage in SEO Checkpoints + AutoPilot (Human Approval Required)'}
                </button>
              </div>

              {versions.length > 0 && (
                <div className="glass-card p-4">
                  <h4 className="text-[12.5px] font-semibold text-[var(--text)] mb-2">Version History</h4>
                  <div className="flex flex-wrap gap-2">
                    {versions.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => handleRestoreVersion(v.version_number)}
                        className="px-3 py-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[11.5px] text-[var(--muted)] hover:text-[var(--text)]"
                      >
                        v{v.version_number} · {v.change_note || 'Revision'} (Restore)
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {drafts.length > 0 && (
                <div className="glass-card p-4">
                  <h4 className="text-[12.5px] font-semibold text-[var(--text)] mb-2">Saved Optimization Drafts</h4>
                  <div className="flex flex-wrap gap-2">
                    {drafts.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => {
                          setActiveDraftId(d.id);
                          setDraftTitle(d.title);
                          setProposedCopy(d.body);
                          setOriginalCopy(d.metadata_json?.originalCopySnapshot ?? '');
                          loadDraftVersions(d.id);
                        }}
                        className={`px-3 py-1.5 rounded-lg border text-[11.5px] ${
                          activeDraftId === d.id
                            ? 'border-[rgba(82,120,255,0.45)] bg-[rgba(82,120,255,0.14)] text-[var(--text)]'
                            : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)]'
                        }`}
                      >
                        {d.title} (v{d.current_version})
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: AUDIT HISTORY */}
          {activeTab === 'history' && (
            <div className="glass-card overflow-hidden">
              {audits.length === 0 ? (
                <div className="p-5">
                  <EmptyStateCard
                    title="No audit history"
                    description="Run your first 19-dimension landing page audit to build a historical score log."
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--line)] text-[10px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                        <th className="py-2.5 px-4">Page URL</th>
                        <th className="py-2.5 px-4">Goal / Traffic</th>
                        <th className="py-2.5 px-4">Layout</th>
                        <th className="py-2.5 px-4">Score</th>
                        <th className="py-2.5 px-4">Date</th>
                        <th className="py-2.5 px-4 text-right">Inspect</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line)] text-[12px]">
                      {audits.map((a) => (
                        <tr key={a.id} className="hover:bg-[var(--glass)]">
                          <td className="py-2.5 px-4 font-mono text-[var(--text)]">{a.page_url}</td>
                          <td className="py-2.5 px-4 text-[var(--muted)]">
                            {a.conversion_goal} · {a.traffic_source}
                          </td>
                          <td className="py-2.5 px-4 text-[#9bb0ff]">Layout {a.recommended_layout}</td>
                          <td className="py-2.5 px-4 tabular-nums font-semibold text-[var(--text)]">
                            {a.overall_score}/100
                          </td>
                          <td className="py-2.5 px-4 text-[var(--muted-2)]">{a.created_at.slice(0, 10)}</td>
                          <td className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedAuditId(a.id);
                                setActiveTab('audit');
                              }}
                              className="px-3 py-1 rounded border border-[var(--line)] text-[11px] text-[var(--text)]"
                            >
                              Open
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
