import { describe, expect, it } from 'vitest';
import {
  keywordResearchCreateSchema,
  upsertPageMapSchema,
} from '@/src/lib/validation/schemas';
import {
  computeCommercialPriorityScore,
  detectKeywordCannibalization,
  detectThinClusterPages,
  evaluateCommodityTest,
  evaluateOnPageChecklist,
} from '@/src/server/strategy/keywordPlanner';

describe('SEO Strategy Planner Rules & Data Hygiene', () => {
  it('ranks buyer intent above informational traffic and handles null research metrics cleanly', () => {
    const transactionalScore = computeCommercialPriorityScore({
      searchIntent: 'Transactional',
      monthlyVolume: null,
      keywordDifficulty: null,
      cpcUsd: null,
    });
    const infoScore = computeCommercialPriorityScore({
      searchIntent: 'Informational',
      monthlyVolume: 12000,
      keywordDifficulty: 20,
      cpcUsd: 0.2,
    });
    expect(transactionalScore).toBeGreaterThan(infoScore);

    const parsedKw = keywordResearchCreateSchema.safeParse({
      websiteId: '11111111-1111-4111-8111-111111111111',
      keyword: 'dental implants bangalore',
      searchIntent: 'Transactional',
      monthlyVolume: null,
      keywordDifficulty: null,
      cpcUsd: null,
      researchSource: 'Manual / Unresearched',
      countryDatabase: 'IN',
    });
    expect(parsedKw.success).toBe(true);
    if (parsedKw.success) {
      expect(parsedKw.data.monthlyVolume).toBeNull();
      expect(parsedKw.data.keywordDifficulty).toBeNull();
      expect(parsedKw.data.cpcUsd).toBeNull();
    }
  });

  it('detects both duplicate primary queries and primary-vs-supporting cannibalization', () => {
    const { alerts, groupByPageId } = detectKeywordCannibalization([
      {
        id: 'p1',
        pageUrl: '/services/implants',
        primaryQuery: 'Dental Implants Bangalore',
        supportingQueries: ['tooth replacement cost'],
        status: 'Proposed',
      },
      {
        id: 'p2',
        pageUrl: '/blog/implants-guide',
        primaryQuery: 'dental implants bangalore',
        supportingQueries: [],
        status: 'Shipped',
      },
      {
        id: 'p3',
        pageUrl: '/treatments/crowns',
        primaryQuery: 'zirconia crowns',
        supportingQueries: ['dental implants bangalore'],
        status: 'Proposed',
      },
    ]);

    expect(alerts.some((a) => a.conflictType === 'duplicate_primary_query')).toBe(true);
    expect(alerts.some((a) => a.conflictType === 'primary_supporting_overlap')).toBe(true);
    expect(groupByPageId.get('p1')).toBe('dup:dental implants bangalore');
    expect(groupByPageId.get('p3')).toBe('overlap:dental implants bangalore');
  });

  it('enforces the Commodity Test (>= 2 unique first-party evidence items) and thin cluster checks', () => {
    expect(evaluateCommodityTest(['Single item only']).passed).toBe(false);
    expect(evaluateCommodityTest(['Same item', 'Same item']).passed).toBe(false);
    expect(
      evaluateCommodityTest([
        '2025 patient audit outcomes (n=94)',
        'Original clinic pricing breakdown table',
      ]).passed
    ).toBe(true);

    const thinWarnings = detectThinClusterPages([
      {
        id: 'c1',
        pageName: 'Dental Software for Clinics in Austin',
        targetUrl: '/locations/austin',
        clusterType: 'location',
        primaryQuery: 'dental software austin',
        commodityEvidence: ['Item one evidence', 'Item two evidence'],
      },
      {
        id: 'c2',
        pageName: 'Dental Software for Clinics in Dallas',
        targetUrl: '/locations/dallas',
        clusterType: 'location',
        primaryQuery: 'dental software dallas',
        commodityEvidence: ['Item one evidence', 'Item two evidence'],
      },
      {
        id: 'c3',
        pageName: 'Dental Software for Orthodontics',
        targetUrl: '/industries/orthodontics',
        clusterType: 'industry',
        primaryQuery: 'orthodontic software',
        commodityEvidence: [],
      },
    ]);

    expect(thinWarnings.get('c1')).toContain('Near-duplicate cluster');
    expect(thinWarnings.get('c3')).toContain('Thin cluster risk');
  });

  it('requires a 301 redirect plan whenever modifying an existing URL and scores on-page checklist at 81+ green target', () => {
    const missingRedirect = upsertPageMapSchema.safeParse({
      websiteId: '11111111-1111-4111-8111-111111111111',
      pageUrl: '/old-services',
      proposedNewUrl: '/services/new-url',
    });
    expect(missingRedirect.success).toBe(false);

    const withRedirect = upsertPageMapSchema.safeParse({
      websiteId: '11111111-1111-4111-8111-111111111111',
      pageUrl: '/old-services',
      proposedNewUrl: '/services/new-url',
      redirectPlan: '301 /old-services -> /services/new-url',
    });
    expect(withRedirect.success).toBe(true);

    const checklist = evaluateOnPageChecklist({
      pageUrl: '/dental-implants',
      title: 'Dental Implants in Indiranagar | Kora Dental',
      metaDescription: 'Book a 3D CBCT dental implants scan in Indiranagar with transparent pricing.',
      h1Texts: ['Dental Implants in Indiranagar'],
      headings: [{ tag: 'h2', text: 'How dental implants work' }],
      internalLinksCount: 4,
      incomingInternalLinks: 3,
      imagesTotal: 2,
      imagesMissingAlt: 0,
      wordCount: 850,
      primaryQuery: 'dental implants',
      hasCannibalization: false,
      commodityEvidenceCount: 2,
    });
    expect(checklist.greenScore).toBeGreaterThanOrEqual(81);
    expect(checklist.band).toBe('green');
  });
});
