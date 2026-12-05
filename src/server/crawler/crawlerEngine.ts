import { BRAND } from '@/src/config/brand';
import { auditAiCrawlers, AiCrawlerAuditItem } from './aiCrawlerAuditor';
import { ExtractedHtmlData, extractHtmlSignals } from './htmlExtractor';
import { evaluateRobotsForPath, ParsedRobotsTxt, parseRobotsTxt } from './robotsParser';
import { AnalyzedSitemap, fetchAndAnalyzeSitemaps } from './sitemapAnalyzer';
import { LookupFn, RedirectHop, secureFetch, SecureFetchFailureKind, SecureFetchOptions } from './ssrfGuard';
import { detectCrawlerTrap, isLikelyNonHtmlAsset, isSameCrawlTargetHost, normalizeUrl } from './urlNormalizer';

export interface CrawlConfig {
  maxPages: number;
  maxDepth: number;
  concurrency: number;
  timeoutMs: number;
  userAgent: string;
  respectRobotsTxt: boolean;
  checkExternalLinks: boolean;
  maxRetries?: number;
}

export interface BrokenLinkSample {
  url: string;
  status: number;
  isInternal: boolean;
  anchorText: string;
  error?: string;
}

export interface CrawledPageRecord {
  url: string;
  finalUrl: string;
  depth: number;
  httpStatus: number;
  responseTimeMs: number;
  htmlSizeBytes: number;
  contentType: string;
  title: string | null;
  metaDescription: string | null;
  canonicalUrl: string | null;
  robotsMeta: string | null;
  xRobotsTag: string | null;
  isIndexable: boolean;
  blockedByRobots: boolean;
  redirectChain: RedirectHop[];
  h1Texts: string[];
  headings: Array<{ level: number; text: string }>;
  internalLinksCount: number;
  externalLinksCount: number;
  incomingInternalLinks: number;
  brokenLinks: BrokenLinkSample[];
  imagesTotal: number;
  imagesMissingAlt: number;
  imagesEmptyAlt: number;
  imagesMissingDimensions: number;
  htmlLang: string | null;
  hasViewport: boolean;
  hasMixedContent: boolean;
  mixedContentUrls: string[];
  schemaTypes: string[];
  jsonLdValid: boolean | null;
  jsonLdErrors: string[];
  scriptCount: number;
  stylesheetCount: number;
  wordCount: number;
  errorMessage: string | null;
  fetchFailureKind?: SecureFetchFailureKind | null;
  extractedLinks: ExtractedHtmlData['links'];
}

export interface CrawlExecutionResult {
  domain: string;
  startUrl: string;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  cancelled: boolean;
  pagesDiscovered: number;
  pagesCrawled: number;
  pagesFailed: number;
  errorsCount: number;
  robots: ParsedRobotsTxt;
  sitemaps: AnalyzedSitemap[];
  sitemapUrls: string[];
  aiCrawlerAudit: AiCrawlerAuditItem[];
  pages: CrawledPageRecord[];
  internalLinkStatuses: Map<string, number>;
  externalLinkStatuses: Map<string, number>;
}

interface QueueNode {
  url: string;
  depth: number;
}

export interface CrawlProgressSnapshot {
  pagesDiscovered: number;
  pagesCrawled: number;
  pagesQueued: number;
  errorsCount: number;
}

export const DEFAULT_CRAWL_CONFIG: CrawlConfig = {
  maxPages: 25,
  maxDepth: 3,
  concurrency: 3,
  timeoutMs: 8000,
  userAgent: BRAND.crawlerUserAgent,
  respectRobotsTxt: true,
  checkExternalLinks: true,
  maxRetries: 1,
};

function computeIndexability(params: {
  httpStatus: number;
  blockedByRobots: boolean;
  robotsMeta: string | null;
  xRobotsTag: string | null;
}): boolean {
  if (params.blockedByRobots) return false;
  if (params.httpStatus < 200 || params.httpStatus >= 300) return false;
  const metaLower = (params.robotsMeta ?? '').toLowerCase();
  const xRobotsLower = (params.xRobotsTag ?? '').toLowerCase();
  if (metaLower.includes('noindex') || metaLower.includes('none')) return false;
  if (xRobotsLower.includes('noindex') || xRobotsLower.includes('none')) return false;
  return true;
}

