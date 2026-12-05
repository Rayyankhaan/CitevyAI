import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { updateOrganizationSchema } from '@/src/lib/validation/schemas';
import { requireOrgAccess } from '@/src/server/authContext';
import { validateAndResolveUrl } from '@/src/server/crawler/ssrfGuard';

export async function GET(request: NextRequest) {
  const organizationId = request.nextUrl.searchParams.get('organizationId') ?? '';
  if (!z.string().uuid().safeParse(organizationId).success) {
    return NextResponse.json({ error: 'Valid organizationId query parameter is required.' }, { status: 400 });
  }

  const access = await requireOrgAccess({ organizationId });
  if (!access.ok) return access.response;

  const { data: org, error } = await access.ctx.supabase
    .from('organizations')
    .select('id, name, slug, plan_id, prompts_limit, pages_limit, webhook_url, updated_at')
    .eq('id', organizationId)
    .maybeSingle();

  if (error || !org) {
    return NextResponse.json({ error: 'Organization not found.' }, { status: 404 });
  }

  return NextResponse.json({ organization: org }, { status: 200 });
}

export async function PATCH(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = updateOrganizationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid organization update payload.' },
      { status: 400 }
    );
  }

  const access = await requireOrgAccess({
    organizationId: parsed.data.organizationId,
    allowedRoles: ['owner', 'admin'],
  });
  if (!access.ok) return access.response;

  const updates: Record<string, unknown> = {};
  if (parsed.data.name !== undefined) {
    updates.name = parsed.data.name;
  }
  if (parsed.data.webhookUrl !== undefined) {
    const cleanUrl = parsed.data.webhookUrl.trim();
    if (cleanUrl) {
      const ssrfCheck = await validateAndResolveUrl(cleanUrl);
      if (!ssrfCheck.ok) {
        return NextResponse.json(
          { error: `Webhook URL blocked: ${ssrfCheck.reason}` },
          { status: 400 }
        );
      }
      updates.webhook_url = cleanUrl;
    } else {
      updates.webhook_url = null;
    }
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'No fields provided to update.' }, { status: 400 });
  }

  const { data: updated, error } = await access.ctx.supabase
    .from('organizations')
    .update(updates)
    .eq('id', parsed.data.organizationId)
    .select('id, name, slug, webhook_url, updated_at')
    .single();

  if (error || !updated) {
    return NextResponse.json(
      { error: error?.message ?? 'Failed updating organization settings.' },
      { status: 500 }
    );
  }

  await access.ctx.supabase.from('audit_logs').insert({
    organization_id: parsed.data.organizationId,
    actor_user_id: access.ctx.user.id,
    event_type: 'organization.updated',
    resource_type: 'organization',
    resource_id: parsed.data.organizationId,
    metadata: {
      updated_fields: Object.keys(updates),
    },
  });

  return NextResponse.json({ ok: true, organization: updated }, { status: 200 });
}
