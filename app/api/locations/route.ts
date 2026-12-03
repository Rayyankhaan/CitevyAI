import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireWebsiteAccess } from '@/src/server/authContext';
import {
  createOrUpdateLocation,
  listWebsiteLocations,
} from '@/src/server/locations/locationService';

const locationSchema = z.object({
  id: z.string().uuid().optional(),
  websiteId: z.string().uuid(),
  locationName: z.string().trim().min(2).max(140),
  address: z.string().trim().min(3).max(240),
  city: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(4).max(40),
  locationUrl: z.string().url().optional().or(z.literal('')),
  primaryKeyword: z.string().trim().max(120).optional(),
  secondaryKeywords: z.array(z.string().trim().max(100)).max(15).optional(),
  localContentSummary: z.string().max(4000).optional(),
  hoursSummary: z.string().max(140).optional(),
});

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  const locations = await listWebsiteLocations({
    supabase: access.ctx.supabase,
    websiteId,
  });

  return NextResponse.json({ locations }, { status: 200 });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = locationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid business location payload.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  const res = await createOrUpdateLocation({
    supabase: access.ctx.supabase,
    organizationId: access.ctx.organization.id,
    websiteId: parsed.data.websiteId,
    planId: access.ctx.organization.plan_id,
    userId: access.ctx.user.id,
    input: parsed.data,
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.statusCode });
  }
  return NextResponse.json({ ok: true, locationId: res.locationId }, { status: 200 });
}
