import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';
import { Transform } from 'node:stream';
import { BRAND } from '@/src/config/brand';

export interface DnsLookupResult {
  address: string;
  family: 4 | 6;
}

export type LookupFn = (hostname: string) => Promise<DnsLookupResult[]>;

export interface RedirectHop {
  url: string;
  status: number;
}

export type SecureFetchFailureKind =
  | 'ssrf_blocked'
  | 'dns_failed'
  | 'invalid_dns_record'
  | 'invalid_url'
  | 'network_error'
  | 'timeout'
  | 'redirect_error'
  | 'payload_limit'
  | 'unsupported_content_type';

export interface SecureFetchOptions {
  method?: 'GET' | 'HEAD';
  userAgent?: string;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  allowedContentTypes?: string[];
  acceptHeader?: string;
  /** Optional dependency injection for unit tests */
  lookupFn?: LookupFn;
  /** Optional dependency injection to bypass real socket I/O in unit tests while still running URL/DNS/redirect validation */
  mockTransport?: (params: {
    url: string;
    method: 'GET' | 'HEAD';
    resolvedIp: string;
    headers: Record<string, string>;
  }) => Promise<{
    status: number;
    headers: Record<string, string>;
    body: string;
  }>;
}

export interface SecureFetchResult {
  ok: boolean;
  requestedUrl: string;
  finalUrl: string;
  status: number;
  headers: Record<string, string>;
  contentType: string;
  body: string;
  byteLength: number;
  responseTimeMs: number;
  redirectChain: RedirectHop[];
  error?: string;
  blockedReason?: string;
  failureKind?: SecureFetchFailureKind;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  '169.254.169.254',
]);

const ALLOWED_REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function parseIpv4ToInt(ip: string): number | null {
  if (typeof ip !== 'string' || !ip) return null;
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let result = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    result = (result << 8) | num;
  }
  return result >>> 0;
}

