import { describe, expect, it, vi } from 'vitest';
import type { EventEmitter as EventEmitterType } from 'node:events';

vi.mock('server-only', () => ({}));

import {
  isBlockedIp,
  ssrfSafeFetch,
  validatePublicHttpUrl,
  type SsrfTransport,
} from '@/lib/ssrf';

describe('SSRF IPv4 & IPv6 CIDR blocking', () => {
  it('blocks all reserved/private/loopback/CGNAT/link-local IPv4 CIDRs', () => {
    const blockedIpv4 = [
      '0.0.0.0',
      '0.10.20.30',
      '10.0.0.1',
      '10.255.255.254',
      '100.64.0.1',
      '100.127.255.254',
      '127.0.0.1',
      '127.255.255.254',
      '169.254.169.254',
      '169.254.0.1',
      '172.16.0.1',
      '172.31.255.254',
      '192.0.0.1',
      '192.0.2.1',
      '198.18.0.1',
      '198.19.255.254',
      '198.51.100.1',
      '203.0.113.1',
      '192.168.0.1',
      '192.168.255.254',
      '224.0.0.1',
      '240.0.0.1',
      '255.255.255.255',
    ];

    for (const ip of blockedIpv4) {
      expect(isBlockedIp(ip), `Expected ${ip} to be blocked`).toBe(true);
    }
  });

  it('allows public IPv4 addresses just outside reserved boundaries', () => {
    const allowedIpv4 = [
      '1.1.1.1',
      '8.8.8.8',
      '93.184.216.34',
      '100.63.255.255',
      '100.128.0.1',
      '172.15.255.255',
      '172.32.0.1',
      '192.167.1.1',
      '198.17.255.255',
      '198.20.0.1',
    ];

    for (const ip of allowedIpv4) {
      expect(isBlockedIp(ip), `Expected ${ip} to be allowed`).toBe(false);
    }
  });

  it('blocks loopback, unspecified, ULA, link-local, multicast, NAT64, and IPv4-mapped IPv6', () => {
    const blockedIpv6 = [
      '::',
      '::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:10.0.0.1',
      '::ffff:169.254.169.254',
      '::ffff:192.168.1.10',
      '0:0:0:0:0:ffff:7f00:0001',
      '::127.0.0.1',
      '64:ff9b::10.0.0.1',
      '64:ff9b:1::1',
      '100::1',
      '2001:db8::1',
      'fc00::1',
      'fd12:3456:789a::1',
      'fe80::1',
      'fe80::1%eth0',
      'ff02::1',
    ];

    for (const ip of blockedIpv6) {
      expect(isBlockedIp(ip), `Expected ${ip} to be blocked`).toBe(true);
    }

    expect(isBlockedIp('2606:2800:220:1:248:1893:25c8:1946')).toBe(false);
  });
});

describe('SSRF URL pre-validation', () => {
  it('rejects non-HTTP schemes, embedded credentials, non-80/443 ports, and IP literals before DNS', () => {
    expect(validatePublicHttpUrl('ftp://stripe.com/jobs').ok).toBe(false);
    expect(validatePublicHttpUrl('file:///etc/passwd').ok).toBe(false);
    expect(validatePublicHttpUrl('https://user:pass@stripe.com/jobs').ok).toBe(false);

    const badPort = validatePublicHttpUrl('https://stripe.com:8443/jobs');
    expect(badPort.ok).toBe(false);
    if (!badPort.ok) expect(badPort.code).toBe('SSRF_BLOCKED');

    const ipLiterals = [
      'http://127.0.0.1/admin',
      'http://169.254.169.254/latest/meta-data',
      'http://[::1]/',
      'https://93.184.216.34/jobs',
      'http://0x7f000001/',
      'http://2130706433/',
      'http://localhost/health',
      'https://metadata.internal/token',
    ];
    for (const url of ipLiterals) {
      const res = validatePublicHttpUrl(url);
      expect(res.ok, `Expected ${url} to be blocked pre-DNS`).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe('SSRF_BLOCKED');
      }
    }

    const okUrl = validatePublicHttpUrl('https://boards.greenhouse.io/stripe/jobs/123');
    expect(okUrl.ok).toBe(true);
  });
});

