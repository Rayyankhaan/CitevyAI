import { describe, expect, it } from 'vitest';
import { executeWebsiteCrawl } from '@/src/server/crawler/crawlerEngine';
import { generateDeterministicRecommendations } from '@/src/server/seo/recommendationsEngine';
import { analyzeCrawlResult } from '@/src/server/seo/seoAnalyzer';

describe('Technical SEO Analyzer & Deterministic Crawl Pipeline', () => {
  it('crawls mock site safely and detects metadata, canonical, link, image, JSON-LD, and orphan findings without duplicates', async () => {
    const pagesByUrl: Record<string, { status: number; headers: Record<string, string>; body: string }> = {
      'https://clinic.example/robots.txt': {
        status: 200,
        headers: { 'content-type': 'text/plain' },
        body: 'User-agent: *\nAllow: /\nSitemap: https://clinic.example/sitemap.xml',
      },
      'https://clinic.example/sitemap.xml': {
        status: 200,
        headers: { 'content-type': 'application/xml' },
        body: `<?xml version="1.0"?>
<urlset>
  <url><loc>https://clinic.example/</loc></url>
  <url><loc>https://clinic.example/services</loc></url>
  <url><loc>https://clinic.example/orphan</loc></url>
</urlset>`,
      },
      'https://clinic.example/': {
        status: 200,
        headers: { 'content-type': 'text/html' },
        body: `<!doctype html>
<html>
  <head>
    <title>Clinic Home</title>
    <link rel="canonical" href="https://clinic.example/" />
    <script type="application/ld+json">{ bad json </script>
  </head>
  <body>
    <h1>Welcome</h1>
    <h3>Skipped Heading</h3>
    <img src="http://cdn.clinic.example/hero.jpg" />
    <a href="/services">Services</a>
    <a href="/missing-page">Broken Link</a>
  </body>
</html>`,
      },
      'https://clinic.example/services': {
        status: 200,
        headers: { 'content-type': 'text/html' },
        body: `<!doctype html>
<html lang="en">
  <head>
    <title>Clinic Home</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <link rel="canonical" href="https://otherdomain.example/services" />
  </head>
  <body>
    <p>Services description without H1.</p>
  </body>
</html>`,
      },
      'https://clinic.example/orphan': {
        status: 200,
        headers: { 'content-type': 'text/html' },
        body: `<!doctype html>
<html lang="en">
  <head>
    <title>Clear Aligners &amp; Orthodontics Clinic Guide</title>
    <meta name="description" content="Complete orthodontic care guide." />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="canonical" href="https://clinic.example/orphan" />
  </head>
  <body><h1>Clear Aligners</h1></body>
</html>`,
      },
      'https://clinic.example/missing-page': {
        status: 404,
        headers: { 'content-type': 'text/html' },
        body: '<html><head><title>404 Not Found</title></head><body>Not found</body></html>',
      },
    };

    const crawl = await executeWebsiteCrawl({
      domain: 'clinic.example',
      config: { maxPages: 10, maxDepth: 3, concurrency: 2, checkExternalLinks: false },
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      mockTransport: async ({ url }) => {
        return (
          pagesByUrl[url] ?? {
            status: 404,
            headers: { 'content-type': 'text/html' },
            body: 'Not found',
          }
        );
      },
    });

    expect(crawl.pagesCrawled).toBe(4);
    const analysis = analyzeCrawlResult(crawl);
    const ruleIds = new Set(analysis.findings.map((f) => `${f.ruleId}::${f.affectedUrl}`));

    // Expect zero duplicate keys
    expect(ruleIds.size).toBe(analysis.findings.length);

    expect(analysis.findings.some((f) => f.ruleId === 'http_4xx_5xx')).toBe(true);
    expect(analysis.findings.some((f) => f.ruleId === 'broken_internal_link')).toBe(true);
    expect(analysis.findings.some((f) => f.ruleId === 'duplicate_title')).toBe(true);
    expect(analysis.findings.some((f) => f.ruleId === 'missing_h1')).toBe(true);
    expect(analysis.findings.some((f) => f.ruleId === 'meta_noindex')).toBe(true);
    expect(analysis.findings.some((f) => f.ruleId === 'cross_domain_canonical')).toBe(true);
    expect(analysis.findings.some((f) => f.ruleId === 'invalid_json_ld')).toBe(true);
    expect(analysis.findings.some((f) => f.ruleId === 'mixed_content')).toBe(true);
    expect(analysis.findings.some((f) => f.ruleId === 'images_missing_alt')).toBe(true);
    expect(analysis.findings.some((f) => f.ruleId === 'missing_viewport')).toBe(true);
    expect(analysis.findings.some((f) => f.ruleId === 'missing_html_lang')).toBe(true);
    expect(analysis.findings.some((f) => f.ruleId === 'orphan_page' && f.affectedUrl === 'https://clinic.example/orphan')).toBe(true);

    // Verify deterministic recommendations do not contain fake % traffic claims
    const recs = generateDeterministicRecommendations(analysis.findings);
    expect(recs.length).toBeGreaterThan(0);
    for (const r of recs) {
      expect(r.status).toBe('pending');
      expect(r.estimatedImpact).not.toMatch(/\+\d+% traffic/i);
    }
  });

  it('crawls a healthy public domain across IPv4/IPv6 records cleanly with full indexability', async () => {
    const pagesByUrl: Record<string, { status: number; headers: Record<string, string>; body: string }> = {
      'https://cleandata.example/robots.txt': {
        status: 200,
        headers: { 'content-type': 'text/plain' },
        body: 'User-agent: *\nAllow: /\nSitemap: https://cleandata.example/sitemap.xml',
      },
      'https://cleandata.example/sitemap.xml': {
        status: 200,
        headers: { 'content-type': 'application/xml' },
        body: `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://cleandata.example/</loc></url>
  <url><loc>https://cleandata.example/features</loc></url>
</urlset>`,
      },
      'https://cleandata.example/': {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        body: `<!doctype html>
<html lang="en">
  <head>
    <title>CleanData Studio — Production Data Hygiene Platform</title>
    <meta name="description" content="Clean and validate production datasets with automated schema profiling." />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="canonical" href="https://cleandata.example/" />
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"CleanData Studio"}</script>
  </head>
  <body>
    <h1>CleanData Studio</h1>
    <a href="/features">Features</a>
  </body>
</html>`,
      },
      'https://cleandata.example/features': {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        body: `<!doctype html>
<html lang="en">
  <head>
    <title>CleanData Features — Schema Profiling &amp; Deduplication</title>
    <meta name="description" content="Explore deterministic data cleaning pipelines and validation rules." />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="canonical" href="https://cleandata.example/features" />
  </head>
  <body>
    <h1>Features</h1>
    <a href="/">Home</a>
  </body>
</html>`,
      },
    };

    const crawl = await executeWebsiteCrawl({
      domain: 'cleandata.example',
      config: { maxPages: 10, maxDepth: 2, concurrency: 2, checkExternalLinks: false },
      lookupFn: async () => [
        { address: '64.29.17.195', family: 4 },
        { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
      ],
      mockTransport: async ({ url }) =>
        pagesByUrl[url] ?? {
          status: 404,
          headers: { 'content-type': 'text/html' },
          body: 'Not found',
        },
    });

    expect(crawl.pagesCrawled).toBe(2);
    expect(crawl.errorsCount).toBe(0);
    expect(crawl.pages.every((p) => p.httpStatus === 200 && p.isIndexable)).toBe(true);

    const analysis = analyzeCrawlResult(crawl);
    expect(analysis.indexableCount).toBe(2);
    expect(analysis.criticalCount).toBe(0);
    expect(analysis.highCount).toBe(0);
    expect(analysis.technicalScore).toBe(100);
  });

  it('produces accurate Crawler diagnostic findings for HTTP 0 DNS/SSRF/timeout errors instead of misleading 404 advice', async () => {
    const dnsFailureCrawl = await executeWebsiteCrawl({
      domain: 'unreachable.invalid',
      config: { maxPages: 5, maxDepth: 1, concurrency: 1, checkExternalLinks: false },
      lookupFn: async () => {
        throw Object.assign(new Error('getaddrinfo ENOTFOUND unreachable.invalid'), { code: 'ENOTFOUND' });
      },
    });

    expect(dnsFailureCrawl.pagesCrawled).toBe(1);
    expect(dnsFailureCrawl.pages[0]?.httpStatus).toBe(0);
    expect(dnsFailureCrawl.pages[0]?.fetchFailureKind).toBe('dns_failed');

    const dnsAnalysis = analyzeCrawlResult(dnsFailureCrawl);
    expect(dnsAnalysis.findings.some((f) => f.ruleId === 'http_4xx_5xx')).toBe(false);
    expect(dnsAnalysis.findings.some((f) => f.title === 'Page fetch failed')).toBe(false);

    const dnsFinding = dnsAnalysis.findings.find((f) => f.ruleId === 'crawl_dns_failed');
    expect(dnsFinding).toBeDefined();
    expect(dnsFinding?.engine).toBe('Crawler');
    expect(dnsFinding?.recommendedFix).not.toContain('Restore the missing page');
    expect(dnsAnalysis.findings.some((f) => f.ruleId === 'robots_txt_fetch_failed')).toBe(true);
    expect(dnsAnalysis.findings.some((f) => f.ruleId === 'sitemap_fetch_failed')).toBe(true);

    const ssrfFailureCrawl = await executeWebsiteCrawl({
      domain: 'rebind-target.example',
      config: { maxPages: 5, maxDepth: 1, concurrency: 1, checkExternalLinks: false },
      lookupFn: async () => [{ address: '127.0.0.1', family: 4 }],
    });
    const ssrfAnalysis = analyzeCrawlResult(ssrfFailureCrawl);
    expect(ssrfAnalysis.findings.some((f) => f.ruleId === 'crawl_ssrf_blocked')).toBe(true);
    expect(ssrfAnalysis.findings.some((f) => f.ruleId === 'http_4xx_5xx')).toBe(false);
  });
});
