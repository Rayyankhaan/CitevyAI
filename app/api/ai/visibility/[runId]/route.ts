import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthenticatedSession } from '@/src/server/authContext';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ runId: string }> }
) {
  const { runId } = await context.params;
  if (!z.string().uuid().safeParse(runId).success) {
    return NextResponse.json({ error: 'Invalid runId parameter.' }, { status: 400 });
  }

  const sessionRes = await requireAuthenticatedSession();
  if (!sessionRes.ok) return sessionRes.response;

  const { supabase } = sessionRes.ctx;

  // RLS on ai_visibility_runs restricts visibility to owning org members
  const { data: run, error: runErr } = await supabase
    .from('ai_visibility_runs')
    .select('*')
    .eq('id', runId)
    .maybeSingle();

  if (runErr) {
    return NextResponse.json({ error: 'Failed loading AI visibility run.' }, { status: 500 });
  }

  if (!run) {
    return NextResponse.json({ error: 'Visibility run not found or access denied.' }, { status: 404 });
  }

  const [{ data: responses }, { data: mentions }, { data: citations }] = await Promise.all([
    supabase
      .from('ai_visibility_responses')
      .select('*')
      .eq('run_id', runId)
      .order('sampled_at', { ascending: true }),
    supabase
      .from('ai_brand_mentions')
      .select('*')
      .eq('run_id', runId),
    supabase
      .from('ai_citation_sources')
      .select('*')
      .eq('run_id', runId),
  ]);

  return NextResponse.json(
    {
      run,
      responses: responses ?? [],
      mentions: mentions ?? [],
      citations: citations ?? [],
    },
    { status: 200 }
  );
}
