import type { SupabaseClient } from '@supabase/supabase-js';
import type { OrgRole } from '@/src/server/authContext';
import type {
  AutomationEngineScope,
  AutomationMonitoringEventRecord,
} from '@/src/types/rankpilot';
import { evaluateRulesForEvents } from './rulesEngine';
import { getKillSwitchState, getOrInitSafetyPolicy } from './safetyService';

interface CandidateEvent {
  engine: AutomationEngineScope;
  event_type: string;
  severity: 'critical' | 'high' | 'medium' | 'low' | 'info';
  entity_type: string;
  entity_id: string;
  title: string;
  summary: string;
  evidence_json: Record<string, unknown>;
  dedupe_key: string;
}

function dayBucket(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export async function listMonitoringEvents(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  engine?: AutomationEngineScope;
  limit?: number;
}): Promise<AutomationMonitoringEventRecord[]> {
  let query = params.supabase
    .from('automation_event_log')
    .select('*')
    .eq('organization_id', params.organizationId)
    .eq('website_id', params.websiteId)
    .order('detected_at', { ascending: false })
    .limit(params.limit ?? 80);

  if (params.engine) {
    query = query.eq('engine', params.engine);
  }

  const { data } = await query;
  return (data ?? []) as AutomationMonitoringEventRecord[];
}

