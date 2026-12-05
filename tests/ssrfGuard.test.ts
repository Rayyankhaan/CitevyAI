import { describe, expect, it } from 'vitest';
import {
  isBlockedIp,
  resolvePinnedSocketLookup,
  secureFetch,
  validateAndResolveUrl,
  validateUrlStructure,
} from '@/src/server/crawler/ssrfGuard';

describe('SSRF Guard — IP & URL Validation', () => {
  it('blocks private, loopback, link-local, metadata, CGNAT, and multicast IPv4 addresses', () => {
    const blockedV4 = [
      '127.0.0.1',
      '127.255.0.1',
      '10.0.0.1',
      '172.16.0.1',
      '172.31.255.254',
      '192.168.1.10',
      '169.254.169.254',
      '100.64.0.5',
      '0.0.0.0',
      '224.0.0.1',
      '255.255.255.255',
    ];
    for (const ip of blockedV4) {
      expect(isBlockedIp(ip), `Expected ${ip} to be blocked`).toBe(true);
    }

    expect(isBlockedIp('8.8.8.8')).toBe(false);
    expect(isBlockedIp('93.184.216.34')).toBe(false);
  });

  it('blocks loopback, link-local, ULA, and IPv4-mapped private IPv6 addresses', () => {
    const blockedV6 = [
      '::1',
      '::',
      'fe80::1',
      'fc00::1',
      'fd12:3456:789a::1',
      'ff02::1',
      '::ffff:127.0.0.1',
      '::ffff:169.254.169.254',
      '::ffff:10.0.0.1',
      '64:ff9b::192.168.1.1',
    ];
    for (const ip of blockedV6) {
      expect(isBlockedIp(ip), `Expected IPv6 ${ip} to be blocked`).toBe(true);
    }

    expect(isBlockedIp('2606:2800:220:1:248:1893:25c8:1946')).toBe(false);
  });

  it('safely rejects undefined, empty, or malformed IP strings without throwing', () => {
    expect(isBlockedIp(undefined as unknown as string)).toBe(true);
    expect(isBlockedIp(null as unknown as string)).toBe(true);
    expect(isBlockedIp('')).toBe(true);
    expect(isBlockedIp('not-an-ip')).toBe(true);
  });

  it('blocks non-HTTP protocols, embedded credentials, non-standard ports, and internal hostnames', () => {
    expect(validateUrlStructure('file:///etc/passwd').ok).toBe(false);
    expect(validateUrlStructure('ftp://example.com/file').ok).toBe(false);
    expect(validateUrlStructure('https://user:pass@example.com/').ok).toBe(false);
    expect(validateUrlStructure('https://example.com:8443/').ok).toBe(false);
    expect(validateUrlStructure('http://example.com:8080/').ok).toBe(false);
    expect(validateUrlStructure('http://localhost/admin').ok).toBe(false);
    expect(validateUrlStructure('http://metadata.google.internal/computeMetadata/v1/').ok).toBe(false);
    expect(validateUrlStructure('http://db.internal/metrics').ok).toBe(false);

    expect(validateUrlStructure('https://example.com/pricing').ok).toBe(true);
    expect(validateUrlStructure('https://example.com:443/pricing').ok).toBe(true);
  });

  it('handles undefined/malformed DNS records and DNS lookup failures cleanly without falling back', async () => {
    const undefRes = await secureFetch('https://broken-dns.example/', {
      lookupFn: async () => [{ address: undefined as unknown as string, family: 4 }],
    });
    expect(undefRes.ok).toBe(false);
    expect(undefRes.status).toBe(0);
    expect(undefRes.failureKind).toBe('invalid_dns_record');
    expect(undefRes.blockedReason).toBeUndefined();
    expect(undefRes.error).toContain('invalid or undefined IP address');

    const emptyRes = await secureFetch('https://no-records.example/', {
      lookupFn: async () => [],
    });
    expect(emptyRes.ok).toBe(false);
    expect(emptyRes.failureKind).toBe('dns_failed');
    expect(emptyRes.blockedReason).toBeUndefined();
    expect(emptyRes.error).toContain('no A or AAAA records');

    const dnsErrRes = await secureFetch('https://does-not-exist.invalid/', {
      lookupFn: async () => {
        const err = Object.assign(new Error('getaddrinfo ENOTFOUND does-not-exist.invalid'), {
          code: 'ENOTFOUND',
        });
        throw err;
      },
    });
    expect(dnsErrRes.ok).toBe(false);
    expect(dnsErrRes.status).toBe(0);
    expect(dnsErrRes.failureKind).toBe('dns_failed');
    expect(dnsErrRes.blockedReason).toBeUndefined();
    expect(dnsErrRes.error).toContain('ENOTFOUND');
  });

  it('handles public IPv4, public IPv6, dual-stack A/AAAA ordering, and blocks mixed public+private IPv6 records', async () => {
    const v6Only = await validateAndResolveUrl('https://ipv6-only.example/', async () => [
      { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
    ]);
    expect(v6Only.ok).toBe(true);
    if (v6Only.ok) {
      expect(v6Only.pinnedAddress).toEqual({
        address: '2606:2800:220:1:248:1893:25c8:1946',
        family: 6,
      });
      expect(v6Only.validatedAddresses).toHaveLength(1);
    }

    const dualStack = await validateAndResolveUrl('https://dualstack.example/', async () => [
      { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
      { address: '93.184.216.34', family: 4 },
    ]);
    expect(dualStack.ok).toBe(true);
    if (dualStack.ok) {
      expect(dualStack.pinnedAddress.family).toBe(4);
      expect(dualStack.validatedAddresses.map((a) => a.family)).toEqual([4, 6]);
    }

    const mixedPrivateV6 = await validateAndResolveUrl('https://dualstack-evil.example/', async () => [
      { address: '93.184.216.34', family: 4 },
      { address: 'fd00::1', family: 6 },
    ]);
    expect(mixedPrivateV6.ok).toBe(false);
    if (!mixedPrivateV6.ok) {
      expect(mixedPrivateV6.failureCategory).toBe('ssrf_blocked');
      expect(mixedPrivateV6.reason).toContain('SSRF guard blocked');
    }
  });

  it('satisfies Node 22 lookup({ all: true }) and lookup({ all: false }) contracts in pinned socket resolution', () => {
    const pool = [
      { address: '64.29.17.195', family: 4 as const },
      { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 as const },
    ];

    // Node 22 autoSelectFamily calls lookup(host, { all: true }, cb) and expects LookupAddress[]
    let allResult: unknown;
    let allErr: unknown;
    resolvePinnedSocketLookup(pool, 'cleandata-studio.vercel.app', { all: true }, (err, addrs) => {
      allErr = err;
      allResult = addrs;
    });
    expect(allErr).toBeNull();
    expect(allResult).toEqual([
      { address: '64.29.17.195', family: 4 },
      { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
    ]);

    // Standard single lookup expects (null, addressString, family)
    let singleAddr: unknown;
    let singleFamily: unknown;
    resolvePinnedSocketLookup(pool, 'cleandata-studio.vercel.app', { family: 4 }, (err, addr, family) => {
      expect(err).toBeNull();
      singleAddr = addr;
      singleFamily = family;
    });
    expect(singleAddr).toBe('64.29.17.195');
    expect(singleFamily).toBe(4);

    // Family filter for IPv6
    let v6Result: unknown;
    resolvePinnedSocketLookup(pool, 'cleandata-studio.vercel.app', { all: true, family: 6 }, (err, addrs) => {
      expect(err).toBeNull();
      v6Result = addrs;
    });
    expect(v6Result).toEqual([{ address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 }]);

    // Rejects blocked/undefined entries before socket connect
    let blockedErr: Error | null = null;
    resolvePinnedSocketLookup(
      [{ address: undefined as unknown as string, family: 4 }],
      'bad.example',
      { all: true },
      (err, addrs) => {
        blockedErr = err;
        expect(addrs).toEqual([]);
      }
    );
    expect(blockedErr).toBeInstanceOf(Error);
  });

  it('blocks domains resolving via DNS to private/internal IP addresses (DNS rebinding guard)', async () => {
    const res = await validateAndResolveUrl('https://evil-rebind.example/', async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '10.0.0.42', family: 4 },
    ]);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toContain('SSRF guard blocked');
    }
  });

  it('revalidates every redirect destination against loopback, metadata, non-HTTP schemes, and DNS rebinding', async () => {
    const targets = [
      'http://169.254.169.254/latest/meta-data/',
      'http://127.0.0.1/admin',
      'http://[::1]/internal',
      'file:///etc/passwd',
    ];

    for (const redirectTarget of targets) {
      const res = await secureFetch('https://public.example/start', {
        lookupFn: async (host) => {
          if (host === 'public.example') return [{ address: '93.184.216.34', family: 4 }];
          return [{ address: '169.254.169.254', family: 4 }];
        },
        mockTransport: async () => ({
          status: 302,
          headers: { location: redirectTarget },
          body: '',
        }),
      });

      expect(res.ok, `Expected redirect to ${redirectTarget} to fail`).toBe(false);
      expect(res.blockedReason, `Expected blockedReason for ${redirectTarget}`).toBeTruthy();
      expect(res.failureKind).toBe('ssrf_blocked');
    }

    // Redirect to a second hostname that DNS-resolves to a private IP must never hit mockTransport on hop 2
    const transportedHosts: string[] = [];
    const rebindRedirect = await secureFetch('https://public.example/hop', {
      lookupFn: async (host) => {
        if (host === 'public.example') return [{ address: '93.184.216.34', family: 4 }];
        if (host === 'rebind-hop.example') return [{ address: '10.20.30.40', family: 4 }];
        return [];
      },
      mockTransport: async ({ url }) => {
        transportedHosts.push(new URL(url).hostname);
        return {
          status: 301,
          headers: { location: 'https://rebind-hop.example/secret' },
          body: '',
        };
      },
    });
    expect(rebindRedirect.ok).toBe(false);
    expect(rebindRedirect.failureKind).toBe('ssrf_blocked');
    expect(rebindRedirect.blockedReason).toContain('10.20.30.40');
    expect(transportedHosts).toEqual(['public.example']);
  });

  it('detects redirect loops and enforces maxBytes payload cap', async () => {
    const loopRes = await secureFetch('https://loop.example/a', {
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      mockTransport: async ({ url }) => ({
        status: 301,
        headers: {
          location: url.endsWith('/a') ? 'https://loop.example/b' : 'https://loop.example/a',
        },
        body: '',
      }),
    });
    expect(loopRes.ok).toBe(false);
    expect(loopRes.error).toContain('Redirect loop');

    const sizeRes = await secureFetch('https://big.example/', {
      maxBytes: 1024,
      lookupFn: async () => [{ address: '93.184.216.34', family: 4 }],
      mockTransport: async () => ({
        status: 200,
        headers: { 'content-type': 'text/html' },
        body: 'x'.repeat(5000),
      }),
    });
    expect(sizeRes.ok).toBe(false);
    expect(sizeRes.error).toContain('byte limit');
  });
});
