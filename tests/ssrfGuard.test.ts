import { describe, expect, it } from 'vitest';
import {
  isBlockedIp,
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

  it('blocks redirects pointing to localhost or cloud metadata IP', async () => {
    const res = await secureFetch('https://public.example/start', {
      lookupFn: async (host) => {
        if (host === 'public.example') return [{ address: '93.184.216.34', family: 4 }];
        return [{ address: '169.254.169.254', family: 4 }];
      },
      mockTransport: async () => ({
        status: 302,
        headers: { location: 'http://169.254.169.254/latest/meta-data/' },
        body: '',
      }),
    });

    expect(res.ok).toBe(false);
    expect(res.blockedReason).toBeTruthy();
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
