import { describe, expect, it } from 'vitest';
import { executeWebsiteCrawl } from '@/src/server/crawler/crawlerEngine';
import { analyzeCrawlResult } from '@/src/server/seo/seoAnalyzer';
import { computeCrawlDiff } from '@/src/server/seo/crawlComparison';
import { verifyDomainOwnership } from '@/src/server/websites/websiteService';

describe('Phase 1 SEO Growth Operating System', () => {
  it('verifies domain ownership via DNS TXT, HTML meta tag, and well-known file, while rejecting mismatches & private IPs', async () => {
    const token = 'tok_abc123verify';

    // 1. DNS TXT success
    const dnsOk = await verifyDomainOwnership({
      domain: 'example.com',
      token,
      method: 'dns_txt',
      resolveTxtFn: async () => [[`citevy-verification=${token}`]],
    });
    expect(dnsOk.verified).toBe(true);
    expect(dnsOk.error).toBeNull();

    // 2. DNS TXT mismatch
    const dnsFail = await verifyDomainOwnership({
      domain: 'example.com',
      token,
      method: 'dns_txt',
      resolveTxtFn: async () => [['v=spf1 include:_spf.example.com ~all']],
    });
    expect(dnsFail.verified).toBe(false);
    expect(dnsFail.error).toMatch(/none matched/i);

    // 3. HTML meta tag success
    const metaOk = await verifyDomainOwnership({
      domain: 'example.com',
      token,
      method: 'html_meta',
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      mockTransport: async () => ({
        status: 200,
        headers: { 'content-type': 'text/html' },
        body: `<html><head><meta name="citevy-site-verification" content="${token}" /></head><body>OK</body></html>`,
      }),
    });
    expect(metaOk.verified).toBe(true);

    // 4. HTML meta tag missing
    const metaMissing = await verifyDomainOwnership({
      domain: 'example.com',
      token,
      method: 'html_meta',
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      mockTransport: async () => ({
        status: 200,
        headers: { 'content-type': 'text/html' },
        body: '<html><head><title>Hello</title></head><body>OK</body></html>',
      }),
    });
    expect(metaMissing.verified).toBe(false);
    expect(metaMissing.error).toMatch(/was not found/i);

    // 5. Well-known verification file success
    const fileOk = await verifyDomainOwnership({
      domain: 'example.com',
      token,
      method: 'html_file',
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      mockTransport: async () => ({
        status: 200,
        headers: { 'content-type': 'text/plain' },
        body: `citevy-verification=${token}\n`,
      }),
    });
    expect(fileOk.verified).toBe(true);

    // 6. SSRF blocks private IP during verification
    const ssrfBlocked = await verifyDomainOwnership({
      domain: 'internal.example.com',
      token,
      method: 'html_file',
      lookupFn: async () => [{ address: '127.0.0.1', family: 4 }],
    });
    expect(ssrfBlocked.verified).toBe(false);
    expect(ssrfBlocked.error).toMatch(/SSRF|private|prohibited/i);
  });

  it('respects robots.txt Crawl-delay pacing, retries transient 503 responses, and supports cooperative cancellation', async () => {
    const delays: number[] = [];
    let homeAttempts = 0;

    const crawl = await executeWebsiteCrawl({
      domain: 'pacing.example',
      config: { maxPages: 5, maxDepth: 2, concurrency: 1, maxRetries: 1, checkExternalLinks: false },
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      delayFn: async (ms) => {
        delays.push(ms);
      },
      mockTransport: async ({ url }) => {
        if (url === 'https://pacing.example/robots.txt') {
          return {
            status: 200,
            headers: { 'content-type': 'text/plain' },
            body: 'User-agent: *\nCrawl-delay: 1\nAllow: /',
          };
        }
        if (url === 'https://pacing.example/sitemap.xml') {
          return { status: 404, headers: { 'content-type': 'text/plain' }, body: '' };
        }
        if (url === 'https://pacing.example/') {
          homeAttempts += 1;
          if (homeAttempts === 1) {
            return { status: 503, headers: { 'content-type': 'text/html' }, body: 'Temporary Overload' };
          }
          return {
            status: 200,
            headers: { 'content-type': 'text/html' },
            body: '<html><head><title>Home</title></head><body><a href="/p1">P1</a><a href="/p2">P2</a></body></html>',
          };
        }
        return {
          status: 200,
          headers: { 'content-type': 'text/html' },
          body: '<html><head><title>Sub</title></head><body><p>Subpage</p></body></html>',
        };
      },
    });

    expect(homeAttempts).toBe(2);
    expect(crawl.pagesCrawled).toBe(3);
    expect(delays.some((d) => d >= 1000)).toBe(true);

    // Cooperative cancel after first batch
    let batchCount = 0;
    const cancelledCrawl = await executeWebsiteCrawl({
      domain: 'cancel.example',
      config: { maxPages: 10, maxDepth: 2, concurrency: 1, checkExternalLinks: false },
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      delayFn: async () => {},
      shouldCancel: async () => {
        batchCount += 1;
        return batchCount > 1;
      },
      mockTransport: async ({ url }) => {
        if (url.endsWith('robots.txt') || url.endsWith('sitemap.xml')) {
          return { status: 404, headers: { 'content-type': 'text/plain' }, body: '' };
        }
        return {
          status: 200,
          headers: { 'content-type': 'text/html' },
          body: '<html><head><title>Home</title></head><body><a href="/next">Next</a></body></html>',
        };
      },
    });
    expect(cancelledCrawl.cancelled).toBe(true);
    expect(cancelledCrawl.pagesCrawled).toBe(1);
  });

  it('produces 6-category SEO scores and guards against insufficient_data on 0 reachable pages', async () => {
    const unreachableCrawl = await executeWebsiteCrawl({
      domain: 'unreachable.example',
      config: { maxPages: 5, maxDepth: 1, maxRetries: 0, checkExternalLinks: false },
      lookupFn: async () => [{ address: '10.0.0.5', family: 4 }],
    });
    const badAnalysis = analyzeCrawlResult(unreachableCrawl);
    expect(badAnalysis.evidenceSufficiency).toBe('insufficient_data');
    expect(badAnalysis.overallScoreOrNull).toBeNull();
    expect(badAnalysis.scoreDisplay).toBe('Not enough data');
    expect(badAnalysis.statusDistribution.transportError).toBeGreaterThan(0);

    const healthyCrawl = await executeWebsiteCrawl({
      domain: 'healthy.example',
      config: { maxPages: 5, maxDepth: 1, checkExternalLinks: false },
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      mockTransport: async ({ url }) => {
        if (url.endsWith('/robots.txt')) {
          return {
            status: 200,
            headers: { 'content-type': 'text/plain' },
            body: 'User-agent: *\nAllow: /\nSitemap: https://healthy.example/sitemap.xml',
          };
        }
        if (url.endsWith('/sitemap.xml')) {
          return {
            status: 200,
            headers: { 'content-type': 'application/xml' },
            body: '<?xml version="1.0"?><urlset><url><loc>https://healthy.example/</loc></url></urlset>',
          };
        }
        return {
          status: 200,
          headers: { 'content-type': 'text/html' },
          body: `<!doctype html><html lang="en"><head>
            <title>Healthy Test Website | Full Complete SEO Metadata Title</title>
            <meta name="description" content="Complete valid description between 110 and 160 characters for testing healthy pages in Citevy AI SEO analyzer engine." />
            <meta name="viewport" content="width=device-width, initial-scale=1" />
            <link rel="canonical" href="https://healthy.example/" />
          </head><body><h1>Main Topic</h1></body></html>`,
        };
      },
    });
    const goodAnalysis = analyzeCrawlResult(healthyCrawl);
    expect(goodAnalysis.evidenceSufficiency).toBe('sufficient');
    expect(goodAnalysis.overallScoreOrNull).toBeGreaterThanOrEqual(80);
    expect(goodAnalysis.categoryScores.crawlability).toBe(100);
    expect(goodAnalysis.categoryScores.indexability).toBe(100);
    expect(goodAnalysis.scoringMethodology.weights.crawlability).toBe(0.2);
  });

  it('never marks uninspected or HTTP-0 findings as resolved in two-crawl diff comparison', () => {
    const diff = computeCrawlDiff({
      baseJob: {
        id: 'job-1',
        status: 'completed',
        pages_crawled: 3,
        technical_score: 72,
        critical_count: 1,
        high_count: 1,
        medium_count: 1,
        low_count: 0,
        created_at: '2026-12-01T00:00:00Z',
      },
      compareJob: {
        id: 'job-2',
        status: 'completed',
        pages_crawled: 2,
        technical_score: 84,
        critical_count: 0,
        high_count: 0,
        medium_count: 1,
        low_count: 0,
        created_at: '2026-12-02T00:00:00Z',
      },
      comparePages: [
        { url: 'https://site.example/', http_status: 200, blocked_by_robots: false },
        { url: 'https://site.example/failed', http_status: 0, blocked_by_robots: false },
      ],
      baseFindings: [
        {
          rule_id: 'missing_meta_description',
          category: 'content',
          severity: 'Medium',
          title: 'Missing meta description',
          affected_url: 'https://site.example/',
        },
        {
          rule_id: 'missing_h1',
          category: 'content',
          severity: 'High',
          title: 'Missing H1',
          affected_url: 'https://site.example/skipped',
        },
        {
          rule_id: 'thin_content',
          category: 'content',
          severity: 'Low',
          title: 'Thin content',
          affected_url: 'https://site.example/failed',
        },
      ],
      compareFindings: [],
    });

    // Home page WAS cleanly inspected (HTTP 200) and issue disappeared -> resolved
    expect(diff.resolved.map((r) => r.rule_id)).toEqual(['missing_meta_description']);
    // Skipped page & HTTP 0 failed page MUST stay uninspected, NEVER resolved
    expect(diff.uninspected.map((u) => u.rule_id).sort()).toEqual(['missing_h1', 'thin_content']);
    expect(diff.scoreDelta).toBe(12);
    expect(diff.pagesDelta).toBe(-1);
  });
});
