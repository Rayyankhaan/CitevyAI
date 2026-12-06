import type { SupabaseClient } from '@supabase/supabase-js';
import { getEnvDiagnostics } from '@/src/lib/env';
import {
  createRazorpayOrder,
  createStripeCheckoutSession,
  createStripePortalSession,
  selectConfiguredPaymentProvider,
  verifyRazorpayCheckoutSignature,
  verifyRazorpayWebhookSignature,
  verifyStripeWebhookSignature,
  type PaymentProviderId,
} from '@/src/server/billing/paymentProviders';
import {
  getPlanChargeMinorUnits,
  loadPlanCatalog,
  normalizeDbPlanId,
  resolvePlanFromCatalog,
  toUiPlanId,
} from '@/src/server/billing/plansAndEntitlements';
import { serverLog } from '@/src/server/logger';
import type {
  PaymentTransactionItem,
  SubscriptionOverview,
  SubscriptionPlanConfig,
} from '@/src/types/rankpilot';

export interface BillingOverviewPayload {
  plans: SubscriptionPlanConfig[];
  subscription: SubscriptionOverview;
  transactions: PaymentTransactionItem[];
  invoices: Array<{
    id: string;
    invoice_number: string;
    amount_cents: number;
    currency: string;
    plan_id: string;
    billing_cycle: string | null;
    status: string;
    issued_at: string;
  }>;
  providers: {
    razorpayConfigured: boolean;
    stripeConfigured: boolean;
  };
}

export async function getBillingOverview(params: {
  supabase: SupabaseClient;
  organizationId: string;
}): Promise<BillingOverviewPayload> {
  const [plans, { data: orgRow }, { data: subRow }, { data: txRows }, { data: invRows }] = await Promise.all([
    loadPlanCatalog(params.supabase),
    params.supabase
      .from('organizations')
      .select('id, name, plan_id')
      .eq('id', params.organizationId)
      .maybeSingle(),
    params.supabase
      .from('subscriptions')
      .select('*')
      .eq('organization_id', params.organizationId)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    params.supabase
      .from('payment_transactions')
      .select('id, provider, plan_id, billing_cycle, amount_minor, currency, status, failure_reason, verified_at, created_at')
      .eq('organization_id', params.organizationId)
      .order('created_at', { ascending: false })
      .limit(20),
    params.supabase
      .from('invoices')
      .select('id, invoice_number, amount_inr, plan_name, currency, billing_cycle, status, issued_at, metadata_json')
      .eq('organization_id', params.organizationId)
      .order('issued_at', { ascending: false })
      .limit(20),
  ]);

  const activeDbPlanId = normalizeDbPlanId(String(subRow?.plan_id ?? orgRow?.plan_id ?? 'free'));
  const plan = resolvePlanFromCatalog(plans, activeDbPlanId);
  const diag = getEnvDiagnostics();

  const subscription: SubscriptionOverview = {
    id: subRow?.id ? String(subRow.id) : undefined,
    organizationId: params.organizationId,
    planId: plan.id,
    uiPlanId: toUiPlanId(plan.id),
    planName: plan.name,
    status: ((subRow?.status as string) ?? 'active') as SubscriptionOverview['status'],
    billingCycle: ((subRow?.billing_cycle as string) ?? 'monthly') as SubscriptionOverview['billingCycle'],
    currency: ((subRow?.currency as string) ?? 'INR') as SubscriptionOverview['currency'],
    provider: ((subRow?.provider as string) ?? 'none') as SubscriptionOverview['provider'],
    currentPeriodStart: subRow?.current_period_start ? String(subRow.current_period_start) : null,
    currentPeriodEnd: subRow?.current_period_end ? String(subRow.current_period_end) : null,
    trialEndsAt: subRow?.trial_ends_at ? String(subRow.trial_ends_at) : null,
    gracePeriodEndsAt: subRow?.grace_period_ends_at ? String(subRow.grace_period_ends_at) : null,
    pastDueSince: subRow?.past_due_since ? String(subRow.past_due_since) : null,
    cancelAtPeriodEnd: Boolean(subRow?.cancel_at_period_end ?? false),
    canceledAt: subRow?.canceled_at ? String(subRow.canceled_at) : null,
    lastPaymentError: subRow?.last_payment_error ? String(subRow.last_payment_error) : null,
  };

  const invoices: BillingOverviewPayload['invoices'] = (invRows ?? []).map((inv) => {
    const meta = (inv.metadata_json ?? {}) as { plan_id?: string; amount_minor?: number };
    return {
      id: String(inv.id),
      invoice_number: String(inv.invoice_number ?? ''),
      amount_cents:
        typeof meta.amount_minor === 'number'
          ? meta.amount_minor
          : Number(inv.amount_inr ?? 0) * 100,
      currency: String(inv.currency ?? 'INR'),
      plan_id:
        typeof meta.plan_id === 'string'
          ? meta.plan_id
          : String(inv.plan_name ?? 'free'),
      billing_cycle: String(inv.billing_cycle ?? 'monthly'),
      status: String(inv.status ?? 'paid'),
      issued_at: String(inv.issued_at ?? ''),
    };
  });

  return {
    plans,
    subscription,
    transactions: (txRows ?? []) as PaymentTransactionItem[],
    invoices,
    providers: {
      razorpayConfigured: diag.razorpayConfigured,
      stripeConfigured: diag.stripeConfigured,
    },
  };
}

