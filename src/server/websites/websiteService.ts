import { resolveTxt } from 'node:dns/promises';
import * as cheerio from 'cheerio';
import {
  LookupFn,
  secureFetch,
  SecureFetchOptions,
} from '@/src/server/crawler/ssrfGuard';

export type VerificationMethod = 'dns_txt' | 'html_meta' | 'html_file';

export interface VerificationInstructions {
  dns_txt: {
    recordHost: string;
    alternativeHost: string;
    recordType: 'TXT';
    expectedValue: string;
  };
  html_meta: {
    tag: string;
    targetUrl: string;
  };
  html_file: {
    filePath: string;
    targetUrl: string;
    expectedContent: string;
  };
}

export interface DomainVerificationCheckResult {
  verified: boolean;
  method: VerificationMethod;
  checkedAt: string;
  evidence: string[];
  error: string | null;
}

export function buildVerificationInstructions(
  domain: string,
  token: string
): VerificationInstructions {
  const cleanDomain = domain.trim().toLowerCase();
  const expectedTokenValue = `citevy-verification=${token}`;
  return {
    dns_txt: {
      recordHost: `_citevy-verification.${cleanDomain}`,
      alternativeHost: cleanDomain,
      recordType: 'TXT',
      expectedValue: expectedTokenValue,
    },
    html_meta: {
      tag: `<meta name="citevy-site-verification" content="${token}" />`,
      targetUrl: `https://${cleanDomain}/`,
    },
    html_file: {
      filePath: '/.well-known/citevy-verification.txt',
      targetUrl: `https://${cleanDomain}/.well-known/citevy-verification.txt`,
      expectedContent: expectedTokenValue,
    },
  };
}

export async function verifyDomainOwnership(params: {
  domain: string;
  token: string;
  method: VerificationMethod;
  resolveTxtFn?: (hostname: string) => Promise<string[][]>;
  lookupFn?: LookupFn;
  mockTransport?: SecureFetchOptions['mockTransport'];
}): Promise<DomainVerificationCheckResult> {
  const checkedAt = new Date().toISOString();
  const cleanDomain = params.domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');
  const expectedPrefixed = `citevy-verification=${params.token}`;

  if (params.method === 'dns_txt') {
    const resolver = params.resolveTxtFn ?? resolveTxt;
    const hostsToCheck = [`_citevy-verification.${cleanDomain}`, cleanDomain];
    const observedRecords: string[] = [];
    const lookupErrors: string[] = [];

    for (const host of hostsToCheck) {
      try {
        const records = await resolver(host);
        for (const chunks of records) {
          const joined = chunks.join('').trim();
          if (joined) {
            observedRecords.push(`${host}: ${joined}`);
            if (joined === params.token || joined === expectedPrefixed) {
              return {
                verified: true,
                method: 'dns_txt',
                checkedAt,
                evidence: [`Matched DNS TXT record on ${host}: "${joined}"`],
                error: null,
              };
            }
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'DNS TXT lookup failed';
        lookupErrors.push(`${host}: ${msg}`);
      }
    }

    return {
      verified: false,
      method: 'dns_txt',
      checkedAt,
      evidence: observedRecords.length > 0 ? observedRecords.slice(0, 6) : lookupErrors,
      error:
        observedRecords.length > 0
          ? `Found ${observedRecords.length} TXT record(s), but none matched "${expectedPrefixed}".`
          : `No matching DNS TXT verification record found on _citevy-verification.${cleanDomain} or ${cleanDomain}.`,
    };
  }

  if (params.method === 'html_meta') {
    const targetUrl = `https://${cleanDomain}/`;
    const res = await secureFetch(targetUrl, {
      method: 'GET',
      timeoutMs: 8000,
      maxBytes: 1024 * 1024,
      allowedContentTypes: ['text/html', 'application/xhtml+xml'],
      lookupFn: params.lookupFn,
      mockTransport: params.mockTransport,
    });

    if (!res.ok || res.status < 200 || res.status >= 400) {
      return {
        verified: false,
        method: 'html_meta',
        checkedAt,
        evidence: [`GET ${targetUrl} -> HTTP ${res.status}`],
        error:
          res.blockedReason ??
          res.error ??
          `Unable to fetch ${targetUrl} (HTTP ${res.status}) to inspect meta verification tag.`,
      };
    }

    const $ = cheerio.load(res.body);
    const metaValues: string[] = [];
    $('meta[name]').each((_, el) => {
      const name = ($(el).attr('name') ?? '').trim().toLowerCase();
      if (name === 'citevy-site-verification' || name === 'rankpilot-site-verification') {
        const content = ($(el).attr('content') ?? '').trim();
        if (content) metaValues.push(content);
      }
    });

    const matched = metaValues.some((val) => val === params.token || val === expectedPrefixed);
    if (matched) {
      return {
        verified: true,
        method: 'html_meta',
        checkedAt,
        evidence: [`Matched <meta name="citevy-site-verification"> on ${res.finalUrl || targetUrl}`],
        error: null,
      };
    }

    return {
      verified: false,
      method: 'html_meta',
      checkedAt,
      evidence:
        metaValues.length > 0
          ? metaValues.map((v) => `Found meta content="${v}"`)
          : [`Inspected ${res.finalUrl || targetUrl} (HTTP ${res.status}): no citevy-site-verification meta tag present.`],
      error: `Verification meta tag <meta name="citevy-site-verification" content="${params.token}" /> was not found on ${targetUrl}.`,
    };
  }

  // html_file -> /.well-known/citevy-verification.txt
  const fileUrl = `https://${cleanDomain}/.well-known/citevy-verification.txt`;
  const res = await secureFetch(fileUrl, {
    method: 'GET',
    timeoutMs: 8000,
    maxBytes: 64 * 1024,
    allowedContentTypes: ['text/plain', 'text/html'],
    lookupFn: params.lookupFn,
    mockTransport: params.mockTransport,
  });

  if (!res.ok || res.status < 200 || res.status >= 300) {
    return {
      verified: false,
      method: 'html_file',
      checkedAt,
      evidence: [`GET ${fileUrl} -> HTTP ${res.status}`],
      error:
        res.blockedReason ??
        res.error ??
        `Verification file not reachable at ${fileUrl} (HTTP ${res.status}).`,
    };
  }

  const lines = res.body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const matched = lines.some((l) => l === params.token || l === expectedPrefixed);

  if (matched) {
    return {
      verified: true,
      method: 'html_file',
      checkedAt,
      evidence: [`Verified token at ${res.finalUrl || fileUrl} (HTTP ${res.status})`],
      error: null,
    };
  }

  return {
    verified: false,
    method: 'html_file',
    checkedAt,
    evidence: [`Fetched ${fileUrl} (HTTP ${res.status}), body did not contain expected token.`],
    error: `File ${fileUrl} returned HTTP ${res.status} but did not contain "${expectedPrefixed}".`,
  };
}
