import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { updateRecommendationStatusSchema } from '@/src/lib/validation/schemas';
import { requireAuthenticatedSession } from '@/src/server/authContext';
import { serverLog } from '@/src/server/logger';

const idSchema = z.string().uuid('Invalid recommendation ID.');

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const validId = idSchema.safeParse(id);
  if (!validId.success) {
    return NextResponse.json({ error: validId.error.issues[0]?.message ?? 'Invalid ID.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = updateRecommendationStatusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid recommendation status.' },
      { status: 400 }
    );
  }

  const session = await requireAuthenticatedSession();
  if (!session.ok) return session.response;

  const { supabase, user } = session.ctx;

  const action = parsed.data.action;
  let nextStatus = parsed.data.status;
  const updatePayload: Record<string, unknown> = {};

  if (action === 'approve') {
    nextStatus = 'approved';
    updatePayload.status = 'approved';
    updatePayload.rejected_reason = null;
  } else if (action === 'reject') {
    nextStatus = 'dismissed';
    updatePayload.status = 'dismissed';
    updatePayload.rejected_reason = parsed.data.rejectedReason ?? 'Dismissed by team';
  } else if (action === 'assign') {
    updatePayload.assigned_to = parsed.data.assignedTo ?? null;
  } else if (action === 'mark_manual_done') {
    nextStatus = 'completed';
    updatePayload.status = 'completed';
    updatePayload.verification_status = 'manual_completed';
  } else if (action === 'verify_via_crawl') {
    const { data: recRow } = await supabase
      .from('recommendations')
      .select('id, website_id, organization_id, rule_id, affected_pages, title')
      .eq('id', validId.data)
      .maybeSingle();

    if (!recRow) {
      return NextResponse.json({ error: 'Recommendation not found or access denied.' }, { status: 404 });
    }

    const { data: latestCompleted } = await supabase
      .from('crawl_jobs')
      .select('id, status')
      .eq('website_id', recRow.website_id)
      .eq('status', 'completed')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!latestCompleted) {
      return NextResponse.json(
        { error: 'Run a fresh completed crawl before verifying fix resolution.' },
        { status: 400 }
      );
    }

    const affectedPages = Array.isArray(recRow.affected_pages)
      ? recRow.affected_pages.map(String)
      : [];

    const [{ data: matchingFindings }, { data: inspectedPages }] = await Promise.all([
      supabase
        .from('seo_findings')
        .select('id, affected_url')
        .eq('crawl_job_id', latestCompleted.id)
        .eq('rule_id', String(recRow.rule_id ?? ''))
        .eq('status', 'open'),
      affectedPages.length > 0
        ? supabase
            .from('crawled_pages')
            .select('url, http_status, blocked_by_robots')
            .eq('crawl_job_id', latestCompleted.id)
            .in('url', affectedPages)
        : Promise.resolve({ data: [] }),
    ]);

    if ((matchingFindings ?? []).length > 0) {
      updatePayload.verification_status = 'still_failing';
      updatePayload.verified_by_crawl_id = latestCompleted.id;
    } else if (
      affectedPages.length > 0 &&
      (!(inspectedPages ?? []).length ||
        (inspectedPages ?? []).some((p) => p.blocked_by_robots || Number(p.http_status) === 0 || Number(p.http_status) >= 500))
    ) {
      return NextResponse.json(
        {
          error:
            'Latest crawl did not cleanly inspect all affected URLs, so this fix cannot be marked verified yet.',
        },
        { status: 409 }
      );
    } else {
      nextStatus = 'completed';
      updatePayload.status = 'completed';
      updatePayload.verification_status = 'verified_fixed';
      updatePayload.verified_by_crawl_id = latestCompleted.id;
    }
  } else if (nextStatus) {
    updatePayload.status = nextStatus;
  }

  if (Object.keys(updatePayload).length === 0) {
    return NextResponse.json({ error: 'No recommendation changes specified.' }, { status: 400 });
  }

  // RLS recommendations_update_editor enforces org membership & owner/admin/editor role
  const { data: updated, error } = await supabase
    .from('recommendations')
    .update(updatePayload)
    .eq('id', validId.data)
    .select(
      'id, organization_id, website_id, status, title, assigned_to, rejected_reason, verification_status, verified_by_crawl_id'
    )
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: 'Failed to update recommendation.' }, { status: 500 });
  }

  if (!updated) {
    return NextResponse.json(
      { error: 'Recommendation not found or insufficient permissions.' },
      { status: 404 }
    );
  }

  await supabase.from('audit_logs').insert({
    organization_id: updated.organization_id,
    actor_user_id: user.id,
    event_type: `recommendation.${action ?? nextStatus ?? 'updated'}`,
    resource_type: 'recommendation',
    resource_id: updated.id,
    metadata: {
      title: updated.title,
      verification_status: updated.verification_status,
      rejected_reason: updated.rejected_reason,
    },
  });

  serverLog('info', 'recommendation.updated', {
    userId: user.id,
    recommendationId: updated.id,
    action: action ?? nextStatus ?? 'update',
    verificationStatus: updated.verification_status,
  });

  return NextResponse.json({ ok: true, recommendation: updated }, { status: 200 });
}