export async function activateVerifiedSubscription(params: {
  db: SupabaseClient;
  organizationId: string;
  planId: string;
  billingCycle: 'monthly' | 'annual';
  currency: 'INR' | 'USD';
  provider: 'none' | 'razorpay' | 'stripe';
  amountMinor: number;
  providerSubscriptionId?: string | null;
  providerCustomerId?: string | null;
  providerInvoiceId?: string | null;
  isTrial?: boolean;
}) {
  const plans = await loadPlanCatalog(params.db);
  const plan = resolvePlanFromCatalog(plans, params.planId);
  const now = new Date();
  const periodDays = params.billingCycle === 'annual' ? 365 : 30;
  const periodEnd = new Date(now.getTime() + periodDays * 86_400_000);
  const trialEnd =
    params.isTrial && plan.trialDays > 0
      ? new Date(now.getTime() + plan.trialDays * 86_400_000).toISOString()
      : null;

  await params.db
    .from('organizations')
    .update({
      plan_id: plan.id,
      pages_limit: plan.quotas.crawl_pages,
      prompts_limit: plan.quotas.ai_prompts,
    })
    .eq('id', params.organizationId);

  const { data: existingSub } = await params.db
    .from('subscriptions')
    .select('id')
    .eq('organization_id', params.organizationId)
    .limit(1)
    .maybeSingle();

  const subPayload = {
    organization_id: params.organizationId,
    plan_id: plan.id,
    status: trialEnd ? 'trialing' : 'active',
    billing_cycle: params.billingCycle,
    currency: params.currency,
    provider: params.provider,
    payment_customer_id: params.providerCustomerId ?? null,
    provider_subscription_id: params.providerSubscriptionId ?? null,
    current_period_start: now.toISOString(),
    current_period_end: periodEnd.toISOString(),
    trial_ends_at: trialEnd,
    grace_period_ends_at: null,
    past_due_since: null,
    cancel_at_period_end: false,
    canceled_at: null,
    last_payment_error: null,
  };

  if (existingSub?.id) {
    await params.db.from('subscriptions').update(subPayload).eq('id', existingSub.id);
  } else {
    await params.db.from('subscriptions').insert(subPayload);
  }

  if (params.amountMinor > 0) {
    const invoiceNum = `INV-${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${Math.floor(
      1000 + Math.random() * 9000
    )}`;
    await params.db.from('invoices').insert({
      organization_id: params.organizationId,
      invoice_number: invoiceNum,
      amount_inr: Math.round(params.amountMinor / 100),
      plan_name: plan.name,
      currency: params.currency,
      provider: params.provider,
      provider_invoice_id: params.providerInvoiceId ?? null,
      billing_cycle: params.billingCycle,
      status: 'paid',
      period_start: now.toISOString(),
      period_end: periodEnd.toISOString(),
      issued_at: now.toISOString(),
      metadata_json: {
        plan_id: plan.id,
        amount_minor: params.amountMinor,
      },
    });
  }

  await params.db.from('notifications').insert({
    organization_id: params.organizationId,
    category: 'billing_event',
    severity: 'info',
    title: `Subscription updated to ${plan.name}`,
    subtitle: `Plan quotas updated (${plan.quotas.crawl_pages.toLocaleString()} pages/mo, ${plan.quotas.ai_prompts} AI prompts/mo).`,
    target_section: '/dashboard?section=billing',
  });
}

