import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { sanitizeAuthRedirectPath } from '@/app/auth/safe-redirect';

const mockExchangeCodeForSession = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: {
      exchangeCodeForSession: mockExchangeCodeForSession,
    },
  })),
}));

import { GET as authCallbackGet } from '@/app/auth/callback/route';

describe('Tier 5 Adversarial Open Redirect & /auth/callback Route Probes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockExchangeCodeForSession.mockResolvedValue({ error: null });
  });

  it('neutralizes double-encoded slashes, dot-segment slash smuggling, and control characters', () => {
    const attacks = [
      '//evil.com',
      '/\\evil.com',
      '/%2f/evil.com',
      '/%2fevil.com',
      '/%2Fevil.com',
      '/%5cevil.com',
      '/a/..//evil.com',
      '/a/%2e%2e//evil.com',
      '/.//evil.com',
      '/%2e//evil.com',
      'https://evil.com',
      'http://evil.com/login',
      '/%09/evil.com',
      '/%00/evil.com',
      '/%0d%0aSet-Cookie:a=b',
      '/jobs\u0000',
      '/jobs\u007f',
      '/jobs\r\nLocation: https://evil.com',
    ];

    for (const attack of attacks) {
      expect(
        sanitizeAuthRedirectPath(attack, '/'),
        `Expected ${JSON.stringify(attack)} to sanitize to "/"`,
      ).toBe('/');
    }
  });

  it('blocks open redirects in GET /auth/callback and preserves safe relative next paths', async () => {
    for (const attack of [
      '//evil.com',
      '/\\evil.com',
      '/%2f/evil.com',
      'https://evil.com/phish',
      '/a/%2e%2e//evil.com',
      '/%0d%0aLocation:https://evil.com',
    ]) {
      const req = new NextRequest(
        `http://localhost:3000/auth/callback?code=ok-code&next=${encodeURIComponent(attack)}`,
      );
      const res = await authCallbackGet(req);
      expect(res.status).toBe(307);
      expect(res.headers.get('location')).toBe('http://localhost:3000/');
    }

    const safeReq = new NextRequest(
      `http://localhost:3000/auth/callback?code=ok-code&next=${encodeURIComponent('/s/22222222-2222-4222-8222-222222222201/jobs?action=new')}`,
    );
    const safeRes = await authCallbackGet(safeReq);
    expect(safeRes.status).toBe(307);
    expect(safeRes.headers.get('location')).toBe(
      'http://localhost:3000/s/22222222-2222-4222-8222-222222222201/jobs?action=new',
    );
  });

  it('ignores untrusted Host / X-Forwarded-Host headers in GET /auth/callback', async () => {
    const req = new NextRequest(
      'http://localhost:3000/auth/callback?code=ok-code&next=%2Fsquads%2Fnew',
      {
        headers: {
          host: 'evil.com',
          'x-forwarded-host': 'localhost:3000, evil.com',
          'x-forwarded-proto': 'https',
        },
      },
    );
    const res = await authCallbackGet(req);
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('http://localhost:3000/squads/new');
  });

  it('sanitizes next even when code is missing or exchangeCodeForSession fails', async () => {
    const missingCodeReq = new NextRequest(
      `http://localhost:3000/auth/callback?next=${encodeURIComponent('//evil.com')}`,
    );
    const missingRes = await authCallbackGet(missingCodeReq);
    expect(missingRes.status).toBe(307);
    expect(missingRes.headers.get('location')).toBe(
      'http://localhost:3000/login?error=missing_auth_code',
    );

    mockExchangeCodeForSession.mockResolvedValueOnce({ error: { message: 'bad code' } });
    const failedReq = new NextRequest(
      `http://localhost:3000/auth/callback?code=bad&next=${encodeURIComponent('/%2f/evil.com')}`,
    );
    const failedRes = await authCallbackGet(failedReq);
    expect(failedRes.status).toBe(307);
    expect(failedRes.headers.get('location')).toBe(
      'http://localhost:3000/login?error=auth_callback_failed',
    );
  });
});
