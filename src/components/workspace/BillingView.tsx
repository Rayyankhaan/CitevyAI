'use client';

import React, { useState } from 'react';
import { INITIAL_INVOICES, PLAN_TIERS } from '../../data/mockData';
import { Organization, PlanTier, PlanTierId } from '../../types/rankpilot';
import { FigmaIcon } from '../ui/FigmaPrimitives';

interface BillingViewProps {
  organization: Organization;
  websiteCount: number;
  onChangePlan: (plan: PlanTier) => void;
  onNotify: (msg: string) => void;
}

export const BillingView: React.FC<BillingViewProps> = ({
  organization,
  websiteCount,
  onChangePlan,
  onNotify,
}) => {
  const [confirmPlan, setConfirmPlan] = useState<PlanTier | null>(null);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');

  const promptPct = Math.min(100, Math.round((organization.promptsUsed / Math.max(1, organization.promptsLimit)) * 100));
  const crawlPct = Math.min(100, Math.round((organization.pagesCrawled / Math.max(1, organization.pagesLimit)) * 100));

  const formatPrice = (tier: PlanTier) => {
    if (tier.priceNumeric === 0) return '₹0';
    if (billingCycle === 'annual') {
      const discounted = Math.round(tier.priceNumeric * 0.8);
      return `₹${discounted.toLocaleString('en-IN')}`;
    }
    return tier.priceMonthly;
  };

  const handleDownloadInvoice = (invoiceId: string) => {
    onNotify(`Downloaded invoice ${invoiceId} (PDF summary).`);
  };

  return (
    <div className="max-w-[1370px] w-full mx-auto px-4 sm:px-7 py-6 sm:py-7 flex flex-col gap-5 page-enter">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted-2)]">
            <span>Manage</span>
            <FigmaIcon name="chevron" size={11} />
            <span>Billing &amp; Plan</span>
          </div>
          <h1 className="mt-1.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.035em] text-[var(--text)]">
            Billing &amp; Subscription
          </h1>
          <p className="mt-1 text-[13px] text-[var(--muted)]">
            Manage plan limits, tracked AI prompt quotas, payment method, and invoices for {organization.name}.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-[10px] border border-[var(--line)] bg-[var(--glass)] self-start">
          <button
            type="button"
            onClick={() => setBillingCycle('monthly')}
            className={`px-3 py-1.5 rounded-[7px] text-[12px] font-medium transition-colors ${
              billingCycle === 'monthly' ? 'bg-[#5278ff] text-white' : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            Monthly
          </button>
          <button
            type="button"
            onClick={() => setBillingCycle('annual')}
            className={`px-3 py-1.5 rounded-[7px] text-[12px] font-medium transition-colors ${
              billingCycle === 'annual' ? 'bg-[#5278ff] text-white' : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            Annual (Save 20%)
          </button>
        </div>
      </div>

      {/* Current Usage */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <div className="glass-card p-5 flex flex-col gap-2">
          <span className="text-[12px] text-[var(--muted)]">Active Plan</span>
          <div className="flex items-baseline justify-between">
            <span className="text-[20px] font-semibold text-[var(--text)]">{organization.planName}</span>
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

      {/* Plan Matrix */}
      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3 items-stretch">
        {PLAN_TIERS.map((tier) => {
          const isCurrent = organization.planId === (tier.id as PlanTierId);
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
                    {formatPrice(tier)}
                  </span>
                  {tier.priceNumeric > 0 && <span className="text-[11px] text-[var(--muted)]">/mo</span>}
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
                {isCurrent ? 'Active Plan' : `Switch to ${tier.name}`}
              </button>
            </article>
          );
        })}
      </section>

      {/* Payment & Invoices */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-4 glass-card p-5 flex flex-col gap-2.5">
          <h2 className="text-[15px] font-semibold text-[var(--text)]">Payment Method</h2>
          <p className="font-mono text-[13px] text-[var(--text)]">Visa •••• 4821</p>
          <p className="text-[12px] text-[var(--muted)]">Expires 09/2028 · Auto-renew enabled</p>
          <button
            type="button"
            onClick={() => onNotify('Billing portal opened (Stripe/Razorpay integration point).')}
            className="self-start mt-1 h-8 px-3.5 rounded-lg rp-btn-secondary text-[12px] font-medium"
          >
            Update Card
          </button>
        </div>

        <div className="lg:col-span-8 glass-card overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--line)] text-[10.5px] uppercase tracking-[0.08em] text-[var(--muted-2)]">
                <th className="px-4 py-3 font-medium">Invoice</th>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Plan</th>
                <th className="px-4 py-3 font-medium">Amount</th>
                <th className="px-4 py-3 font-medium">Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {INITIAL_INVOICES.map((inv) => (
                <tr key={inv.id} className="hover:bg-[var(--glass-hover)] transition-colors">
                  <td className="px-4 py-3 font-mono text-[12px] text-[var(--text)]">{inv.id}</td>
                  <td className="px-4 py-3 text-[12px] text-[var(--muted)]">{inv.date}</td>
                  <td className="px-4 py-3 text-[12px] text-[var(--text)]">{inv.plan}</td>
                  <td className="px-4 py-3 font-mono text-[12px] text-[var(--text)] tabular-nums">{inv.amount}</td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => handleDownloadInvoice(inv.id)}
                      className="text-[12px] font-medium text-[#8da6ff] hover:underline"
                    >
                      Download
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {confirmPlan && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(2,4,10,0.72)] backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--line-strong)] bg-[var(--elevated)] p-6 shadow-2xl flex flex-col gap-4">
            <h2 className="text-[16px] font-semibold text-[var(--text)]">
              Confirm switch to {confirmPlan.name}?
            </h2>
            <p className="text-[13px] text-[var(--muted)] leading-relaxed">
              Your workspace quota will update to {confirmPlan.limits.aiPrompts} tracked AI prompts and{' '}
              {confirmPlan.limits.websites} websites at {formatPrice(confirmPlan)}/mo.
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
                onClick={() => {
                  onChangePlan(confirmPlan);
                  setConfirmPlan(null);
                }}
                className="h-9 px-4 rounded-lg rp-btn-primary text-[12px] font-semibold"
              >
                Confirm Plan Change
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
