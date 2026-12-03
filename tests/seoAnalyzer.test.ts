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
});
