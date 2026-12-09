import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { backgroundJobManageSchema } from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import {
  enqueueBackgroundJob,
  listBackgroundJobsAndAttempts,
  manageBackgroundJob,
} from '@/src/server/autopilot/jobQueueService';

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const status = request.nextUrl.searchParams.get('status') ?? 'all';
  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  const jobs = await listBackgroundJobsAndAttempts({
    supabase: access.ctx.supabase,
    organizationId: access.ctx.organization.id,
    websiteId: access.ctx.website.id,
    status,
    limit: 60,
  });

  return NextResponse.json({ jobs }, { status: 200 });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = backgroundJobManageSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid background job request.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  if (!d.websiteId) {
    return NextResponse.json({ error: 'websiteId is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({
    websiteId: d.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  if (d.action === 'enqueue') {
    if (!d.jobType) {
      return NextResponse.json({ error: 'jobType is required to enqueue a job.' }, { status: 400 });
    }
    const enq = await enqueueBackgroundJob({
      supabase: access.ctx.supabase,
      organizationId: access.ctx.organization.id,
      websiteId: access.ctx.website.id,
      jobType: d.jobType,
      priority: d.priority,
      payload: d.payload,
      idempotencyKey: d.idempotencyKey,
      actorUserId: access.ctx.user.id,
    });
    if (!enq.ok) {
      return NextResponse.json({ error: enq.error }, { status: enq.statusCode });
    }
    return NextResponse.json({ job: enq.job, deduplicated: enq.deduplicated }, { status: enq.deduplicated ? 200 : 201 });
  }

  if (!d.jobId) {
    return NextResponse.json({ error: 'jobId is required for cancel or retry.' }, { status: 400 });
  }

  const res = await manageBackgroundJob({
    supabase: access.ctx.supabase,
    organizationId: access.ctx.organization.id,
    jobId: d.jobId,
    actorUserId: access.ctx.user.id,
    action: d.action,
    reason: d.reason,
  });

  if (!res.ok) {
    return NextResponse.json({ error: res.error }, { status: res.statusCode });
  }
  return NextResponse.json({ job: res.job }, { status: 200 });
}