export async function initiatePaidCheckout(params: {
  adminClient: SupabaseClient;
  organizationId: string;
  userEmail: string;
  planId: string;
  billingCycle: 'monthly' | 'annual';
  currency: 'INR' | 'USD';
  preferredProvider?: PaymentProviderId;
  appOrigin: string;
}) {
  const plans = await loadPlanCatalog(params.adminClient);
  const plan = resolvePlanFromCatalog(plans, params.planId);
  if (plan.id === 'free') {
    throw new Error('Free plan does not require payment checkout.');
  }

  const selection = selectConfiguredPaymentProvider({
    preferred: params.preferredProvider,
    currency: params.currency,
  });
  if (!selection.configured) {
    return {
      ok: false as const,
      statusCode: 503,
      error: selection.reason,
    };
  }

  const amountMinor = getPlanChargeMinorUnits({
    plan,
    billingCycle: params.billingCycle,
    currency: params.currency,
  });

  const { data: txRow, error: txErr } = await params.adminClient
    .from('payment_transactions')
    .insert({
      organization_id: params.organizationId,
      provider: selection.provider,
      plan_id: plan.id,
      billing_cycle: params.billingCycle,
      amount_minor: amountMinor,
      currency: params.currency,
      status: 'created',
      metadata_json: { initiated_by_email: params.userEmail },
    })
    .select('id')
    .single();

  if (txErr || !txRow) {
    return { ok: false as const, statusCode: 500, error: 'Unable to create pending payment transaction.' };
  }

  const checkoutInput = {
    organizationId: params.organizationId,
    planId: plan.id,
    planName: plan.name,
    billingCycle: params.billingCycle,
    amountMinor,
    currency: params.currency,
    customerEmail: params.userEmail,
    successUrl: `${params.appOrigin}/dashboard?section=billing&checkout=success`,
    cancelUrl: `${params.appOrigin}/dashboard?section=billing&checkout=canceled`,
    transactionId: txRow.id,
  };

  const session =
    selection.provider === 'razorpay'
      ? await createRazorpayOrder(checkoutInput)
      : await createStripeCheckoutSession(checkoutInput);

  await params.adminClient
    .from('payment_transactions')
    .update({
      status: 'pending',
      provider_order_id: session.orderId ?? null,
      provider_session_id: session.sessionId ?? null,
    })
    .eq('id', txRow.id);

  return {
    ok: true as const,
    transactionId: txRow.id,
    checkout: session,
  };
}

export async function verifyAndCaptureRazorpayCheckout(params: {
  adminClient: SupabaseClient;
  organizationId: string;
  orderId: string;
  paymentId: string;
  signature: string;
}) {
  const valid = verifyRazorpayCheckoutSignature({
    orderId: params.orderId,
    paymentId: params.paymentId,
    signature: params.signature,
  });
  if (!valid) {
    return { ok: false as const, statusCode: 400, error: 'Invalid Razorpay payment signature.' };
  }

  const { data: tx } = await params.adminClient
    .from('payment_transactions')
    .select('*')
    .eq('organization_id', params.organizationId)
    .eq('provider', 'razorpay')
    .eq('provider_order_id', params.orderId)
    .maybeSingle();

  if (!tx) {
    return { ok: false as const, statusCode: 404, error: 'Matching Razorpay order transaction not found.' };
  }

  if (tx.status === 'succeeded') {
    return { ok: true as const, alreadyVerified: true, planId: tx.plan_id };
  }

  await params.adminClient
    .from('payment_transactions')
    .update({
      status: 'succeeded',
      provider_payment_id: params.paymentId,
      verified_at: new Date().toISOString(),
    })
    .eq('id', tx.id);

  await activateVerifiedSubscription({
    db: params.adminClient,
    organizationId: params.organizationId,
    planId: tx.plan_id,
    billingCycle: tx.billing_cycle,
    currency: (tx.currency as 'INR' | 'USD') ?? 'INR',
    provider: 'razorpay',
    amountMinor: Number(tx.amount_minor ?? 0),
    providerInvoiceId: params.paymentId,
  });

  return { ok: true as const, alreadyVerified: false, planId: tx.plan_id };
}

export async function openStripePortalForOrg(params: {
  adminClient: SupabaseClient;
  organizationId: string;
  returnUrl: string;
}) {
  const { data: cust } = await params.adminClient
    .from('payment_customers')
    .select('provider_customer_id')
    .eq('organization_id', params.organizationId)
    .eq('provider', 'stripe')
    .maybeSingle();

  if (!cust?.provider_customer_id) {
    return {
      ok: false as const,
      statusCode: 404,
      error: 'No Stripe customer record exists for this organization yet.',
    };
  }

  const portal = await createStripePortalSession({
    customerId: cust.provider_customer_id,
    returnUrl: params.returnUrl,
  });
  return { ok: true as const, url: portal.url };
}