function isRetryableFetchOutcome(res: Awaited<ReturnType<typeof secureFetch>>): boolean {
  if (res.failureKind === 'timeout' || res.failureKind === 'network_error') return true;
  if (res.ok && (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504)) {
    return true;
  }
  return false;
}

export async function executeWebsiteCrawl(params: {
  domain: string;
  config?: Partial<CrawlConfig>;
  onProgress?: (snapshot: CrawlProgressSnapshot) => Promise<void> | void;
  shouldCancel?: () => Promise<boolean> | boolean;
  delayFn?: (ms: number) => Promise<void>;
  lookupFn?: LookupFn;
  mockTransport?: SecureFetchOptions['mockTransport'];
}): Promise<CrawlExecutionResult> {
  const startedAt = new Date().toISOString();
  const startMs = Date.now();
  const config: CrawlConfig = {
    maxPages: Math.min(Math.max(params.config?.maxPages ?? DEFAULT_CRAWL_CONFIG.maxPages, 1), 100),
    maxDepth: Math.min(Math.max(params.config?.maxDepth ?? DEFAULT_CRAWL_CONFIG.maxDepth, 1), 5),
    concurrency: Math.min(Math.max(params.config?.concurrency ?? DEFAULT_CRAWL_CONFIG.concurrency, 1), 4),
    timeoutMs: Math.min(Math.max(params.config?.timeoutMs ?? DEFAULT_CRAWL_CONFIG.timeoutMs, 2000), 15000),
    userAgent: params.config?.userAgent || DEFAULT_CRAWL_CONFIG.userAgent,
    respectRobotsTxt: params.config?.respectRobotsTxt ?? true,
    checkExternalLinks: params.config?.checkExternalLinks ?? true,
    maxRetries: Math.min(Math.max(params.config?.maxRetries ?? 1, 0), 2),
  };
  const sleep =
    params.delayFn ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  const cleanDomain = params.domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const startUrl = normalizeUrl(`https://${cleanDomain}/`)!;

  // 1. Fetch & Parse robots.txt
  const robotsUrl = `https://${cleanDomain}/robots.txt`;
  const robotsFetch = await secureFetch(robotsUrl, {
    method: 'GET',
    userAgent: config.userAgent,
    timeoutMs: config.timeoutMs,
    maxBytes: 512 * 1024,
    allowedContentTypes: ['text/plain', 'text/html'],
    lookupFn: params.lookupFn,
    mockTransport: params.mockTransport,
  });

  const robots = parseRobotsTxt({
    robotsUrl,
    fetchStatus: robotsFetch.status,
    rawContent: robotsFetch.ok ? robotsFetch.body : null,
    fetchError: robotsFetch.ok ? null : (robotsFetch.blockedReason ?? robotsFetch.error ?? null),
  });

  // 2. Audit AI Crawlers against parsed robots.txt
  const aiCrawlerAudit = auditAiCrawlers(robots);

  // 3. Fetch & Analyze Sitemaps
  const sitemapCollection = await fetchAndAnalyzeSitemaps({
    targetDomain: cleanDomain,
    declaredSitemaps: robots.sitemaps,
    userAgent: config.userAgent,
    timeoutMs: config.timeoutMs,
    lookupFn: params.lookupFn,
    mockTransport: params.mockTransport,
  });

  // 4. Seed BFS Queue (start URL + sitemap URLs)
  const queue: QueueNode[] = [{ url: startUrl, depth: 0 }];
  const queuedOrVisited = new Set<string>([startUrl]);

  for (const smUrl of sitemapCollection.allDiscoveredUrls) {
    if (queuedOrVisited.size >= config.maxPages * 3) break;
    if (!queuedOrVisited.has(smUrl) && !isLikelyNonHtmlAsset(smUrl) && !detectCrawlerTrap(smUrl)) {
      queuedOrVisited.add(smUrl);
      queue.push({ url: smUrl, depth: 1 });
    }
  }

  const pages: CrawledPageRecord[] = [];
  const internalLinkStatuses = new Map<string, number>();
  const externalLinkStatuses = new Map<string, number>();
  let errorsCount = 0;

  const enqueueUrl = (candidate: string, depth: number) => {
    if (depth > config.maxDepth) return;
    if (queuedOrVisited.has(candidate)) return;
    if (!isSameCrawlTargetHost(candidate, cleanDomain)) return;
    if (isLikelyNonHtmlAsset(candidate)) return;
    if (detectCrawlerTrap(candidate)) return;
    if (queuedOrVisited.size >= config.maxPages * 4) return;
    queuedOrVisited.add(candidate);
    queue.push({ url: candidate, depth });
  };

  // 5. BFS Crawl Loop with bounded concurrency, crawl-delay pacing, transient retry, and cancellation
  const rootRobotsEval = evaluateRobotsForPath(robots, config.userAgent, '/');
  const effectiveCrawlDelayMs =
    config.respectRobotsTxt && rootRobotsEval.crawlDelaySeconds
      ? Math.min(Math.round(rootRobotsEval.crawlDelaySeconds * 1000), 2500)
      : 0;
  let cancelled = false;

  while (queue.length > 0 && pages.length < config.maxPages) {
    if (params.shouldCancel && (await params.shouldCancel())) {
      cancelled = true;
      break;
    }

    if (pages.length > 0 && effectiveCrawlDelayMs > 0) {
      await sleep(effectiveCrawlDelayMs);
    }

    const remainingSlots = config.maxPages - pages.length;
    const batch = queue.splice(0, Math.min(config.concurrency, remainingSlots));

    const batchResults = await Promise.all(
      batch.map(async (item): Promise<CrawledPageRecord> => {
        const parsedItemUrl = new URL(item.url);
        const pathWithQuery = `${parsedItemUrl.pathname}${parsedItemUrl.search}`;
        const robotsCheck = evaluateRobotsForPath(robots, config.userAgent, pathWithQuery);

        if (config.respectRobotsTxt && !robotsCheck.allowed) {
          return {
            url: item.url,
            finalUrl: item.url,
            depth: item.depth,
            httpStatus: 0,
            responseTimeMs: 0,
            htmlSizeBytes: 0,
            contentType: '',
            title: null,
            metaDescription: null,
            canonicalUrl: null,
            robotsMeta: null,
            xRobotsTag: null,
            isIndexable: false,
            blockedByRobots: true,
            redirectChain: [],
            h1Texts: [],
            headings: [],
            internalLinksCount: 0,
            externalLinksCount: 0,
            incomingInternalLinks: 0,
            brokenLinks: [],
            imagesTotal: 0,
            imagesMissingAlt: 0,
            imagesEmptyAlt: 0,
            imagesMissingDimensions: 0,
            htmlLang: null,
            hasViewport: false,
            hasMixedContent: false,
            mixedContentUrls: [],
            schemaTypes: [],
            jsonLdValid: null,
            jsonLdErrors: [],
            scriptCount: 0,
            stylesheetCount: 0,
            wordCount: 0,
            errorMessage: 'Blocked by robots.txt directive',
            extractedLinks: [],
          };
        }

        const fetchOpts: SecureFetchOptions = {
          method: 'GET',
          userAgent: config.userAgent,
          timeoutMs: config.timeoutMs,
          maxBytes: 2 * 1024 * 1024,
          allowedContentTypes: ['text/html', 'application/xhtml+xml'],
          lookupFn: params.lookupFn,
          mockTransport: params.mockTransport,
        };

        let res = await secureFetch(item.url, fetchOpts);
        const maxAttempts = 1 + (config.maxRetries ?? 1);
        let attempt = 1;
        while (attempt < maxAttempts && isRetryableFetchOutcome(res)) {
          attempt += 1;
          await sleep(150 * (attempt - 1));
          res = await secureFetch(item.url, fetchOpts);
        }

        internalLinkStatuses.set(item.url, res.status);
        if (res.finalUrl) {
          internalLinkStatuses.set(res.finalUrl, res.status);
        }

        const xRobotsTag = res.headers['x-robots-tag'] ?? null;

        if (!res.ok) {
          errorsCount += 1;
          return {
            url: item.url,
            finalUrl: res.finalUrl || item.url,
            depth: item.depth,
            httpStatus: res.status,
            responseTimeMs: res.responseTimeMs,
            htmlSizeBytes: res.byteLength,
            contentType: res.contentType,
            title: null,
            metaDescription: null,
            canonicalUrl: null,
            robotsMeta: null,
            xRobotsTag,
            isIndexable: false,
            blockedByRobots: false,
            redirectChain: res.redirectChain,
            h1Texts: [],
            headings: [],
            internalLinksCount: 0,
            externalLinksCount: 0,
            incomingInternalLinks: 0,
            brokenLinks: [],
            imagesTotal: 0,
            imagesMissingAlt: 0,
            imagesEmptyAlt: 0,
            imagesMissingDimensions: 0,
            htmlLang: null,
            hasViewport: false,
            hasMixedContent: false,
            mixedContentUrls: [],
            schemaTypes: [],
            jsonLdValid: null,
            jsonLdErrors: [],
            scriptCount: 0,
            stylesheetCount: 0,
            wordCount: 0,
            errorMessage: res.blockedReason ?? res.error ?? `Fetch failed (HTTP ${res.status})`,
            fetchFailureKind: res.failureKind ?? null,
            extractedLinks: [],
          };
        }

        const isErrorHttp = res.status >= 400 || res.status === 0;
        if (isErrorHttp) {
          errorsCount += 1;
        }

        const extracted = extractHtmlSignals({
          html: res.body,
          pageUrl: res.finalUrl || item.url,
          targetDomain: cleanDomain,
        });

        // Enqueue newly discovered internal links
        if (!isErrorHttp && item.depth < config.maxDepth) {
          for (const link of extracted.links) {
            if (link.isInternal) {
              enqueueUrl(link.normalizedUrl, item.depth + 1);
            }
          }
        }

        return {
          url: item.url,
          finalUrl: res.finalUrl || item.url,
          depth: item.depth,
          httpStatus: res.status,
          responseTimeMs: res.responseTimeMs,
          htmlSizeBytes: res.byteLength,
          contentType: res.contentType,
          title: extracted.title,
          metaDescription: extracted.metaDescription,
          canonicalUrl: extracted.canonicalUrl,
          robotsMeta: extracted.robotsMeta,
          xRobotsTag,
          isIndexable: computeIndexability({
            httpStatus: res.status,
            blockedByRobots: false,
            robotsMeta: extracted.robotsMeta,
            xRobotsTag,
          }),
          blockedByRobots: false,
          redirectChain: res.redirectChain,
          h1Texts: extracted.h1Texts,
          headings: extracted.headings,
          internalLinksCount: extracted.internalLinksCount,
          externalLinksCount: extracted.externalLinksCount,
          incomingInternalLinks: 0,
          brokenLinks: [],
          imagesTotal: extracted.imagesTotal,
          imagesMissingAlt: extracted.imagesMissingAlt,
          imagesEmptyAlt: extracted.imagesEmptyAlt,
          imagesMissingDimensions: extracted.imagesMissingDimensions,
          htmlLang: extracted.htmlLang,
          hasViewport: extracted.hasViewport,
          hasMixedContent: extracted.hasMixedContent,
          mixedContentUrls: extracted.mixedContentUrls,
          schemaTypes: extracted.schemaTypes,
          jsonLdValid: extracted.jsonLdValid,
          jsonLdErrors: extracted.jsonLdErrors,
          scriptCount: extracted.scriptCount,
          stylesheetCount: extracted.stylesheetCount,
          wordCount: extracted.wordCount,
          errorMessage: isErrorHttp ? `HTTP ${res.status}` : null,
          extractedLinks: extracted.links,
        };
      })
    );

    pages.push(...batchResults);

    if (params.onProgress) {
      await params.onProgress({
        pagesDiscovered: queuedOrVisited.size,
        pagesCrawled: pages.length,
        pagesQueued: queue.length,
        errorsCount,
      });
    }
  }

  // 6. Compute incoming internal link counts (for orphan page detection)
  const incomingCounts = new Map<string, number>();
  for (const page of pages) {
    const seenFromThisPage = new Set<string>();
    for (const link of page.extractedLinks) {
      if (link.isInternal && link.normalizedUrl !== page.url && !seenFromThisPage.has(link.normalizedUrl)) {
        seenFromThisPage.add(link.normalizedUrl);
        incomingCounts.set(link.normalizedUrl, (incomingCounts.get(link.normalizedUrl) ?? 0) + 1);
      }
    }
  }

  for (const page of pages) {
    page.incomingInternalLinks = incomingCounts.get(page.url) ?? incomingCounts.get(page.finalUrl) ?? 0;
  }

  // 7. Bounded external link HEAD verification (max 8 unique external URLs per crawl, strict SSRF guard)
  if (config.checkExternalLinks) {
    const externalCandidates: string[] = [];
    for (const page of pages) {
      for (const link of page.extractedLinks) {
        if (!link.isInternal && !externalLinkStatuses.has(link.normalizedUrl)) {
          if (!externalCandidates.includes(link.normalizedUrl)) {
            externalCandidates.push(link.normalizedUrl);
          }
          if (externalCandidates.length >= 8) break;
        }
      }
      if (externalCandidates.length >= 8) break;
    }

    await Promise.all(
      externalCandidates.map(async (extUrl) => {
        const res = await secureFetch(extUrl, {
          method: 'HEAD',
          userAgent: config.userAgent,
          timeoutMs: Math.min(config.timeoutMs, 4000),
          maxRedirects: 3,
          lookupFn: params.lookupFn,
          mockTransport: params.mockTransport,
        });
        externalLinkStatuses.set(extUrl, res.status);
      })
    );
  }

  // 8. Annotate broken links per page
  for (const page of pages) {
    const broken: BrokenLinkSample[] = [];
    const seenBroken = new Set<string>();
    for (const link of page.extractedLinks) {
      if (seenBroken.has(link.normalizedUrl)) continue;
      if (link.isInternal) {
        const status = internalLinkStatuses.get(link.normalizedUrl);
        if (status !== undefined && (status === 0 || status >= 400)) {
          seenBroken.add(link.normalizedUrl);
          broken.push({
            url: link.normalizedUrl,
            status,
            isInternal: true,
            anchorText: link.anchorText,
          });
        }
      } else {
        const status = externalLinkStatuses.get(link.normalizedUrl);
        if (status !== undefined && (status === 0 || status >= 400)) {
          seenBroken.add(link.normalizedUrl);
          broken.push({
            url: link.normalizedUrl,
            status,
            isInternal: false,
            anchorText: link.anchorText,
          });
        }
      }
    }
    page.brokenLinks = broken;
  }

  const completedAt = new Date().toISOString();
  const durationMs = Math.max(0, Date.now() - startMs);
  const pagesFailed = pages.filter(
    (p) => !p.blockedByRobots && (p.httpStatus === 0 || p.httpStatus >= 400)
  ).length;

  return {
    domain: cleanDomain,
    startUrl,
    startedAt,
    completedAt,
    durationMs,
    cancelled,
    pagesDiscovered: queuedOrVisited.size,
    pagesCrawled: pages.length,
    pagesFailed,
    errorsCount,
    robots,
    sitemaps: sitemapCollection.sitemaps,
    sitemapUrls: sitemapCollection.allDiscoveredUrls,
    aiCrawlerAudit,
    pages,
    internalLinkStatuses,
    externalLinkStatuses,
  };
}
