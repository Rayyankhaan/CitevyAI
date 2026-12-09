import type { SupabaseClient } from '@supabase/supabase-js';

export async function listCampaignsAndCalendar(params: {
  supabase: SupabaseClient;
  websiteId: string;
  workflowState?: string;
  assigneeUserId?: string;
  topicFilter?: string;
  fromDate?: string;
  toDate?: string;
}) {
  const [campaignsRes, membersRes] = await Promise.all([
    params.supabase
      .from('content_campaigns')
      .select('*')
      .eq('website_id', params.websiteId)
      .order('created_at', { ascending: false })
      .limit(50),
    params.supabase
      .from('websites')
      .select('organization_id')
      .eq('id', params.websiteId)
      .single(),
  ]);

  let itemsQuery = params.supabase
    .from('content_calendar_items')
    .select('*')
    .eq('website_id', params.websiteId)
    .order('due_at', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: false })
    .limit(100);

  if (params.workflowState && params.workflowState !== 'all') {
    itemsQuery = itemsQuery.eq('workflow_state', params.workflowState);
  }
  if (params.assigneeUserId && params.assigneeUserId !== 'all') {
    itemsQuery = itemsQuery.eq('assignee_user_id', params.assigneeUserId);
  }
  if (params.fromDate) {
    itemsQuery = itemsQuery.gte('due_at', params.fromDate);
  }
  if (params.toDate) {
    itemsQuery = itemsQuery.lte('due_at', params.toDate);
  }

  const itemsRes = await itemsQuery;
  if (campaignsRes.error) throw new Error(campaignsRes.error.message);
  if (itemsRes.error) throw new Error(itemsRes.error.message);

  let items = itemsRes.data ?? [];
  if (params.topicFilter && params.topicFilter.trim()) {
    const q = params.topicFilter.trim().toLowerCase();
    items = items.filter(
      (it) =>
        String(it.topic ?? '').toLowerCase().includes(q) ||
        String(it.title ?? '').toLowerCase().includes(q) ||
        String(it.target_keyword ?? '').toLowerCase().includes(q)
    );
  }

  let teamMembers: Array<{ user_id: string | null; invited_email: string; role: string }> = [];
  if (membersRes.data?.organization_id) {
    const { data: orgMembers } = await params.supabase
      .from('organization_members')
      .select('user_id, invited_email, role')
      .eq('organization_id', membersRes.data.organization_id)
      .eq('status', 'active')
      .limit(50);
    teamMembers = orgMembers ?? [];
  }

  return {
    campaigns: campaignsRes.data ?? [],
    items,
    teamMembers,
  };
}

export async function recordContentApprovalDecision(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  draftId: string;
  actorUserId: string;
  actorEmail: string | null;
  decision: 'submitted_for_review' | 'approved' | 'changes_requested' | 'rejected';
  comment: string;
}) {
  const { data: draft, error: dErr } = await params.supabase
    .from('content_drafts')
    .select('id, current_version, status')
    .eq('id', params.draftId)
    .eq('website_id', params.websiteId)
    .maybeSingle();

  if (dErr || !draft) {
    throw new Error('Content draft not found for approval.');
  }

  const nextDraftStatus =
    params.decision === 'submitted_for_review'
      ? 'in_review'
      : params.decision === 'approved'
      ? 'approved'
      : 'draft';

  const { data: approvalRow, error: aErr } = await params.supabase
    .from('content_approvals')
    .insert({
      organization_id: params.organizationId,
      website_id: params.websiteId,
      draft_id: params.draftId,
      version_number: Number(draft.current_version ?? 1),
      decision: params.decision,
      comment: params.comment,
      actor_user_id: params.actorUserId,
      actor_email: params.actorEmail,
    })
    .select('*')
    .single();

  if (aErr || !approvalRow) {
    throw new Error(aErr?.message ?? 'Failed recording approval decision.');
  }

  const { data: updatedDraft, error: uErr } = await params.supabase
    .from('content_drafts')
    .update({
      status: nextDraftStatus,
      updated_by: params.actorUserId,
    })
    .eq('id', params.draftId)
    .select('*')
    .single();

  if (uErr) throw new Error(uErr.message);

  // Sync linked calendar item state cleanly (approved != published!)
  const calendarState =
    params.decision === 'submitted_for_review'
      ? 'review'
      : params.decision === 'approved'
      ? 'approved'
      : 'drafting';
  await params.supabase
    .from('content_calendar_items')
    .update({ workflow_state: calendarState })
    .eq('draft_id', params.draftId);

  return { approval: approvalRow, draft: updatedDraft };
}