export async function handlePaymentWebhook(params: {
  adminClient: SupabaseClient;
  provider: PaymentProviderId;
  rawBody: string;
  signatureHeader: string;
  webhookSecretOverride?: string;
}): Promise<{ ok: boolean; statusCode: number; duplicate?: boolean; message: string }> {
  // 1. Strict signature check before touching any business state
  if (params.provider === 'razorpay') {
    const valid = verifyRazorpayWebhookSignature({
      rawBody: params.rawBody,
      signature: params.signatureHeader,
      webhookSecret: params.webhookSecretOverride,
    });
    if (!valid) {
      return { ok: false, statusCode: 401, message: 'Invalid Razorpay webhook signature.' };
    }
  } else {
    const check = verifyStripeWebhookSignature({
      rawBody: params.rawBody,
      signatureHeader: params.signatureHeader,
      webhookSecret: params.webhookSecretOverride,
    });
    if (!check.valid) {
      return { ok: false, statusCode: 401, message: check.reason ?? 'Invalid Stripe webhook signature.' };
    }
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(params.rawBody) as Record<string, unknown>;
  } catch {
    return { ok: false, statusCode: 400, message: 'Malformed JSON webhook body.' };
  }

  const eventId =
    String(
      payload.id ??
        (payload.payload as Record<string, Record<string, Record<string, unknown>>> | undefined)?.payment?.entity?.id ??
        ''
    ).trim() || `evt_${Date.now()}`;
  const eventType = String(payload.event ?? payload.type ?? 'unknown');

  // 2. Idempotent deduplication check via unique (provider, provider_event_id)
  const { error: dedupeErr } = await params.adminClient.from('payment_webhook_events').insert({
    provider: params.provider,
    provider_event_id: eventId,
    event_type: eventType,
    signature_verified: true,
    processing_status: 'received',
    payload_json: payload,
  });

  if (dedupeErr) {
    if (dedupeErr.code === '23505') {
      return { ok: true, statusCode: 200, duplicate: true, message: 'Duplicate webhook event ignored idempotently.' };
    }
    return { ok: false, statusCode: 500, message: 'Failed recording webhook event.' };
  }

  try {
    const extracted = extractWebhookContext(params.provider, eventType, payload);
    if (extracted.organizationId) {
      await params.adminClient
        .from('payment_webhook_events')
        .update({ organization_id: extracted.organizationId })
        .eq('provider', params.provider)
        .eq('provider_event_id', eventId);

      if (extracted.kind === 'payment_succeeded' && extracted.planId) {
        await activateVerifiedSubscription({
          db: params.adminClient,
          organizationId: extracted.organizationId,
          planId: extracted.planId,
          billingCycle: extracted.billingCycle ?? 'monthly',
          currency: extracted.currency ?? 'INR',
          provider: params.provider,
          amountMinor: extracted.amountMinor ?? 0,
          providerCustomerId: extracted.customerId,
          providerSubscriptionId: extracted.subscriptionId,
          providerInvoiceId: extracted.paymentOrInvoiceId,
        });
        if (extracted.customerId && params.provider === 'stripe') {
          await params.adminClient.from('payment_customers').upsert(
            {
              organization_id: extracted.organizationId,
              provider: 'stripe',
              provider_customer_id: extracted.customerId,
            },
            { onConflict: 'organization_id,provider' }
          );
        }
      } else if (extracted.kind === 'payment_failed') {
        const plans = await loadPlanCatalog(params.adminClient);
        const { data: sub } = await params.adminClient
          .from('subscriptions')
          .select('id, plan_id')
          .eq('organization_id', extracted.organizationId)
          .limit(1)
          .maybeSingle();
        const plan = resolvePlanFromCatalog(plans, sub?.plan_id);
        const now = new Date();
        const graceEnds = new Date(now.getTime() + plan.gracePeriodDays * 86_400_000).toISOString();

        // Non-destructive past_due grace period: NEVER alters user websites or AutoPilot state
        await params.adminClient
          .from('subscriptions')
          .update({
            status: 'past_due',
            past_due_since: now.toISOString(),
            grace_period_ends_at: graceEnds,
            last_payment_error: extracted.failureReason ?? 'Payment attempt failed.',
          })
          .eq('organization_id', extracted.organizationId);

        await params.adminClient.from('notifications').insert({
          organization_id: extracted.organizationId,
          category: 'payment_failure',
          severity: 'error',
          title: 'Subscription payment failed — grace period active',
          subtitle: `Grace period active until ${graceEnds.slice(0, 10)}. Update your payment method; your sites and data remain untouched.`,
          target_section: '/dashboard?section=billing',
        });
      } else if (extracted.kind === 'subscription_canceled') {
        await params.adminClient
          .from('subscriptions')
          .update({
            status: 'canceled',
            canceled_at: new Date().toISOString(),
          })
          .eq('organization_id', extracted.organizationId);
      }
    }

    await params.adminClient
      .from('payment_webhook_events')
      .update({ processing_status: 'processed', processed_at: new Date().toISOString() })
      .eq('provider', params.provider)
      .eq('provider_event_id', eventId);

    return { ok: true, statusCode: 200, message: `Processed ${params.provider} event ${eventType}.` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Webhook processing failed';
    serverLog('error', 'billing.webhook_error', { provider: params.provider, eventId, msg });
    await params.adminClient
      .from('payment_webhook_events')
      .update({ processing_status: 'failed', error_message: msg })
      .eq('provider', params.provider)
      .eq('provider_event_id', eventId);
    return { ok: false, statusCode: 500, message: msg };
  }
}

function extractWebhookContext(
  provider: PaymentProviderId,
  eventType: string,
  payload: Record<string, unknown>
): {
  kind: 'payment_succeeded' | 'payment_failed' | 'subscription_canceled' | 'ignored';
  organizationId?: string;
  planId?: string;
  billingCycle?: 'monthly' | 'annual';
  currency?: 'INR' | 'USD';
  amountMinor?: number;
  customerId?: string;
  subscriptionId?: string;
  paymentOrInvoiceId?: string;
  failureReason?: string;
} {
  if (provider === 'stripe') {
    const dataObj = ((payload.data as Record<string, unknown> | undefined)?.object ?? {}) as Record<string, unknown>;
    const meta = (dataObj.metadata ?? {}) as Record<string, unknown>;
    const organizationId = meta.organizationId ? String(meta.organizationId) : undefined;
    const planId = meta.planId ? String(meta.planId) : undefined;
    const billingCycle = meta.billingCycle === 'annual' ? 'annual' : 'monthly';
    const currency = String(dataObj.currency ?? 'usd').toUpperCase() === 'INR' ? 'INR' : 'USD';
    const amountMinor = Number(dataObj.amount_total ?? dataObj.amount_paid ?? 0);

    if (eventType === 'checkout.session.completed' || eventType === 'invoice.paid') {
      return {
        kind: 'payment_succeeded',
        organizationId,
        planId,
        billingCycle,
        currency,
        amountMinor,
        customerId: dataObj.customer ? String(dataObj.customer) : undefined,
        subscriptionId: dataObj.subscription ? String(dataObj.subscription) : undefined,
        paymentOrInvoiceId: dataObj.id ? String(dataObj.id) : undefined,
      };
    }
    if (eventType === 'invoice.payment_failed') {
      return {
        kind: 'payment_failed',
        organizationId,
        failureReason: 'Stripe invoice payment failed',
      };
    }
    if (eventType === 'customer.subscription.deleted') {
      return { kind: 'subscription_canceled', organizationId };
    }
    return { kind: 'ignored', organizationId };
  }

  // Razorpay payload extraction
  const rzpPayload = (payload.payload ?? {}) as Record<string, Record<string, unknown>>;
  const entity = ((rzpPayload.payment?.entity ?? rzpPayload.subscription?.entity ?? {}) as Record<string, unknown>) || {};
  const notes = (entity.notes ?? {}) as Record<string, unknown>;
  const organizationId = notes.organizationId ? String(notes.organizationId) : undefined;
  const planId = notes.planId ? String(notes.planId) : undefined;
  const billingCycle = notes.billingCycle === 'annual' ? 'annual' : 'monthly';

  if (eventType === 'payment.captured' || eventType === 'subscription.charged') {
    return {
      kind: 'payment_succeeded',
      organizationId,
      planId,
      billingCycle,
      currency: String(entity.currency ?? 'INR') === 'USD' ? 'USD' : 'INR',
      amountMinor: Number(entity.amount ?? 0),
      paymentOrInvoiceId: entity.id ? String(entity.id) : undefined,
    };
  }
  if (eventType === 'payment.failed') {
    return {
      kind: 'payment_failed',
      organizationId,
      failureReason: String(entity.error_description ?? 'Razorpay payment failed'),
    };
  }
  if (eventType === 'subscription.cancelled') {
    return { kind: 'subscription_canceled', organizationId };
  }
  return { kind: 'ignored', organizationId };
}