describe('ssrfSafeFetch DNS, redirect, timeout, and size protections', () => {
  it('blocks when DNS resolves to a private or IPv4-mapped loopback IP', async () => {
    const transportSpy = vi.fn<SsrfTransport>();

    const resPrivate = await ssrfSafeFetch('https://evil.example.com/job', {
      resolveDns: async () => [{ address: '10.0.0.42', family: 4 }],
      transport: transportSpy,
    });
    expect(resPrivate).toMatchObject({ ok: false, code: 'SSRF_BLOCKED' });
    expect(transportSpy).not.toHaveBeenCalled();

    const resMixed = await ssrfSafeFetch('https://evil.example.com/job', {
      resolveDns: async () => [
        { address: '93.184.216.34', family: 4 },
        { address: '::ffff:127.0.0.1', family: 6 },
      ],
      transport: transportSpy,
    });
    expect(resMixed).toMatchObject({ ok: false, code: 'SSRF_BLOCKED' });
    expect(transportSpy).not.toHaveBeenCalled();
  });

  it('allows up to 3 redirects and aborts on the 4th redirect with TOO_MANY_REDIRECTS', async () => {
    const makeRedirectTransport = (maxHop: number): SsrfTransport => {
      let hop = 0;
      return async () => {
        hop += 1;
        if (hop <= maxHop) {
          return {
            statusCode: 302,
            headers: { location: `https://jobs.example.com/hop-${hop}` },
            body: '',
          };
        }
        return {
          statusCode: 200,
          headers: { 'content-type': 'text/html' },
          body: '<title>SWE Intern | Example</title>',
        };
      };
    };

    const ok3 = await ssrfSafeFetch('https://jobs.example.com/start', {
      resolveDns: async () => [{ address: '93.184.216.34', family: 4 }],
      transport: makeRedirectTransport(3),
    });
    expect(ok3.ok).toBe(true);
    if (ok3.ok) {
      expect(ok3.finalUrl).toBe('https://jobs.example.com/hop-3');
    }

    const tooMany = await ssrfSafeFetch('https://jobs.example.com/start', {
      resolveDns: async () => [{ address: '93.184.216.34', family: 4 }],
      transport: makeRedirectTransport(4),
    });
    expect(tooMany).toMatchObject({ ok: false, code: 'TOO_MANY_REDIRECTS' });
  });

  it('re-validates every redirect hop and blocks redirect to 169.254.169.254', async () => {
    const resolveDns = vi.fn(async () => [{ address: '93.184.216.34', family: 4 }]);
    const transport: SsrfTransport = async () => ({
      statusCode: 302,
      headers: { location: 'http://169.254.169.254/latest/meta-data/' },
      body: '',
    });

    const res = await ssrfSafeFetch('https://jobs.example.com/open-redirect', {
      resolveDns,
      transport,
    });
    expect(res).toMatchObject({ ok: false, code: 'SSRF_BLOCKED' });
    expect(resolveDns).toHaveBeenCalledTimes(1);
  });

  it('enforces total timeout (TIMEOUT) across hops', async () => {
    const transport: SsrfTransport = ({ signal }) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });

    const res = await ssrfSafeFetch('https://slow.example.com/job', {
      timeoutMs: 30,
      resolveDns: async () => [{ address: '93.184.216.34', family: 4 }],
      transport,
    });
    expect(res).toMatchObject({ ok: false, code: 'TIMEOUT' });
  });

  it('enforces 1MB body cap via Content-Length and streaming size checks (BODY_TOO_LARGE)', async () => {
    const { EventEmitter } = await import('node:events');
    const httpModule = await import('node:http');

    const makeMockRequest = (setupResponse: (res: EventEmitterType & { statusCode?: number; headers?: Record<string, string>; resume: () => void; destroy: () => void }) => void) => {
      return vi.spyOn(httpModule.default, 'request').mockImplementation(((
        _url: unknown,
        _opts: unknown,
        cb: (res: unknown) => void,
      ) => {
        const req = new EventEmitter() as EventEmitterType & {
          destroy: (err?: Error) => void;
          end: () => void;
        };
        req.destroy = (err?: Error) => {
          if (err) req.emit('error', err);
        };
        req.end = () => {
          const res = new EventEmitter() as EventEmitterType & {
            statusCode?: number;
            headers?: Record<string, string>;
            resume: () => void;
            destroy: () => void;
          };
          res.resume = () => {};
          res.destroy = () => {};
          setupResponse(res);
          cb(res);
        };
        return req;
      }) as unknown as typeof httpModule.default.request);
    };

    // 1. Content-Length > 1MB -> BODY_TOO_LARGE
    const spyHeader = makeMockRequest((res) => {
      res.statusCode = 200;
      res.headers = { 'content-length': String(1_048_577) };
    });

    const headerRes = await ssrfSafeFetch('http://jobs.example.com/large-header', {
      resolveDns: async () => [{ address: '93.184.216.34', family: 4 }],
    });
    expect(headerRes).toMatchObject({ ok: false, code: 'BODY_TOO_LARGE' });
    spyHeader.mockRestore();

    // 2. Streaming chunks > 1MB without Content-Length -> BODY_TOO_LARGE
    const spyStream = makeMockRequest((res) => {
      res.statusCode = 200;
      res.headers = { 'content-type': 'text/html' };
      queueMicrotask(() => {
        res.emit('data', Buffer.alloc(600_000, 'a'));
        res.emit('data', Buffer.alloc(500_000, 'b'));
      });
    });

    const streamRes = await ssrfSafeFetch('http://jobs.example.com/large-stream', {
      resolveDns: async () => [{ address: '93.184.216.34', family: 4 }],
    });
    expect(streamRes).toMatchObject({ ok: false, code: 'BODY_TOO_LARGE' });
    spyStream.mockRestore();
  });
});
