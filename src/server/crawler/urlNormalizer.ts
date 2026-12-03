const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  '_ga',
  '_gl',
  'yclid',
  'ref',
]);

const NON_HTML_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.webp',
  '.svg',
  '.ico',
  '.avif',
  '.pdf',
  '.zip',
  '.tar',
  '.gz',
  '.mp4',
  '.mp3',
  '.webm',
  '.woff',
  '.woff2',
  '.ttf',
  '.eot',
  '.css',
  '.js',
  '.mjs',
  '.json',
  '.rss',
  '.atom',
]);

const SESSION_QUERY_KEYS = new Set(['phpsessid', 'jsessionid', 'sid', 'sessionid', 'session']);

export function normalizeUrl(rawUrl: string, baseUrl?: string): string | null {
  let parsed: URL;
  try {
    parsed = baseUrl ? new URL(rawUrl, baseUrl) : new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  parsed.hostname = parsed.hostname.toLowerCase();
  parsed.hash = '';

  // Remove default ports
  if (
    (parsed.protocol === 'http:' && parsed.port === '80') ||
    (parsed.protocol === 'https:' && parsed.port === '443')
  ) {
    parsed.port = '';
  }

  // Filter tracking params and sort remaining query parameters deterministically
  const entries: Array<[string, string]> = [];
  parsed.searchParams.forEach((value, key) => {
    const lowerKey = key.toLowerCase();
    if (!TRACKING_PARAMS.has(lowerKey)) {
      entries.push([key, value]);
    }
  });
  entries.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));

  parsed.search = '';
  for (const [k, v] of entries) {
    parsed.searchParams.append(k, v);
  }

  // Collapse duplicate slashes in path
  parsed.pathname = parsed.pathname.replace(/\/{2,}/g, '/');

  // Normalize trailing slash on non-root paths (strip trailing slash unless root "/")
  if (parsed.pathname.length > 1 && parsed.pathname.endsWith('/')) {
    parsed.pathname = parsed.pathname.slice(0, -1);
  }

  return parsed.toString();
}

export function isSameCrawlTargetHost(candidateUrl: string, targetDomain: string): boolean {
  try {
    const parsed = new URL(candidateUrl);
    const host = parsed.hostname.toLowerCase();
    const base = targetDomain.toLowerCase().replace(/^www\./, '');
    return host === base || host === `www.${base}`;
  } catch {
    return false;
  }
}

export function isLikelyNonHtmlAsset(urlString: string): boolean {
  try {
    const parsed = new URL(urlString);
    const path = parsed.pathname.toLowerCase();
    for (const ext of NON_HTML_EXTENSIONS) {
      if (path.endsWith(ext)) return true;
    }
    return false;
  } catch {
    return true;
  }
}

export function detectCrawlerTrap(urlString: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(urlString);
  } catch {
    return 'Invalid URL';
  }

  if (urlString.length > 512) {
    return 'URL length exceeds crawl safety limit (512 chars)';
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length > 12) {
    return 'Excessive path depth (>12 segments)';
  }

  // Detect repeating path segment loops e.g. /calendar/2026/01/calendar/2026/01
  const counts = new Map<string, number>();
  for (const seg of segments) {
    const normalizedSeg = seg.toLowerCase();
    const next = (counts.get(normalizedSeg) ?? 0) + 1;
    counts.set(normalizedSeg, next);
    if (next >= 3 && normalizedSeg.length > 2) {
      return `Repeating path segment "${seg}" indicates potential crawler trap`;
    }
  }

  // Detect session IDs or excessive query params / pagination blowup
  let paramCount = 0;
  for (const [k, v] of parsed.searchParams.entries()) {
    paramCount += 1;
    const lk = k.toLowerCase();
    if (SESSION_QUERY_KEYS.has(lk)) {
      return `Session parameter "${k}" excluded to prevent infinite crawl loops`;
    }
    if ((lk === 'page' || lk === 'paged' || lk === 'p') && /^\d+$/.test(v) && Number(v) > 25) {
      return `Deep pagination parameter (${k}=${v}) capped to prevent crawl trap`;
    }
    if ((lk === 'year' || lk === 'month') && /^\d{4}$/.test(v)) {
      const yr = Number(v);
      if (yr < 2005 || yr > 2032) {
        return `Calendar archive year (${yr}) outside crawl bounds`;
      }
    }
  }

  if (paramCount > 6) {
    return 'Too many query parameters (>6) — faceted/filter trap excluded';
  }

  return null;
}
