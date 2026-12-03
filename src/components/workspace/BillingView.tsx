'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { INITIAL_INVOICES, PLAN_TIERS } from '../../data/mockData';
import type { BillingOverviewPayload } from '../../server/billing/billingService';
import type {
  Organization,
  PlanTier,
  SubscriptionPlanConfig,
  UsageOverviewPayload,
} from '../../types/rankpilot';
import { FigmaIcon } from '../ui/FigmaPrimitives';

interface BillingViewProps {
  organization: Organization;
  websiteCount: number;
  isReadOnlySample?: boolean;
  onChangePlan: (plan: PlanTier) => void;
  onNotify: (msg: string) => void;
}

export const BillingView: React.FC<BillingViewProps> = ({
  organization,
  websiteCount,
  isReadOnlySample = false,
  onChangePlan,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<'plans' | 'overview' | 'history' | 'usage'>('plans');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [currency, setCurrency] = useState<'INR' | 'USD'>('INR');
  const [preferredProvider, setPreferredProvider] = useState<'razorpay' | 'stripe'>('razorpay');
  const [confirmPlan, setConfirmPlan] = useState<SubscriptionPlanConfig | null>(null);
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [statusError, setStatusError] = useState('');

  const [billingData, setBillingData] = useState<BillingOverviewPayload | null>(null);
  const [usageData, setUsageData] = useState<UsageOverviewPayload | null>(null);

  const loadAll = useCallback(async () => {
    if (isReadOnlySample || !organization.id) return;
    setLoading(true);
    setStatusError('');
    try {
      const [bRes, uRes] = await Promise.all([
        fetch(`/api/billing?organizationId=${encodeURIComponent(organization.id)}`),
        fetch(`/api/usage?organizationId=${encodeURIComponent(organization.id)}`),
      ]);
      if (bRes.ok) {
        setBillingData((await bRes.json()) as BillingOverviewPayload);
      }
      if (uRes.ok) {
        setUsageData((await uRes.json()) as UsageOverviewPayload);
      }
    } catch {
      setStatusError('Unable to load live billing and quota telemetry.');
    } finally {
      setLoading(false);
    }
  }, [isReadOnlySample, organization.id]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const plansToRender: SubscriptionPlanConfig[] = billingData?.plans ?? PLAN_TIERS.map((t) => ({
    id: t.id === 'business-pro' ? 'business_pro' : (t.id as SubscriptionPlanConfig['id']),
    uiId: t.id,
    name: t.name,
    tagline: '',
    audience: t.audience,
    monthlyPriceInr: t.priceNumeric,
    annualPriceInr: Math.round(t.priceNumeric * 12 * 0.8),
    monthlyPriceUsd: Math.round(t.priceNumeric / 55),
    annualPriceUsd: Math.round((t.priceNumeric / 55) * 12 * 0.8),
    trialDays: t.id === 'free' ? 0 : 14,
    gracePeriodDays: 7,
    highlighted: Boolean(t.highlighted),
    isActive: true,
    quotas: {
      websites: t.limits.websites,
      crawl_pages: t.id === 'free' ? 50 : t.id === 'starter' ? 500 : t.id === 'growth' ? 2500 : t.id === 'agency' ? 15000 : 50000,
      ai_prompts: t.limits.aiPrompts,
      ai_provider_calls: t.limits.aiPrompts * 4,
      content_generations: t.id === 'free' ? 10 : t.id === 'starter' ? 25 : t.id === 'growth' ? 100 : t.id === 'agency' ? 300 : 1000,
      competitors: 10,
      tracked_keywords: 250,
      reports: 20,
      api_requests: t.id === 'growth' ? 2500 : t.id === 'agency' ? 25000 : t.id === 'business-pro' ? 100000 : 0,
      team_members: 5,
      client_workspaces: t.id === 'agency' ? 15 : t.id === 'business-pro' ? 50 : 0,
      business_locations: 5,
      autopilot_executions: 50,
    },
    entitlements: {
      autoPilotCms: t.limits.autoPilotCms,
      whiteLabelReports: t.id === 'agency' || t.id === 'business-pro',
      developerApi: t.id !== 'free' && t.id !== 'starter',
      agencyMode: t.id === 'agency' || t.id === 'business-pro',
      scheduledReports: t.id !== 'free',
      overageAllowed: t.id !== 'free' && t.id !== 'starter',
    },
    features: t.features,
  }));

  const formatMonthlyEquivalent = (plan: SubscriptionPlanConfig) => {
    if (plan.id === 'free') return currency === 'INR' ? '₹0' : '$0';
    const raw =
      currency === 'INR'
        ? billingCycle === 'annual'
          ? Math.round(plan.annualPriceInr / 12)
          : plan.monthlyPriceInr
        : billingCycle === 'annual'
        ? Math.round(plan.annualPriceUsd / 12)
        : plan.monthlyPriceUsd;
    return currency === 'INR' ? `₹${raw.toLocaleString('en-IN')}` : `$${raw.toLocaleString('en-US')}`;
  };

  const handleConfirmPlanSwitch = async () => {
    if (!confirmPlan) return;
    if (isReadOnlySample) {
      const legacyTier = PLAN_TIERS.find((p) => p.id === confirmPlan.uiId);
      if (legacyTier) onChangePlan(legacyTier);
      setConfirmPlan(null);
      return;
    }

    setActionBusy(true);
    setStatusError('');
    try {
      if (confirmPlan.id === 'free') {
        const res = await fetch('/api/billing', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'switch_free', organizationId: organization.id }),
        });
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error || 'Failed switching to Free Audit plan.');
        onNotify('Switched subscription to Free Audit plan.');
        setConfirmPlan(null);
        await loadAll();
        return;
      }

      const res = await fetch('/api/billing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'start_checkout',
          organizationId: organization.id,
          planId: confirmPlan.id,
          billingCycle,
          currency,
          provider: preferredProvider,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        checkout?: { checkoutUrl?: string; orderId?: string; mode: string; keyId?: string };
      };
      if (!res.ok) {
        throw new Error(data.error || 'Checkout session could not be initialized.');
      }

      if (data.checkout?.checkoutUrl) {
        window.location.href = data.checkout.checkoutUrl;
        return;
      }
      if (data.checkout?.orderId) {
        onNotify(`Razorpay order ${data.checkout.orderId} initialized cleanly. Complete verified capture in payment popup/webhook.`);
      }
      setConfirmPlan(null);
      await loadAll();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Billing checkout failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleCancelSubscription = async () => {
    if (isReadOnlySample) {
      onNotify('Sample Preview: Sign in to manage real subscription billing.');
      return;
    }
    setActionBusy(true);
    const res = await fetch('/api/billing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'cancel_subscription', organizationId: organization.id }),
    });
    setActionBusy(false);
    if (res.ok) {
      onNotify('Cancellation scheduled at end of current billing period.');
      await loadAll();
    }
  };

  const handleOveragePolicyChange = async (policy: 'block' | 'soft_warn' | 'allow_overage') => {
    if (isReadOnlySample) return;
    const res = await fetch('/api/usage', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ organizationId: organization.id, overagePolicy: policy }),
    });
    if (res.ok) {
      onNotify(`Updated quota overage policy to "${policy}".`);
      await loadAll();
    }
  };

  const sub = billingData?.subscription;
  const promptPct = Math.min(100, Math.round((organization.promptsUsed / Math.max(1, organization.promptsLimit)) * 100));
  const crawlPct = Math.min(100, Math.round((organization.pagesCrawled / Math.max(1, organization.pagesLimit)) * 100));

  return (
    <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
            <span>Manage</span>
            <FigmaIcon name="chevron" size={11} />
            <span>Billing, Plans &amp; Usage</span>
          </div>
          <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
            Commercial Billing &amp; Quota Metering
          </h1>
          <p className="mt-1 text-[13px] text-[var(--muted)]">
            Subscription plans, Razorpay/Stripe checkout, payment history, and 13-metric monthly quota controls for {organization.name}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-[10px] border border-[var(--line)] bg-[var(--glass)]">
            {(['INR', 'USD'] as const).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCurrency(c)}
                className={`px-2.5 py-1 rounded-[7px] text-[11.5px] font-semibold ${
                  currency === c ? 'bg-[#5278ff] text-white' : 'text-[var(--muted)]'
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-1 rounded-[10px] border border-[var(--line)] bg-[var(--glass)]">
            <button
              type="button"
              onClick={() => setBillingCycle('monthly')}
              className={`px-3 py-1 rounded-[7px] text-[12px] font-medium ${
                billingCycle === 'monthly' ? 'bg-[#5278ff] text-white' : 'text-[var(--muted)]'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('annual')}
              className={`px-3 py-1 rounded-[7px] text-[12px] font-medium ${
                billingCycle === 'annual' ? 'bg-[#5278ff] text-white' : 'text-[var(--muted)]'
              }`}
            >
              Annual (-20%)
            </button>
          </div>
        </div>
      </div>

      {/* Sub-navigation across 4 Billing/Quota Screens */}
      <div className="flex flex-wrap gap-1 p-1 rounded-[10px] border border-[var(--line)] bg-[var(--glass)] w-fit">
        {[
          { id: 'plans', label: 'Pricing & Plans' },
          { id: 'overview', label: 'Subscription Overview' },
          { id: 'history', label: 'Billing & Payment History' },
          { id: 'usage', label: 'Usage & Quotas (13 Metrics)' },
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

      {statusError && (
        <div className="rounded-xl border border-[rgba(239,68,68,0.3)] bg-[rgba(239,68,68,0.08)] px-4 py-3 text-[12.5px] text-[#fca5a5]">
          {statusError}
        </div>
      )}

      {sub?.status === 'past_due' && (
        <div className="rounded-xl border border-[rgba(245,158,11,0.35)] bg-[rgba(245,158,11,0.1)] px-4 py-3 text-[12.5px] text-[#fbbf24]">
          <strong>Payment Past Due — Grace Period Active:</strong> Your websites and AutoPilot history remain safely intact. Update your payment method before{' '}
          {sub.gracePeriodEndsAt ? sub.gracePeriodEndsAt.slice(0, 10) : 'grace expiry'} to retain paid quotas.
        </div>
      )}

      {/* Top KPI Strip */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <div className="glass-card p-5 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-[var(--muted)]">Active Plan</span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-[rgba(82,120,255,0.14)] text-[#9bb0ff]">
              {sub?.status ?? 'active'}
            </span>
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-[20px] font-semibold text-[var(--text)]">{sub?.planName ?? organization.planName}</span>
            <span className="font-mono text-[13px] font-semibold text-[#8da6ff] tabular-nums">{organization.planPrice}</span>
          </div>
          <span className="text-[12px] text-[var(--muted-2)] tabular-nums">
            {websiteCount} active website(s) connected
          </span>
        </div>

        <div className="glass-card p-5 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-[var(--muted)]">Tracked AI Prompts</span>
            <span className="font-mono text-[12px] text-[var(--text)] tabular-nums">
              {organization.promptsUsed} / {organization.promptsLimit}
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-[var(--line)] overflow-hidden">
            <div className="h-full rounded-full bg-[#8b5cf6]" style={{ width: `${promptPct}%` }} />
          </div>
          <span className="text-[12px] text-[var(--muted-2)]">{promptPct}% of monthly prompt quota</span>
        </div>

        <div className="glass-card p-5 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-[var(--muted)]">Pages Crawled (30d)</span>
            <span className="font-mono text-[12px] text-[var(--text)] tabular-nums">
              {organization.pagesCrawled.toLocaleString()} / {organization.pagesLimit.toLocaleString()}
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-[var(--line)] overflow-hidden">
            <div className="h-full rounded-full bg-[#5278ff]" style={{ width: `${crawlPct}%` }} />
          </div>
          <span className="text-[12px] text-[var(--muted-2)]">{crawlPct}% of crawl capacity</span>
        </div>
      </section>

      {/* TAB 1: Pricing & Plans */}
      {activeTab === 'plans' && (
        <>
          {!isReadOnlySample && (
            <div className="glass-card p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="text-[12px] text-[var(--muted)]">
                Payment Gateway Readiness:{' '}
                <span className="text-[var(--text)] font-medium">
                  Razorpay ({billingData?.providers.razorpayConfigured ? 'Configured' : 'Unconfigured'}) · Stripe ({billingData?.providers.stripeConfigured ? 'Configured' : 'Unconfigured'})
                </span>
              </div>
              <div className="flex items-center gap-2 text-[12px]">
                <span className="text-[var(--muted)]">Preferred Gateway:</span>
                <select
                  value={preferredProvider}
                  onChange={(e) => setPreferredProvider(e.target.value as 'razorpay' | 'stripe')}
                  className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[var(--text)]"
                >
                  <option value="razorpay">Razorpay (INR / UPI / Cards)</option>
                  <option value="stripe">Stripe (Global Cards)</option>
                </select>
              </div>
            </div>
          )}

          <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3 items-stretch">
            {plansToRender.map((tier) => {
              const isCurrent = organization.planId === tier.uiId;
              return (
                <article
                  key={tier.id}
                  className={`glass-card p-5 flex flex-col justify-between gap-4 h-full ${
                    tier.highlighted
                      ? 'border-[#5278ff] shadow-[0_0_38px_rgba(82,120,255,0.1)] bg-[rgba(82,120,255,0.06)]'
                      : ''
                  }`}
                >
                  <div className="flex flex-col gap-2.5">
                    <div className="flex items-center justify-between gap-1.5">
                      <h2 className="text-[15px] font-semibold text-[var(--text)]">{tier.name}</h2>
                      {isCurrent && (
                        <span className="px-2 py-0.5 rounded-full bg-[rgba(34,197,94,0.14)] text-[#4ade80] text-[10px] font-semibold">
                          Current
                        </span>
                      )}
                    </div>
                    <div className="flex items-baseline gap-1">
                      <span className="text-[26px] font-semibold tracking-[-0.04em] text-[var(--text)] tabular-nums">
                        {formatMonthlyEquivalent(tier)}
                      </span>
                      {tier.id !== 'free' && <span className="text-[11px] text-[var(--muted)]">/mo</span>}
                    </div>
                    <p className="text-[12px] text-[var(--muted)] leading-relaxed">{tier.audience}</p>
                    <ul className="flex flex-col gap-1.5 pt-3 border-t border-[var(--line)] text-[11.5px] text-[var(--muted)]">
                      {tier.features.map((f) => (
                        <li key={f} className="flex items-start gap-1.5">
                          <FigmaIcon name="check" size={13} className="text-[#4ade80] mt-0.5 shrink-0" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    disabled={isCurrent}
                    onClick={() => setConfirmPlan(tier)}
                    className={`w-full h-9 rounded-lg text-[12px] font-semibold whitespace-nowrap ${
                      isCurrent
                        ? 'bg-[var(--glass)] border border-[var(--line)] text-[var(--muted-2)] cursor-default'
                        : tier.highlighted
                        ? 'rp-btn-primary'
                        : 'rp-btn-secondary'
                    }`}
                  >
                    {isCurrent ? 'Active Plan' : `Select ${tier.name}`}
                  </button>
                </article>
              );
            })}
          </section>
        </>
      )}

      {/* TAB 2: Subscription Overview */}
      {activeTab === 'overview' && (
        <section className="glass-card p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="flex flex-col gap-3">
            <h2 className="text-[16px] font-semibold text-[var(--text)]">Subscription Lifecycle</h2>
            <dl className="grid grid-cols-2 gap-y-2.5 text-[12.5px]">
              <dt className="text-[var(--muted)]">Current Plan</dt>
              <dd className="font-semibold text-[var(--text)]">{sub?.planName ?? organization.planName}</dd>
              <dt className="text-[var(--muted)]">Status</dt>
              <dd className="font-mono text-[#8da6ff] uppercase">{sub?.status ?? 'active'}</dd>
              <dt className="text-[var(--muted)]">Billing Cycle</dt>
              <dd className="text-[var(--text)] capitalize">{sub?.billingCycle ?? billingCycle}</dd>
              <dt className="text-[var(--muted)]">Payment Provider</dt>
              <dd className="text-[var(--text)] uppercase">{sub?.provider ?? 'none'}</dd>
              <dt className="text-[var(--muted)]">Period End</dt>
              <dd className="font-mono text-[var(--text)]">
                {sub?.currentPeriodEnd ? sub.currentPeriodEnd.slice(0, 10) : 'Free Baseline'}
              </dd>
              <dt className="text-[var(--muted)]">Auto-Renewal</dt>
              <dd className="text-[var(--text)]">
                {sub?.cancelAtPeriodEnd ? 'Cancels at period end' : 'Active'}
              </dd>
            </dl>
          </div>

          <div className="flex flex-col justify-between gap-4 border-t md:border-t-0 md:border-l border-[var(--line)] pt-4 md:pt-0 md:pl-6">
            <div>
              <h3 className="text-[14px] font-semibold text-[var(--text)]">Billing Actions</h3>
              <p className="text-[12.5px] text-[var(--muted)] mt-1">
                Paid upgrades activate only after server-side Razorpay or Stripe signature verification. Canceling preserves all crawls, drafts, and websites safely.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('plans')}
                className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold"
              >
                Change Plan
              </button>
              <button
                type="button"
                disabled={actionBusy || sub?.planId === 'free'}
                onClick={handleCancelSubscription}
                className="h-9 px-4 rounded-lg rp-btn-secondary text-[12px] font-semibold disabled:opacity-50"
              >
                Cancel at Period End
              </button>
            </div>
          </div>
        </section>
      )}

      {/* TAB 3: Billing & Payment History */}
      {activeTab === 'history' && (
        <section className="flex flex-col gap-4">
          <div className="glass-card overflow-x-auto">
            <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between">
              <h2 className="text-[14px] font-semibold text-[var(--text)]">Invoices &amp; Receipts</h2>
              {isReadOnlySample && (
                <span className="text-[11px] text-[#fbbf24]">Sample Preview Invoices</span>
              )}
            </div>
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                  <th className="px-4 py-3 font-medium">Invoice</th>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Plan</th>
                  <th className="px-4 py-3 font-medium">Amount</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {isReadOnlySample ? (
                  INITIAL_INVOICES.map((inv) => (
                    <tr key={inv.id} className="hover:bg-[var(--glass-hover)]">
                      <td className="px-4 py-3 font-mono text-[12px] text-[var(--text)]">{inv.id}</td>
                      <td className="px-4 py-3 text-[12px] text-[var(--muted)]">{inv.date}</td>
                      <td className="px-4 py-3 text-[12px] text-[var(--text)]">{inv.plan}</td>
                      <td className="px-4 py-3 font-mono text-[12px] text-[var(--text)] tabular-nums">{inv.amount}</td>
                      <td className="px-4 py-3 text-[12px] text-[#4ade80]">{inv.status}</td>
                    </tr>
                  ))
                ) : (billingData?.invoices.length ?? 0) === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-[12.5px] text-[var(--muted)]">
                      No verified payment invoices recorded yet for this organization.
                    </td>
                  </tr>
                ) : (
                  billingData!.invoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-[var(--glass-hover)]">
                      <td className="px-4 py-3 font-mono text-[12px] text-[var(--text)]">{inv.invoice_number}</td>
                      <td className="px-4 py-3 text-[12px] text-[var(--muted)]">{inv.issued_at.slice(0, 10)}</td>
                      <td className="px-4 py-3 text-[12px] text-[var(--text)] capitalize">{inv.plan_id.replace('_', ' ')}</td>
                      <td className="px-4 py-3 font-mono text-[12px] text-[var(--text)] tabular-nums">
                        {inv.currency} {(inv.amount_cents / 100).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-[12px] text-[#4ade80] uppercase">{inv.status}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {!isReadOnlySample && (
            <div className="glass-card overflow-x-auto">
              <div className="px-4 py-3 border-b border-[var(--line)]">
                <h2 className="text-[14px] font-semibold text-[var(--text)]">Payment Transactions Ledger</h2>
              </div>
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                    <th className="px-4 py-3 font-medium">Provider</th>
                    <th className="px-4 py-3 font-medium">Plan</th>
                    <th className="px-4 py-3 font-medium">Amount</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {(billingData?.transactions.length ?? 0) === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-[12.5px] text-[var(--muted)]">
                        No checkout transactions initiated yet.
                      </td>
                    </tr>
                  ) : (
                    billingData!.transactions.map((tx) => (
                      <tr key={tx.id}>
                        <td className="px-4 py-3 text-[12px] uppercase text-[var(--text)]">{tx.provider}</td>
                        <td className="px-4 py-3 text-[12px] text-[var(--text)]">{tx.plan_id} ({tx.billing_cycle})</td>
                        <td className="px-4 py-3 font-mono text-[12px] text-[var(--text)]">{tx.currency} {(tx.amount_minor / 100).toLocaleString()}</td>
                        <td className="px-4 py-3 text-[12px] text-[#8da6ff] uppercase">{tx.status}</td>
                        <td className="px-4 py-3 text-[12px] text-[var(--muted)]">{tx.created_at.slice(0, 16).replace('T', ' ')}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* TAB 4: Usage & Quotas (All 13 Metrics) */}
      {activeTab === 'usage' && (
        <section className="flex flex-col gap-4">
          <div className="glass-card p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[14px] font-semibold text-[var(--text)]">
                Monthly Quota Metering ({usageData?.periodMonth ?? new Date().toISOString().slice(0, 7)})
              </h2>
              <p className="text-[12px] text-[var(--muted)]">
                All 13 resource quotas reset monthly in UTC and enforce atomic concurrency-safe limits.
              </p>
            </div>
            {!isReadOnlySample && (
              <div className="flex items-center gap-2 text-[12px]">
                <span className="text-[var(--muted)]">Overage policy:</span>
                <select
                  value={usageData?.overagePolicy ?? 'block'}
                  onChange={(e) => handleOveragePolicyChange(e.target.value as 'block' | 'soft_warn' | 'allow_overage')}
                  className="h-8 px-2.5 rounded-lg border border-[var(--line)] bg-[var(--elevated)] text-[var(--text)]"
                >
                  <option value="block">Hard Block at Limit</option>
                  <option value="soft_warn">Soft Warn</option>
                  <option value="allow_overage">Track Pay-As-You-Go Overage</option>
                </select>
              </div>
            )}
          </div>

          {loading ? (
            <div className="glass-card p-6 text-center text-[13px] text-[var(--muted)]">Loading usage telemetry...</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {(usageData?.metrics ?? []).map((m) => (
                <article key={m.metric} className="glass-card p-4 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-medium text-[var(--text)]">{m.label}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                        m.status === 'exceeded'
                          ? 'bg-[rgba(239,68,68,0.14)] text-[#fca5a5]'
                          : m.status === 'warning'
                          ? 'bg-[rgba(245,158,11,0.14)] text-[#fbbf24]'
                          : 'bg-[rgba(34,197,94,0.14)] text-[#4ade80]'
                      }`}
                    >
                      {m.status}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between font-mono text-[12px] tabular-nums">
                    <span className="text-[var(--text)]">{m.used.toLocaleString()} used</span>
                    <span className="text-[var(--muted)]">Limit: {m.limit.toLocaleString()}</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[var(--line)] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        m.status === 'exceeded' ? 'bg-[#ef4444]' : m.status === 'warning' ? 'bg-[#f59e0b]' : 'bg-[#5278ff]'
                      }`}
                      style={{ width: `${Math.min(100, m.percent)}%` }}
                    />
                  </div>
                  {m.overageUsed > 0 && (
                    <span className="text-[11px] text-[#fbbf24] tabular-nums">
                      Overage recorded: +{m.overageUsed.toLocaleString()}
                    </span>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {confirmPlan && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(2,4,10,0.72)] backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--line-strong)] bg-[var(--elevated)] p-6 shadow-2xl flex flex-col gap-4">
            <h2 className="text-[16px] font-semibold text-[var(--text)]">
              {confirmPlan.id === 'free' ? 'Switch to Free Audit?' : `Upgrade to ${confirmPlan.name} (${preferredProvider.toUpperCase()})`}
            </h2>
            <p className="text-[13px] text-[var(--muted)] leading-relaxed">
              Quotas: {confirmPlan.quotas.crawl_pages.toLocaleString()} crawled pages/mo, {confirmPlan.quotas.ai_prompts} AI prompts,{' '}
              {confirmPlan.quotas.websites} websites at {formatMonthlyEquivalent(confirmPlan)}/mo ({billingCycle}).
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmPlan(null)}
                className="h-9 px-3.5 rounded-lg rp-btn-secondary text-[12px] font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={handleConfirmPlanSwitch}
                className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold disabled:opacity-50"
              >
                {actionBusy ? 'Processing...' : confirmPlan.id === 'free' ? 'Confirm Switch' : 'Proceed to Verified Checkout'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
