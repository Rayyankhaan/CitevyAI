import { CrawledPageRecord, CrawlExecutionResult } from '../crawler/crawlerEngine';
import { evaluateRobotsForPath, ParsedRobotsTxt } from '../crawler/robotsParser';
import { AnalyzedSitemap } from '../crawler/sitemapAnalyzer';
import { isSameCrawlTargetHost, normalizeUrl } from '../crawler/urlNormalizer';

export type FindingSeverity = 'Critical' | 'High' | 'Medium' | 'Low';
export type FindingCategory =
  | 'content'
  | 'indexability'
  | 'links'
  | 'images'
  | 'technical'
  | 'performance'
  | 'robots_sitemap';

export interface SeoFindingDraft {
  ruleId: string;
  engine: 'SEO' | 'Crawler';
  category: FindingCategory;
  severity: FindingSeverity;
  title: string;
  description: string;
  affectedUrl: string | null;
  evidence: string[];
  recommendedFix: string;
  confidence: number;
}

export interface SeoCategoryScores {
  crawlability: number | null;
  indexability: number | null;
  metadata: number | null;
  contentStructure: number | null;
  internalLinking: number | null;
  technicalHealth: number | null;
}

export interface CrawlStatusDistribution {
  status2xx: number;
  status3xx: number;
  status4xx: number;
  status5xx: number;
  transportError: number;
  blockedByRobots: number;
}

export interface SeoAnalysisSummary {
  technicalScore: number;
  overallScoreOrNull: number | null;
  scoreDisplay: string;
  evidenceSufficiency: 'sufficient' | 'insufficient_data';
  categoryScores: SeoCategoryScores;
  statusDistribution: CrawlStatusDistribution;
  scoringMethodology: {
    formula: string;
    weights: Record<keyof SeoCategoryScores, number>;
    note: string;
  };
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  indexableCount: number;
  nonIndexableCount: number;
  findings: SeoFindingDraft[];
}

function checkSkippedHeadingHierarchy(headings: Array<{ level: number; text: string }>): string | null {
  let prevLevel = 0;
  for (const h of headings) {
    if (prevLevel > 0 && h.level > prevLevel + 1) {
      return `Skipped from H${prevLevel} directly to H${h.level}${h.text ? ` ("${h.text.slice(0, 40)}")` : ''}`;
    }
    prevLevel = h.level;
  }
  return null;
}

