import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  addTrackedKeywordSchema,
  runRankCheckSchema,
} from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import {
  addTrackedKeyword,
  runRankCheckForKeywords,
} from '@/src/server/keywords/rankTrackingService';

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  const [{ data: trackedKeywords }, { data: rankHistory }] = await Promise.all([
    access.ctx.supabase
      .from('tracked_keywords')
      .select('*')
      .eq('website_id', websiteId)
      .order('updated_at', { ascending: false })
      .limit(150),
    access.ctx.supabase
      .from('rank_tracking_history')
      .select('*')
      .eq('website_id', websiteId)
      .order('measured_at', { ascending: false })
      .limit(200),
  ]);

  return NextResponse.json(
    {
      trackedKeywords: trackedKeywords ?? [],
      rankHistory: rankHistory ?? [],
    },
    { status: 200 }
  );
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = addTrackedKeywordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid tracked keyword payload.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  const res = await addTrackedKeyword({
    supabase: access.ctx.supabase,
    organizationId: access.ctx.organization.id,
    websiteId: access.ctx.website.id,
    planId: access.ctx.organization.plan_id,
    keyword: parsed.data.keyword,
    targetUrl: parsed.data.targetUrl,
    country: parsed.data.country,
    language: parsed.data.language,
    device: parsed.data.device,
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.statusCode });
  }

  return NextResponse.json(
    { ok: true, trackedKeyword: res.trackedKeyword },
    { status: res.created ? 201 : 200 }
  );
}

export async function PATCH(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = runRankCheckSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid rank check payload.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId: parsed.data.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  const checkResult = await runRankCheckForKeywords({
    supabase: access.ctx.supabase,
    organizationId: access.ctx.organization.id,
    websiteId: access.ctx.website.id,
    domain: access.ctx.website.domain,
    keywordIds: parsed.data.keywordIds,
    preferredProvider: parsed.data.provider,
  });

  const [{ data: trackedKeywords }, { data: rankHistory }] = await Promise.all([
    access.ctx.supabase
      .from('tracked_keywords')
      .select('*')
      .eq('website_id', access.ctx.website.id)
      .order('updated_at', { ascending: false })
      .limit(150),
    access.ctx.supabase
      .from('rank_tracking_history')
      .select('*')
      .eq('website_id', access.ctx.website.id)
      .order('measured_at', { ascending: false })
      .limit(200),
  ]);

  return NextResponse.json(
    {
      ...checkResult,
      trackedKeywords: trackedKeywords ?? [],
      rankHistory: rankHistory ?? [],
    },
    { status: 200 }
  );
}

export async function DELETE(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  const keywordId = request.nextUrl.searchParams.get('keywordId') ?? '';
  if (
    !z.string().uuid().safeParse(websiteId).success ||
    !z.string().uuid().safeParse(keywordId).success
  ) {
    return NextResponse.json(
      { error: 'Valid websiteId and keywordId query parameters are required.' },
      { status: 400 }
    );
  }

  const access = await requireWebsiteAccess({
    websiteId,
    allowedRoles: ['owner', 'admin'],
  });
  if (!access.ok) return access.response;

  await access.ctx.supabase
    .from('tracked_keywords')
    .delete()
    .eq('id', keywordId)
    .eq('website_id', websiteId);

  return NextResponse.json({ ok: true }, { status: 200 });
}
