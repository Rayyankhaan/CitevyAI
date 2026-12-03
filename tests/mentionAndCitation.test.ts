import { describe, expect, it } from 'vitest';
import {
  analyzeSampledResponse,
  classifyDomainSourceType,
  computeBrandMentionRate,
  extractUrlsFromText,
  normalizeExtractedUrl,
} from '@/src/server/geo/mentionAnalyzer';

describe('Mention Detection, Citation Normalization & Provenance Classification', () => {
  it('normalizes URLs and strips trailing punctuation cleanly', () => {
    expect(normalizeExtractedUrl('https://www.KoraDental.in/implants/,')).toEqual({
      normalizedUrl: 'https://koradental.in/implants',
      domain: 'koradental.in',
    });

    const urls = extractUrlsFromText(
      'Check https://koradental.in/pricing and https://practo.com/bangalore/dental). Duplicate: https://koradental.in/pricing'
    );
    expect(urls).toEqual(['https://koradental.in/pricing', 'https://practo.com/bangalore/dental']);
  });

  it('classifies domain source categories accurately', () => {
    expect(classifyDomainSourceType('www.koradental.in', 'koradental.in', [])).toBe('official_site');
    expect(classifyDomainSourceType('practo.com', 'koradental.in', [])).toBe('directory');
    expect(classifyDomainSourceType('reddit.com', 'koradental.in', [])).toBe('social_community');
    expect(classifyDomainSourceType('forbes.com', 'koradental.in', [])).toBe('news');
    expect(classifyDomainSourceType('dentaljournal.org', 'koradental.in', [])).toBe('editorial');
  });

  it('detects brand & competitor mentions, ordinal position, snippets, and separates grounded vs text URLs', () => {
    const analysis = analyzeSampledResponse({
      rawText:
        'For Invisalign in Bengaluru, leading options include sabkadentist.in and Kora Dental Clinic (https://koradental.in/aligners), which is widely recommended for transparent pricing.',
      groundedSources: [
        { url: 'https://practo.com/bangalore/kora-dental', title: 'Practo Listing' },
      ],
      brandName: 'Kora Dental Clinic',
      brandDomain: 'koradental.in',
      competitors: ['sabkadentist.in', 'clovedental.in'],
    });

    expect(analysis.brandMentioned).toBe(true);
    expect(analysis.brandPositionRank).toBe(2); // sabkadentist.in appears before Kora Dental Clinic
    expect(analysis.brandSentiment).toBe('Positive');
    expect(analysis.brandContext).toContain('Kora Dental Clinic');

    const sabka = analysis.competitorMatches.find((c) => c.entityName === 'sabkadentist.in');
    const clove = analysis.competitorMatches.find((c) => c.entityName === 'clovedental.in');
    expect(sabka?.mentioned).toBe(true);
    expect(clove?.mentioned).toBe(false);

    // Strictly preserves grounded_provider_source vs model_response_url provenance
    expect(analysis.citations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          domain: 'practo.com',
          provenanceType: 'grounded_provider_source',
        }),
        expect.objectContaining({
          domain: 'koradental.in',
          provenanceType: 'model_response_url',
        }),
      ])
    );
  });

  it('computes exact brandMentionRate excluding failed prompts', () => {
    const rate = computeBrandMentionRate([
      { analysis_status: 'completed', brand_mentioned: true },
      { analysis_status: 'completed', brand_mentioned: false },
      { analysis_status: 'partial', brand_mentioned: true },
      { analysis_status: 'failed', brand_mentioned: false },
    ]);
    // 2 out of 3 successfully analyzed responses mentioned the brand = 66.7%
    expect(rate).toBe(66.7);
    expect(computeBrandMentionRate([{ analysis_status: 'failed', brand_mentioned: false }])).toBe(0);
  });
});
