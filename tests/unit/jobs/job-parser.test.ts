import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));

const mockGetUser = vi.fn();
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
  })),
}));

const mockSsrfSafeFetch = vi.fn();
vi.mock('@/lib/ssrf', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/ssrf')>();
  return {
    ...actual,
    ssrfSafeFetch: (...args: Parameters<typeof actual.ssrfSafeFetch>) =>
      mockSsrfSafeFetch(...args),
  };
});

import { parseJobHtml } from '@/lib/job-parser';
import { POST } from '@/app/api/jobs/parse-url/route';

describe('parseJobHtml (JSON-LD + OpenGraph + Meta fallback)', () => {
  it('extracts structured JobPosting fields from JSON-LD @graph', () => {
    const html = `
      <!doctype html>
      <html>
        <head>
          <title>Fallback Title</title>
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@graph": [
                { "@type": "Organization", "name": "Stripe" },
                {
                  "@type": "JobPosting",
                  "title": "Software Engineer Intern &mdash; Core Payments",
                  "hiringOrganization": { "@type": "Organization", "name": "Stripe" },
                  "jobLocation": {
                    "@type": "Place",
                    "address": {
                      "@type": "PostalAddress",
                      "addressLocality": "San Francisco",
                      "addressRegion": "CA",
                      "addressCountry": "US"
                    }
                  },
                  "baseSalary": {
                    "@type": "MonetaryAmount",
                    "currency": "USD",
                    "value": {
                      "@type": "QuantitativeValue",
                      "minValue": 60,
                      "maxValue": 65,
                      "unitText": "HOUR"
                    }
                  },
                  "validThrough": "2026-12-31T23:59:00Z",
                  "description": "<p>Build <strong>idempotent</strong> payment APIs.</p>"
                }
              ]
            }
          </script>
        </head>
        <body></body>
      </html>
    `;

    const parsed = parseJobHtml(
      html,
      'https://stripe.com/jobs/listing/swe-intern/101?utm_source=x',
    );
    expect(parsed.normalizedUrl).toBe('https://stripe.com/jobs/listing/swe-intern/101');
    expect(parsed.company).toBe('Stripe');
    expect(parsed.title).toBe('Software Engineer Intern — Core Payments');
    expect(parsed.location).toBe('San Francisco, CA, US');
    expect(parsed.compensation).toBe('$60 – $65/hr');
    expect(parsed.deadlineAt).toBe('2026-12-31T23:59:00.000Z');
    expect(parsed.notes).toBe('Build idempotent payment APIs.');
  });

  it('handles TELECOMMUTE JSON-LD as Remote workMode', () => {
    const html = `
      <script type="application/ld+json">
        [{
          "@type": ["JobPosting"],
          "title": "Product Engineer Intern",
          "hiringOrganization": "Vercel",
          "jobLocationType": "TELECOMMUTE"
        }]
      </script>
    `;
    const parsed = parseJobHtml(html, 'https://vercel.com/careers/product-eng');
    expect(parsed.company).toBe('Vercel');
    expect(parsed.title).toBe('Product Engineer Intern');
    expect(parsed.workMode).toBe('Remote');
    expect(parsed.location).toBe('Remote');
  });

  it('falls back to OpenGraph and <title>/<meta> tags when JSON-LD is absent', () => {
    const html = `
      <html>
        <head>
          <meta property="og:site_name" content="Linear" />
          <meta content="Full-Stack Sync Engine Engineer (Hybrid) | Linear" property="og:title" />
          <meta name="description" content="Work on local-first sync &amp; CRDTs." />
        </head>
      </html>
    `;
    const parsed = parseJobHtml(html, 'https://linear.app/careers/sync');
    expect(parsed.company).toBe('Linear');
    expect(parsed.title).toBe('Full-Stack Sync Engine Engineer (Hybrid)');
    expect(parsed.workMode).toBe('Hybrid');
    expect(parsed.notes).toBe('Work on local-first sync & CRDTs.');
  });

  it('safely ignores out-of-range numeric HTML entities without throwing RangeError', () => {
    const html = `
      <html>
        <head>
          <meta property="og:site_name" content="SafeCo &#99999999;" />
          <meta property="og:title" content="Engineer &#x110000; Role" />
          <meta name="description" content="Valid &#65; and invalid &#999999999999;" />
        </head>
      </html>
    `;
    const parsed = parseJobHtml(html, 'https://safeco.com/jobs/1');
    expect(parsed.company).toBe('SafeCo');
    expect(parsed.title).toContain('Engineer');
    expect(parsed.notes).toContain('Valid A');
  });
});

describe('POST /api/jobs/parse-url route handler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });

    const req = new Request('http://localhost/api/jobs/parse-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://stripe.com/jobs' }),
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it('returns 400 with INVALID_URL or SSRF_BLOCKED and fallbackRequired: true', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-1' } } });

    const invalidReq = new Request('http://localhost/api/jobs/parse-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'javascript:alert(1)' }),
    });
    const invalidRes = await POST(invalidReq);
    expect(invalidRes.status).toBe(400);
    expect(await invalidRes.json()).toMatchObject({
      ok: false,
      code: 'INVALID_URL',
      fallbackRequired: true,
      data: null,
    });

    mockSsrfSafeFetch.mockResolvedValueOnce({
      ok: false,
      code: 'SSRF_BLOCKED',
      message: 'Private IP blocked',
    });
    const ssrfReq = new Request('http://localhost/api/jobs/parse-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'http://169.254.169.254/latest/meta-data' }),
    });
    const ssrfRes = await POST(ssrfReq);
    expect(ssrfRes.status).toBe(400);
    expect(await ssrfRes.json()).toMatchObject({
      ok: false,
      code: 'SSRF_BLOCKED',
      fallbackRequired: true,
      data: null,
    });
  });

  it('returns 200 with fallbackRequired: true on upstream timeout / >1MB / redirect limit', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-1' } } });

    for (const code of ['TIMEOUT', 'TOO_MANY_REDIRECTS', 'BODY_TOO_LARGE', 'FETCH_FAILED'] as const) {
      mockSsrfSafeFetch.mockResolvedValueOnce({
        ok: false,
        code,
        message: `Failed: ${code}`,
      });

      const req = new Request('http://localhost/api/jobs/parse-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://example.com/careers/role?utm_source=test' }),
      });

      const res = await POST(req);
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        ok: false,
        code,
        fallbackRequired: true,
        data: {
          url: 'https://example.com/careers/role?utm_source=test',
          normalizedUrl: 'https://example.com/careers/role',
        },
      });
    }
  });

  it('returns 200 with PARSED metadata when fetch succeeds', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: 'user-1' } } });
    mockSsrfSafeFetch.mockResolvedValueOnce({
      ok: true,
      finalUrl: 'https://vercel.com/careers/intern',
      statusCode: 200,
      contentType: 'text/html',
      body: '<title>SWE Intern at Vercel</title><meta property="og:site_name" content="Vercel" />',
    });

    const req = new Request('http://localhost/api/jobs/parse-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://vercel.com/careers/intern?ref=li' }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      ok: true,
      code: 'PARSED',
      fallbackRequired: false,
      data: {
        url: 'https://vercel.com/careers/intern',
        normalizedUrl: 'https://vercel.com/careers/intern',
        company: 'Vercel',
        title: 'SWE Intern',
      },
    });
  });
});
