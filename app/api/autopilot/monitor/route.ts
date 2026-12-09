import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { runMonitoringScanSchema } from '@/src/lib/validation/schemas';
import { requireWebsiteAccess } from '@/src/server/authContext';
import {
  listMonitoringEvents,
  runWebsiteMonitoringScan,
} from '@/src/server/autopilot/monitoringService';
import type { AutomationEngineScope } from '@/src/types/rankpilot';

export async function GET(request: NextRequest) {
  const websiteId = request.nextUrl.searchParams.get('websiteId') ?? '';
  if (!z.string().uuid().safeParse(websiteId).success) {
    return NextResponse.json({ error: 'Valid websiteId query parameter is required.' }, { status: 400 });
  }

  const engineParam = request.nextUrl.searchParams.get('engine');
  const validEngines: AutomationEngineScope[] = ['seo', 'keywords', 'ai_visibility', 'content', 'system'];
  const engine =
    engineParam && validEngines.includes(engineParam as AutomationEngineScope)
      ? (engineParam as AutomationEngineScope)
      : undefined;

  const access = await requireWebsiteAccess({ websiteId });
  if (!access.ok) return access.response;

  const events = await listMonitoringEvents({
    supabase: access.ctx.supabase,
    organizationId: access.ctx.organization.id,
    websiteId: access.ctx.website.id,
    engine,
    limit: 100,
  });

  return NextResponse.json({ events }, { status: 200 });
}

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = runMonitoringScanSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid monitoring scan payload.' },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const access = await requireWebsiteAccess({
    websiteId: d.websiteId,
    allowedRoles: ['owner', 'admin', 'manager', 'editor'],
  });
  if (!access.ok) return access.response;

  try {
    const result = await runWebsiteMonitoringScan({
      supabase: access.ctx.supabase,
      organizationId: access.ctx.organization.id,
      websiteId: access.ctx.website.id,
      domain: access.ctx.website.domain,
      engines: d.engines,
      evaluateRules: d.evaluateRules,
      actorUserId: access.ctx.user.id,
      actorRole: access.ctx.role,
    });

    if (result.blockedByKillSwitch) {
      return NextResponse.json(
        { error: 'Monitoring scan & rule evaluation blocked while Kill Switch or Automation Pause is active.', result },
        { status: 423 }
      );
    }

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Monitoring scan failed.' },
      { status: 500 }
    );
  }
}
