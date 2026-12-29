import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const mockGetUser = vi.fn();
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: {
      getUser: mockGetUser,
    },
  })),
}));

import {
  isBlockedIp,
  ssrfSafeFetch,
  validatePublicHttpUrl,
  type SsrfTransport,
} from '@/lib/ssrf';
import { POST as parseUrlPost } from '@/app/api/jobs/parse-url/route';

describe('Tier 5 Adversarial SSRF Probes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('blocks IPv4-mapped IPv6 (hex & dotted), CGNAT, and unspecified IP literals in both isBlockedIp and validatePublicHttpUrl', () => {
    const blockedIps = [
      '::ffff:7f00:1',
      '::ffff:127.0.0.1',
      '::ffff:169.254.169.254',
      '::ffff:a9fe:a9fe',
      '100.64.0.1',
      '100.127.255.254',
      '0.0.0.0',
      '::',
    ];
    for (const ip of blockedIps) {
      expect(isBlockedIp(ip), `Expected isBlockedIp(${ip}) to be true`).toBe(true);
    }

    const blockedLiteralUrls = [
      'http://[::ffff:7f00:1]/',
      'http://[::ffff:127.0.0.1]/',
      'http://[::ffff:169.254.169.254]/latest/meta-data/',
      'http://100.64.0.1/internal',
      'http://100.127.255.254/admin',
      'http://0.0.0.0/',
      'http://[::]/',
      'http://0177.0.0.1/',
      'http://127.1/',
      'http://0x7f.1/',
    ];
    for (const url of blockedLiteralUrls) {
      const res = validatePublicHttpUrl(url);
      expect(res.ok, `Expected ${url} to be SSRF_BLOCKED`).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe('SSRF_BLOCKED');
      }
    }
  });

  it('blocks non-standard ports (:8080, :22) and embedded credentials (user:pass, user-only, pass-only)', () => {
    for (const badPortUrl of [
      'http://example.com:8080/jobs',
      'https://example.com:22/',
      'http://example.com:6379/',
    ]) {
      const res = validatePublicHttpUrl(badPortUrl);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.code).toBe('SSRF_BLOCKED');
    }

    for (const credUrl of [
      'http://user:pass@example.com/jobs',
      'https://user@example.com/jobs',
      'https://:pass@example.com/jobs',
    ]) {
      const res = validatePublicHttpUrl(credUrl);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.code).toBe('INVALID_URL');
    }
  });

  it('blocks mixed DNS answers [public, private] when public IP appears first', async () => {
    const transport = vi.fn<SsrfTransport>();

    const mixedSets = [
      [
        { address: '93.184.216.34', family: 4 },
        { address: '100.64.0.1', family: 4 },
      ],
      [
        { address: '93.184.216.34', family: 4 },
        { address: '0.0.0.0', family: 4 },
      ],
      [
        { address: '93.184.216.34', family: 4 },
        { address: '::ffff:169.254.169.254', family: 6 },
      ],
      [
        { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
        { address: '::', family: 6 },
      ],
    ];

    for (const addresses of mixedSets) {
      const res = await ssrfSafeFetch('https://dual-stack.example.com/job', {
        resolveDns: async () => addresses,
        transport,
      });
      expect(res).toMatchObject({ ok: false, code: 'SSRF_BLOCKED' });
    }
    expect(transport).not.toHaveBeenCalled();
  });

  it('blocks redirect chains hopping from public domain -> private IP or private DNS on hop 2 and hop 3', async () => {
    // Hop 1 (public) -> Hop 2 (public) -> Hop 3 (literal IPv4-mapped IPv6)
    const hop3LiteralTransport: SsrfTransport = async ({ url }) => {
      if (url.pathname === '/start') {
        return {
          statusCode: 302,
          headers: { location: 'https://cdn.example.com/hop2' },
          body: '',
        };
      }
      if (url.pathname === '/hop2') {
        return {
          statusCode: 302,
          headers: { location: 'http://[::ffff:7f00:1]/secret' },
          body: '',
        };
      }
      throw new Error('Should not reach hop 3 transport');
    };

    const resHop3Literal = await ssrfSafeFetch('https://jobs.example.com/start', {
      resolveDns: async () => [{ address: '93.184.216.34', family: 4 }],
      transport: hop3LiteralTransport,
    });
    expect(resHop3Literal).toMatchObject({ ok: false, code: 'SSRF_BLOCKED' });

    // Hop 1 (public) -> Hop 2 (domain whose DNS resolves to CGNAT 100.64.0.1)
    const hop2DnsTransport: SsrfTransport = async ({ url }) => {
      if (url.hostname === 'jobs.example.com') {
        return {
          statusCode: 301,
          headers: { location: 'https://internal-hop2.example.com/admin' },
          body: '',
        };
      }
      throw new Error('Should not connect to internal-hop2');
    };

    const resHop2Dns = await ssrfSafeFetch('https://jobs.example.com/start', {
      resolveDns: async (host) =>
        host === 'internal-hop2.example.com'
          ? [{ address: '100.64.0.1', family: 4 }]
          : [{ address: '93.184.216.34', family: 4 }],
      transport: hop2DnsTransport,
    });
    expect(resHop2Dns).toMatchObject({ ok: false, code: 'SSRF_BLOCKED' });
  });

  it('rejects 3xx redirect without Location header cleanly as FETCH_FAILED', async () => {
    const res = await ssrfSafeFetch('https://jobs.example.com/broken-redirect', {
      resolveDns: async () => [{ address: '93.184.216.34', family: 4 }],
      transport: async () => ({
        statusCode: 302,
        headers: {},
        body: '',
      }),
    });
    expect(res).toMatchObject({ ok: false, code: 'FETCH_FAILED' });
  });
});