function inIpv4Cidr(ipInt: number, baseIp: string, prefixLen: number): boolean {
  const baseInt = parseIpv4ToInt(baseIp);
  if (baseInt === null) return false;
  const mask = prefixLen === 0 ? 0 : (~((1 << (32 - prefixLen)) - 1)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

export function isBlockedIpv4(ip: string): boolean {
  if (typeof ip !== 'string') return true;
  const ipInt = parseIpv4ToInt(ip);
  if (ipInt === null) return true;

  const blockedCidrs: Array<[string, number]> = [
    ['0.0.0.0', 8],       // Current network
    ['10.0.0.0', 8],      // Private RFC1918
    ['100.64.0.0', 10],   // CGNAT RFC6598
    ['127.0.0.0', 8],     // Loopback
    ['169.254.0.0', 16],  // Link-local / Cloud Metadata
    ['172.16.0.0', 12],   // Private RFC1918
    ['192.0.0.0', 24],    // IETF protocol assignments
    ['192.0.2.0', 24],    // TEST-NET-1
    ['192.88.99.0', 24],  // 6to4 relay
    ['192.168.0.0', 16],  // Private RFC1918
    ['198.18.0.0', 15],   // Benchmarking
    ['198.51.100.0', 24], // TEST-NET-2
    ['203.0.113.0', 24],  // TEST-NET-3
    ['224.0.0.0', 4],     // Multicast
    ['240.0.0.0', 4],     // Reserved / Broadcast
  ];

  return blockedCidrs.some(([base, prefix]) => inIpv4Cidr(ipInt, base, prefix));
}

function expandIpv6ToHextets(rawIp: string): number[] | null {
  if (typeof rawIp !== 'string') return null;
  const ip = rawIp.toLowerCase().split('%')[0];
  if (!ip) return null;

  // Handle embedded IPv4 suffix (e.g., ::ffff:127.0.0.1)
  let working = ip;
  const lastColon = working.lastIndexOf(':');
  if (lastColon !== -1 && working.slice(lastColon + 1).includes('.')) {
    const ipv4Part = working.slice(lastColon + 1);
    const v4Int = parseIpv4ToInt(ipv4Part);
    if (v4Int === null) return null;
    const hi = ((v4Int >>> 16) & 0xffff).toString(16);
    const lo = (v4Int & 0xffff).toString(16);
    working = `${working.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const sides = working.split('::');
  if (sides.length > 2) return null;

  const left = sides[0] ? sides[0].split(':').filter(Boolean) : [];
  const right = sides.length === 2 && sides[1] ? sides[1].split(':').filter(Boolean) : [];

  if (sides.length === 1 && left.length !== 8) return null;
  if (sides.length === 2 && left.length + right.length >= 8) return null;

  const missing = sides.length === 2 ? 8 - (left.length + right.length) : 0;
  const fullParts = [...left, ...Array(missing).fill('0'), ...right];
  if (fullParts.length !== 8) return null;

  const hextets: number[] = [];
  for (const h of fullParts) {
    if (!/^[0-9a-f]{1,4}$/.test(h)) return null;
    hextets.push(parseInt(h, 16));
  }
  return hextets;
}

export function isBlockedIpv6(ip: string): boolean {
  if (typeof ip !== 'string') return true;
  const hextets = expandIpv6ToHextets(ip);
  if (!hextets) return true;

  const isZeroPrefix6 =
    hextets[0] === 0 &&
    hextets[1] === 0 &&
    hextets[2] === 0 &&
    hextets[3] === 0 &&
    hextets[4] === 0;

  // :: (unspecified) and ::1 (loopback)
  if (isZeroPrefix6 && hextets[5] === 0 && hextets[6] === 0 && (hextets[7] === 0 || hextets[7] === 1)) {
    return true;
  }

  // IPv4-mapped ::ffff:0:0/96 or IPv4-compatible ::/96
  if (isZeroPrefix6 && (hextets[5] === 0xffff || hextets[5] === 0)) {
    const embeddedV4 = [
      (hextets[6] >>> 8) & 0xff,
      hextets[6] & 0xff,
      (hextets[7] >>> 8) & 0xff,
      hextets[7] & 0xff,
    ].join('.');
    return isBlockedIpv4(embeddedV4);
  }

  // NAT64 64:ff9b::/96 and 64:ff9b:1::/48 -> check embedded IPv4 too
  if (hextets[0] === 0x0064 && hextets[1] === 0xff9b) {
    const embeddedV4 = [
      (hextets[6] >>> 8) & 0xff,
      hextets[6] & 0xff,
      (hextets[7] >>> 8) & 0xff,
      hextets[7] & 0xff,
    ].join('.');
    if (hextets[1] === 0xff9b && hextets[2] === 0x0001) return true;
    return isBlockedIpv4(embeddedV4);
  }

  // Discard prefix 100::/64
  if (hextets[0] === 0x0100 && hextets[1] === 0 && hextets[2] === 0 && hextets[3] === 0) {
    return true;
  }

  // Documentation 2001:db8::/32
  if (hextets[0] === 0x2001 && hextets[1] === 0x0db8) {
    return true;
  }

  // Unique local fc00::/7
  if ((hextets[0] & 0xfe00) === 0xfc00) {
    return true;
  }

  // Link-local fe80::/10
  if ((hextets[0] & 0xffc0) === 0xfe80) {
    return true;
  }

  // Site-local deprecated fec0::/10
  if ((hextets[0] & 0xffc0) === 0xfec0) {
    return true;
  }

  // Multicast ff00::/8
  if ((hextets[0] & 0xff00) === 0xff00) {
    return true;
  }

  return false;
}

export function isBlockedIp(ip: string): boolean {
  if (typeof ip !== 'string') return true;
  const clean = ip.replace(/^\[|\]$/g, '').trim();
  if (!clean) return true;
  const kind = net.isIP(clean);
  if (kind === 4) return isBlockedIpv4(clean);
  if (kind === 6) return isBlockedIpv6(clean);
  return true;
}

export function validateUrlStructure(rawUrl: string):
  | { ok: true; url: URL }
  | { ok: false; reason: string; failureCategory: 'invalid_url' | 'ssrf_blocked' } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: 'Invalid URL syntax.', failureCategory: 'invalid_url' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      reason: `Disallowed URL protocol "${parsed.protocol}". Only HTTP and HTTPS are allowed.`,
      failureCategory: 'ssrf_blocked',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      reason: 'Embedded URL credentials are not allowed.',
      failureCategory: 'ssrf_blocked',
    };
  }

  if (parsed.port) {
    const validPort =
      (parsed.protocol === 'http:' && parsed.port === '80') ||
      (parsed.protocol === 'https:' && parsed.port === '443');
    if (!validPort) {
      return {
        ok: false,
        reason: `Non-standard port ":${parsed.port}" is blocked.`,
        failureCategory: 'ssrf_blocked',
      };
    }
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    return { ok: false, reason: 'URL hostname is missing.', failureCategory: 'invalid_url' };
  }

  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    host.endsWith('.arpa')
  ) {
    return {
      ok: false,
      reason: `Hostname "${host}" is restricted.`,
      failureCategory: 'ssrf_blocked',
    };
  }

  const ipKind = net.isIP(host);
  if (ipKind !== 0 && isBlockedIp(host)) {
    return {
      ok: false,
      reason: `Direct access to private or reserved IP "${host}" is blocked.`,
      failureCategory: 'ssrf_blocked',
    };
  }

  return { ok: true, url: parsed };
}

export async function defaultLookupFn(hostname: string): Promise<DnsLookupResult[]> {
  const clean = typeof hostname === 'string' ? hostname.replace(/^\[|\]$/g, '').trim() : '';
  if (!clean) {
    throw new Error('Cannot resolve empty hostname.');
  }

  const ipKind = net.isIP(clean);
  if (ipKind === 4 || ipKind === 6) {
    return [{ address: clean, family: ipKind }];
  }

  let results: dns.LookupAddress[];
  try {
    // hints: 0 avoids AI_ADDRCONFIG hiding AAAA (or A) records so all DNS targets can be SSRF-validated
    results = await dns.promises.lookup(clean, { all: true, verbatim: true, hints: 0 });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    if (code === 'EAI_BADFLAGS' || code === 'EINVAL') {
      results = await dns.promises.lookup(clean, { all: true, verbatim: true });
    } else {
      throw err;
    }
  }

  if (!Array.isArray(results) || results.length === 0) {
    return [];
  }

  const normalized: DnsLookupResult[] = [];
  for (const r of results) {
    if (!r || typeof r.address !== 'string' || !r.address.trim()) {
      throw new Error(`DNS resolver returned an invalid or undefined IP address for "${clean}".`);
    }
    const addr = r.address.replace(/^\[|\]$/g, '').trim();
    const detectedFamily = net.isIP(addr);
    if (detectedFamily !== 4 && detectedFamily !== 6) {
      throw new Error(`DNS resolver returned malformed IP "${addr}" for "${clean}".`);
    }
    normalized.push({
      address: addr,
      family: detectedFamily,
    });
  }

  return normalized;
}

export async function validateAndResolveUrl(
  rawUrl: string,
  lookupFn: LookupFn = defaultLookupFn
): Promise<
  | {
      ok: true;
      url: URL;
      pinnedAddress: DnsLookupResult;
      validatedAddresses: DnsLookupResult[];
    }
  | {
      ok: false;
      reason: string;
      failureCategory: 'invalid_url' | 'ssrf_blocked' | 'dns_failed' | 'invalid_dns_record';
    }
> {
  const structural = validateUrlStructure(rawUrl);
  if (!structural.ok) return structural;

  const hostname = structural.url.hostname.replace(/^\[|\]$/g, '').trim();
  let addresses: DnsLookupResult[];
  try {
    addresses = await lookupFn(hostname);
  } catch (err) {
    const errMessage = err instanceof Error ? err.message : 'unknown error';
    const isInvalidRecord =
      errMessage.includes('invalid or undefined IP') || errMessage.includes('malformed IP');
    return {
      ok: false,
      reason: `DNS lookup failed for "${hostname}": ${errMessage}`,
      failureCategory: isInvalidRecord ? 'invalid_dns_record' : 'dns_failed',
    };
  }

  if (!Array.isArray(addresses) || addresses.length === 0) {
    return {
      ok: false,
      reason: `DNS returned no A or AAAA records for "${hostname}".`,
      failureCategory: 'dns_failed',
    };
  }

  const validatedAddresses: DnsLookupResult[] = [];
  const seen = new Set<string>();

  for (const addr of addresses) {
    if (!addr || typeof addr.address !== 'string' || !addr.address.trim()) {
      return {
        ok: false,
        reason: `DNS lookup for "${hostname}" returned an invalid or undefined IP address.`,
        failureCategory: 'invalid_dns_record',
      };
    }

    const cleanIp = addr.address.replace(/^\[|\]$/g, '').trim();
    const detectedFamily = net.isIP(cleanIp);
    if (detectedFamily !== 4 && detectedFamily !== 6) {
      return {
        ok: false,
        reason: `DNS lookup for "${hostname}" returned malformed IP "${cleanIp}".`,
        failureCategory: 'invalid_dns_record',
      };
    }

    if (isBlockedIp(cleanIp)) {
      return {
        ok: false,
        reason: `SSRF guard blocked "${hostname}" resolving to private/reserved IP "${cleanIp}".`,
        failureCategory: 'ssrf_blocked',
      };
    }

    if (!seen.has(cleanIp)) {
      seen.add(cleanIp);
      validatedAddresses.push({
        address: cleanIp,
        family: detectedFamily,
      });
    }
  }

  if (validatedAddresses.length === 0) {
    return {
      ok: false,
      reason: `DNS returned no valid public IP addresses for "${hostname}".`,
      failureCategory: 'dns_failed',
    };
  }

  // Prefer IPv4 first for broader compatibility while retaining all validated A and AAAA records
  const orderedAddresses = [
    ...validatedAddresses.filter((a) => a.family === 4),
    ...validatedAddresses.filter((a) => a.family === 6),
  ];
  const pinned = orderedAddresses[0];
  return {
    ok: true,
    url: structural.url,
    pinnedAddress: pinned,
    validatedAddresses: orderedAddresses,
  };
}

function normalizeHeaders(raw: http.IncomingHttpHeaders): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (typeof val === 'string') {
      out[key.toLowerCase()] = val;
    } else if (Array.isArray(val) && val.length > 0) {
      out[key.toLowerCase()] = val.join(', ');
    }
  }
  return out;
}

function isAllowedContentType(contentType: string, allowedList?: string[]): boolean {
  if (!allowedList || allowedList.length === 0) return true;
  if (!contentType) return true; // Let caller inspect empty content-type carefully if server omitted header
  const mime = contentType.split(';')[0].trim().toLowerCase();
  return allowedList.some((allowed) => {
    const norm = allowed.toLowerCase();
    if (norm.endsWith('/*')) {
      return mime.startsWith(norm.slice(0, -1));
    }
    return mime === norm;
  });
}

export function resolvePinnedSocketLookup(
  validatedAddresses: DnsLookupResult[],
  hostname: string,
  opts: number | dns.LookupOneOptions | dns.LookupAllOptions | undefined,
  cb: (
    err: NodeJS.ErrnoException | null,
    address: string | dns.LookupAddress[],
    family?: number
  ) => void
): void {
  const wantsAll = typeof opts === 'object' && opts !== null && Boolean(opts.all);
  const requestedFamily =
    typeof opts === 'number'
      ? opts
      : typeof opts === 'object' && opts !== null && (opts.family === 4 || opts.family === 6)
        ? opts.family
        : 0;

  const candidates = validatedAddresses.filter(
    (entry) => requestedFamily === 0 || entry.family === requestedFamily
  );

  if (candidates.length === 0) {
    const err: NodeJS.ErrnoException = Object.assign(
      new Error(
        `No validated public IPv${requestedFamily || ''} address available for "${hostname}".`
      ),
      { code: 'ENOTFOUND' }
    );
    if (wantsAll) {
      cb(err, []);
    } else {
      cb(err, '', requestedFamily === 6 ? 6 : 4);
    }
    return;
  }

  for (const candidate of candidates) {
    if (
      !candidate ||
      typeof candidate.address !== 'string' ||
      !candidate.address.trim() ||
      net.isIP(candidate.address) === 0 ||
      isBlockedIp(candidate.address)
    ) {
      const err = new Error('Blocked or invalid IP detected during pinned socket lookup.');
      if (wantsAll) {
        cb(err, []);
      } else {
        cb(err, '', 4);
      }
      return;
    }
  }

  if (wantsAll) {
    cb(
      null,
      candidates.map((c) => ({ address: c.address, family: c.family }))
    );
  } else {
    const chosen = candidates[0];
    cb(null, chosen.address, chosen.family);
  }
}

async function performPinnedRequest(params: {
  url: URL;
  pinnedAddress: DnsLookupResult;
  validatedAddresses: DnsLookupResult[];
  method: 'GET' | 'HEAD';
  userAgent: string;
  acceptHeader: string;
  timeoutMs: number;
  maxBytes: number;
}): Promise<{ status: number; headers: Record<string, string>; body: string; byteLength: number }> {
  const { url, pinnedAddress, validatedAddresses, method, userAgent, acceptHeader, timeoutMs, maxBytes } = params;
  const isHttps = url.protocol === 'https:';
  const transport = isHttps ? https : http;
  const port = url.port ? Number(url.port) : isHttps ? 443 : 80;
  const cleanHost = url.hostname.replace(/^\[|\]$/g, '');
  const isIpLiteral = net.isIP(cleanHost) !== 0;
  const lookupPool = validatedAddresses.length > 0 ? validatedAddresses : [pinnedAddress];

  return new Promise((resolve, reject) => {
    let settled = false;
    const finishError = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const req = transport.request(
      {
        protocol: url.protocol,
        hostname: cleanHost,
        port,
        path: `${url.pathname}${url.search}`,
        method,
        headers: {
          'User-Agent': userAgent,
          Accept: acceptHeader,
          'Accept-Encoding': 'gzip, deflate, br',
          Host: url.host,
        },
        lookup: (hostname, opts, cb) => {
          resolvePinnedSocketLookup(
            lookupPool,
            hostname,
            opts,
            cb as (
              err: NodeJS.ErrnoException | null,
              address: string | dns.LookupAddress[],
              family?: number
            ) => void
          );
        },
        ...(isHttps && !isIpLiteral ? { servername: cleanHost } : {}),
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const headers = normalizeHeaders(res.headers);

        const declaredLength = headers['content-length']
          ? Number.parseInt(headers['content-length'], 10)
          : NaN;
        if (!Number.isNaN(declaredLength) && declaredLength > maxBytes) {
          req.destroy();
          res.destroy();
          finishError(new Error(`Response Content-Length (${declaredLength} bytes) exceeds limit (${maxBytes} bytes).`));
          return;
        }

        if (method === 'HEAD' || ALLOWED_REDIRECT_STATUSES.has(status)) {
          res.resume();
          if (!settled) {
            settled = true;
            resolve({ status, headers, body: '', byteLength: 0 });
          }
          return;
        }

        const encoding = (headers['content-encoding'] ?? '').toLowerCase().trim();
        let stream: NodeJS.ReadableStream = res;

        // Guard raw compressed bytes first
        let compressedBytes = 0;
        const rawGuard = new Transform({
          transform(chunk: Buffer, _enc, cb) {
            compressedBytes += chunk.length;
            if (compressedBytes > maxBytes) {
              cb(new Error(`Compressed payload exceeded ${maxBytes} byte limit.`));
              return;
            }
            cb(null, chunk);
          },
        });
        rawGuard.on('error', (err) => {
          req.destroy();
          res.destroy();
          finishError(err);
        });

        stream = res.pipe(rawGuard);

        if (encoding === 'gzip' || encoding === 'x-gzip') {
          const gunzip = zlib.createGunzip();
          gunzip.on('error', (err) => {
            req.destroy();
            finishError(err);
          });
          stream = stream.pipe(gunzip);
        } else if (encoding === 'deflate') {
          const inflate = zlib.createInflate();
          inflate.on('error', (err) => {
            req.destroy();
            finishError(err);
          });
          stream = stream.pipe(inflate);
        } else if (encoding === 'br') {
          const brotli = zlib.createBrotliDecompress();
          brotli.on('error', (err) => {
            req.destroy();
            finishError(err);
          });
          stream = stream.pipe(brotli);
        }

        const chunks: Buffer[] = [];
        let decompressedBytes = 0;

        stream.on('data', (chunk: Buffer) => {
          decompressedBytes += chunk.length;
          if (decompressedBytes > maxBytes) {
            req.destroy();
            res.destroy();
            finishError(new Error(`Decoded response body exceeded ${maxBytes} byte limit.`));
            return;
          }
          chunks.push(chunk);
        });

        stream.on('end', () => {
          if (settled) return;
          settled = true;
          const buf = Buffer.concat(chunks);
          resolve({
            status,
            headers,
            body: buf.toString('utf8'),
            byteLength: buf.length,
          });
        });

        stream.on('error', (err) => {
          req.destroy();
          finishError(err);
        });
      }
    );

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Request timed out after ${timeoutMs}ms.`));
    });

    req.on('error', (err) => {
      finishError(err);
    });

    req.end();
  });
}

