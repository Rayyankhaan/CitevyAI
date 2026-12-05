import { NextRequest, NextResponse } from 'next/server';
import { verifyWebsiteSchema } from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { serverLog } from '@/src/server/logger';
import {
  buildVerificationInstructions,
  verifyDomainOwnership,
} from '@/src/server/websites/websiteService';

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = verifyWebsiteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid verification request.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  const { supabase, user, website, organization } = access.ctx;

  const { data: siteRow, error: loadErr } = await supabase
    .from('websites')
    .select('id, domain, verification_token, verification_status, verified_at')
    .eq('id', website.id)
    .single();

  if (loadErr || !siteRow?.verification_token) {
    return NextResponse.json(
      { error: 'Website verification token could not be loaded.' },
      { status: 500 }
    );
  }

  const checkResult = await verifyDomainOwnership({
    domain: String(siteRow.domain),
    token: String(siteRow.verification_token),
    method: parsed.data.method,
  });

  const nextStatus = checkResult.verified ? 'verified' : 'failed';
  const nextVerifiedAt = checkResult.verified
    ? siteRow.verified_at ?? checkResult.checkedAt
    : siteRow.verified_at ?? null;

  const { data: updated, error: updateErr } = await supabase
    .from('websites')
    .update({
      verification_method: parsed.data.method,
      verification_status: nextStatus,
      verified_at: nextVerifiedAt,
      last_verification_checked_at: checkResult.checkedAt,
      verification_error: checkResult.error,
    })
    .eq('id', website.id)
    .select(
      'id, domain, verification_token, verification_method, verification_status, verified_at, last_verification_checked_at, verification_error'
    )
    .single();

  if (updateErr) {
    return NextResponse.json(
      { error: 'Domain check completed, but failed to persist verification state.' },
      { status: 500 }
    );
  }

  await supabase.from('audit_logs').insert({
    organization_id: organization.id,
    actor_user_id: user.id,
    event_type: checkResult.verified ? 'website.verified' : 'website.verification_failed',
    resource_type: 'website',
    resource_id: website.id,
    metadata: {
      domain: siteRow.domain,
      method: parsed.data.method,
      evidence: checkResult.evidence,
      error: checkResult.error,
    },
  });

  serverLog('info', 'website.verification_checked', {
    websiteId: website.id,
    domain: siteRow.domain,
    method: parsed.data.method,
    verified: checkResult.verified,
  });

  return NextResponse.json(
    {
      ok: checkResult.verified,
      result: checkResult,
      website: updated,
      instructions: buildVerificationInstructions(
        String(siteRow.domain),
        String(siteRow.verification_token)
      ),
    },
    { status: 200 }
  );
}