export function analyzeTechnicalSeo(input: {
  domain: string;
  startUrl: string;
  pages: CrawledPageRecord[];
  robots: ParsedRobotsTxt;
  sitemaps: AnalyzedSitemap[];
  sitemapUrls: string[];
}): SeoAnalysisSummary {
  const { domain, startUrl, pages, robots, sitemaps, sitemapUrls } = input;
  const findingsMap = new Map<string, SeoFindingDraft>();

  const addFinding = (finding: SeoFindingDraft) => {
    const key = `${finding.ruleId}::${finding.affectedUrl ?? '__site__'}`;
    if (!findingsMap.has(key)) {
      findingsMap.set(key, finding);
    }
  };

  // Track duplicates across HTML 200 OK pages
  const titleMap = new Map<string, string[]>();
  const metaDescMap = new Map<string, string[]>();
  const normalizedStartUrl = normalizeUrl(startUrl) ?? startUrl;
  const crawledUrlSet = new Set<string>(pages.map((p) => p.url));

  // 1. Robots.txt & Sitemap Site-Level Checks
  if (!robots.found) {
    if (robots.fetchStatus === 0) {
      addFinding({
        ruleId: 'robots_txt_fetch_failed',
        engine: 'Crawler',
        category: 'robots_sitemap',
        severity: 'Medium',
        title: 'Unable to fetch robots.txt (crawler connection or DNS error)',
        description: `The crawler could not retrieve ${robots.robotsUrl} before receiving an HTTP response${robots.fetchError ? ` (${robots.fetchError})` : ''}.`,
        affectedUrl: robots.robotsUrl,
        evidence: [
          'HTTP status: 0 (no HTTP response received)',
          ...(robots.fetchError ? [`Diagnostic: ${robots.fetchError}`] : []),
        ],
        recommendedFix:
          'Verify DNS resolution, TLS connectivity, and firewall/WAF rules allowing crawler requests to /robots.txt, then re-run the crawl.',
        confidence: 100,
      });
    } else {
      addFinding({
        ruleId: 'robots_txt_missing',
        engine: 'Crawler',
        category: 'robots_sitemap',
        severity: 'Low',
        title: 'robots.txt not found at site root',
        description: `Requesting ${robots.robotsUrl} returned HTTP ${robots.fetchStatus}. While crawlers are permitted by default without robots.txt, an explicit policy clarifies search and AI crawler permissions.`,
        affectedUrl: robots.robotsUrl,
        evidence: [`HTTP status: ${robots.fetchStatus}`],
        recommendedFix:
          'Publish a clean /robots.txt declaring sitemap location and explicit directives for search and AI crawlers.',
        confidence: 100,
      });
    }
  } else if (robots.parseErrors.length > 0) {
    addFinding({
      ruleId: 'robots_txt_parse_errors',
      engine: 'Crawler',
      category: 'robots_sitemap',
      severity: 'Medium',
      title: 'robots.txt syntax warnings detected',
      description: `Found ${robots.parseErrors.length} syntax or directive warning(s) while parsing ${robots.robotsUrl}.`,
      affectedUrl: robots.robotsUrl,
      evidence: robots.parseErrors.slice(0, 5),
      recommendedFix: 'Correct invalid directive lines and ensure every Allow/Disallow rule belongs to a User-agent group.',
      confidence: 95,
    });
  }

  const validSitemaps = sitemaps.filter((s) => s.valid);
  if (validSitemaps.length === 0) {
    const smErrors = sitemaps.flatMap((s) => s.errors).slice(0, 4);
    const allSitemapFetchesFailed = sitemaps.length > 0 && sitemaps.every((s) => s.fetchStatus === 0);
    if (allSitemapFetchesFailed) {
      addFinding({
        ruleId: 'sitemap_fetch_failed',
        engine: 'Crawler',
        category: 'robots_sitemap',
        severity: 'Medium',
        title: 'Unable to fetch XML sitemap (crawler connection or DNS error)',
        description:
          'The crawler could not reach the XML sitemap endpoints due to a DNS, SSRF, timeout, or transport error before receiving an HTTP response.',
        affectedUrl: sitemaps[0]?.sitemapUrl ?? `https://${domain}/sitemap.xml`,
        evidence: smErrors.length > 0 ? smErrors : ['HTTP Status: 0 (no HTTP response received)'],
        recommendedFix:
          'Verify DNS, TLS, and network reachability for the sitemap URL, then re-run the crawl to confirm sitemap status.',
        confidence: 100,
      });
    } else {
      addFinding({
        ruleId: 'sitemap_missing_or_invalid',
        engine: 'SEO',
        category: 'robots_sitemap',
        severity: 'High',
        title: 'No valid XML sitemap discovered',
        description: 'Neither robots.txt Sitemap declarations nor /sitemap.xml returned a valid XML sitemap.',
        affectedUrl: `https://${domain}/sitemap.xml`,
        evidence: smErrors.length > 0 ? smErrors : ['No valid <urlset> or <sitemapindex> found.'],
        recommendedFix: 'Generate a valid XML sitemap listing canonical indexable URLs and declare it via Sitemap: in /robots.txt.',
        confidence: 95,
      });
    }
  }

  // Check if sitemap URLs are blocked by robots.txt
  if (robots.found && sitemapUrls.length > 0) {
    const blockedSitemapUrls: string[] = [];
    for (const smUrl of sitemapUrls.slice(0, 100)) {
      try {
        const parsed = new URL(smUrl);
        const evalRes = evaluateRobotsForPath(robots, '*', `${parsed.pathname}${parsed.search}`);
        if (!evalRes.allowed) {
          blockedSitemapUrls.push(smUrl);
        }
      } catch {
        // ignore invalid
      }
    }
    if (blockedSitemapUrls.length > 0) {
      addFinding({
        ruleId: 'sitemap_urls_blocked',
        engine: 'SEO',
        category: 'robots_sitemap',
        severity: 'High',
        title: 'XML sitemap contains URLs blocked by robots.txt',
        description: `${blockedSitemapUrls.length} URL(s) listed in the XML sitemap are disallowed in robots.txt.`,
        affectedUrl: blockedSitemapUrls[0],
        evidence: blockedSitemapUrls.slice(0, 5),
        recommendedFix: 'Remove blocked/non-indexable URLs from XML sitemaps or update robots.txt if those URLs should be crawled.',
        confidence: 98,
      });
    }
  }

  // 2. Page-level Technical & On-Page Checks
  for (const page of pages) {
    const targetUrl = page.url;

    // Blocked by robots.txt
    if (page.blockedByRobots) {
      addFinding({
        ruleId: 'blocked_by_robots',
        engine: 'Crawler',
        category: 'indexability',
        severity: sitemapUrls.includes(targetUrl) ? 'High' : 'Medium',
        title: 'URL blocked by robots.txt',
        description: `Crawler skipped fetching ${targetUrl} because it matched a Disallow rule in robots.txt.`,
        affectedUrl: targetUrl,
        evidence: [page.errorMessage ?? 'Matched Disallow directive in robots.txt'],
        recommendedFix: 'Verify whether this URL is intentionally disallowed. If it should appear in search, allow its path in robots.txt.',
        confidence: 100,
      });
      continue;
    }

    // Redirect loop / error
    if (page.errorMessage && page.errorMessage.toLowerCase().includes('redirect loop')) {
      addFinding({
        ruleId: 'redirect_loop',
        engine: 'SEO',
        category: 'technical',
        severity: 'Critical',
        title: 'Redirect loop detected',
        description: `Requesting ${targetUrl} entered an infinite redirect loop.`,
        affectedUrl: targetUrl,
        evidence: page.redirectChain.map((h) => `${h.status} -> ${h.url}`),
        recommendedFix: 'Update server/CMS redirect rules so the URL resolves in a single hop to a 200 OK destination.',
        confidence: 100,
      });
      continue;
    }

    // Crawler transport / DNS / SSRF / timeout failure (no HTTP status received)
    if (page.httpStatus === 0) {
      const errText = page.errorMessage ?? 'No HTTP response received';
      const kind = page.fetchFailureKind;

      const isSsrf =
        kind === 'ssrf_blocked' ||
        /ssrf guard blocked|restricted|private or reserved ip|disallowed url protocol|non-standard port|embedded url credentials/i.test(
          errText
        );
      const isDns =
        kind === 'dns_failed' ||
        kind === 'invalid_dns_record' ||
        /dns lookup failed|dns returned no|invalid or undefined ip|malformed ip|enotfound|eai_again/i.test(
          errText
        );
      const isTimeout = kind === 'timeout' || /timed out/i.test(errText);

      if (isSsrf) {
        addFinding({
          ruleId: 'crawl_ssrf_blocked',
          engine: 'Crawler',
          category: 'technical',
          severity: 'High',
          title: 'URL blocked by SSRF security policy',
          description: `The SSRF-hardened crawler refused to fetch ${targetUrl} because it resolved to a restricted, private, or non-standard network target.`,
          affectedUrl: targetUrl,
          evidence: ['HTTP Status: 0 (blocked prior to socket connection)', `Policy reason: ${errText}`],
          recommendedFix:
            'Ensure this URL and any redirect targets resolve exclusively to public HTTP/HTTPS hosts on standard ports (80/443).',
          confidence: 100,
        });
      } else if (isDns) {
        addFinding({
          ruleId: 'crawl_dns_failed',
          engine: 'Crawler',
          category: 'technical',
          severity: 'Critical',
          title: 'DNS resolution failed during crawl',
          description: `The crawler could not resolve ${targetUrl} to a valid public IP address (${errText}).`,
          affectedUrl: targetUrl,
          evidence: ['HTTP Status: 0 (DNS resolution did not complete)', `Diagnostic: ${errText}`],
          recommendedFix:
            'Verify public DNS A/AAAA records exist for this hostname, return valid public IPs, and propagate cleanly before re-crawling.',
          confidence: 100,
        });
      } else if (isTimeout) {
        addFinding({
          ruleId: 'crawl_request_timeout',
          engine: 'Crawler',
          category: 'technical',
          severity: 'High',
          title: 'Crawler request timed out',
          description: `Fetching ${targetUrl} timed out before a complete HTTP response was received (${errText}).`,
          affectedUrl: targetUrl,
          evidence: ['HTTP Status: 0 (request timed out)', `Diagnostic: ${errText}`],
          recommendedFix:
            'Inspect origin server response times and firewall/bot-protection rules, then re-run the crawl.',
          confidence: 100,
        });
      } else {
        addFinding({
          ruleId: 'crawl_fetch_error',
          engine: 'Crawler',
          category: 'technical',
          severity: 'High',
          title: 'Crawler transport or connection failure',
          description: `The crawler could not complete the request to ${targetUrl} before receiving an HTTP response (${errText}).`,
          affectedUrl: targetUrl,
          evidence: ['HTTP Status: 0 (no HTTP response received)', `Diagnostic: ${errText}`],
          recommendedFix:
            'Inspect DNS resolution, TLS certificate chain, network reachability, and origin firewall rules, then re-run the crawl.',
          confidence: 100,
        });
      }
      continue;
    }

    // Actual HTTP 4xx / 5xx website error responses
    if (page.httpStatus >= 400) {
      addFinding({
        ruleId: 'http_4xx_5xx',
        engine: 'SEO',
        category: 'technical',
        severity: 'Critical',
        title:
          page.httpStatus >= 500
            ? `Server error (HTTP ${page.httpStatus})`
            : `Client error (HTTP ${page.httpStatus})`,
        description: `${targetUrl} returned HTTP ${page.httpStatus}${page.errorMessage ? ` (${page.errorMessage})` : ''}.`,
        affectedUrl: targetUrl,
        evidence: [
          `HTTP Status: ${page.httpStatus}`,
          ...(page.errorMessage ? [`Error: ${page.errorMessage}`] : []),
        ],
        recommendedFix:
          page.httpStatus >= 500
            ? 'Investigate server logs and restore stable 200 OK responses.'
            : 'Restore the missing page, or 301-redirect internal references to the appropriate live URL.',
        confidence: 100,
      });
      continue;
    }

    // Non-HTML response rejected by HTML content-type filter (e.g., PDF/JSON/binary)
    if (
      page.fetchFailureKind === 'unsupported_content_type' ||
      (page.errorMessage && page.errorMessage.startsWith('Unsupported Content-Type'))
    ) {
      addFinding({
        ruleId: 'non_html_crawl_target',
        engine: 'Crawler',
        category: 'technical',
        severity: 'Low',
        title: `Non-HTML content type skipped (${page.contentType || 'unknown'})`,
        description: `${targetUrl} returned HTTP ${page.httpStatus} with Content-Type "${page.contentType || 'unspecified'}", so HTML on-page checks were skipped.`,
        affectedUrl: targetUrl,
        evidence: [`HTTP Status: ${page.httpStatus}`, `Content-Type: ${page.contentType || 'unspecified'}`],
        recommendedFix:
          'Exclude non-HTML documents or asset downloads from HTML crawl targets if they are not meant to be indexed as web pages.',
        confidence: 100,
      });
      continue;
    }

    // Redirect chain (>1 hop)
    if (page.redirectChain.length > 1) {
      addFinding({
        ruleId: 'redirect_chain',
        engine: 'SEO',
        category: 'technical',
        severity: 'Medium',
        title: `Multi-hop redirect chain (${page.redirectChain.length} hops)`,
        description: `${targetUrl} passes through ${page.redirectChain.length} redirects before reaching ${page.finalUrl}.`,
        affectedUrl: targetUrl,
        evidence: [...page.redirectChain.map((h) => `${h.status} ${h.url}`), `Final: ${page.httpStatus} ${page.finalUrl}`],
        recommendedFix: 'Point internal links and redirects directly to the final canonical URL in a single 301 hop.',
        confidence: 100,
      });
    }

    // Non-HTTPS final URL
    if (page.finalUrl.startsWith('http://')) {
      addFinding({
        ruleId: 'non_https_page',
        engine: 'SEO',
        category: 'technical',
        severity: 'Critical',
        title: 'Page served over insecure HTTP',
        description: `${page.finalUrl} resolved over unencrypted HTTP instead of HTTPS.`,
        affectedUrl: targetUrl,
        evidence: [`Final URL: ${page.finalUrl}`],
        recommendedFix: 'Enforce HTTPS with valid TLS certificates and 301 redirect all HTTP URLs to HTTPS.',
        confidence: 100,
      });
    }

    // Mixed content
    if (page.hasMixedContent) {
      addFinding({
        ruleId: 'mixed_content',
        engine: 'SEO',
        category: 'technical',
        severity: 'High',
        title: 'Mixed HTTP content on HTTPS page',
        description: `${targetUrl} loads ${page.mixedContentUrls.length} insecure http:// asset(s) on an HTTPS document.`,
        affectedUrl: targetUrl,
        evidence: page.mixedContentUrls.slice(0, 5),
        recommendedFix: 'Update embedded script, stylesheet, image, and iframe URLs to HTTPS.',
        confidence: 100,
      });
    }

    // Indexability directives
    const hasMetaNoindex = (page.robotsMeta ?? '').toLowerCase().includes('noindex');
    const hasXRobotsNoindex = (page.xRobotsTag ?? '').toLowerCase().includes('noindex');

    if (hasMetaNoindex) {
      addFinding({
        ruleId: 'meta_noindex',
        engine: 'SEO',
        category: 'indexability',
        severity: 'High',
        title: 'Meta robots noindex directive present',
        description: `${targetUrl} contains <meta name="robots" content="${page.robotsMeta}"> blocking search indexation.`,
        affectedUrl: targetUrl,
        evidence: [`meta robots: ${page.robotsMeta}`],
        recommendedFix: 'Remove noindex if this page should rank organically; otherwise exclude it from XML sitemaps.',
        confidence: 100,
      });
    }

    if (hasXRobotsNoindex) {
      addFinding({
        ruleId: 'x_robots_noindex',
        engine: 'SEO',
        category: 'indexability',
        severity: 'High',
        title: 'X-Robots-Tag noindex HTTP header present',
        description: `${targetUrl} returns HTTP header X-Robots-Tag: ${page.xRobotsTag}.`,
        affectedUrl: targetUrl,
        evidence: [`X-Robots-Tag: ${page.xRobotsTag}`],
        recommendedFix: 'Remove the noindex header at the web server/CDN level if the page is meant to be indexed.',
        confidence: 100,
      });
    }

    // Canonical checks
    if (!page.canonicalUrl) {
      addFinding({
        ruleId: 'missing_canonical',
        engine: 'SEO',
        category: 'indexability',
        severity: 'Medium',
        title: 'Missing canonical link tag',
        description: `${targetUrl} does not declare a <link rel="canonical"> tag.`,
        affectedUrl: targetUrl,
        evidence: ['<link rel="canonical"> not found in <head>'],
        recommendedFix: `Add a self-referencing canonical tag pointing to ${normalizeUrl(page.finalUrl) ?? page.finalUrl}.`,
        confidence: 98,
      });
    } else {
      const normalizedCanonical = normalizeUrl(page.canonicalUrl, page.finalUrl);
      if (!normalizedCanonical) {
        addFinding({
          ruleId: 'invalid_canonical',
          engine: 'SEO',
          category: 'indexability',
          severity: 'High',
          title: 'Invalid canonical URL syntax',
          description: `Canonical href "${page.canonicalUrl}" on ${targetUrl} could not be parsed as a valid HTTP(S) URL.`,
          affectedUrl: targetUrl,
          evidence: [`Raw canonical: ${page.canonicalUrl}`],
          recommendedFix: 'Replace with an absolute HTTPS canonical URL.',
          confidence: 100,
        });
      } else if (!isSameCrawlTargetHost(normalizedCanonical, domain)) {
        addFinding({
          ruleId: 'cross_domain_canonical',
          engine: 'SEO',
          category: 'indexability',
          severity: 'High',
          title: 'Cross-domain canonical URL detected',
          description: `${targetUrl} canonicalizes to external host ${normalizedCanonical}.`,
          affectedUrl: targetUrl,
          evidence: [`Canonical target: ${normalizedCanonical}`],
          recommendedFix: 'Confirm cross-domain syndication is intentional; otherwise update canonical to the local URL.',
          confidence: 95,
        });
      } else {
        const normalizedFinal = normalizeUrl(page.finalUrl) ?? page.finalUrl;
        if (normalizedCanonical !== normalizedFinal) {
          addFinding({
            ruleId: 'canonical_mismatch',
            engine: 'SEO',
            category: 'indexability',
            severity: 'Medium',
            title: 'Canonical URL points to a different internal page',
            description: `${targetUrl} declares canonical ${normalizedCanonical} instead of self-referencing ${normalizedFinal}.`,
            affectedUrl: targetUrl,
            evidence: [`Page URL: ${normalizedFinal}`, `Canonical: ${normalizedCanonical}`],
            recommendedFix: 'Verify whether this page should consolidate ranking signals to the canonical URL or self-canonicalize.',
            confidence: 92,
          });
        }
        if (hasMetaNoindex || hasXRobotsNoindex) {
          addFinding({
            ruleId: 'conflicting_robots_directives',
            engine: 'SEO',
            category: 'indexability',
            severity: 'High',
            title: 'Conflicting noindex and canonical/sitemap directives',
            description: `${targetUrl} combines noindex with a canonical tag${sitemapUrls.includes(targetUrl) ? ' and is listed in the XML sitemap' : ''}, sending mixed indexation signals.`,
            affectedUrl: targetUrl,
            evidence: [
              `Robots: ${page.robotsMeta || page.xRobotsTag}`,
              `Canonical: ${normalizedCanonical}`,
            ],
            recommendedFix: 'Remove noindex from canonical indexable pages, or remove non-indexable pages from the sitemap and canonicalize cleanly.',
            confidence: 95,
          });
        }
      }
    }

    // Content & Metadata checks
    if (!page.title) {
      addFinding({
        ruleId: 'missing_title',
        engine: 'SEO',
        category: 'content',
        severity: 'Critical',
        title: 'Missing or empty <title> tag',
        description: `${targetUrl} has no <title> element in <head>.`,
        affectedUrl: targetUrl,
        evidence: ['<title> tag absent or blank'],
        recommendedFix: 'Add a unique, descriptive 45–60 character <title> summarizing the page topic.',
        confidence: 100,
      });
    } else {
      const normalizedTitle = page.title.trim().toLowerCase();
      const titlePages = titleMap.get(normalizedTitle) ?? [];
      titlePages.push(targetUrl);
      titleMap.set(normalizedTitle, titlePages);

      if (page.title.length > 60) {
        addFinding({
          ruleId: 'title_too_long',
          engine: 'SEO',
          category: 'content',
          severity: 'Medium',
          title: `Title tag exceeds 60 characters (${page.title.length} chars)`,
          description: `Long titles risk truncation in search snippets on ${targetUrl}.`,
          affectedUrl: targetUrl,
          evidence: [`Title (${page.title.length} chars): "${page.title.slice(0, 90)}"`],
          recommendedFix: 'Tighten the <title> tag to 50–60 characters with primary keywords upfront.',
          confidence: 95,
        });
      } else if (page.title.length < 20) {
        addFinding({
          ruleId: 'title_too_short',
          engine: 'SEO',
          category: 'content',
          severity: 'Low',
          title: `Title tag is very short (${page.title.length} chars)`,
          description: `Short titles under 20 characters on ${targetUrl} miss descriptive topical context.`,
          affectedUrl: targetUrl,
          evidence: [`Title (${page.title.length} chars): "${page.title}"`],
          recommendedFix: 'Expand the <title> tag with clear service/topic and brand context (40–60 characters).',
          confidence: 90,
        });
      }
    }

    if (!page.metaDescription) {
      addFinding({
        ruleId: 'missing_meta_description',
        engine: 'SEO',
        category: 'content',
        severity: 'Medium',
        title: 'Missing meta description',
        description: `${targetUrl} lacks a <meta name="description"> tag.`,
        affectedUrl: targetUrl,
        evidence: ['meta[name="description"] missing or empty'],
        recommendedFix: 'Write a concise 135–155 character meta description highlighting value and primary intent.',
        confidence: 100,
      });
    } else {
      const normDesc = page.metaDescription.trim().toLowerCase();
      const descPages = metaDescMap.get(normDesc) ?? [];
      descPages.push(targetUrl);
      metaDescMap.set(normDesc, descPages);
    }

    // Headings checks
    if (page.h1Texts.length === 0) {
      addFinding({
        ruleId: 'missing_h1',
        engine: 'SEO',
        category: 'content',
        severity: 'High',
        title: 'Missing primary <h1> heading',
        description: `${targetUrl} does not contain a non-empty <h1> heading.`,
        affectedUrl: targetUrl,
        evidence: [`Total headings detected: ${page.headings.length}`],
        recommendedFix: 'Add a single descriptive <h1> heading matching the primary search intent of the page.',
        confidence: 98,
      });
    } else if (page.h1Texts.length > 1) {
      addFinding({
        ruleId: 'multiple_h1',
        engine: 'SEO',
        category: 'content',
        severity: 'Low',
        title: `Multiple <h1> headings detected (${page.h1Texts.length})`,
        description: `${targetUrl} contains ${page.h1Texts.length} <h1> elements.`,
        affectedUrl: targetUrl,
        evidence: page.h1Texts.slice(0, 4),
        recommendedFix: 'Use one primary <h1> for the main page headline and demote secondary headings to <h2>.',
        confidence: 95,
      });
    }

    const emptyHeadings = page.headings.filter((h) => h.text.length === 0);
    if (emptyHeadings.length > 0) {
      addFinding({
        ruleId: 'empty_heading',
        engine: 'SEO',
        category: 'content',
        severity: 'Low',
        title: `Empty heading tag(s) found (${emptyHeadings.length})`,
        description: `${targetUrl} has ${emptyHeadings.length} heading element(s) with no visible text.`,
        affectedUrl: targetUrl,
        evidence: emptyHeadings.slice(0, 4).map((h) => `Empty <h${h.level}> tag`),
        recommendedFix: 'Remove unused empty heading elements or replace with non-heading styling tags.',
        confidence: 98,
      });
    }

    const skippedMsg = checkSkippedHeadingHierarchy(page.headings);
    if (skippedMsg) {
      addFinding({
        ruleId: 'skipped_heading_hierarchy',
        engine: 'SEO',
        category: 'content',
        severity: 'Low',
        title: 'Skipped heading hierarchy level',
        description: `Heading order on ${targetUrl} skips intermediate heading levels.`,
        affectedUrl: targetUrl,
        evidence: [skippedMsg],
        recommendedFix: 'Maintain sequential heading nesting (H1 -> H2 -> H3) for accessibility and semantic parsing.',
        confidence: 92,
      });
    }

    // Links checks
    const brokenInternal = page.brokenLinks.filter((l) => l.isInternal);
    if (brokenInternal.length > 0) {
      addFinding({
        ruleId: 'broken_internal_link',
        engine: 'SEO',
        category: 'links',
        severity: 'Critical',
        title: `Broken internal link(s) detected (${brokenInternal.length})`,
        description: `${targetUrl} links to ${brokenInternal.length} internal URL(s) returning HTTP 4xx/5xx or connection errors.`,
        affectedUrl: targetUrl,
        evidence: brokenInternal.slice(0, 5).map((b) => `HTTP ${b.status} -> ${b.url}`),
        recommendedFix: 'Update or remove broken internal hrefs so users and crawlers reach live 200 OK pages.',
        confidence: 100,
      });
    }

    const brokenExternal = page.brokenLinks.filter((l) => !l.isInternal);
    if (brokenExternal.length > 0) {
      addFinding({
        ruleId: 'broken_external_link',
        engine: 'SEO',
        category: 'links',
        severity: 'Medium',
        title: `Broken external link(s) detected (${brokenExternal.length})`,
        description: `${targetUrl} references external URL(s) that returned error status codes during HEAD check.`,
        affectedUrl: targetUrl,
        evidence: brokenExternal.slice(0, 5).map((b) => `HTTP ${b.status} -> ${b.url}`),
        recommendedFix: 'Replace dead external links with working authoritative sources or remove stale citations.',
        confidence: 90,
      });
    }

    if (page.internalLinksCount > 150) {
      addFinding({
        ruleId: 'excessive_internal_links',
        engine: 'SEO',
        category: 'links',
        severity: 'Low',
        title: `High internal link count (${page.internalLinksCount} links)`,
        description: `${targetUrl} contains ${page.internalLinksCount} unique internal links, which can dilute link equity.`,
        affectedUrl: targetUrl,
        evidence: [`Unique internal links: ${page.internalLinksCount}`],
        recommendedFix: 'Streamline navigation or mega-menu links to prioritize core landing pages.',
        confidence: 88,
      });
    }

    // Orphan page detection (exclude homepage/startUrl and only meaningful if >2 pages crawled)
    if (
      pages.length > 2 &&
      page.url !== normalizedStartUrl &&
      page.finalUrl !== normalizedStartUrl &&
      page.incomingInternalLinks === 0 &&
      page.isIndexable
    ) {
      addFinding({
        ruleId: 'orphan_page',
        engine: 'SEO',
        category: 'links',
        severity: 'Medium',
        title: 'Orphan page (0 incoming internal links)',
        description: `${targetUrl} was discovered (e.g. via XML sitemap) but received zero internal links from crawled pages.`,
        affectedUrl: targetUrl,
        evidence: ['Incoming internal links from crawled pages: 0'],
        recommendedFix: 'Add contextual internal links from related category or navigation pages to this URL.',
        confidence: 90,
      });
    }

    // Images checks
    if (page.imagesMissingAlt > 0) {
      addFinding({
        ruleId: 'images_missing_alt',
        engine: 'SEO',
        category: 'images',
        severity: 'Medium',
        title: `${page.imagesMissingAlt} image(s) missing alt attribute`,
        description: `${targetUrl} has ${page.imagesMissingAlt} of ${page.imagesTotal} images with no alt attribute.`,
        affectedUrl: targetUrl,
        evidence: [`Images total: ${page.imagesTotal}`, `Missing alt attribute: ${page.imagesMissingAlt}`],
        recommendedFix: 'Add concise, descriptive alt attributes to informative images (or alt="" for purely decorative icons).',
        confidence: 100,
      });
    }

    if (page.imagesMissingDimensions > 0) {
      addFinding({
        ruleId: 'images_missing_dimensions',
        engine: 'SEO',
        category: 'images',
        severity: 'Low',
        title: `${page.imagesMissingDimensions} image(s) missing explicit width/height`,
        description: `Images without width and height attributes on ${targetUrl} can contribute to layout shifts.`,
        affectedUrl: targetUrl,
        evidence: [`Images missing dimensions: ${page.imagesMissingDimensions} of ${page.imagesTotal}`],
        recommendedFix: 'Declare intrinsic width and height attributes on <img> elements so browsers reserve layout space.',
        confidence: 95,
      });
    }

    // Technical & Schema & Mobile checks
    if (!page.hasViewport) {
      addFinding({
        ruleId: 'missing_viewport',
        engine: 'SEO',
        category: 'technical',
        severity: 'Medium',
        title: 'Missing mobile viewport meta tag',
        description: `${targetUrl} is missing <meta name="viewport" content="width=device-width, initial-scale=1">.`,
        affectedUrl: targetUrl,
        evidence: ['meta[name="viewport"] missing'],
        recommendedFix: 'Add <meta name="viewport" content="width=device-width, initial-scale=1"> inside <head>.',
        confidence: 100,
      });
    }

    if (!page.htmlLang) {
      addFinding({
        ruleId: 'missing_html_lang',
        engine: 'SEO',
        category: 'technical',
        severity: 'Low',
        title: 'Missing lang attribute on <html>',
        description: `${targetUrl} omits the lang attribute on the root <html> element.`,
        affectedUrl: targetUrl,
        evidence: ['<html lang="..."> not specified'],
        recommendedFix: 'Set <html lang="en"> (or the appropriate BCP-47 language code).',
        confidence: 100,
      });
    }

    if (page.jsonLdValid === false) {
      addFinding({
        ruleId: 'invalid_json_ld',
        engine: 'SEO',
        category: 'technical',
        severity: 'High',
        title: 'Invalid JSON-LD structured data syntax',
        description: `Structured data <script type="application/ld+json"> on ${targetUrl} failed JSON parsing.`,
        affectedUrl: targetUrl,
        evidence: page.jsonLdErrors.slice(0, 4),
        recommendedFix: 'Validate and fix malformed JSON-LD syntax so search engines and AI extractors can parse entities.',
        confidence: 100,
      });
    } else if (page.url === normalizedStartUrl && page.schemaTypes.length === 0) {
      addFinding({
        ruleId: 'missing_structured_data',
        engine: 'SEO',
        category: 'technical',
        severity: 'Low',
        title: 'No JSON-LD structured data on homepage',
        description: `Homepage ${targetUrl} contains no JSON-LD schema markup.`,
        affectedUrl: targetUrl,
        evidence: ['0 JSON-LD @type entities detected'],
        recommendedFix: 'Add Organization or LocalBusiness JSON-LD markup to clarify brand identity and key pages.',
        confidence: 95,
      });
    }

    // Performance Signals (Real HTTP / HTML observations only — never fake CWV)
    if (page.responseTimeMs > 1500) {
      addFinding({
        ruleId: 'slow_server_response',
        engine: 'SEO',
        category: 'performance',
        severity: page.responseTimeMs > 3000 ? 'High' : 'Medium',
        title: `Slow server response (${page.responseTimeMs} ms)`,
        description: `${targetUrl} took ${page.responseTimeMs} ms to deliver HTML (exceeding 1,500 ms target). Note: Core Web Vitals (LCP/CLS/INP) require PageSpeed Insights or CrUX integration.`,
        affectedUrl: targetUrl,
        evidence: [`Measured HTTP response time: ${page.responseTimeMs} ms`],
        recommendedFix: 'Enable full-page caching, optimize backend queries, or use a CDN edge cache.',
        confidence: 95,
      });
    }

    if (page.htmlSizeBytes > 250 * 1024) {
      addFinding({
        ruleId: 'large_html_payload',
        engine: 'SEO',
        category: 'performance',
        severity: 'Medium',
        title: `Large HTML payload (${Math.round(page.htmlSizeBytes / 1024)} KB)`,
        description: `Raw HTML document size on ${targetUrl} exceeds 250 KB.`,
        affectedUrl: targetUrl,
        evidence: [`HTML payload: ${page.htmlSizeBytes} bytes`],
        recommendedFix: 'Reduce inline CSS/JS bloat, paginate huge DOM lists, and trim unnecessary markup.',
        confidence: 95,
      });
    }

    if (page.scriptCount > 25 || page.stylesheetCount > 12) {
      addFinding({
        ruleId: 'excessive_assets',
        engine: 'SEO',
        category: 'performance',
        severity: 'Low',
        title: 'High script/stylesheet count',
        description: `${targetUrl} references ${page.scriptCount} scripts and ${page.stylesheetCount} stylesheets.`,
        affectedUrl: targetUrl,
        evidence: [`Scripts: ${page.scriptCount}`, `Stylesheets: ${page.stylesheetCount}`],
        recommendedFix: 'Bundle or defer non-critical third-party scripts and consolidate CSS files.',
        confidence: 90,
      });
    }
  }

  // 3. Site-wide duplicate title & meta description findings
  for (const [, urls] of titleMap.entries()) {
    if (urls.length > 1) {
      for (const u of urls) {
        addFinding({
          ruleId: 'duplicate_title',
          engine: 'SEO',
          category: 'content',
          severity: 'High',
          title: `Duplicate <title> tag shared across ${urls.length} pages`,
          description: `${u} shares an identical <title> tag with ${urls.length - 1} other crawled page(s).`,
          affectedUrl: u,
          evidence: urls.slice(0, 5),
          recommendedFix: 'Write a distinct <title> for each indexable URL reflecting its specific page subject.',
          confidence: 98,
        });
      }
    }
  }

  for (const [, urls] of metaDescMap.entries()) {
    if (urls.length > 1) {
      for (const u of urls) {
        addFinding({
          ruleId: 'duplicate_meta_description',
          engine: 'SEO',
          category: 'content',
          severity: 'Low',
          title: `Duplicate meta description shared across ${urls.length} pages`,
          description: `${u} shares an identical meta description with ${urls.length - 1} other page(s).`,
          affectedUrl: u,
          evidence: urls.slice(0, 5),
          recommendedFix: 'Customize meta descriptions per URL to match each page’s unique value proposition.',
          confidence: 95,
        });
      }
    }
  }

  // Check crawled URLs referencing internal pages that returned redirects
  for (const page of pages) {
    const redirectedInternal = page.extractedLinks.filter((l) => {
      if (!l.isInternal) return false;
      const targetPage = pages.find((p) => p.url === l.normalizedUrl);
      return Boolean(targetPage && targetPage.redirectChain.length > 0);
    });
    if (redirectedInternal.length > 0 && crawledUrlSet.size > 1) {
      addFinding({
        ruleId: 'redirecting_internal_link',
        engine: 'SEO',
        category: 'links',
        severity: 'Low',
        title: `Internal link(s) point to redirecting URLs (${redirectedInternal.length})`,
        description: `${page.url} contains internal links that trigger redirects instead of linking directly to the final URL.`,
        affectedUrl: page.url,
        evidence: redirectedInternal.slice(0, 4).map((l) => l.normalizedUrl),
        recommendedFix: 'Update internal anchor hrefs to target the canonical 200 OK destination directly.',
        confidence: 92,
      });
    }
  }

  const findings = Array.from(findingsMap.values());

  let criticalCount = 0;
  let highCount = 0;
  let mediumCount = 0;
  let lowCount = 0;

  for (const f of findings) {
    if (f.severity === 'Critical') criticalCount += 1;
    else if (f.severity === 'High') highCount += 1;
    else if (f.severity === 'Medium') mediumCount += 1;
    else lowCount += 1;
  }

  // Deterministic weighted score normalized by crawled pages
  const reachablePages = pages.filter((p) => !p.blockedByRobots && p.httpStatus > 0);
  const evidenceSufficiency: 'sufficient' | 'insufficient_data' =
    reachablePages.length === 0 ? 'insufficient_data' : 'sufficient';

  const statusDistribution: CrawlStatusDistribution = {
    status2xx: 0,
    status3xx: 0,
    status4xx: 0,
    status5xx: 0,
    transportError: 0,
    blockedByRobots: 0,
  };
  for (const p of pages) {
    if (p.blockedByRobots) statusDistribution.blockedByRobots += 1;
    else if (p.httpStatus === 0) statusDistribution.transportError += 1;
    else if (p.httpStatus >= 200 && p.httpStatus < 300) statusDistribution.status2xx += 1;
    else if (p.httpStatus >= 300 && p.httpStatus < 400) statusDistribution.status3xx += 1;
    else if (p.httpStatus >= 400 && p.httpStatus < 500) statusDistribution.status4xx += 1;
    else statusDistribution.status5xx += 1;
  }

  const penaltyForRules = (predicate: (f: SeoFindingDraft) => boolean): number => {
    const matched = findings.filter(predicate);
    const raw = matched.reduce((acc, f) => {
      if (f.severity === 'Critical') return acc + 18;
      if (f.severity === 'High') return acc + 10;
      if (f.severity === 'Medium') return acc + 4;
      return acc + 1.5;
    }, 0);
    const norm = Math.max(1, Math.sqrt(Math.max(1, reachablePages.length || pages.length)));
    return Math.max(0, Math.min(100, Math.round(100 - raw / norm)));
  };

  const crawlabilityRules = new Set([
    'crawl_dns_failed',
    'crawl_ssrf_blocked',
    'crawl_request_timeout',
    'crawl_fetch_error',
    'http_4xx_5xx',
    'redirect_loop',
    'redirect_chain',
    'robots_txt_fetch_failed',
    'robots_txt_parse_errors',
    'sitemap_fetch_failed',
    'sitemap_missing_or_invalid',
  ]);
  const metadataRules = new Set([
    'missing_title',
    'duplicate_title',
    'title_too_long',
    'title_too_short',
    'missing_meta_description',
    'duplicate_meta_description',
  ]);
  const contentRules = new Set([
    'missing_h1',
    'multiple_h1',
    'empty_heading',
    'skipped_heading_hierarchy',
    'images_missing_alt',
    'images_missing_dimensions',
  ]);
  const linkingRules = new Set([
    'broken_internal_link',
    'broken_external_link',
    'orphan_page',
    'excessive_internal_links',
    'redirecting_internal_link',
  ]);

  const categoryScores: SeoCategoryScores =
    evidenceSufficiency === 'insufficient_data'
      ? {
          crawlability: pages.length > 0 ? penaltyForRules((f) => crawlabilityRules.has(f.ruleId)) : null,
          indexability: null,
          metadata: null,
          contentStructure: null,
          internalLinking: null,
          technicalHealth: null,
        }
      : {
          crawlability: penaltyForRules((f) => crawlabilityRules.has(f.ruleId)),
          indexability: penaltyForRules(
            (f) => f.category === 'indexability' || f.ruleId === 'sitemap_urls_blocked'
          ),
          metadata: penaltyForRules((f) => metadataRules.has(f.ruleId)),
          contentStructure: penaltyForRules((f) => contentRules.has(f.ruleId)),
          internalLinking: penaltyForRules((f) => linkingRules.has(f.ruleId)),
          technicalHealth: penaltyForRules(
            (f) =>
              (f.category === 'technical' || f.category === 'performance') &&
              !crawlabilityRules.has(f.ruleId)
          ),
        };

  const weights: Record<keyof SeoCategoryScores, number> = {
    crawlability: 0.2,
    indexability: 0.2,
    metadata: 0.15,
    contentStructure: 0.15,
    internalLinking: 0.15,
    technicalHealth: 0.15,
  };

  const denominator = Math.max(1, pages.length);
  const weightedPenalty =
    (criticalCount * 8 + highCount * 4 + mediumCount * 1.5 + lowCount * 0.5) /
    Math.max(1, Math.sqrt(denominator));
  const rawOverall = Math.max(0, Math.min(100, Math.round(100 - weightedPenalty)));
  const technicalScore = evidenceSufficiency === 'insufficient_data' ? 0 : rawOverall;

  const indexableCount = pages.filter((p) => p.isIndexable).length;
  const nonIndexableCount = pages.length - indexableCount;

  return {
    technicalScore,
    overallScoreOrNull: evidenceSufficiency === 'insufficient_data' ? null : technicalScore,
    scoreDisplay: evidenceSufficiency === 'insufficient_data' ? 'Not enough data' : `${technicalScore}/100`,
    evidenceSufficiency,
    categoryScores,
    statusDistribution,
    scoringMethodology: {
      formula: '100 - ((Critical*8 + High*4 + Medium*1.5 + Low*0.5) / sqrt(pages_crawled)) across 6 weighted audit categories.',
      weights,
      note: 'Measures observed on-site crawl health from fetched HTML and HTTP responses. Does not measure or predict Google search rankings.',
    },
    criticalCount,
    highCount,
    mediumCount,
    lowCount,
    indexableCount,
    nonIndexableCount,
    findings,
  };
}

export function analyzeCrawlResult(crawl: CrawlExecutionResult): SeoAnalysisSummary {
  return analyzeTechnicalSeo({
    domain: crawl.domain,
    startUrl: crawl.startUrl,
    pages: crawl.pages,
    robots: crawl.robots,
    sitemaps: crawl.sitemaps,
    sitemapUrls: crawl.sitemapUrls,
  });
}
