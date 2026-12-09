import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { getContentPerformanceOverview } from '@/src/server/content/contentPerformanceService';

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  try {
    const data = await getContentPerformanceOverview({
      supabase: access.ctx.supabase,
      organizationId: access.ctx.organization.id,
      websiteId,
      persistSnapshot: false,
    });
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed loading content performance.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = z.object({ websiteId: z.string().uuid() }).safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Valid websiteId is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor', 'analyst'],
  });
  if (!access.ok) return access.response;

  try {
    const data = await getContentPerformanceOverview({
      supabase: access.ctx.supabase,
      organizationId: access.ctx.organization.id,
      websiteId: parsed.data.websiteId,
      persistSnapshot: true,
    });
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed snapshotting content performance.' },
      { status: 500 }
    );
  }
}
