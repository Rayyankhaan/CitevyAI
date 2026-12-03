import { describe, expect, it } from 'vitest';
import {
  contentGenerateSchema,
  contentUpdateSchema,
  knowledgeReviewSchema,
} from '@/src/lib/validation/schemas';
import { AEO_SCHEMA_DISCLAIMER } from '@/src/server/aeo/aeoAnalyzer';
import { countWords } from '@/src/server/content/contentService';
import { extractDeterministicKnowledgeFromProfile } from '@/src/server/knowledge/knowledgeExtractor';

describe('AEO Disclaimers, Content Studio Validation & Business Knowledge Graph Provenance', () => {
  it('extracts verified facts from profile/locations and keeps crawled candidates pending_review', () => {
    const items = extractDeterministicKnowledgeFromProfile({
      website: {
        domain: 'koradental.in',
        business_name: 'Kora Dental Clinic',
        industry: 'Healthcare',
        region_label: 'Bengaluru, India',
      },
      locations: [
        {
          name: 'Kora Dental — Indiranagar',
          address: '100 Feet Road',
          city: 'Bengaluru',
          phone: '+91 80 4123 9001',
        },
      ],
      crawledPages: [
        {
          url: 'https://koradental.in/implants',
          title: 'Dental Implants in Bengaluru',
          meta_description: 'Titanium & zirconia dental implants with digital planning.',
          h1_texts: ['Dental Implants'],
          schema_types: ['MedicalProcedure', 'FAQPage'],
        },
      ],
    });

    const business = items.find((i) => i.entityType === 'business');
    expect(business?.sourceOrigin).toBe('website_profile');
    expect(business?.verificationStatus).toBe('verified');

    const location = items.find((i) => i.entityType === 'location');
    expect(location?.sourceOrigin).toBe('business_location');
    expect(location?.verificationStatus).toBe('verified');

    // Crawled page candidate must NEVER auto-promote to verified
    const crawled = items.find((i) => i.sourceOrigin === 'crawled_page');
    expect(crawled?.verificationStatus).toBe('pending_review');
    expect(crawled?.sourceUrl).toBe('https://koradental.in/implants');
  });

  it('enforces Content Studio generation, versioning, and Knowledge review schemas', () => {
    expect(
      contentGenerateSchema.safeParse({
        websiteId: '11111111-1111-4111-8111-111111111111',
        topic: 'Dental Implants Cost Guide',
        format: 'SEO Article',
        targetUrl: '/treatments/implants',
      }).success
    ).toBe(true);

    expect(
      contentUpdateSchema.safeParse({
        action: 'restore',
        restoreVersionNumber: 2,
      }).success
    ).toBe(true);

    expect(
      knowledgeReviewSchema.safeParse({
        targetType: 'fact',
        verificationStatus: 'corrected',
        correctedValue: 'Mon-Sat 9:00 AM - 7:30 PM',
      }).success
    ).toBe(true);

    expect(countWords('One two   three\nfour')).toBe(4);
    expect(AEO_SCHEMA_DISCLAIMER.toLowerCase()).toContain('does not guarantee');
  });
});
