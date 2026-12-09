import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  createCalendarItemSchema,
  createCampaignSchema,
  updateCalendarItemSchema,
} from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import { listCampaignsAndCalendar } from '@/src/server/content/contentCalendarService';

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const websiteId = sp.get('websiteId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  try {
    const data = await listCampaignsAndCalendar({
      supabase: access.ctx.supabase,
      websiteId,
      workflowState: sp.get('workflowState') ?? undefined,
      assigneeUserId: sp.get('assigneeUserId') ?? undefined,
      topicFilter: sp.get('topic') ?? undefined,
      fromDate: sp.get('fromDate') ?? undefined,
      toDate: sp.get('toDate') ?? undefined,
    });
    return NextResponse.json(data, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed loading content calendar.' },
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

  const kind = typeof body === 'object' && body !== null && 'kind' in body ? (body as { kind?: unknown }).kind : 'item';

  if (kind === 'campaign') {
    const parsed = createCampaignSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid campaign payload.' },
        { status: 400 }
      );
    }
    const d = parsed.data;
    const access = await requireWebsiteAccess({
      websiteId: d.websiteId,
      allowedRoles: ['owner', 'admin', 'manager', 'editor'],
    });
    if (!access.ok) return access.response;

    const { data: campaign, error } = await access.ctx.supabase
      .from('content_campaigns')
      .insert({
        organization_id: access.ctx.organization.id,
        website_id: d.websiteId,
        name: d.name,
        objective: d.objective,
        target_audience: d.targetAudience,
        primary_topic: d.primaryTopic,
        start_date: d.startDate || null,
        end_date: d.endDate || null,
        created_by: access.ctx.user.id,
      })
      .select('*')
      .single();

    if (error || !campaign) {
      return NextResponse.json({ error: error?.message ?? 'Failed creating campaign.' }, { status: 500 });
    }
    return NextResponse.json({ campaign }, { status: 201 });
  }

  const parsed = createCalendarItemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid calendar item payload.' },
      { status: 400 }
    );
  }
  const d = parsed.data;
  const access = await requireWebsiteAccess({
    websiteId: d.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  const { data: item, error } = await access.ctx.supabase
    .from('content_calendar_items')
    .insert({
      organization_id: access.ctx.organization.id,
      website_id: d.websiteId,
      campaign_id: d.campaignId ?? null,
      brief_id: d.briefId ?? null,
      draft_id: d.draftId ?? null,
      title: d.title,
      topic: d.topic || d.title,
      target_keyword: d.targetKeyword ?? null,
      target_url: d.targetUrl || '/',
      assignee_user_id: d.assigneeUserId ?? null,
      assignee_email: d.assigneeEmail ?? null,
      workflow_state: d.workflowState,
      scheduled_publish_at: d.scheduledPublishAt || null,
      due_at: d.dueAt || null,
      notes: d.notes,
      created_by: access.ctx.user.id,
    })
    .select('*')
    .single();

  if (error || !item) {
    return NextResponse.json({ error: error?.message ?? 'Failed creating calendar item.' }, { status: 500 });
  }
  return NextResponse.json({ item }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = updateCalendarItemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid calendar item update payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const websiteId =
    typeof body === 'object' && body !== null && 'websiteId' in body
      ? String((body as { websiteId?: unknown }).websiteId ?? '')
      : '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId is required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({
    websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  const patch: Record<string, unknown> = {};
  if (d.campaignId !== undefined) patch.campaign_id = d.campaignId;
  if (d.briefId !== undefined) patch.brief_id = d.briefId;
  if (d.draftId !== undefined) patch.draft_id = d.draftId;
  if (d.title !== undefined) patch.title = d.title;
  if (d.assigneeUserId !== undefined) patch.assignee_user_id = d.assigneeUserId;
  if (d.assigneeEmail !== undefined) patch.assignee_email = d.assigneeEmail;
  if (d.workflowState !== undefined) patch.workflow_state = d.workflowState;
  if (d.scheduledPublishAt !== undefined) patch.scheduled_publish_at = d.scheduledPublishAt;
  if (d.dueAt !== undefined) patch.due_at = d.dueAt;
  if (d.notes !== undefined) patch.notes = d.notes;

  const { data: item, error } = await access.ctx.supabase
    .from('content_calendar_items')
    .update(patch)
    .eq('id', d.itemId)
    .eq('website_id', websiteId)
    .select('*')
    .maybeSingle();

  if (error || !item) {
    return NextResponse.json({ error: 'Calendar item not found.' }, { status: 404 });
  }
  return NextResponse.json({ item }, { status: 200 });
}

export async function DELETE(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const websiteId = sp.get('websiteId') ?? '';
  const itemId = sp.get('itemId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success || !z.string().uuid().safeParse(itemId).success) {
    return NextResponse.json({ error: 'Valid websiteId and itemId are required.' }, { status: 400 });
  }

  const access = await requireWebsiteAccess({
    websiteId,
    allowedRoles: ['owner', 'admin', 'manager'],
  });
  if (!access.ok) return access.response;

  const { error } = await access.ctx.supabase
    .from('content_calendar_items')
    .delete()
    .eq('id', itemId)
    .eq('website_id', websiteId);

  if (error) return NextResponse.json({ error: 'Failed deleting calendar item.' }, { status: 500 });
  return NextResponse.json({ ok: true }, { status: 200 });
}
