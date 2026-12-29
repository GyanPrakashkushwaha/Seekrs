import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  resolveRequestOrigin,
  sanitizeAuthRedirectPath,
} from '@/app/auth/safe-redirect';

const mockGetUser = vi.fn();
const mockRpc = vi.fn();
const mockFrom = vi.fn();
const mockSignOut = vi.fn();
const mockRevalidatePath = vi.fn();

vi.mock('next/cache', () => ({
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
}));

vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: {
      getUser: mockGetUser,
      signOut: mockSignOut,
    },
    rpc: mockRpc,
    from: mockFrom,
  })),
}));

import {
  createSquadAction,
  joinSquadAction,
  regenerateInviteCodeAction,
  updateSquadSettingsAction,
} from '@/lib/actions/squads';

const VALID_SQUAD_ID = '22222222-2222-4222-8222-222222222201';
const VALID_USER_ID = '11111111-1111-4111-8111-111111111101';

describe('sanitizeAuthRedirectPath (open-redirect prevention)', () => {
  it('allows safe relative paths with query strings and hashes', () => {
    expect(sanitizeAuthRedirectPath('/')).toBe('/');
    expect(sanitizeAuthRedirectPath('/join/SEEKRS26')).toBe('/join/SEEKRS26');
    expect(sanitizeAuthRedirectPath('/s/123/jobs?action=new#top')).toBe(
      '/s/123/jobs?action=new#top',
    );
  });

  it('blocks external URLs, protocol-relative URLs, backslashes, and encoded slash tricks', () => {
    expect(sanitizeAuthRedirectPath('https://evil.com/phish')).toBe('/');
    expect(sanitizeAuthRedirectPath('http://evil.com')).toBe('/');
    expect(sanitizeAuthRedirectPath('//evil.com')).toBe('/');
    expect(sanitizeAuthRedirectPath('///evil.com')).toBe('/');
    expect(sanitizeAuthRedirectPath('/\\evil.com')).toBe('/');
    expect(sanitizeAuthRedirectPath('/%2f/evil.com')).toBe('/');
    expect(sanitizeAuthRedirectPath('/%5cevil.com')).toBe('/');
    expect(sanitizeAuthRedirectPath('javascript:alert(1)')).toBe('/');
    expect(sanitizeAuthRedirectPath('/jobs\nLocation: https://evil.com')).toBe('/');
    expect(sanitizeAuthRedirectPath('')).toBe('/');
    expect(sanitizeAuthRedirectPath(null)).toBe('/');
    expect(sanitizeAuthRedirectPath(undefined)).toBe('/');
  });

  it('uses custom fallback when provided and target is unsafe', () => {
    expect(sanitizeAuthRedirectPath('//evil.com', '/login')).toBe('/login');
  });

  it('preserves loopback alias host in resolveRequestOrigin, allows NEXT_PUBLIC_APP_URL, and rejects untrusted hosts', () => {
    const prevAppUrl = process.env.NEXT_PUBLIC_APP_URL;
    process.env.NEXT_PUBLIC_APP_URL = 'https://seekrs.example.com';
    try {
      expect(
        resolveRequestOrigin({
          headers: new Headers({ host: '127.0.0.1:3100' }),
          nextUrl: { origin: 'http://localhost:3100', protocol: 'http:' },
        }),
      ).toBe('http://127.0.0.1:3100');
      expect(
        resolveRequestOrigin({
          headers: new Headers({
            'x-forwarded-host': 'evil.com, seekrs.example.com',
            'x-forwarded-proto': 'https',
          }),
          nextUrl: { origin: 'http://localhost:3000', protocol: 'http:' },
        }),
      ).toBe('https://seekrs.example.com');
      expect(
        resolveRequestOrigin({
          headers: new Headers({
            'x-forwarded-host': 'evil.com',
            'x-forwarded-proto': 'https',
          }),
          nextUrl: { origin: 'http://localhost:3100', protocol: 'http:' },
        }),
      ).toBe('http://localhost:3100');
      expect(
        resolveRequestOrigin({
          headers: new Headers({ host: 'evil.com' }),
          nextUrl: { origin: 'http://localhost:3100', protocol: 'http:' },
        }),
      ).toBe('http://localhost:3100');
      expect(
        resolveRequestOrigin({
          headers: new Headers({ host: 'evil.com/path@victim.com' }),
          nextUrl: { origin: 'http://localhost:3100', protocol: 'http:' },
        }),
      ).toBe('http://localhost:3100');
    } finally {
      if (prevAppUrl === undefined) {
        delete process.env.NEXT_PUBLIC_APP_URL;
      } else {
        process.env.NEXT_PUBLIC_APP_URL = prevAppUrl;
      }
    }
  });
});

