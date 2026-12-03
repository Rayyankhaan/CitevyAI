import crypto from 'node:crypto';
import { getServerEnv } from '@/src/lib/env';

export type PaymentProviderId = 'razorpay' | 'stripe';

export interface CheckoutSessionInput {
  organizationId: string;
  planId: string;
  planName: string;
  billingCycle: 'monthly' | 'annual';
  amountMinor: number;
  currency: 'INR' | 'USD';
  customerEmail: string;
  successUrl: string;
  cancelUrl: string;
  transactionId: string;
}

export interface ProviderCheckoutResponse {
  provider: PaymentProviderId;
  mode: 'razorpay_order' | 'stripe_checkout';
  orderId?: string;
  sessionId?: string;
  checkoutUrl?: string;
  keyId?: string;
  amountMinor: number;
  currency: string;
}

export function timingSafeHexCompare(a: string, b: string): boolean {
  const normA = a.trim().toLowerCase();
  const normB = b.trim().toLowerCase();
  if (!normA || !normB || normA.length !== normB.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(normA, 'utf8'), Buffer.from(normB, 'utf8'));
  } catch {
    return false;
  }
}

export function selectConfiguredPaymentProvider(params: {
  preferred?: PaymentProviderId;
  currency: 'INR' | 'USD';
}): { provider: PaymentProviderId; configured: true } | { provider: null; configured: false; reason: string } {
  const env = getServerEnv();
  const razorpayReady = Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
  const stripeReady = Boolean(env.STRIPE_SECRET_KEY);

  if (params.preferred === 'razorpay') {
    if (razorpayReady) return { provider: 'razorpay', configured: true };
    return {
      provider: null,
      configured: false,
      reason: 'Razorpay is not configured on the server (missing RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET).',
    };
  }

  if (params.preferred === 'stripe') {
    if (stripeReady) return { provider: 'stripe', configured: true };
    return {
      provider: null,
      configured: false,
      reason: 'Stripe is not configured on the server (missing STRIPE_SECRET_KEY).',
    };
  }

  if (params.currency === 'INR' && razorpayReady) {
    return { provider: 'razorpay', configured: true };
  }
  if (stripeReady) {
    return { provider: 'stripe', configured: true };
  }
  if (razorpayReady) {
    return { provider: 'razorpay', configured: true };
  }

  return {
    provider: null,
    configured: false,
    reason: 'No live payment provider credentials are configured on the server (Razorpay or Stripe).',
  };
}

export function verifyRazorpayCheckoutSignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
  keySecret?: string;
}): boolean {
  const secret = (params.keySecret ?? getServerEnv().RAZORPAY_KEY_SECRET ?? '').trim();
  if (!secret || !params.orderId || !params.paymentId || !params.signature) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${params.orderId}|${params.paymentId}`, 'utf8')
    .digest('hex');
  return timingSafeHexCompare(expected, params.signature);
}

export function verifyRazorpayWebhookSignature(params: {
  rawBody: string;
  signature: string;
  webhookSecret?: string;
}): boolean {
  const secret = (params.webhookSecret ?? getServerEnv().RAZORPAY_WEBHOOK_SECRET ?? '').trim();
  if (!secret || !params.rawBody || !params.signature) return false;
  const expected = crypto.createHmac('sha256', secret).update(params.rawBody, 'utf8').digest('hex');
  return timingSafeHexCompare(expected, params.signature);
}

export function verifyStripeWebhookSignature(params: {
  rawBody: string;
  signatureHeader: string;
  webhookSecret?: string;
  toleranceSeconds?: number;
  nowSeconds?: number;
}): { valid: boolean; reason?: string } {
  const secret = (params.webhookSecret ?? getServerEnv().STRIPE_WEBHOOK_SECRET ?? '').trim();
  if (!secret) return { valid: false, reason: 'STRIPE_WEBHOOK_SECRET is not configured.' };
  if (!params.signatureHeader) return { valid: false, reason: 'Missing Stripe-Signature header.' };

  const parts = params.signatureHeader.split(',').map((p) => p.trim());
  let timestampStr = '';
  const v1Signatures: string[] = [];

  for (const part of parts) {
    const [k, v] = part.split('=');
    if (k === 't' && v) timestampStr = v;
    if (k === 'v1' && v) v1Signatures.push(v);
  }

  const timestamp = Number(timestampStr);
  if (!Number.isFinite(timestamp) || timestamp <= 0 || v1Signatures.length === 0) {
    return { valid: false, reason: 'Malformed Stripe-Signature header.' };
  }

  const now = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  const tolerance = params.toleranceSeconds ?? 300;
  if (Math.abs(now - timestamp) > tolerance) {
    return { valid: false, reason: 'Stripe webhook timestamp outside allowed tolerance window.' };
  }

  const signedPayload = `${timestamp}.${params.rawBody}`;
  const expected = crypto.createHmac('sha256', secret).update(signedPayload, 'utf8').digest('hex');

  const matched = v1Signatures.some((sig) => timingSafeHexCompare(expected, sig));
  return matched ? { valid: true } : { valid: false, reason: 'Stripe webhook HMAC signature mismatch.' };
}

export async function createRazorpayOrder(
  input: CheckoutSessionInput,
  fetchFn: typeof fetch = fetch
): Promise<ProviderCheckoutResponse> {
  const env = getServerEnv();
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    throw new Error('Razorpay credentials are not configured on the server.');
  }

  const authHeader = Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64');
  const res = await fetchFn('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${authHeader}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: input.amountMinor,
      currency: input.currency,
      receipt: input.transactionId.slice(0, 40),
      notes: {
        organizationId: input.organizationId,
        planId: input.planId,
        billingCycle: input.billingCycle,
        transactionId: input.transactionId,
      },
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Razorpay order creation failed (${res.status}): ${text.slice(0, 180)}`);
  }

  const data = (await res.json()) as { id: string; amount: number; currency: string };
  return {
    provider: 'razorpay',
    mode: 'razorpay_order',
    orderId: data.id,
    keyId: env.RAZORPAY_KEY_ID,
    amountMinor: data.amount,
    currency: data.currency,
  };
}

export async function createStripeCheckoutSession(
  input: CheckoutSessionInput,
  fetchFn: typeof fetch = fetch
): Promise<ProviderCheckoutResponse> {
  const env = getServerEnv();
  if (!env.STRIPE_SECRET_KEY) {
    throw new Error('STRIPE_SECRET_KEY is not configured on the server.');
  }

  const body = new URLSearchParams({
    mode: 'subscription',
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    customer_email: input.customerEmail,
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': input.currency.toLowerCase(),
    'line_items[0][price_data][unit_amount]': String(input.amountMinor),
    'line_items[0][price_data][recurring][interval]': input.billingCycle === 'annual' ? 'year' : 'month',
    'line_items[0][price_data][product_data][name]': `Citevy AI — ${input.planName}`,
    'metadata[organizationId]': input.organizationId,
    'metadata[planId]': input.planId,
    'metadata[billingCycle]': input.billingCycle,
    'metadata[transactionId]': input.transactionId,
  });

  const res = await fetchFn('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Stripe checkout creation failed (${res.status}): ${text.slice(0, 180)}`);
  }

  const data = (await res.json()) as { id: string; url?: string };
  return {
    provider: 'stripe',
    mode: 'stripe_checkout',
    sessionId: data.id,
    checkoutUrl: data.url,
    amountMinor: input.amountMinor,
    currency: input.currency,
  };
}

export async function createStripePortalSession(
  params: { customerId: string; returnUrl: string },
  fetchFn: typeof fetch = fetch
): Promise<{ url: string }> {
  const env = getServerEnv();
  if (!env.STRIPE_SECRET_KEY) {
    throw new Error('STRIPE_SECRET_KEY is not configured on the server.');
  }
  const body = new URLSearchParams({
    customer: params.customerId,
    return_url: params.returnUrl,
  });
  const res = await fetchFn('https://api.stripe.com/v1/billing_portal/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Stripe billing portal failed (${res.status}): ${text.slice(0, 180)}`);
  }
  const data = (await res.json()) as { url: string };
  return { url: data.url };
}
