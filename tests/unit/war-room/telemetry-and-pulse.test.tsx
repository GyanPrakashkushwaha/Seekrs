import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { WeeklyMomentumStrip } from '@/components/war-room/WeeklyMomentumStrip';
import { SquadPulseDrawer } from '@/components/war-room/SquadPulseDrawer';
import type { ActivityEventWithActor } from '@/lib/queries/war-room';

type PostgresInsertHandler = (payload: { new: unknown }) => void;

let insertCallback: PostgresInsertHandler | null = null;
const mockRemoveChannel = vi.fn();

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    channel: () => {
      const channelObj = {
        on: (
          _type: string,
          _filter: Record<string, unknown>,
          cb: PostgresInsertHandler,
        ) => {
          insertCallback = cb;
          return channelObj;
        },
        subscribe: () => channelObj,
      };
      return channelObj;
    },
    removeChannel: mockRemoveChannel,
  }),
}));

const SQUAD_ID = '22222222-2222-4222-8222-222222222201';
const ACTOR_ID = '11111111-1111-4111-8111-111111111101';

describe('WeeklyMomentumStrip', () => {
  it('renders 7-day telemetry counts using .font-telemetry', () => {
    render(
      <WeeklyMomentumStrip
        momentum={{
          jobsAdded: 7,
          applications: 12,
          mocksCompleted: 3,
          questionsSolved: 19,
        }}
      />,
    );

    expect(screen.getByText('7')).toHaveClass('font-telemetry');
    expect(screen.getByText('12')).toHaveClass('font-telemetry');
    expect(screen.getByText('3')).toHaveClass('font-telemetry');
    expect(screen.getByText('19')).toHaveClass('font-telemetry');
    expect(screen.getByText('Jobs Added')).toBeInTheDocument();
    expect(screen.getByText('Applications')).toBeInTheDocument();
    expect(screen.getByText('Mocks Completed')).toBeInTheDocument();
    expect(screen.getByText('Questions Solved')).toBeInTheDocument();
  });
});

describe('SquadPulseDrawer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    insertCallback = null;
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: true,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  it('renders rich EmptyState when no activity events exist', () => {
    render(
      <SquadPulseDrawer
        squadId={SQUAD_ID}
        initialEvents={[]}
        membersById={{}}
        open={true}
        onOpenChange={vi.fn()}
      />,
    );

    expect(screen.getByText('No squad pulse yet')).toBeInTheDocument();
    expect(
      screen.getByText(/Real-time updates appear here whenever your squad/i),
    ).toBeInTheDocument();
  });

  it('renders activity items with clickable targetPath and prepends live realtime events', () => {
    const initialEvents: ActivityEventWithActor[] = [
      {
        id: '88888888-8888-4888-8888-888888888801',
        squad_id: SQUAD_ID,
        actor_id: ACTOR_ID,
        actorName: 'Alex Chen',
        actorAvatarUrl: null,
        event_type: 'JOB_POSTED',
        entity_type: 'job',
        entity_id: '33333333-3333-4333-8333-333333333301',
        metadata: {
          company: 'Stripe',
          title: 'SWE Intern',
          targetPath: `/s/${SQUAD_ID}/jobs?job=33333333-3333-4333-8333-333333333301`,
        },
        created_at: new Date(Date.now() - 120_000).toISOString(),
      },
    ];

    render(
      <SquadPulseDrawer
        squadId={SQUAD_ID}
        initialEvents={initialEvents}
        membersById={{
          [ACTOR_ID]: { displayName: 'Alex Chen', avatarUrl: null },
        }}
        open={true}
        onOpenChange={vi.fn()}
      />,
    );

    expect(screen.getByText('Alex Chen')).toBeInTheDocument();
    expect(screen.getByText(/posted Stripe — SWE Intern/i)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /Alex Chen/i });
    expect(link).toHaveAttribute(
      'href',
      `/s/${SQUAD_ID}/jobs?job=33333333-3333-4333-8333-333333333301`,
    );

    expect(insertCallback).not.toBeNull();
    act(() => {
      insertCallback?.({
        new: {
          id: '88888888-8888-4888-8888-888888888802',
          squad_id: SQUAD_ID,
          actor_id: ACTOR_ID,
          event_type: 'MOCK_LOCKED',
          entity_type: 'mock_proposal',
          entity_id: '44444444-4444-4444-8444-444444444402',
          metadata: {
            title: 'Graphs Drill',
            targetPath: `/s/${SQUAD_ID}/mocks?mock=44444444-4444-4444-8444-444444444402`,
          },
          created_at: new Date().toISOString(),
        },
      });
    });

    expect(screen.getByText(/locked mock "Graphs Drill"/i)).toBeInTheDocument();
  });
});
