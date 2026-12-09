import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthenticatedSession } from '@/src/server/authContext';
import { retryContentPublishingJob } from '@/src/server/content/contentPublishingService';

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const { jobId } = await context.params;
  if (!z.string().uuid().safeParse(jobId).success) {
    return NextResponse.json({ error: 'Invalid jobId.' }, { status: 400 });
  }

  const sessionRes = await requireAuthenticatedSession();
  if (!sessionRes.ok) return sessionRes.response;

  const { supabase, user } = sessionRes.ctx;
  const { data: jobRow } = await supabase
    .from('content_publishing_jobs')
    .select('id, organization_id')
    .eq('id', jobId)
    .maybeSingle();

  if (!jobRow) {
    return NextResponse.json({ error: 'Publishing job not found or access denied.' }, { status: 404 });
  }

  const { data: member } = await supabase
    .from('organization_members')
    .select('role')
    .eq('organization_id', jobRow.organization_id)
    .eq('user_id', user.id)
    .eq('status', 'active')
    .maybeSingle();

  if (!member || !['owner', 'admin', 'manager', 'editor'].includes(String(member.role))) {
    return NextResponse.json({ error: 'Insufficient role permissions.' }, { status: 403 });
  }

  const result = await retryContentPublishingJob({
    supabase,
    jobId,
    userId: user.id,
  });

  return NextResponse.json(
    { ok: result.ok, error: result.error, job: result.job },
    { status: result.statusCode }
  );
}
