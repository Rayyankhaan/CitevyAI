import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  createWebsiteSchema,
  updateWebsiteSchema,
} from '@/src/lib/validation/schemas';
import {
  requireAuthenticatedSession,
  requireWebsiteAccess,
} from '@/src/server/authContext';
import { serverLog } from '@/src/server/logger';
import { buildVerificationInstructions } from '@/src/server/websites/websiteService';

const orgQuerySchema = z.object({
  organizationId: z.string().uuid('Valid organizationId query parameter is required.'),
});

const websiteIdQuerySchema = z.object({
  websiteId: z.string().uuid('Valid websiteId query parameter is required.'),
});

export async function GET(request: NextRequest) {
  const parsed = orgQuerySchema.safeParse({
    organizationId: request.nextUrl.searchParams.get('organizationId') ?? '',
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid organizationId.' },
      { status: 400 }
    );
  }

  const session = await requireAuthenticatedSession();
  if (!session.ok) return session.response;

  const { supabase, user } = session.ctx;

  const { data: member } = await supabase
    .from('organization_members')
    .select('role')
    .eq('organization_id', parsed.data.organizationId)
    .eq('user_id', user.id)
    .eq('status', 'active')
    .maybeSingle();

  if (!member) {
    return NextResponse.json({ error: 'Forbidden: organization access required.' }, { status: 403 });
  }

  const { data: sites, error } = await supabase
    .from('websites')
    .select(
      'id, organization_id, domain, business_name, industry, region_label, data_mode, last_crawled_at, verification_token, verification_method, verification_status, verified_at, last_verification_checked_at, verification_error, crawl_config_json, created_at, updated_at'
    )
    .eq('organization_id', parsed.data.organizationId)
    .order('created_at', { ascending: false });

  if (error) {
    return NextResponse.json({ error: 'Failed to load websites.' }, { status: 500 });
  }

  const enriched = (sites ?? []).map((s) => ({
    ...s,
    verification_instructions: buildVerificationInstructions(
      String(s.domain),
      String(s.verification_token ?? '')
    ),
  }));

  return NextResponse.json({ websites: enriched }, { status: 200 });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = createWebsiteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid website payload.' },
      { status: 400 }
    );
  }

  const session = await requireAuthenticatedSession();
  if (!session.ok) return session.response;

  const { supabase, user } = session.ctx;

  const { data: member } = await supabase
    .from('organization_members')
    .select('role')
    .eq('organization_id', parsed.data.organizationId)
    .eq('user_id', user.id)
    .eq('status', 'active')
    .maybeSingle();

  const role = String(member?.role ?? '');
  if (!member || !['owner', 'admin', 'manager', 'editor'].includes(role)) {
    return NextResponse.json({ error: 'Forbidden: editor or admin role required.' }, { status: 403 });
  }

  const [{ data: subRow }, { count: existingCount }] = await Promise.all([
    supabase
      .from('subscriptions')
      .select('plan_id')
      .eq('organization_id', parsed.data.organizationId)
      .maybeSingle(),
    supabase
      .from('websites')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', parsed.data.organizationId),
  ]);

  const planId = String(subRow?.plan_id ?? 'free');
  const maxWebsitesByPlan: Record<string, number> = {
    free: 1,
    starter: 3,
    growth: 10,
    agency: 25,
    business_pro: 50,
  };
  const limit = maxWebsitesByPlan[planId] ?? 1;
  if ((existingCount ?? 0) >= limit) {
    return NextResponse.json(
      {
        error: `Website limit reached (${existingCount}/${limit} websites on ${planId} plan). Upgrade plan in Billing to add more domains.`,
      },
      { status: 403 }
    );
  }

  const token = crypto.randomBytes(16).toString('hex');
  const crawlConfig = parsed.data.crawlConfig ?? {
    maxPages: 25,
    maxDepth: 3,
    crawlFrequency: 'manual',
    respectRobotsTxt: true,
    checkExternalLinks: true,
  };

  const { data: created, error } = await supabase
    .from('websites')
    .insert({
      organization_id: parsed.data.organizationId,
      domain: parsed.data.domain,
      business_name: parsed.data.businessName,
      industry: parsed.data.industry,
      region_label: parsed.data.regionLabel,
      data_mode: 'live',
      verification_token: token,
      verification_status: 'unverified',
      crawl_config_json: crawlConfig,
    })
    .select(
      'id, organization_id, domain, business_name, industry, region_label, data_mode, verification_token, verification_method, verification_status, verified_at, last_verification_checked_at, verification_error, crawl_config_json, created_at'
    )
    .single();

  if (error?.code === '23505') {
    return NextResponse.json(
      { error: `Domain ${parsed.data.domain} is already added in this organization.` },
      { status: 409 }
    );
  }

  if (error || !created) {
    serverLog('error', 'websites.create_failed', {
      userId: user.id,
      organizationId: parsed.data.organizationId,
      message: error?.message ?? 'unknown',
    });
    return NextResponse.json({ error: 'Failed to create website.' }, { status: 500 });
  }

  await supabase.from('audit_logs').insert({
    organization_id: parsed.data.organizationId,
    actor_user_id: user.id,
    event_type: 'website.created',
    resource_type: 'website',
    resource_id: created.id,
    metadata: { domain: created.domain },
  });

  return NextResponse.json(
    {
      ok: true,
      website: {
        ...created,
        verification_instructions: buildVerificationInstructions(created.domain, token),
      },
    },
    { status: 201 }
  );
}

