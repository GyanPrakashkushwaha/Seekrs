import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { NextRequest } from 'next/server';
import { LivePresenceBar, deriveActiveSection } from '@/components/war-room/LivePresenceBar';
import { TooltipProvider } from '@/components/ui/tooltip';

const mockUpdateSession = vi.fn();
vi.mock('@/lib/supabase/middleware', () => ({
  updateSession: (...args: unknown[]) => mockUpdateSession(...args),
}));

let currentPathname = '/s/22222222-2222-4222-8222-222222222201/jobs';
vi.mock('next/navigation', () => ({
  usePathname: () => currentPathname,
}));

const mockTrack = vi.fn();
const mockRemoveChannel = vi.fn();
let syncHandler: (() => void) | null = null;
let subscribeHandler: ((status: string) => void) | null = null;
let presenceStatePayload: Record<string, Array<Record<string, unknown>>> = {};

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    channel: () => {
      const channelObj = {
        on: (_type: string, _filter: Record<string, unknown>, cb: () => void) => {
          syncHandler = cb;
          return channelObj;
        },
        subscribe: (cb: (status: string) => void) => {
          subscribeHandler = cb;
          return channelObj;
        },
        track: (...args: unknown[]) => mockTrack(...args),
        presenceState: () => presenceStatePayload,
      };
      return channelObj;
    },
    removeChannel: mockRemoveChannel,
  }),
}));

import { middleware } from '@/middleware';

const SQUAD_ID = '22222222-2222-4222-8222-222222222201';
const USER_1 = '11111111-1111-4111-8111-111111111101';
const USER_2 = '11111111-1111-4111-8111-111111111102';

describe('LivePresenceBar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPathname = `/s/${SQUAD_ID}/jobs`;
    syncHandler = null;
    subscribeHandler = null;
    presenceStatePayload = {};
  });

  it('derives activeSection from pathname', () => {
    expect(deriveActiveSection(`/s/${SQUAD_ID}/jobs`)).toBe('jobs');
    expect(deriveActiveSection(`/s/${SQUAD_ID}/mocks`)).toBe('mocks');
    expect(deriveActiveSection(`/s/${SQUAD_ID}/questions`)).toBe('questions');
    expect(deriveActiveSection(`/s/${SQUAD_ID}/roster`)).toBe('roster');
    expect(deriveActiveSection(`/s/${SQUAD_ID}/settings`)).toBe('settings');
  });

  it('tracks current user activeSection and renders synced peer pills', () => {
    currentPathname = `/s/${SQUAD_ID}/mocks`;

    render(
      <TooltipProvider>
        <LivePresenceBar
          squadId={SQUAD_ID}
          currentUser={{ id: USER_1, displayName: 'Alex Chen', avatarUrl: null }}
        />
      </TooltipProvider>,
    );

    act(() => {
      subscribeHandler?.('SUBSCRIBED');
    });

    expect(mockTrack).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: USER_1,
        displayName: 'Alex Chen',
        activeSection: 'mocks',
      }),
    );

    presenceStatePayload = {
      [USER_1]: [
        {
          userId: USER_1,
          displayName: 'Alex Chen',
          avatarUrl: null,
          activeSection: 'mocks',
          updatedAt: '2026-05-01T12:00:00Z',
        },
      ],
      [USER_2]: [
        {
          userId: USER_2,
          displayName: 'Maya Patel',
          avatarUrl: null,
          activeSection: 'roster',
          updatedAt: '2026-05-01T12:01:00Z',
        },
      ],
    };

    act(() => {
      syncHandler?.();
    });

    expect(screen.getByText('Mocks')).toBeInTheDocument();
    expect(screen.getByText('Roster')).toBeInTheDocument();
  });
});

describe('SSR Auth Middleware', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('redirects unauthenticated requests on /s/* and /squads/* to /login?next=...', async () => {
    const passResponse = { cookies: { getAll: () => [] } };
    mockUpdateSession.mockResolvedValue({ supabaseResponse: passResponse, user: null });

    const reqSquad = new NextRequest(`http://localhost:3000/s/${SQUAD_ID}/jobs?action=new`);
    const resSquad = await middleware(reqSquad);
    expect(resSquad.status).toBe(307);
    expect(resSquad.headers.get('location')).toBe(
      `http://localhost:3000/login?next=${encodeURIComponent(`/s/${SQUAD_ID}/jobs?action=new`)}`,
    );

    const reqNew = new NextRequest('http://localhost:3000/squads/new');
    const resNew = await middleware(reqNew);
    expect(resNew.status).toBe(307);
    expect(resNew.headers.get('location')).toBe(
      'http://localhost:3000/login?next=%2Fsquads%2Fnew',
    );
  });

  it('allows public routes even when unauthenticated', async () => {
    const passResponse = { status: 200, cookies: { getAll: () => [] } };
    mockUpdateSession.mockResolvedValue({ supabaseResponse: passResponse, user: null });

    for (const path of ['/', '/login', '/auth/callback?code=123', '/join/SEEKRS26', '/api/health']) {
      const req = new NextRequest(`http://localhost:3000${path}`);
      const res = await middleware(req);
      expect(res).toBe(passResponse);
    }
  });
});