export async function secureFetch(
  rawUrl: string,
  options: SecureFetchOptions = {}
): Promise<SecureFetchResult> {
  const startedAt = Date.now();
  const method = options.method ?? 'GET';
  const userAgent = options.userAgent ?? BRAND.crawlerUserAgent;
  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 10000, 1000), 30000);
  const maxBytes = Math.min(Math.max(options.maxBytes ?? 2 * 1024 * 1024, 1024), 10 * 1024 * 1024);
  const maxRedirects = Math.min(Math.max(options.maxRedirects ?? 5, 0), 10);
  const acceptHeader =
    options.acceptHeader ?? 'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8';
  const lookupFn = options.lookupFn ?? defaultLookupFn;

  let currentUrl = rawUrl;
  const redirectChain: RedirectHop[] = [];
  const visitedUrls = new Set<string>([rawUrl]);

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const validated = await validateAndResolveUrl(currentUrl, lookupFn);
    if (!validated.ok) {
      return {
        ok: false,
        requestedUrl: rawUrl,
        finalUrl: currentUrl,
        status: 0,
        headers: {},
        contentType: '',
        body: '',
        byteLength: 0,
        responseTimeMs: Date.now() - startedAt,
        redirectChain,
        error: validated.reason,
        ...(validated.failureCategory === 'ssrf_blocked'
          ? { blockedReason: validated.reason }
          : {}),
        failureKind: validated.failureCategory,
      };
    }

    try {
      const response = options.mockTransport
        ? await (async () => {
            const mockRes = await options.mockTransport!({
              url: validated.url.toString(),
              method,
              resolvedIp: validated.pinnedAddress.address,
              headers: {
                'User-Agent': userAgent,
                Accept: acceptHeader,
              },
            });
            const byteLen = Buffer.byteLength(mockRes.body, 'utf8');
            if (byteLen > maxBytes) {
              throw new Error(`Response exceeded ${maxBytes} byte limit.`);
            }
            const loweredHeaders: Record<string, string> = {};
            for (const [k, v] of Object.entries(mockRes.headers)) {
              loweredHeaders[k.toLowerCase()] = v;
            }
            return {
              status: mockRes.status,
              headers: loweredHeaders,
              body: mockRes.body,
              byteLength: byteLen,
            };
          })()
        : await performPinnedRequest({
            url: validated.url,
            pinnedAddress: validated.pinnedAddress,
            validatedAddresses: validated.validatedAddresses,
            method,
            userAgent,
            acceptHeader,
            timeoutMs,
            maxBytes,
          });

      if (ALLOWED_REDIRECT_STATUSES.has(response.status)) {
        const location = response.headers['location'];
        if (!location) {
          return {
            ok: false,
            requestedUrl: rawUrl,
            finalUrl: validated.url.toString(),
            status: response.status,
            headers: response.headers,
            contentType: response.headers['content-type'] ?? '',
            body: '',
            byteLength: 0,
            responseTimeMs: Date.now() - startedAt,
            redirectChain,
            error: `Redirect status ${response.status} missing Location header.`,
            failureKind: 'redirect_error',
          };
        }

        let nextUrl: string;
        try {
          nextUrl = new URL(location, validated.url).toString();
        } catch {
          return {
            ok: false,
            requestedUrl: rawUrl,
            finalUrl: validated.url.toString(),
            status: response.status,
            headers: response.headers,
            contentType: '',
            body: '',
            byteLength: 0,
            responseTimeMs: Date.now() - startedAt,
            redirectChain,
            error: `Invalid redirect target "${location}".`,
            failureKind: 'redirect_error',
          };
        }

        redirectChain.push({ url: validated.url.toString(), status: response.status });

        if (visitedUrls.has(nextUrl)) {
          return {
            ok: false,
            requestedUrl: rawUrl,
            finalUrl: nextUrl,
            status: response.status,
            headers: response.headers,
            contentType: '',
            body: '',
            byteLength: 0,
            responseTimeMs: Date.now() - startedAt,
            redirectChain,
            error: `Redirect loop detected to ${nextUrl}.`,
            failureKind: 'redirect_error',
          };
        }

        if (hop === maxRedirects) {
          return {
            ok: false,
            requestedUrl: rawUrl,
            finalUrl: nextUrl,
            status: response.status,
            headers: response.headers,
            contentType: '',
            body: '',
            byteLength: 0,
            responseTimeMs: Date.now() - startedAt,
            redirectChain,
            error: `Exceeded maximum redirect limit (${maxRedirects}).`,
            failureKind: 'redirect_error',
          };
        }

        visitedUrls.add(nextUrl);
        currentUrl = nextUrl;
        continue;
      }

      const contentType = response.headers['content-type'] ?? '';
      if (!isAllowedContentType(contentType, options.allowedContentTypes)) {
        return {
          ok: false,
          requestedUrl: rawUrl,
          finalUrl: validated.url.toString(),
          status: response.status,
          headers: response.headers,
          contentType,
          body: '',
          byteLength: response.byteLength,
          responseTimeMs: Date.now() - startedAt,
          redirectChain,
          error: `Unsupported Content-Type "${contentType}".`,
          failureKind: 'unsupported_content_type',
        };
      }

      return {
        ok: true,
        requestedUrl: rawUrl,
        finalUrl: validated.url.toString(),
        status: response.status,
        headers: response.headers,
        contentType,
        body: response.body,
        byteLength: response.byteLength,
        responseTimeMs: Date.now() - startedAt,
        redirectChain,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Network fetch error';
      const isTimeout = message.toLowerCase().includes('timed out');
      const isPayload =
        message.toLowerCase().includes('exceeds limit') ||
        message.toLowerCase().includes('byte limit');
      const isSsrfLookupBlock = message.includes('Blocked or invalid IP detected');

      return {
        ok: false,
        requestedUrl: rawUrl,
        finalUrl: validated.url.toString(),
        status: 0,
        headers: {},
        contentType: '',
        body: '',
        byteLength: 0,
        responseTimeMs: Date.now() - startedAt,
        redirectChain,
        error: message,
        ...(isSsrfLookupBlock ? { blockedReason: message } : {}),
        failureKind: isSsrfLookupBlock
          ? 'ssrf_blocked'
          : isTimeout
            ? 'timeout'
            : isPayload
              ? 'payload_limit'
              : 'network_error',
      };
    }
  }

  return {
    ok: false,
    requestedUrl: rawUrl,
    finalUrl: currentUrl,
    status: 0,
    headers: {},
    contentType: '',
    body: '',
    byteLength: 0,
    responseTimeMs: Date.now() - startedAt,
    redirectChain,
    error: 'Unexpected redirect loop termination.',
    failureKind: 'redirect_error',
  };
}