describe('POST /api/jobs/parse-url route handler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });

    const res = await parseUrlPost(
      new Request('http://localhost/api/jobs/parse-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://stripe.com/jobs' }),
      }),
    );
    expect(res.status).toBe(401);
  });

  it('returns 400 on malformed JSON, embedded credentials, non-standard ports, and IP literals', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: '11111111-1111-4111-8111-111111111101' } } });

    const badJson = await parseUrlPost(
      new Request('http://localhost/api/jobs/parse-url', {
        method: 'POST',
        body: '{bad json',
      }),
    );
    expect(badJson.status).toBe(400);

    for (const url of [
      'http://user:pass@example.com/job',
      'http://example.com:8080/job',
      'http://[::ffff:7f00:1]/',
      'http://100.64.0.1/',
      'http://0.0.0.0/',
    ]) {
      const res = await parseUrlPost(
        new Request('http://localhost/api/jobs/parse-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url }),
        }),
      );
      expect(res.status, `Expected 400 for ${url}`).toBe(400);
      const json = (await res.json()) as { ok: boolean; fallbackRequired: boolean };
      expect(json.ok).toBe(false);
      expect(json.fallbackRequired).toBe(true);
    }
  });

  it('returns 200 fallbackRequired=true when ssrfSafeFetch hits TOO_MANY_REDIRECTS, TIMEOUT, or BODY_TOO_LARGE', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: '11111111-1111-4111-8111-111111111101' } } });

    const ssrfMod = await import('@/lib/ssrf');
    const spy = vi.spyOn(ssrfMod, 'ssrfSafeFetch');

    for (const code of ['TOO_MANY_REDIRECTS', 'TIMEOUT', 'BODY_TOO_LARGE'] as const) {
      spy.mockResolvedValueOnce({ ok: false, code, message: `Simulated ${code}` });

      const res = await parseUrlPost(
        new Request('http://localhost/api/jobs/parse-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: 'https://boards.greenhouse.io/stripe/jobs/123?utm_source=x' }),
        }),
      );
      expect(res.status).toBe(200);
      const json = (await res.json()) as {
        ok: boolean;
        code: string;
        fallbackRequired: boolean;
        data: { normalizedUrl: string | null };
      };
      expect(json.ok).toBe(false);
      expect(json.code).toBe(code);
      expect(json.fallbackRequired).toBe(true);
      expect(json.data.normalizedUrl).toBe('https://boards.greenhouse.io/stripe/jobs/123');
    }

    spy.mockRestore();
  });

  it('returns 200 PARSED with extracted metadata when ssrfSafeFetch succeeds', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: '11111111-1111-4111-8111-111111111101' } } });

    const ssrfMod = await import('@/lib/ssrf');
    const spy = vi.spyOn(ssrfMod, 'ssrfSafeFetch').mockResolvedValueOnce({
      ok: true,
      finalUrl: 'https://jobs.example.com/roles/42?gh_jid=42',
      statusCode: 200,
      contentType: 'text/html',
      body: `
        <html><head>
          <script type="application/ld+json">
            {"@type":"JobPosting","title":"Backend Intern","hiringOrganization":{"name":"ExampleCo"},"jobLocationType":"TELECOMMUTE"}
          </script>
        </head></html>
      `,
    });

    const res = await parseUrlPost(
      new Request('http://localhost/api/jobs/parse-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://jobs.example.com/roles/42?gh_jid=42' }),
      }),
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      code: string;
      data: { company?: string; title?: string; workMode?: string };
    };
    expect(json.ok).toBe(true);
    expect(json.code).toBe('PARSED');
    expect(json.data.company).toBe('ExampleCo');
    expect(json.data.title).toBe('Backend Intern');
    expect(json.data.workMode).toBe('Remote');

    spy.mockRestore();
  });
});
