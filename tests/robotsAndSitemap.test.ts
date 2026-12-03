import { describe, expect, it } from 'vitest';
import { auditAiCrawlers } from '@/src/server/crawler/aiCrawlerAuditor';
import { evaluateRobotsForPath, parseRobotsTxt } from '@/src/server/crawler/robotsParser';
import { parseSitemapXml } from '@/src/server/crawler/sitemapAnalyzer';

describe('Robots.txt Parser, AI Crawler Auditor & Sitemap Analyzer', () => {
  it('evaluates longest-match Allow vs Disallow precedence correctly', () => {
    const raw = `
User-agent: *
Disallow: /private/
Allow: /private/public-faq

User-agent: GPTBot
Disallow: /

User-agent: OAI-SearchBot
Allow: /

Sitemap: https://example.com/sitemap.xml
`;
    const parsed = parseRobotsTxt({
      robotsUrl: 'https://example.com/robots.txt',
      fetchStatus: 200,
      rawContent: raw,
    });

    expect(parsed.found).toBe(true);
    expect(parsed.sitemaps).toEqual(['https://example.com/sitemap.xml']);
    expect(evaluateRobotsForPath(parsed, 'RankPilotBot', '/private/secret').allowed).toBe(false);
    expect(evaluateRobotsForPath(parsed, 'RankPilotBot', '/private/public-faq').allowed).toBe(true);
    expect(evaluateRobotsForPath(parsed, 'GPTBot', '/').allowed).toBe(false);
    expect(evaluateRobotsForPath(parsed, 'OAI-SearchBot', '/').allowed).toBe(true);
  });

  it('audits all 9 required AI/search bots with explicit vs wildcard and category nuances', () => {
    const raw = `
User-agent: *
Disallow: /admin/

User-agent: GPTBot
Disallow: /

User-agent: OAI-SearchBot
Allow: /
`;
    const parsed = parseRobotsTxt({
      robotsUrl: 'https://example.com/robots.txt',
      fetchStatus: 200,
      rawContent: raw,
    });

    const audit = auditAiCrawlers(parsed);
    expect(audit).toHaveLength(9);

    const gpt = audit.find((b) => b.botName === 'GPTBot')!;
    expect(gpt.category).toBe('model_training');
    expect(gpt.explicitPolicy).toBe(true);
    expect(gpt.policyStatus).toBe('blocked');
    expect(gpt.allowed).toBe(false);

    const oaiSearch = audit.find((b) => b.botName === 'OAI-SearchBot')!;
    expect(oaiSearch.category).toBe('search_crawler');
    expect(oaiSearch.explicitPolicy).toBe(true);
    expect(oaiSearch.policyStatus).toBe('allowed');
    expect(oaiSearch.explanation).toContain('does not guarantee AI citations');

    const perplexity = audit.find((b) => b.botName === 'PerplexityBot')!;
    expect(perplexity.explicitPolicy).toBe(false);
    expect(perplexity.policyStatus).toBe('partially_restricted');
    expect(perplexity.allowed).toBe(true);
  });

  it('marks bots as unspecified when robots.txt is missing (HTTP 404)', () => {
    const parsed = parseRobotsTxt({
      robotsUrl: 'https://example.com/robots.txt',
      fetchStatus: 404,
      rawContent: null,
    });
    const audit = auditAiCrawlers(parsed);
    expect(audit.every((b) => b.policyStatus === 'unspecified' && b.allowed === true)).toBe(true);
  });

  it('parses XML urlset, sitemapindex, and detects malformed XML', () => {
    const urlset = parseSitemapXml({
      sitemapUrl: 'https://example.com/sitemap.xml',
      fetchStatus: 200,
      xml: `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://example.com/</loc></url>
  <url><loc>https://example.com/treatments/aligners/</loc></url>
</urlset>`,
    });
    expect(urlset.valid).toBe(true);
    expect(urlset.sitemapType).toBe('urlset');
    expect(urlset.urls).toEqual([
      'https://example.com/',
      'https://example.com/treatments/aligners',
    ]);

    const index = parseSitemapXml({
      sitemapUrl: 'https://example.com/sitemap_index.xml',
      fetchStatus: 200,
      xml: `<sitemapindex><sitemap><loc>https://example.com/post-sitemap.xml</loc></sitemap></sitemapindex>`,
    });
    expect(index.valid).toBe(true);
    expect(index.sitemapType).toBe('sitemapindex');
    expect(index.childSitemaps).toEqual(['https://example.com/post-sitemap.xml']);

    const badXml = parseSitemapXml({
      sitemapUrl: 'https://example.com/sitemap.xml',
      fetchStatus: 200,
      xml: '<html><body>Not a sitemap</body></html>',
    });
    expect(badXml.valid).toBe(false);
    expect(badXml.errors.length).toBeGreaterThan(0);
  });
});
