import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireOrgAccess } from '@/src/server/authContext';
import { createAgencyClient, listAgencyClients } from '@/src/server/agency/agencyService';

const createClientSchema = z.object({
  organizationId: z.string().uuid(),
  clientName: z.string().trim().min(2).max(120),
  contactName: z.string().trim().max(120).optional(),
  contactEmail: z.string().trim().email().optional().or(z.literal('')),
  industry: z.string().trim().max(80).optional(),
  brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  notes: z.string().max(2000).optional(),
  monthlyPromptCap: z.number().int().min(0).max(100000).nullable().optional(),
  monthlyPageCap: z.number().int().min(0).max(500000).nullable().optional(),
  websiteIds: z.array(z.string().uuid()).optional(),
});

const patchClientSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('update_client'),
    organizationId: z.string().uuid(),
    clientId: z.string().uuid(),
    status: z.enum(['onboarding', 'active', 'paused', 'archived']).optional(),
    notes: z.string().max(2000).optional(),
  }),
  z.object({
    action: z.literal('assign_website'),
    organizationId: z.string().uuid(),
    clientId: z.string().uuid(),
    websiteId: z.string().uuid(),
  }),
  z.object({
    action: z.literal('add_note'),
    organizationId: z.string().uuid(),
    clientId: z.string().uuid(),
    message: z.string().trim().min(2).max(600),
  }),
]);

export async function GET(request: NextRequest) {
  const orgId = request.nextUrl.searchParams.get('organizationId') ?? '';
  if (!z.string().uuid().safeParse(orgId).success) {
    return NextResponse.json({ error: 'Valid organizationId query parameter is required.' }, { status: 400 });
  }

  const access = await requireOrgAccess({ organizationId: orgId });
  if (!access.ok) return access.response;

  const data = await listAgencyClients({
    supabase: access.ctx.supabase,
    organizationId: orgId,
  });
  return NextResponse.json(data, { status: 200 });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = createClientSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid client workspace payload.' },
      { status: 400 }
    );
  }

  const access = await requireOrgAccess({
    organizationId: parsed.data.organizationId,
    allowedRoles: ['owner', 'admin', 'manager'],
  });
  if (!access.ok) return access.response;

  const res = await createAgencyClient({
    supabase: access.ctx.supabase,
    organizationId: parsed.data.organizationId,
    planId: access.ctx.organization.plan_id,
    userId: access.ctx.user.id,
    input: parsed.data,
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.statusCode });
  }
  return NextResponse.json({ ok: true, clientId: res.clientId }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = patchClientSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid client update payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const access = await requireOrgAccess({
    organizationId: d.organizationId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  // Verify client strictly belongs to authorized org
  const { data: clientRow } = await access.ctx.supabase
    .from('agency_clients')
    .select('id, organization_id')
    .eq('id', d.clientId)
    .eq('organization_id', d.organizationId)
    .maybeSingle();

  if (!clientRow) {
    return NextResponse.json({ error: 'Agency client not found in this organization.' }, { status: 404 });
  }

  if (d.action === 'update_client') {
    await access.ctx.supabase
      .from('agency_clients')
      .update({
        ...(d.status ? { status: d.status } : {}),
        ...(d.notes !== undefined ? { notes: d.notes } : {}),
      })
      .eq('id', d.clientId)
      .eq('organization_id', d.organizationId);
    return NextResponse.json({ ok: true }, { status: 200 });
  }

  if (d.action === 'assign_website') {
    const { data: site } = await access.ctx.supabase
      .from('websites')
      .select('id, domain')
      .eq('id', d.websiteId)
      .eq('organization_id', d.organizationId)
      .maybeSingle();

    if (!site) {
      return NextResponse.json({ error: 'Website not found in this organization.' }, { status: 404 });
    }

    await access.ctx.supabase.from('agency_client_websites').upsert(
      {
        organization_id: d.organizationId,
        agency_client_id: d.clientId,
        website_id: d.websiteId,
      },
      { onConflict: 'website_id' }
    );

    await access.ctx.supabase.from('agency_client_activity').insert({
      organization_id: d.organizationId,
      agency_client_id: d.clientId,
      actor_user_id: access.ctx.user.id,
      activity_type: 'website_assigned',
      message: `Assigned website ${site.domain} to client workspace.`,
    });

    return NextResponse.json({ ok: true }, { status: 200 });
  }

  await access.ctx.supabase.from('agency_client_activity').insert({
    organization_id: d.organizationId,
    agency_client_id: d.clientId,
    actor_user_id: access.ctx.user.id,
    activity_type: 'note',
    message: d.message,
  });

  return NextResponse.json({ ok: true }, { status: 201 });
}
