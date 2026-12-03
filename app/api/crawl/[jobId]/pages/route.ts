import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { paginationQuerySchema } from '@/src/lib/validation/schemas';
import { requireAuthenticatedSession } from '@/src/server/authContext';

const jobIdSchema = z.string().uuid('Invalid crawl job ID.');

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const { jobId } = await context.params;
  const validJob = jobIdSchema.safeParse(jobId);
  if (!validJob.success) {
    return NextResponse.json({ error: validJob.error.issues[0]?.message ?? 'Invalid jobId.' }, { status: 400 });
  }

  const parsedQuery = paginationQuerySchema.safeParse({
    page: request.nextUrl.searchParams.get('page') ?? '1',
    pageSize: request.nextUrl.searchParams.get('pageSize') ?? '25',
    search: request.nextUrl.searchParams.get('search') ?? '',
  });
  if (!parsedQuery.success) {
    return NextResponse.json({ error: parsedQuery.error.issues[0]?.message ?? 'Invalid query params.' }, { status: 400 });
  }

  const session = await requireAuthenticatedSession();
  if (!session.ok) return session.response;

  const { supabase } = session.ctx;

  // Verify RLS access to job
  const { data: jobExists } = await supabase
    .from('crawl_jobs')
    .select('id')
    .eq('id', validJob.data)
    .maybeSingle();

  if (!jobExists) {
    return NextResponse.json({ error: 'Crawl job not found or access denied.' }, { status: 404 });
  }

  const { page, pageSize, search } = parsedQuery.data;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = supabase
    .from('crawled_pages')
    .select(
      'id, url, final_url, depth, http_status, response_time_ms, html_size_bytes, title, meta_description, canonical_url, robots_meta, x_robots_tag, is_indexable, blocked_by_robots, redirect_chain, h1_texts, internal_links_count, external_links_count, incoming_internal_links, broken_links_json, images_total, images_missing_alt, images_missing_dimensions, html_lang, has_viewport, has_mixed_content, schema_types, json_ld_valid, script_count, stylesheet_count, word_count, error_message, crawled_at',
      { count: 'exact' }
    )
    .eq('crawl_job_id', validJob.data)
    .order('depth', { ascending: true })
    .order('crawled_at', { ascending: true })
    .range(from, to);

  if (search) {
    query = query.or(`url.ilike.%${search}%,title.ilike.%${search}%`);
  }

  const { data: pages, count, error } = await query;

  if (error) {
    return NextResponse.json({ error: 'Failed to load crawled pages.' }, { status: 500 });
  }

  return NextResponse.json(
    {
      pages: pages ?? [],
      total: count ?? 0,
      page,
      pageSize,
    },
    { status: 200 }
  );
}
