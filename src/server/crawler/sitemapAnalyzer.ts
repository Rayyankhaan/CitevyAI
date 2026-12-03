import * as cheerio from 'cheerio';
import { LookupFn, secureFetch, SecureFetchOptions } from './ssrfGuard';
import { isSameCrawlTargetHost, normalizeUrl } from './urlNormalizer';

export interface AnalyzedSitemap {
  sitemapUrl: string;
  sitemapType: 'urlset' | 'sitemapindex' | 'unknown';
  fetchStatus: number;
  valid: boolean;
  totalUrls: number;
  urls: string[];
  childSitemaps: string[];
  errors: string[];
}

export interface SitemapCollectionResult {
  sitemaps: AnalyzedSitemap[];
  allDiscoveredUrls: string[];
}

export function parseSitemapXml(params: {
  sitemapUrl: string;
  fetchStatus: number;
  xml: string;
}): AnalyzedSitemap {
  const { sitemapUrl, fetchStatus, xml } = params;

  if (fetchStatus < 200 || fetchStatus >= 300) {
    return {
      sitemapUrl,
      sitemapType: 'unknown',
      fetchStatus,
      valid: false,
      totalUrls: 0,
      urls: [],
      childSitemaps: [],
      errors: [`Sitemap returned HTTP ${fetchStatus || 'network error'}`],
    };
  }

  if (!xml.trim()) {
    return {
      sitemapUrl,
      sitemapType: 'unknown',
      fetchStatus,
      valid: false,
      totalUrls: 0,
      urls: [],
      childSitemaps: [],
      errors: ['Sitemap response body is empty'],
    };
  }

  // Basic XML structural sanity check before parsing with Cheerio
  const hasUrlset = /<\s*(?:[a-z0-9_-]+:)?urlset[\s>]/i.test(xml);
  const hasIndex = /<\s*(?:[a-z0-9_-]+:)?sitemapindex[\s>]/i.test(xml);

  if (!hasUrlset && !hasIndex) {
    return {
      sitemapUrl,
      sitemapType: 'unknown',
      fetchStatus,
      valid: false,
      totalUrls: 0,
      urls: [],
      childSitemaps: [],
      errors: ['XML is missing <urlset> or <sitemapindex> root element'],
    };
  }

  const $ = cheerio.load(xml, { xmlMode: true });
  const errors: string[] = [];

  if (hasIndex) {
    const childSitemaps: string[] = [];
    $('sitemap > loc').each((_idx, el) => {
      const loc = $(el).text().trim();
      if (loc && !childSitemaps.includes(loc)) {
        childSitemaps.push(loc);
      }
    });

    if (childSitemaps.length === 0) {
      errors.push('Sitemap index contains zero <sitemap><loc> entries.');
    }

    return {
      sitemapUrl,
      sitemapType: 'sitemapindex',
      fetchStatus,
      valid: errors.length === 0,
      totalUrls: 0,
      urls: [],
      childSitemaps,
      errors,
    };
  }

  const urls: string[] = [];
  const seen = new Set<string>();
  $('url > loc').each((_idx, el) => {
    const loc = $(el).text().trim();
    const norm = normalizeUrl(loc);
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      urls.push(norm);
    } else if (loc && !norm) {
      errors.push(`Invalid URL in sitemap: "${loc.slice(0, 120)}"`);
    }
  });

  if (urls.length === 0 && errors.length === 0) {
    errors.push('Sitemap <urlset> contains zero valid <loc> entries.');
  }

  return {
    sitemapUrl,
    sitemapType: 'urlset',
    fetchStatus,
    valid: urls.length > 0 && errors.length === 0,
    totalUrls: urls.length,
    urls,
    childSitemaps: [],
    errors,
  };
}

export async function fetchAndAnalyzeSitemaps(params: {
  targetDomain: string;
  declaredSitemaps: string[];
  userAgent: string;
  timeoutMs: number;
  lookupFn?: LookupFn;
  mockTransport?: SecureFetchOptions['mockTransport'];
}): Promise<SitemapCollectionResult> {
  const { targetDomain, declaredSitemaps, userAgent, timeoutMs, lookupFn, mockTransport } = params;

  const candidateQueue: string[] = [];
  for (const sm of declaredSitemaps) {
    if (isSameCrawlTargetHost(sm, targetDomain) && !candidateQueue.includes(sm)) {
      candidateQueue.push(sm);
    }
  }
  const fallbackSitemap = `https://${targetDomain}/sitemap.xml`;
  if (!candidateQueue.includes(fallbackSitemap)) {
    candidateQueue.push(fallbackSitemap);
  }

  const visited = new Set<string>();
  const analyzed: AnalyzedSitemap[] = [];
  const discoveredUrls: string[] = [];
  const discoveredSet = new Set<string>();

  const MAX_SITEMAPS = 6;
  const MAX_URLS_COLLECTED = 1500;

  while (candidateQueue.length > 0 && analyzed.length < MAX_SITEMAPS) {
    const sitemapUrl = candidateQueue.shift()!;
    if (visited.has(sitemapUrl)) continue;
    visited.add(sitemapUrl);

    const res = await secureFetch(sitemapUrl, {
      method: 'GET',
      userAgent,
      timeoutMs,
      maxBytes: 4 * 1024 * 1024,
      allowedContentTypes: ['application/xml', 'text/xml', 'text/plain', 'application/xhtml+xml'],
      lookupFn,
      mockTransport,
    });

    if (!res.ok) {
      analyzed.push({
        sitemapUrl,
        sitemapType: 'unknown',
        fetchStatus: res.status,
        valid: false,
        totalUrls: 0,
        urls: [],
        childSitemaps: [],
        errors: [res.error ?? `Failed to fetch sitemap (HTTP ${res.status})`],
      });
      continue;
    }

    const parsed = parseSitemapXml({
      sitemapUrl,
      fetchStatus: res.status,
      xml: res.body,
    });
    analyzed.push(parsed);

    if (parsed.sitemapType === 'sitemapindex') {
      for (const child of parsed.childSitemaps.slice(0, 5)) {
        if (!visited.has(child) && isSameCrawlTargetHost(child, targetDomain)) {
          candidateQueue.push(child);
        }
      }
    } else {
      for (const u of parsed.urls) {
        if (discoveredUrls.length >= MAX_URLS_COLLECTED) break;
        if (isSameCrawlTargetHost(u, targetDomain) && !discoveredSet.has(u)) {
          discoveredSet.add(u);
          discoveredUrls.push(u);
        }
      }
    }
  }

  return {
    sitemaps: analyzed,
    allDiscoveredUrls: discoveredUrls,
  };
}
