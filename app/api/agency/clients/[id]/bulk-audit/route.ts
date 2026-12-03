import { after, NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createUserScopedTokenClient, requireOrgAccess } from '@/src/server/authContext';
import { runCrawlJobInBackground } from '@/src/server/seo/crawlRunner';
import { consumeOrgQuota } from '@/src/server/usage/quotaService';

const bulkSchema = z.object({
  organizationId: z.string().uuid(),
  maxPagesPerSite: z.number().int().min(5).max(30).optional().default(15),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id: clientId } = await context.params;
  if (!z.string().uuid().safeParse(clientId).success) {
    return NextResponse.json({ error: 'Invalid agency client id.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = bulkSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' }, { status: 400 });
  }

  const access = await requireOrgAccess({
    organizationId: parsed.data.organizationId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  const { data: mappings } = await access.ctx.supabase
    .from('agency_client_websites')
    .select('website_id, websites(id, domain)')
    .eq('agency_client_id', clientId)
    .eq('organization_id', parsed.data.organizationId);

  if (!mappings || mappings.length === 0) {
    return NextResponse.json({ error: 'No websites assigned to this client yet.' }, { status: 400 });
  }

  const totalBudget = mappings.length * parsed.data.maxPagesPerSite;
  const quota = await consumeOrgQuota({
    supabase: access.ctx.supabase,
    organizationId: parsed.data.organizationId,
    metric: 'crawl_pages',
    units: totalBudget,
    planId: access.ctx.organization.plan_id,
    actorUserId: access.ctx.user.id,
    sourceRoute: '/api/agency/clients/bulk-audit',
  });

  if (!quota.allowed) {
    return NextResponse.json(
      { error: `Monthly crawl quota insufficient for bulk client audit (${quota.used}/${quota.limit}).` },
      { status: 429 }
    );
  }

  const bgClient = access.ctx.accessToken ? createUserScopedTokenClient(access.ctx.accessToken) : null;
  const queuedJobs: Array<{ websiteId: string; domain: string; crawlJobId: string }> = [];

  for (const row of mappings) {
    const siteRaw = Array.isArray(row.websites) ? row.websites[0] : row.websites;
    const site = siteRaw as { id: string; domain: string } | null;
    if (!site) continue;

    const config = {
      maxPages: parsed.data.maxPagesPerSite,
      maxDepth: 2,
      concurrency: 3,
      timeoutMs: 10000,
      userAgent: 'CitevyBot/1.0',
      respectRobotsTxt: true,
      checkExternalLinks: false,
    };

    const { data: crawlJob } = await access.ctx.supabase
      .from('crawl_jobs')
      .insert({
        organization_id: parsed.data.organizationId,
        website_id: site.id,
        triggered_by: access.ctx.user.id,
        status: 'queued',
        config_json: config,
        pages_discovered: 1,
        pages_crawled: 0,
        pages_queued: 1,
      })
      .select('id')
      .single();

    if (crawlJob && bgClient) {
      queuedJobs.push({ websiteId: site.id, domain: site.domain, crawlJobId: String(crawlJob.id) });
      after(async () => {
        await runCrawlJobInBackground({
          supabase: bgClient,
          organizationId: parsed.data.organizationId,
          websiteId: site.id,
          domain: site.domain,
          crawlJobId: String(crawlJob.id),
          actorUserId: access.ctx.user.id,
          config,
        });
      });
    }
  }

  await access.ctx.supabase.from('agency_client_activity').insert({
    organization_id: parsed.data.organizationId,
    agency_client_id: clientId,
    actor_user_id: access.ctx.user.id,
    activity_type: 'bulk_audit_started',
    message: `Started bulk crawl audit across ${queuedJobs.length} client website(s).`,
  });

  return NextResponse.json({ ok: true, queuedJobs }, { status: 202 });
}
