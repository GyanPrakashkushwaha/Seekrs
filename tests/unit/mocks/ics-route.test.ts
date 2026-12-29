import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockGetUser = vi.fn();
const mockFrom = vi.fn();

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: {
      getUser: mockGetUser,
    },
    from: mockFrom,
  })),
}));

import { GET } from '@/app/api/mocks/[proposalId]/ics/route';

const PROPOSAL_ID = '44444444-4444-4444-8444-444444444402';
const SQUAD_ID = '22222222-2222-4222-8222-222222222201';
const SLOT_ID = '45454545-4545-4545-8545-454545454504';
const ALEX_ID = '11111111-1111-4111-8111-111111111101';
const SAM_ID = '11111111-1111-4111-8111-111111111105';

function makeSelectBuilder(data: unknown) {
  const builder: Record<string, unknown> = {};
  builder.select = () => builder;
  builder.eq = () => builder;
  builder.in = async () => ({ data, error: null });
  builder.maybeSingle = async () => ({ data, error: null });
  return builder;
}

describe('GET /api/mocks/[proposalId]/ics', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects invalid proposal UUID with 400', async () => {
    const res = await GET(new Request('http://localhost/api/mocks/bad-id/ics'), {
      params: Promise.resolve({ proposalId: 'bad-id' }),
    });
    expect(res.status).toBe(400);
  });

  it('rejects unauthenticated requests with 401', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });

    const res = await GET(new Request(`http://localhost/api/mocks/${PROPOSAL_ID}/ics`), {
      params: Promise.resolve({ proposalId: PROPOSAL_ID }),
    });
    expect(res.status).toBe(401);
  });

  it('rejects non-locked proposals with 409', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: ALEX_ID } }, error: null });
    mockFrom.mockImplementation((table: string) => {
      if (table === 'mock_proposals') {
        return makeSelectBuilder({
          id: PROPOSAL_ID,
          squad_id: SQUAD_ID,
          title: 'Pending Mock',
          focus_topic: 'DSA',
          custom_topic: null,
          linked_job_id: null,
          interviewer_id: SAM_ID,
          interviewee_id: ALEX_ID,
          observer_ids: [],
          duration_minutes: 45,
          meeting_link: null,
          status: 'PROPOSED',
          locked_slot_id: null,
          version: 1,
        });
      }
      if (table === 'squad_members') {
        return makeSelectBuilder({ id: 'member-1' });
      }
      return makeSelectBuilder(null);
    });

    const res = await GET(new Request(`http://localhost/api/mocks/${PROPOSAL_ID}/ics`), {
      params: Promise.resolve({ proposalId: PROPOSAL_ID }),
    });
    expect(res.status).toBe(409);
  });

  it('returns 200 text/calendar with strict RFC-5545 CRLF payload for locked proposals', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: ALEX_ID } }, error: null });
    mockFrom.mockImplementation((table: string) => {
      if (table === 'mock_proposals') {
        return makeSelectBuilder({
          id: PROPOSAL_ID,
          squad_id: SQUAD_ID,
          title: 'Graphs & Topological Sort Speed Drill',
          focus_topic: 'DSA',
          custom_topic: null,
          linked_job_id: null,
          interviewer_id: SAM_ID,
          interviewee_id: ALEX_ID,
          observer_ids: [],
          duration_minutes: 45,
          meeting_link: 'https://meet.google.com/seekrs-dsa-graphs',
          status: 'LOCKED',
          locked_slot_id: SLOT_ID,
          version: 2,
        });
      }
      if (table === 'squad_members') {
        return makeSelectBuilder({ id: 'member-1' });
      }
      if (table === 'mock_slots') {
        return makeSelectBuilder({
          id: SLOT_ID,
          starts_at: '2026-05-02T16:00:00Z',
          ends_at: '2026-05-02T16:45:00Z',
        });
      }
      if (table === 'profiles') {
        return makeSelectBuilder([
          { id: SAM_ID, display_name: 'Sam Rivera' },
          { id: ALEX_ID, display_name: 'Alex Chen' },
        ]);
      }
      return makeSelectBuilder(null);
    });

    const res = await GET(new Request(`http://localhost/api/mocks/${PROPOSAL_ID}/ics`), {
      params: Promise.resolve({ proposalId: PROPOSAL_ID }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('text/calendar; charset=utf-8');
    expect(res.headers.get('Content-Disposition')).toBe(
      `attachment; filename="seekrs-mock-${PROPOSAL_ID}.ics"`,
    );

    const body = await res.text();
    const unfolded = body.replace(/\r\n /g, '');
    expect(unfolded).toContain(`UID:${PROPOSAL_ID}-v2@seekrs.app\r\n`);
    expect(unfolded).toContain('DTSTART:20260502T160000Z\r\n');
    expect(unfolded).toContain('DTEND:20260502T164500Z\r\n');
    expect(unfolded).toContain('STATUS:CONFIRMED\r\n');
  });

  it('rejects non-squad members with 403', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: ALEX_ID } }, error: null });
    mockFrom.mockImplementation((table: string) => {
      if (table === 'mock_proposals') {
        return makeSelectBuilder({
          id: PROPOSAL_ID,
          squad_id: SQUAD_ID,
          title: 'Private Mock',
          focus_topic: 'DSA',
          custom_topic: null,
          linked_job_id: null,
          interviewer_id: SAM_ID,
          interviewee_id: ALEX_ID,
          observer_ids: [],
          duration_minutes: 45,
          meeting_link: null,
          status: 'LOCKED',
          locked_slot_id: SLOT_ID,
          version: 1,
        });
      }
      if (table === 'squad_members') {
        return makeSelectBuilder(null);
      }
      return makeSelectBuilder(null);
    });

    const res = await GET(new Request(`http://localhost/api/mocks/${PROPOSAL_ID}/ics`), {
      params: Promise.resolve({ proposalId: PROPOSAL_ID }),
    });
    expect(res.status).toBe(403);
  });

  it('exports ICS for COMPLETED proposals with custom topic, observers, and linked job', async () => {
    const OBS_ID = '11111111-1111-4111-8111-111111111104';
    const JOB_ID = '33333333-3333-4333-8333-333333333301';
    mockGetUser.mockResolvedValue({ data: { user: { id: ALEX_ID } }, error: null });
    mockFrom.mockImplementation((table: string) => {
      if (table === 'mock_proposals') {
        return makeSelectBuilder({
          id: PROPOSAL_ID,
          squad_id: SQUAD_ID,
          title: 'Concurrency Deep Dive',
          focus_topic: 'Custom',
          custom_topic: 'Lock-Free Queues',
          linked_job_id: JOB_ID,
          interviewer_id: SAM_ID,
          interviewee_id: ALEX_ID,
          observer_ids: [OBS_ID],
          duration_minutes: 60,
          meeting_link: null,
          status: 'COMPLETED',
          locked_slot_id: SLOT_ID,
          version: 3,
        });
      }
      if (table === 'squad_members') {
        return makeSelectBuilder({ id: 'member-1' });
      }
      if (table === 'mock_slots') {
        return makeSelectBuilder({
          id: SLOT_ID,
          starts_at: '2026-05-02T16:00:00Z',
          ends_at: '2026-05-02T17:00:00Z',
        });
      }
      if (table === 'profiles') {
        return makeSelectBuilder([
          { id: SAM_ID, display_name: 'Sam Rivera' },
          { id: ALEX_ID, display_name: 'Alex Chen' },
          { id: OBS_ID, display_name: 'Priya Nair' },
        ]);
      }
      if (table === 'jobs') {
        return makeSelectBuilder({
          company: 'Stripe',
          title: 'Systems Engineer',
        });
      }
      return makeSelectBuilder(null);
    });

    const res = await GET(new Request(`http://localhost/api/mocks/${PROPOSAL_ID}/ics`), {
      params: Promise.resolve({ proposalId: PROPOSAL_ID }),
    });
    expect(res.status).toBe(200);
    const body = await res.text();
    const unfolded = body.replace(/\r\n /g, '');
    expect(unfolded).toContain(`UID:${PROPOSAL_ID}-v3@seekrs.app\r\n`);
    expect(unfolded).toContain('Lock-Free Queues');
    expect(unfolded).toContain('Observers: Priya Nair');
    expect(unfolded).toContain('Stripe — Systems Engineer');
  });
});
