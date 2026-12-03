import { describe, expect, it } from 'vitest';
import {
  detectCrawlerTrap,
  isLikelyNonHtmlAsset,
  isSameCrawlTargetHost,
  normalizeUrl,
} from '@/src/server/crawler/urlNormalizer';

describe('URL Normalizer & Crawler Trap Prevention', () => {
  it('strips fragments, tracking params, default ports, and trailing slashes on subpaths', () => {
    const normalized = normalizeUrl(
      'HTTPS://Example.COM:443/Services/Dental/?utm_source=google&b=2&a=1&fbclid=xyz#faq'
    );
    expect(normalized).toBe('https://example.com/Services/Dental?a=1&b=2');

    expect(normalizeUrl('/about/', 'https://example.com/services')).toBe(
      'https://example.com/about'
    );
    expect(normalizeUrl('https://example.com/')).toBe('https://example.com/');
  });

  it('matches apex and www hosts while rejecting unrelated domains', () => {
    expect(isSameCrawlTargetHost('https://www.koradental.in/clinics', 'koradental.in')).toBe(true);
    expect(isSameCrawlTargetHost('https://koradental.in/clinics', 'koradental.in')).toBe(true);
    expect(isSameCrawlTargetHost('https://evilkoradental.in/', 'koradental.in')).toBe(false);
    expect(isSameCrawlTargetHost('https://clovedental.in/', 'koradental.in')).toBe(false);
  });

  it('identifies binary/non-HTML asset URLs and crawler traps', () => {
    expect(isLikelyNonHtmlAsset('https://example.com/assets/hero.webp')).toBe(true);
    expect(isLikelyNonHtmlAsset('https://example.com/brochure.pdf')).toBe(true);
    expect(isLikelyNonHtmlAsset('https://example.com/treatments/aligners')).toBe(false);

    expect(detectCrawlerTrap('https://example.com/blog/2026/blog/2026/blog/posts')).toBeTruthy();
    expect(detectCrawlerTrap('https://example.com/search?phpsessid=abc123')).toBeTruthy();
    expect(detectCrawlerTrap('https://example.com/blog?page=99')).toBeTruthy();
    expect(detectCrawlerTrap('https://example.com/treatments/aligners')).toBeNull();
  });
});
