import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { resolveServerAppOrigin } from '@/src/lib/appUrl';
import { createSupabaseAdminClient } from '@/src/lib/supabase/server';
import { requireOrgAccess } from '@/src/server/authContext';
import {
  activateVerifiedSubscription,
  getBillingOverview,
  initiatePaidCheckout,
  openStripePortalForOrg,
  verifyAndCaptureRazorpayCheckout,
} from '@/src/server/billing/billingService';

const billingActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('start_checkout'),
    organizationId: z.string().uuid(),
    planId: z.enum(['starter', 'growth', 'agency', 'business_pro', 'business-pro']),
    billingCycle: z.enum(['monthly', 'annual']).default('monthly'),
    currency: z.enum(['INR', 'USD']).default('INR'),
    provider: z.enum(['razorpay', 'stripe']).optional(),
  }),
  z.object({
    action: z.literal('verify_razorpay'),
    organizationId: z.string().uuid(),
    orderId: z.string().min(4),
    paymentId: z.string().min(4),
    signature: z.string().min(10),
  }),
  z.object({
    action: z.literal('switch_free'),
    organizationId: z.string().uuid(),
  }),
  z.object({
    action: z.literal('cancel_subscription'),
    organizationId: z.string().uuid(),
  }),
  z.object({
    action: z.literal('open_portal'),
    organizationId: z.string().uuid(),
  }),
]);

export async function GET(request: NextRequest) {
  const orgId = request.nextUrl.searchParams.get('organizationId') ?? '';
  if (!z.string().uuid().safeParse(orgId).success) {
    return NextResponse.json({ error: 'Valid organizationId query parameter is required.' }, { status: 400 });
  }

  const access = await requireOrgAccess({ organizationId: orgId });
  if (!access.ok) return access.response;

  const overview = await getBillingOverview({
    supabase: access.ctx.supabase,
    organizationId: orgId,
  });
  return NextResponse.json(overview, { status: 200 });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = billingActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid billing request payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const access = await requireOrgAccess({
    organizationId: d.organizationId,
    allowedRoles: ['owner', 'admin'],
  });
  if (!access.ok) return access.response;

  const adminClient = createSupabaseAdminClient();
  if (!adminClient) {
    return NextResponse.json(
      { error: 'SUPABASE_SERVICE_ROLE_KEY is required on the server for verified billing operations.' },
      { status: 503 }
    );
  }

  const appOrigin = resolveServerAppOrigin(request);

  if (d.action === 'start_checkout') {
    const res = await initiatePaidCheckout({
      adminClient,
      organizationId: d.organizationId,
      userEmail: access.ctx.user.email ?? '',
      planId: d.planId,
      billingCycle: d.billingCycle,
      currency: d.currency,
      preferredProvider: d.provider,
      appOrigin,
    });
    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: res.statusCode });
    }
    return NextResponse.json(res, { status: 200 });
  }

  if (d.action === 'verify_razorpay') {
    const res = await verifyAndCaptureRazorpayCheckout({
      adminClient,
      organizationId: d.organizationId,
      orderId: d.orderId,
      paymentId: d.paymentId,
      signature: d.signature,
    });
    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: res.statusCode });
    }
    return NextResponse.json(res, { status: 200 });
  }

  if (d.action === 'switch_free') {
    await activateVerifiedSubscription({
      db: adminClient,
      organizationId: d.organizationId,
      planId: 'free',
      billingCycle: 'monthly',
      currency: 'INR',
      provider: 'none',
      amountMinor: 0,
    });
    return NextResponse.json({ ok: true, planId: 'free' }, { status: 200 });
  }

  if (d.action === 'cancel_subscription') {
    await adminClient
      .from('subscriptions')
      .update({ cancel_at_period_end: true })
      .eq('organization_id', d.organizationId);

    await adminClient.from('notifications').insert({
      organization_id: d.organizationId,
      category: 'billing_event',
      severity: 'warning',
      title: 'Subscription cancellation scheduled',
      subtitle: 'Your subscription is set to cancel at the end of the current billing period. Your data remains intact.',
      target_section: '/dashboard?section=billing',
    });

    return NextResponse.json({ ok: true, cancelAtPeriodEnd: true }, { status: 200 });
  }

  const portal = await openStripePortalForOrg({
    adminClient,
    organizationId: d.organizationId,
    returnUrl: `${appOrigin}/dashboard?section=billing`,
  });
  if (!portal.ok) {
    return NextResponse.json({ error: portal.error }, { status: portal.statusCode });
  }
  return NextResponse.json(portal, { status: 200 });
}
