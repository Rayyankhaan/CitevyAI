import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireOrgAccess } from '@/src/server/authContext';
import {
  ALL_NOTIFICATION_CATEGORIES,
  loadNotificationsAndPreferences,
} from '@/src/server/notifications/notificationService';

const markReadSchema = z.object({
  organizationId: z.string().uuid(),
  notificationId: z.string().uuid().optional(),
  markAll: z.boolean().optional(),
});

const prefsSchema = z.object({
  organizationId: z.string().uuid(),
  inAppEnabled: z.boolean(),
  emailEnabled: z.boolean(),
  digestFrequency: z.enum(['off', 'daily', 'weekly']),
  whatsappEnabled: z.boolean().default(false),
  categories: z.record(z.string(), z.boolean()),
});

export async function GET(request: NextRequest) {
  const orgId = request.nextUrl.searchParams.get('organizationId') ?? '';
  if (!z.string().uuid().safeParse(orgId).success) {
    return NextResponse.json({ error: 'Valid organizationId query parameter is required.' }, { status: 400 });
  }

  const access = await requireOrgAccess({ organizationId: orgId });
  if (!access.ok) return access.response;

  const data = await loadNotificationsAndPreferences({
    supabase: access.ctx.supabase,
    organizationId: orgId,
    userId: access.ctx.user.id,
  });

  return NextResponse.json(data, { status: 200 });
}

export async function PATCH(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = markReadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request.' }, { status: 400 });
  }

  const access = await requireOrgAccess({ organizationId: parsed.data.organizationId });
  if (!access.ok) return access.response;

  if (parsed.data.markAll) {
    const { error } = await access.ctx.supabase
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('organization_id', parsed.data.organizationId)
      .is('read_at', null);
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true }, { status: 200 });
  }

  if (parsed.data.notificationId) {
    const { error } = await access.ctx.supabase
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('id', parsed.data.notificationId)
      .eq('organization_id', parsed.data.organizationId);
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = prefsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid notification preferences.' },
      { status: 400 }
    );
  }

  const access = await requireOrgAccess({ organizationId: parsed.data.organizationId });
  if (!access.ok) return access.response;

  const sanitizedCats: Record<string, boolean> = {};
  for (const cat of ALL_NOTIFICATION_CATEGORIES) {
    sanitizedCats[cat] = parsed.data.categories[cat] !== false;
  }

  const { error } = await access.ctx.supabase.from('notification_preferences').upsert(
    {
      organization_id: parsed.data.organizationId,
      user_id: access.ctx.user.id,
      in_app_enabled: parsed.data.inAppEnabled,
      email_enabled: parsed.data.emailEnabled,
      digest_frequency: parsed.data.digestFrequency,
      whatsapp_enabled: parsed.data.whatsappEnabled,
      categories_json: sanitizedCats,
    },
    { onConflict: 'organization_id,user_id' }
  );

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