export async function runWebsiteMonitoringScan(params: {
  supabase: SupabaseClient;
  organizationId: string;
  websiteId: string;
  domain: string;
  engines?: AutomationEngineScope[];
  evaluateRules?: boolean;
  actorUserId: string;
  actorRole?: OrgRole;
  nowMs?: number;
}) {
  const now = params.nowMs ?? Date.now();
  const today = dayBucket(now);
  const [killSwitchState, safetyPolicy] = await Promise.all([
    getKillSwitchState(params.supabase, params.organizationId, params.websiteId),
    getOrInitSafetyPolicy(params.supabase, params.organizationId, params.websiteId),
  ]);

  if (killSwitchState.effectiveKillSwitchActive || safetyPolicy.automation_enabled === false) {
    return {
      blockedByKillSwitch: true,
      eventsDetected: 0,
      eventsInserted: 0,
      events: [] as AutomationMonitoringEventRecord[],
      ruleEvaluation: {
        blockedByKillSwitch: true,
        rulesEvaluated: 0,
        triggeredActions: [],
        autoExecutedCount: 0,
        skippedRules: [],
      },
    };
  }

  const selectedEngines = new Set<AutomationEngineScope>(
    params.engines ?? safetyPolicy.monitored_engines ?? ['seo', 'keywords', 'ai_visibility', 'content']
  );

  const candidates: CandidateEvent[] = [];

  // 1. SEO Engine signals (real crawl findings, crawl score history, robots/sitemap checks)
  if (selectedEngines.has('seo')) {
    const [findingsRes, crawlsRes, robotsRes, sitemapRes] = await Promise.all([
      params.supabase
        .from('seo_findings')
        .select('id, title, severity, affected_url, explanation, recommended_fix, status')
        .eq('website_id', params.websiteId)
        .eq('status', 'open')
        .in('severity', ['Critical', 'High'])
        .limit(10),
      params.supabase
        .from('crawl_jobs')
        .select('id, technical_score, completed_at')
        .eq('website_id', params.websiteId)
        .eq('status', 'completed')
        .order('completed_at', { ascending: false })
        .limit(2),
      params.supabase
        .from('robots_analyses')
        .select('id, exists, blocks_important_paths, warnings_json')
        .eq('website_id', params.websiteId)
        .order('created_at', { ascending: false })
        .limit(1),
      params.supabase
        .from('sitemap_analyses')
        .select('id, exists, reachable, total_urls')
        .eq('website_id', params.websiteId)
        .order('created_at', { ascending: false })
        .limit(1),
    ]);

    for (const f of findingsRes.data ?? []) {
      const sevRaw = String(f.severity ?? 'High').toLowerCase();
      const severity = sevRaw === 'critical' ? 'critical' : 'high';
      candidates.push({
        engine: 'seo',
        event_type: 'critical_seo_finding',
        severity,
        entity_type: 'seo_finding',
        entity_id: String(f.id),
        title: String(f.title),
        summary: String(f.explanation ?? f.recommended_fix ?? 'Critical SEO issue detected.'),
        evidence_json: {
          findingId: f.id,
          targetUrl: f.affected_url ?? '/',
          severity,
          recommendedFix: f.recommended_fix ?? null,
        },
        dedupe_key: `seo-finding:${f.id}:${today}`,
      });
    }

    const completedCrawls = crawlsRes.data ?? [];
    if (completedCrawls.length >= 2) {
      const latestScore = Number(completedCrawls[0].technical_score ?? 0);
      const prevScore = Number(completedCrawls[1].technical_score ?? 0);
      const dropPoints = prevScore - latestScore;
      if (dropPoints >= 5) {
        candidates.push({
          engine: 'seo',
          event_type: 'technical_score_drop',
          severity: dropPoints >= 15 ? 'critical' : 'high',
          entity_type: 'crawl_job',
          entity_id: String(completedCrawls[0].id),
          title: `Technical SEO score dropped by ${dropPoints} points`,
          summary: `Score declined from ${prevScore} to ${latestScore} between the two most recent completed crawls.`,
          evidence_json: {
            latestCrawlId: completedCrawls[0].id,
            latestScore,
            previousScore: prevScore,
            dropPoints,
            targetUrl: '/',
          },
          dedupe_key: `seo-score-drop:${completedCrawls[0].id}:${today}`,
        });
      }
    }

    const latestRobots = robotsRes.data?.[0];
    if (latestRobots && (latestRobots.blocks_important_paths || !latestRobots.exists)) {
      candidates.push({
        engine: 'seo',
        event_type: 'robots_sitemap_change',
        severity: latestRobots.blocks_important_paths ? 'high' : 'medium',
        entity_type: 'robots_analysis',
        entity_id: String(latestRobots.id),
        title: !latestRobots.exists
          ? 'Missing robots.txt policy file'
          : 'robots.txt blocks crawlable site paths',
        summary: !latestRobots.exists
          ? 'Latest crawl check did not detect an accessible /robots.txt file.'
          : 'Crawler inspection found Disallow rules affecting important site paths.',
        evidence_json: {
          robotsId: latestRobots.id,
          exists: Boolean(latestRobots.exists),
          blocksImportantPaths: Boolean(latestRobots.blocks_important_paths),
          targetUrl: '/robots.txt',
        },
        dedupe_key: `robots-check:${latestRobots.id}:${today}`,
      });
    }

    const latestSitemap = sitemapRes.data?.[0];
    if (latestSitemap && (!latestSitemap.exists || !latestSitemap.reachable)) {
      candidates.push({
        engine: 'seo',
        event_type: 'robots_sitemap_change',
        severity: 'high',
        entity_type: 'sitemap_analysis',
        entity_id: String(latestSitemap.id),
        title: 'XML Sitemap unreachable or missing',
        summary: 'Latest crawler sitemap verification could not fetch a valid XML sitemap.',
        evidence_json: {
          sitemapId: latestSitemap.id,
          exists: Boolean(latestSitemap.exists),
          reachable: Boolean(latestSitemap.reachable),
          targetUrl: '/sitemap.xml',
        },
        dedupe_key: `sitemap-check:${latestSitemap.id}:${today}`,
      });
    }
  }

  // 2. Keywords Engine signals (keyword opportunities & rank drops)
  if (selectedEngines.has('keywords')) {
    const [oppsRes, ranksRes] = await Promise.all([
      params.supabase
        .from('content_opportunities')
        .select('id, keyword, opportunity_type, recommended_title, target_url, priority_score, status')
        .eq('website_id', params.websiteId)
        .eq('status', 'open')
        .order('priority_score', { ascending: false })
        .limit(8),
      params.supabase
        .from('rank_tracking')
        .select('id, keyword, target_url, latest_position, previous_position')
        .eq('website_id', params.websiteId)
        .limit(15),
    ]);

    for (const opp of oppsRes.data ?? []) {
      candidates.push({
        engine: 'keywords',
        event_type: 'keyword_opportunity_detected',
        severity: Number(opp.priority_score ?? 0) >= 80 ? 'high' : 'medium',
        entity_type: 'content_opportunity',
        entity_id: String(opp.id),
        title: `Keyword Opportunity: "${opp.keyword}"`,
        summary: String(
          opp.recommended_title ?? `Open search content opportunity for "${opp.keyword}".`
        ),
        evidence_json: {
          opportunityId: opp.id,
          keyword: opp.keyword,
          priorityScore: opp.priority_score ?? null,
          targetUrl: opp.target_url ?? '/',
        },
        dedupe_key: `kw-opp:${opp.id}:${today}`,
      });
    }

    for (const rank of ranksRes.data ?? []) {
      const latestPos = rank.latest_position != null ? Number(rank.latest_position) : null;
      const prevPos = rank.previous_position != null ? Number(rank.previous_position) : null;
      if (latestPos != null && prevPos != null && latestPos - prevPos >= 3) {
        const dropPositions = latestPos - prevPos;
        candidates.push({
          engine: 'keywords',
          event_type: 'ranking_drop',
          severity: dropPositions >= 10 ? 'high' : 'medium',
          entity_type: 'rank_tracking',
          entity_id: String(rank.id),
          title: `Ranking drop for "${rank.keyword}" (#${prevPos} → #${latestPos})`,
          summary: `Tracked position slipped by ${dropPositions} places on ${rank.target_url ?? params.domain}.`,
          evidence_json: {
            rankId: rank.id,
            keyword: rank.keyword,
            previousPosition: prevPos,
            latestPosition: latestPos,
            dropPositions,
            targetUrl: rank.target_url ?? '/',
          },
          dedupe_key: `rank-drop:${rank.id}:${today}`,
        });
      }
    }
  }

  // 3. AI Visibility Engine signals (competitor-only citations & brand mention drops)
  if (selectedEngines.has('ai_visibility')) {
    const [citOppsRes, runsRes] = await Promise.all([
      params.supabase
        .from('ai_citation_opportunities')
        .select('id, opportunity_type, title, description, priority, target_url, status')
        .eq('website_id', params.websiteId)
        .eq('status', 'open')
        .limit(8),
      params.supabase
        .from('ai_visibility_runs')
        .select('id, brand_mention_rate, created_at')
        .eq('website_id', params.websiteId)
        .eq('status', 'completed')
        .order('created_at', { ascending: false })
        .limit(2),
    ]);

    for (const cit of citOppsRes.data ?? []) {
      const prioRaw = String(cit.priority ?? 'High').toLowerCase();
      candidates.push({
        engine: 'ai_visibility',
        event_type: 'competitor_citation_gain',
        severity: prioRaw === 'critical' ? 'critical' : prioRaw === 'high' ? 'high' : 'medium',
        entity_type: 'ai_citation_opportunity',
        entity_id: String(cit.id),
        title: String(cit.title),
        summary: String(cit.description ?? 'Competitor citation gap observed in AI answer runs.'),
        evidence_json: {
          citationOpportunityId: cit.id,
          opportunityType: cit.opportunity_type,
          targetUrl: cit.target_url ?? '/',
        },
        dedupe_key: `ai-cit:${cit.id}:${today}`,
      });
    }

    const aiRuns = runsRes.data ?? [];
    if (aiRuns.length >= 2) {
      const latestRate = Number(aiRuns[0].brand_mention_rate ?? 0);
      const prevRate = Number(aiRuns[1].brand_mention_rate ?? 0);
      const dropPct = Math.round((prevRate - latestRate) * 10) / 10;
      if (dropPct >= 5) {
        candidates.push({
          engine: 'ai_visibility',
          event_type: 'brand_mention_drop',
          severity: dropPct >= 15 ? 'critical' : 'high',
          entity_type: 'ai_visibility_run',
          entity_id: String(aiRuns[0].id),
          title: `AI Brand Mention Rate dropped by ${dropPct}%`,
          summary: `Brand mention rate fell from ${prevRate}% to ${latestRate}% in the latest AI visibility batch.`,
          evidence_json: {
            runId: aiRuns[0].id,
            latestRate,
            previousRate: prevRate,
            dropPct,
            targetUrl: '/',
          },
          dedupe_key: `ai-mention-drop:${aiRuns[0].id}:${today}`,
        });
      }
    }
  }

  // 4. Content Engine signals (approved drafts ready for schedule/publish, outdated content, internal link gaps)
  if (selectedEngines.has('content')) {
    const [draftsRes, linkGapsRes] = await Promise.all([
      params.supabase
        .from('content_drafts')
        .select('id, title, target_url, workflow_status, updated_at')
        .eq('website_id', params.websiteId)
        .limit(25),
      params.supabase
        .from('crawled_pages')
        .select('id, url, title, internal_links_count')
        .eq('website_id', params.websiteId)
        .eq('internal_links_count', 0)
        .limit(6),
    ]);

    const staleCutoffMs = now - 45 * 24 * 60 * 60 * 1000;
    for (const draft of draftsRes.data ?? []) {
      if (draft.workflow_status === 'approved') {
        candidates.push({
          engine: 'content',
          event_type: 'content_draft_approved',
          severity: 'info',
          entity_type: 'content_draft',
          entity_id: String(draft.id),
          title: `Approved Draft Ready: "${draft.title}"`,
          summary: `Draft "${draft.title}" is approved and ready to schedule or stage for CMS publish.`,
          evidence_json: {
            draftId: draft.id,
            title: draft.title,
            targetUrl: draft.target_url ?? '/',
          },
          dedupe_key: `draft-approved:${draft.id}:${today}`,
        });
      }

      const updatedMs = draft.updated_at ? Date.parse(String(draft.updated_at)) : NaN;
      if (Number.isFinite(updatedMs) && updatedMs < staleCutoffMs) {
        const ageDays = Math.floor((now - updatedMs) / (24 * 60 * 60 * 1000));
        candidates.push({
          engine: 'content',
          event_type: 'outdated_content',
          severity: 'low',
          entity_type: 'content_draft',
          entity_id: String(draft.id),
          title: `Stale Content (${ageDays}d old): "${draft.title}"`,
          summary: `Draft has not been reviewed in ${ageDays} days and may benefit from updated facts or links.`,
          evidence_json: {
            draftId: draft.id,
            ageDays,
            targetUrl: draft.target_url ?? '/',
          },
          dedupe_key: `draft-stale:${draft.id}:${today}`,
        });
      }
    }

    for (const page of linkGapsRes.data ?? []) {
      candidates.push({
        engine: 'content',
        event_type: 'missing_internal_links',
        severity: 'medium',
        entity_type: 'crawled_page',
        entity_id: String(page.id),
        title: `Missing internal links on ${page.url}`,
        summary: `Crawled page "${page.title ?? page.url}" currently reports 0 outbound internal links.`,
        evidence_json: {
          pageId: page.id,
          targetUrl: page.url,
          internalLinksCount: 0,
        },
        dedupe_key: `missing-links:${page.id}:${today}`,
      });
    }
  }

  // 5. System signals (failed CMS publishing jobs)
  if (selectedEngines.has('system') || selectedEngines.has('content')) {
    const { data: failedPubs } = await params.supabase
      .from('content_publishing_jobs')
      .select('id, draft_id, provider, error_message, created_at')
      .eq('website_id', params.websiteId)
      .eq('job_status', 'failed')
      .limit(5);

    for (const job of failedPubs ?? []) {
      candidates.push({
        engine: 'system',
        event_type: 'publishing_failure',
        severity: 'critical',
        entity_type: 'content_publishing_job',
        entity_id: String(job.id),
        title: `CMS Publishing Failed (${String(job.provider).toUpperCase()})`,
        summary: String(job.error_message ?? 'CMS publishing attempt failed.'),
        evidence_json: {
          publishingJobId: job.id,
          draftId: job.draft_id,
          provider: job.provider,
          targetUrl: '/content',
        },
        dedupe_key: `pub-fail:${job.id}:${today}`,
      });
    }
  }

  // Persist deduplicated events into automation_event_log
  const insertedEvents: AutomationMonitoringEventRecord[] = [];
  for (const c of candidates) {
    const { data: existing } = await params.supabase
      .from('automation_event_log')
      .select('*')
      .eq('website_id', params.websiteId)
      .eq('dedupe_key', c.dedupe_key)
      .maybeSingle();

    if (existing) continue;

    const { data: created } = await params.supabase
      .from('automation_event_log')
      .insert({
        organization_id: params.organizationId,
        website_id: params.websiteId,
        engine: c.engine,
        event_type: c.event_type,
        severity: c.severity,
        entity_type: c.entity_type,
        entity_id: c.entity_id,
        title: c.title,
        summary: c.summary,
        evidence_json: c.evidence_json,
        dedupe_key: c.dedupe_key,
      })
      .select('*')
      .maybeSingle();

    if (created) {
      insertedEvents.push(created as AutomationMonitoringEventRecord);
    }
  }

  // Fetch latest events for rule evaluation (so recently detected un-acted events can also trigger newly created rules)
  const latestEvents = await listMonitoringEvents({
    supabase: params.supabase,
    organizationId: params.organizationId,
    websiteId: params.websiteId,
    limit: 30,
  });

  const eventsToEvaluate = insertedEvents.length > 0 ? insertedEvents : latestEvents;

  const ruleEvaluation =
    params.evaluateRules !== false
      ? await evaluateRulesForEvents({
          supabase: params.supabase,
          organizationId: params.organizationId,
          websiteId: params.websiteId,
          domain: params.domain,
          events: eventsToEvaluate,
          actorUserId: params.actorUserId,
          actorRole: params.actorRole,
          nowMs: now,
        })
      : {
          blockedByKillSwitch: false,
          rulesEvaluated: 0,
          triggeredActions: [],
          autoExecutedCount: 0,
          skippedRules: [],
        };

  return {
    blockedByKillSwitch: false,
    eventsDetected: candidates.length,
    eventsInserted: insertedEvents.length,
    events: insertedEvents.length > 0 ? insertedEvents : latestEvents,
    ruleEvaluation,
  };
}