export async function PATCH(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = updateWebsiteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid website update payload.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  const { supabase, user, website } = access.ctx;

  const updates: Record<string, unknown> = {};
  if (parsed.data.businessName !== undefined) updates.business_name = parsed.data.businessName;
  if (parsed.data.industry !== undefined) updates.industry = parsed.data.industry;
  if (parsed.data.regionLabel !== undefined) updates.region_label = parsed.data.regionLabel;
  if (parsed.data.crawlConfig !== undefined) updates.crawl_config_json = parsed.data.crawlConfig;
  if (parsed.data.regenerateToken) {
    updates.verification_token = crypto.randomBytes(16).toString('hex');
    updates.verification_status = 'unverified';
    updates.verified_at = null;
    updates.verification_error = null;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'No website updates supplied.' }, { status: 400 });
  }

  const { data: updated, error } = await supabase
    .from('websites')
    .update(updates)
    .eq('id', website.id)
    .select(
      'id, organization_id, domain, business_name, industry, region_label, data_mode, last_crawled_at, verification_token, verification_method, verification_status, verified_at, last_verification_checked_at, verification_error, crawl_config_json'
    )
    .single();

  if (error || !updated) {
    return NextResponse.json({ error: 'Failed to update website configuration.' }, { status: 500 });
  }

  await supabase.from('audit_logs').insert({
    organization_id: website.organization_id,
    actor_user_id: user.id,
    event_type: 'website.updated',
    resource_type: 'website',
    resource_id: website.id,
    metadata: { updatedFields: Object.keys(updates) },
  });

  return NextResponse.json(
    {
      ok: true,
      website: {
        ...updated,
        verification_instructions: buildVerificationInstructions(
          String(updated.domain),
          String(updated.verification_token ?? '')
        ),
      },
    },
    { status: 200 }
  );
}

export async function DELETE(request: NextRequest) {
  const parsed = websiteIdQuerySchema.safeParse({
    websiteId: request.nextUrl.searchParams.get('websiteId') ?? '',
  });
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid websiteId.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin'],
  });
  if (!access.ok) return access.response;

  const { supabase, user, website } = access.ctx;

  const { error } = await supabase.from('websites').delete().eq('id', website.id);
  if (error) {
    return NextResponse.json({ error: 'Failed to delete website.' }, { status: 500 });
  }

  await supabase.from('audit_logs').insert({
    organization_id: website.organization_id,
    actor_user_id: user.id,
    event_type: 'website.deleted',
    resource_type: 'website',
    resource_id: website.id,
    metadata: { domain: website.domain },
  });

  return NextResponse.json({ ok: true, deletedWebsiteId: website.id }, { status: 200 });
}
