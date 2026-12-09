import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as playgroundStatusGet } from '@/app/api/playground/status/route';
import { AUTOMATION_MAP_NODES } from '@/src/components/playground/automationMapData';
import { PLAYGROUND_MODULES, PLAYGROUND_SCENARIOS } from '@/src/components/playground/playgroundData';

describe('Phase 6 — Interactive Playground & 11-Node Visual Automation Map', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('defines all 9 simulated interactive playground modules and realistic domain scenarios', () => {
    expect(PLAYGROUND_MODULES).toHaveLength(9);
    const ids = PLAYGROUND_MODULES.map((m) => m.id);
    expect(ids).toEqual([
      'website-audit',
      'seo-explorer',
      'ai-visibility',
      'citation-map',
      'content-studio',
      'automation-workflow',
      'autopilot-approval',
      'kill-switch',
      'growth-analytics',
    ]);

    expect(PLAYGROUND_SCENARIOS.length).toBeGreaterThanOrEqual(3);
    for (const sc of PLAYGROUND_SCENARIOS) {
      expect(sc.crawledPages.length).toBeGreaterThan(0);
      expect(sc.seoFindings.length).toBeGreaterThan(0);
      expect(sc.aiVisibilityPrompts.length).toBeGreaterThan(0);
      expect(sc.citationSources.length).toBeGreaterThan(0);
      expect(sc.growthSeries['30d'].length).toBeGreaterThan(0);
    }
  });

  it('defines all 11 Visual Automation Map pipeline nodes with schema tables and requirements', () => {
    expect(AUTOMATION_MAP_NODES).toHaveLength(11);
    expect(AUTOMATION_MAP_NODES.map((n) => n.title)).toEqual([
      'Website',
      'Crawler',
      'SEO Intelligence',
      'AI Visibility',
      'AEO/GEO',
      'Growth Strategy',
      'Content Studio',
      'Approval Gate',
      'AutoPilot',
      'Verification',
      'Reporting',
    ]);

    for (const node of AUTOMATION_MAP_NODES) {
      expect(node.purpose.length).toBeGreaterThan(10);
      expect(node.inputData.length).toBeGreaterThan(5);
      expect(node.processingLogic.length).toBeGreaterThan(10);
      expect(node.outputData.length).toBeGreaterThan(5);
      expect(node.databaseRecords.length).toBeGreaterThan(0);
      expect(node.requiredIntegrations.length).toBeGreaterThan(0);
    }
  });

  it('returns truthful non-secret nodeStatuses for all 11 nodes from /api/playground/status', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
    vi.stubEnv('GEMINI_API_KEY', '');
    vi.stubEnv('CRON_SECRET', 'super_secret_should_never_leak');

    const res = await playgroundStatusGet(
      new NextRequest('https://citevy.ai/api/playground/status')
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    const raw = JSON.stringify(body);
    expect(raw).not.toContain('super_secret_should_never_leak');
    expect(body.environmentSummary.cronSecretConfigured).toBe(true);
    expect(body.environmentSummary.supabaseConfigured).toBe(false);

    for (const node of AUTOMATION_MAP_NODES) {
      expect(body.nodeStatuses[node.id]).toBeDefined();
      expect(['connected', 'partial', 'not_configured']).toContain(
        body.nodeStatuses[node.id].status
      );
    }
  });
});
