import { describe, expect, it } from 'vitest';
import {
  detectOverlappingCheckpoint,
  evaluateCheckpointPerformance,
} from '@/src/server/checkpoints/checkpointService';
import { inspectLandingHtml } from '@/src/server/landing/landingAnalyzer';

describe('Landing Page Intelligence & 14/30-Day SEO Checkpoints', () => {
  it('inspects all 19 landing dimensions, flags filler/competing CTAs, and emits proof placeholders instead of inventing proof', () => {
    const html = `
      <!doctype html>
      <html>
        <head>
          <meta name="viewport" content="width=device-width,initial-scale=1" />
          <title>Transform your workflow with Acme</title>
        </head>
        <body>
          <h1>Revolutionize your growth-ready funnel</h1>
          <p>Our cutting-edge platform takes your revenue to the next level.</p>
          <button class="cta">Get Started</button>
          <a class="btn" href="/demo">Learn More</a>
          <a class="btn" href="/pricing">Submit</a>
        </body>
      </html>
    `;

    const res = inspectLandingHtml({
      html,
      pageUrl: 'https://acme.test/',
      trafficSource: 'ads',
      conversionGoal: 'demo',
      responseTimeMs: null,
    });

    expect(res.dimensions).toHaveLength(19);
    expect(res.extractedSignals.bannedFillerMatches).toContain('revolutionize');
    expect(res.extractedSignals.bannedFillerMatches).toContain('cutting-edge');
    expect(res.extractedSignals.competingHeroCtas).toBe(true);
    expect(res.extractedSignals.hyphensInHeadings).toBeGreaterThanOrEqual(1);
    expect(res.missingProofItems.some((item) => item.includes('{{testimonial}}'))).toBe(true);

    const speedDim = res.dimensions.find((d) => d.key === 'page_speed_signals');
    expect(speedDim?.status).toBe('not_measured');
    expect(speedDim?.score).toBeNull();
  });

  it('detects 14-day same-page checkpoint overlaps and increments revert order', () => {
    const now = Date.parse('2026-12-03T12:00:00.000Z');
    const overlap = detectOverlappingCheckpoint({
      affectedUrl: '/pricing/',
      nowMs: now,
      existingCheckpoints: [
        {
          id: 'chk-1',
          affected_url: '/pricing',
          approval_status: 'deployed',
          deployed_at: '2026-11-28T10:00:00.000Z',
          checkpoint_14d_at: '2026-12-12T10:00:00.000Z',
          created_at: '2026-11-27T10:00:00.000Z',
          revert_order: 1,
        },
      ],
    });

    expect(overlap.overlapsCheckpointId).toBe('chk-1');
    expect(overlap.revertOrder).toBe(2);
    expect(overlap.windowDays).toBe(30);
    expect(overlap.overlapWarning).toContain('Revert order set to #2');
  });

  it('enforces Google update hold rule, >30% click drop rollback trigger, and non-fabricated GSC evaluation', () => {
    // 1. Google update active -> hold
    const holdEval = evaluateCheckpointPerformance({
      phase: '14d',
      gscConnected: true,
      googleUpdateDetected: true,
      baselineClicks14d: 200,
      measuredClicks: 110,
      indexed: true,
    });
    expect(holdEval.evaluationOutcome).toBe('hold_google_update');
    expect(holdEval.approvalStatus).toBe('deployed');

    // 2. >30% click drop -> rollback recommended
    const dropEval = evaluateCheckpointPerformance({
      phase: '14d',
      gscConnected: true,
      googleUpdateDetected: false,
      baselineClicks14d: 200,
      measuredClicks: 120,
      indexed: true,
    });
    expect(dropEval.evaluationOutcome).toBe('rollback_recommended');
    expect(dropEval.approvalStatus).toBe('rollback_recommended');
    expect(dropEval.rollbackRecommendationNote).toContain('40%');

    // 3. GSC disconnected & no manual clicks -> monitoring only, never healthy_pass
    const noGscEval = evaluateCheckpointPerformance({
      phase: '14d',
      gscConnected: false,
      googleUpdateDetected: false,
      indexed: true,
    });
    expect(noGscEval.evaluationOutcome).toBe('monitoring');
    expect(noGscEval.measuredSnapshot.source).toBe('gsc_disconnected');
  });
});