describe('squad Server Actions validation & RPC calls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: VALID_USER_ID } } });
  });

  it('validates createSquadAction input before calling RPC', async () => {
    const invalid = await createSquadAction({ name: 'A' });
    expect(invalid.ok).toBe(false);
    expect(invalid.fieldErrors?.name).toBeDefined();
    expect(mockRpc).not.toHaveBeenCalled();

    const fakeSquad = {
      id: VALID_SQUAD_ID,
      name: 'Alpha Squad',
      target_season: 'Summer 2026',
      role_focus: 'SWE',
      invite_code: 'SEEKRS26',
      created_by: VALID_USER_ID,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    };
    mockRpc.mockResolvedValueOnce({ data: fakeSquad, error: null });

    const valid = await createSquadAction({
      name: '  Alpha Squad  ',
      targetSeason: 'Summer 2026',
      roleFocus: 'SWE',
    });

    expect(valid).toEqual({ ok: true, data: fakeSquad });
    expect(mockRpc).toHaveBeenCalledWith('create_squad_with_owner', {
      p_name: 'Alpha Squad',
      p_target_season: 'Summer 2026',
      p_role_focus: 'SWE',
    });
    expect(mockRevalidatePath).toHaveBeenCalledWith('/');
  });

  it('returns auth error when unauthenticated in createSquadAction and joinSquadAction', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });

    const createRes = await createSquadAction({ name: 'Alpha Squad' });
    expect(createRes.ok).toBe(false);
    expect(createRes.error).toMatch(/signed in/i);

    const joinRes = await joinSquadAction({ inviteCode: 'SEEKRS26' });
    expect(joinRes.ok).toBe(false);
    expect(joinRes.error).toMatch(/sign in/i);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it('validates and uppercases inviteCode in joinSquadAction', async () => {
    const invalid = await joinSquadAction({ inviteCode: 'bad!' });
    expect(invalid.ok).toBe(false);
    expect(mockRpc).not.toHaveBeenCalled();

    mockRpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'INVALID_INVITE_CODE', code: 'P0002' },
    });

    const missing = await joinSquadAction({ inviteCode: ' seekrs26 ' });
    expect(mockRpc).toHaveBeenCalledWith('join_squad_by_invite_code', {
      p_invite_code: 'SEEKRS26',
    });
    expect(missing.ok).toBe(false);
    expect(missing.error).toMatch(/not found/i);
  });

  it('enforces owner-only check in updateSquadSettingsAction and regenerateInviteCodeAction', async () => {
    mockFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: { role: 'member' }, error: null }),
          }),
        }),
      }),
    });

    const updateRes = await updateSquadSettingsAction({
      squadId: VALID_SQUAD_ID,
      name: 'New Name',
      targetSeason: 'Fall 2026',
      roleFocus: 'Systems',
    });
    expect(updateRes.ok).toBe(false);
    expect(updateRes.error).toMatch(/owners/i);

    const regenRes = await regenerateInviteCodeAction(VALID_SQUAD_ID);
    expect(regenRes.ok).toBe(false);
    expect(regenRes.error).toMatch(/owners/i);

    const badUuidRes = await regenerateInviteCodeAction('not-a-uuid');
    expect(badUuidRes.ok).toBe(false);
    expect(badUuidRes.error).toMatch(/invalid squad id/i);
  });
});
