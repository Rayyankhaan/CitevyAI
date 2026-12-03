import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseAdminClient } from '@/src/lib/supabase/server';
import { handlePaymentWebhook } from '@/src/server/billing/billingService';

export async function POST(request: NextRequest) {
  const adminClient = createSupabaseAdminClient();
  if (!adminClient) {
    return NextResponse.json(
      { error: 'SUPABASE_SERVICE_ROLE_KEY is required for webhook processing.' },
      { status: 503 }
    );
  }

  const rawBody = await request.text();
  const signature = request.headers.get('x-razorpay-signature') ?? '';

  const res = await handlePaymentWebhook({
    adminClient,
    provider: 'razorpay',
    rawBody,
    signatureHeader: signature,
  });

  return NextResponse.json(
    { ok: res.ok, duplicate: res.duplicate ?? false, message: res.message },
    { status: res.statusCode }
  );
}
