import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

const mockReplace = vi.fn();
const mockRefresh = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    replace: mockReplace,
    refresh: mockRefresh,
  }),
  usePathname: () => '/s/22222222-2222-4222-8222-222222222201/mocks',
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => {
    const channelObj = {
      on: () => channelObj,
      subscribe: () => channelObj,
    };
    return {
      channel: () => channelObj,
      removeChannel: vi.fn(),
    };
  },
}));

vi.mock('@/lib/actions/mocks', () => ({
  createMockProposal: vi.fn(),
  toggleMockSlotAvailability: vi.fn(),
  castMockDecision: vi.fn(),
  updateMockSlots: vi.fn(),
  submitMockRubric: vi.fn(),
  markMockCompleted: vi.fn(),
  cancelMockProposal: vi.fn(),
}));

import { EditSlotsModal } from '@/components/mocks/EditSlotsModal';
import { LockedSessionPanel } from '@/components/mocks/LockedSessionPanel';
import { MockProposalCard } from '@/components/mocks/MockProposalCard';
import { MockRubricPad } from '@/components/mocks/MockRubricPad';
import { MocksWorkspaceClient } from '@/components/mocks/MocksWorkspaceClient';
import { ProposeMockModal } from '@/components/mocks/ProposeMockModal';
import { SlotOverlapHeatmap } from '@/components/mocks/SlotOverlapHeatmap';
import { TooltipProvider } from '@/components/ui/tooltip';
import { castMockDecision } from '@/lib/actions/mocks';
import type {
  MockProposal,
  MockRubric,
  MockSlot,
  MockSlotAvailability,
  SquadMemberWithProfile,
} from '@/types/domain';

const SQUAD_ID = '22222222-2222-4222-8222-222222222201';
const ALEX_ID = '11111111-1111-4111-8111-111111111101';
const MAYA_ID = '11111111-1111-4111-8111-111111111102';
const PRIYA_ID = '11111111-1111-4111-8111-111111111104';

const members: SquadMemberWithProfile[] = [
  {
    id: 'm-1',
    squad_id: SQUAD_ID,
    user_id: ALEX_ID,
    role: 'owner',
    resume_path: null,
    resume_file_name: null,
    resume_size_bytes: null,
    resume_updated_at: null,
    joined_at: '2026-01-01T00:00:00Z',
    profile: {
      id: ALEX_ID,
      display_name: 'Alex Chen',
      avatar_url: null,
      bio: '',
      target_roles: [],
      graduation_window: 'May 2026',
      timezone: 'America/Los_Angeles',
      github_url: null,
      linkedin_url: null,
      leetcode_url: null,
      portfolio_url: null,
      other_url: null,
    },
  },
  {
    id: 'm-2',
    squad_id: SQUAD_ID,
    user_id: MAYA_ID,
    role: 'member',
    resume_path: null,
    resume_file_name: null,
    resume_size_bytes: null,
    resume_updated_at: null,
    joined_at: '2026-01-02T00:00:00Z',
    profile: {
      id: MAYA_ID,
      display_name: 'Maya Patel',
      avatar_url: null,
      bio: '',
      target_roles: [],
      graduation_window: 'May 2026',
      timezone: 'America/New_York',
      github_url: null,
      linkedin_url: null,
      leetcode_url: null,
      portfolio_url: null,
      other_url: null,
    },
  },
  {
    id: 'm-3',
    squad_id: SQUAD_ID,
    user_id: PRIYA_ID,
    role: 'member',
    resume_path: null,
    resume_file_name: null,
    resume_size_bytes: null,
    resume_updated_at: null,
    joined_at: '2026-01-03T00:00:00Z',
    profile: {
      id: PRIYA_ID,
      display_name: 'Priya Nair',
      avatar_url: null,
      bio: '',
      target_roles: [],
      graduation_window: 'Jun 2026',
      timezone: 'Europe/London',
      github_url: null,
      linkedin_url: null,
      leetcode_url: null,
      portfolio_url: null,
      other_url: null,
    },
  },
];

const baseProposal: MockProposal = {
  id: '44444444-4444-4444-8444-444444444401',
  squad_id: SQUAD_ID,
  created_by: ALEX_ID,
  title: 'Stripe Payment Ledger System Design',
  focus_topic: 'System Design',
  custom_topic: null,
  linked_job_id: null,
  interviewer_id: MAYA_ID,
  interviewee_id: ALEX_ID,
  observer_ids: [PRIYA_ID],
  duration_minutes: 60,
  meeting_link: 'https://meet.google.com/seekrs-sys-design',
  status: 'PROPOSED',
  locked_slot_id: null,
  locked_at: null,
  version: 1,
  created_at: '2026-05-01T00:00:00Z',
  updated_at: '2026-05-01T00:00:00Z',
};

const slots: MockSlot[] = [
  {
    id: '45454545-4545-4545-8545-454545454501',
    squad_id: SQUAD_ID,
    proposal_id: baseProposal.id,
    slot_order: 1,
    starts_at: '2026-05-03T16:00:00Z',
    ends_at: '2026-05-03T17:00:00Z',
    created_at: '2026-05-01T00:00:00Z',
  },
  {
    id: '45454545-4545-4545-8545-454545454502',
    squad_id: SQUAD_ID,
    proposal_id: baseProposal.id,
    slot_order: 2,
    starts_at: '2026-05-04T16:00:00Z',
    ends_at: '2026-05-04T17:00:00Z',
    created_at: '2026-05-01T00:00:00Z',
  },
];

describe('Mock Scheduler UI components', () => {
  it('renders SlotOverlapHeatmap with viewer TZ badge, quorum-ready glow, squad TZ breakdown, and toggles availability', async () => {
    const availabilities: MockSlotAvailability[] = [
      {
        id: 'av-1',
        squad_id: SQUAD_ID,
        proposal_id: baseProposal.id,
        slot_id: slots[0]!.id,
        user_id: ALEX_ID,
        status: 'AVAILABLE',
        updated_at: '2026-05-01T00:00:00Z',
      },
      {
        id: 'av-2',
        squad_id: SQUAD_ID,
        proposal_id: baseProposal.id,
        slot_id: slots[0]!.id,
        user_id: MAYA_ID,
        status: 'AVAILABLE',
        updated_at: '2026-05-01T00:00:00Z',
      },
    ];

    const onToggleAvailability = vi.fn().mockResolvedValue({
      ok: true,
      data: { slotId: slots[1]!.id, status: 'AVAILABLE' },
    });

    render(
      <TooltipProvider>
        <SlotOverlapHeatmap
          proposal={baseProposal}
          slots={slots}
          availabilities={availabilities}
          members={members}
          currentUserId={MAYA_ID}
          viewerTimeZone="America/New_York"
          onToggleAvailability={onToggleAvailability}
        />
      </TooltipProvider>,
    );

    expect(screen.getByText(/Viewer TZ: America\/New_York/)).toBeInTheDocument();
    expect(screen.getByTestId(`heatmap-slot-${slots[0]!.id}`)).toHaveAttribute(
      'data-quorum-ready',
      'true',
    );
    expect(screen.getByTestId(`heatmap-slot-${slots[1]!.id}`)).toHaveAttribute(
      'data-quorum-ready',
      'false',
    );
    expect(screen.getByText('Quorum Ready')).toBeInTheDocument();
    expect(screen.getByText('Auto-Lock Winner')).toBeInTheDocument();

    const squadTzButtons = screen.getAllByRole('button', { name: /Squad TZs/i });
    fireEvent.click(squadTzButtons[0]!);
    expect(screen.getByText('Distributed Squad Timezone Preview')).toBeInTheDocument();

    const availableButtons = screen.getAllByRole('button', { name: /^Available$/i });
    fireEvent.click(availableButtons[1]!);

    await waitFor(() => {
      expect(onToggleAvailability).toHaveBeenCalledWith({
        slotId: slots[1]!.id,
        status: 'AVAILABLE',
      });
    });
  });

  it('renders LockedSessionPanel with .ics download route, Google Calendar deep link, meeting link, and live countdown', async () => {
    const futureStart = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();
    const futureEnd = new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString();
    const futureSlot: MockSlot = {
      ...slots[0]!,
      starts_at: futureStart,
      ends_at: futureEnd,
    };

    const lockedProposal: MockProposal = {
      ...baseProposal,
      status: 'LOCKED',
      locked_slot_id: futureSlot.id,
      locked_at: '2026-05-01T12:00:00Z',
      version: 2,
    };

    render(
      <LockedSessionPanel
        proposal={lockedProposal}
        lockedSlot={futureSlot}
        members={members}
        linkedJob={{
          id: '33333333-3333-4333-8333-333333333301',
          company: 'Stripe',
          title: 'Backend SWE Intern',
          work_mode: 'Hybrid',
        }}
        viewerTimeZone="UTC"
        currentUserId={ALEX_ID}
      />,
    );

    expect(screen.getByText('Winning Locked Slot')).toBeInTheDocument();
    expect(screen.getByText('Starts In')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText(/0[23]h \d{2}m \d{2}s/)).toBeInTheDocument();
    });

    const icsLink = screen.getByRole('link', { name: /Download \.ics/i });
    expect(icsLink).toHaveAttribute('href', `/api/mocks/${lockedProposal.id}/ics`);

    const gcalLink = screen.getByRole('link', { name: /Open in Google Calendar/i });
    expect(gcalLink.getAttribute('href')).toContain('https://calendar.google.com/calendar/render?');
    expect(gcalLink.getAttribute('href')).toContain('action=TEMPLATE');

    const meetLink = screen.getByRole('link', { name: /Join Meeting/i });
    expect(meetLink).toHaveAttribute('href', 'https://meet.google.com/seekrs-sys-design');
  });

  it('renders MockRubricPad scorecards and submits structured rubric payload', async () => {
    const existingRubric: MockRubric = {
      id: 'rubric-1',
      squad_id: SQUAD_ID,
      proposal_id: baseProposal.id,
      author_id: ALEX_ID,
      problem_solving_score: 5,
      communication_score: 4,
      code_quality_score: 4,
      technical_depth_score: 5,
      overall_recommendation: 'Strong Hire',
      strengths: 'Strong ledger invariants.',
      areas_to_improve: 'State SLA assumptions earlier.',
      notes: 'Solid pacing.',
      created_at: '2026-05-03T18:00:00Z',
      updated_at: '2026-05-03T18:00:00Z',
    };

    const onSubmitRubric = vi.fn().mockResolvedValue({
      ok: true,
      data: { rubricId: 'rubric-2', status: 'COMPLETED' },
    });

    const lockedProposal: MockProposal = {
      ...baseProposal,
      status: 'LOCKED',
      locked_slot_id: slots[0]!.id,
      locked_at: '2026-05-01T12:00:00Z',
    };

    render(
      <MockRubricPad
        squadId={SQUAD_ID}
        proposal={lockedProposal}
        rubrics={[existingRubric]}
        members={members}
        currentUserId={MAYA_ID}
        onSubmitRubric={onSubmitRubric}
      />,
    );

    expect(within(screen.getByTestId('rubric-card-rubric-1')).getByText('Strong Hire')).toBeInTheDocument();
    expect(screen.getByText('Strong ledger invariants.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Strengths'), {
      target: { value: 'Clear architecture diagrams' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Rubric' }));

    await waitFor(() => {
      expect(onSubmitRubric).toHaveBeenCalledWith(
        expect.objectContaining({
          squadId: SQUAD_ID,
          proposalId: lockedProposal.id,
          problemSolvingScore: 4,
          communicationScore: 4,
          codeQualityScore: 4,
          technicalDepthScore: 4,
          overallRecommendation: 'Hire',
          strengths: 'Clear architecture diagrams',
          markCompleted: true,
        }),
      );
    });
  });

  it('validates ProposeMockModal custom topic & submits valid UTC slots', async () => {
    const onSubmitProposal = vi.fn().mockResolvedValue({
      ok: true,
      data: { proposalId: '99999999-9999-4999-8999-999999999901' },
    });

    render(
      <ProposeMockModal
        open={true}
        onOpenChange={() => {}}
        squadId={SQUAD_ID}
        currentUserId={ALEX_ID}
        members={members}
        jobs={[
          {
            id: '33333333-3333-4333-8333-333333333301',
            company: 'Stripe',
            title: 'Backend SWE Intern',
            work_mode: 'Hybrid',
          },
        ]}
        viewerTimeZone="America/Los_Angeles"
        onSubmitProposal={onSubmitProposal}
      />,
    );

    fireEvent.change(screen.getByLabelText('Session Title'), {
      target: { value: 'Distributed Rate Limiter Mock' },
    });
    fireEvent.click(screen.getByRole('button', { name: /60m/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Create Proposal' }));

    await waitFor(() => {
      expect(onSubmitProposal).toHaveBeenCalledTimes(1);
    });

    const submitted = onSubmitProposal.mock.calls[0]![0];
    expect(submitted.title).toBe('Distributed Rate Limiter Mock');
    expect(submitted.durationMinutes).toBe(60);
    expect(submitted.slots).toHaveLength(2);
    expect(submitted.interviewerId).not.toBe(submitted.intervieweeId);
  });

  it('renders EditSlotsModal reset warning and submits updated slots', async () => {
    const onUpdateSlotsAction = vi.fn().mockResolvedValue({
      ok: true,
      data: { ...baseProposal, version: 2 },
    });

    render(
      <EditSlotsModal
        open={true}
        onOpenChange={() => {}}
        proposalId={baseProposal.id}
        proposalTitle={baseProposal.title}
        durationMinutes={60}
        existingSlots={slots}
        viewerTimeZone="UTC"
        onUpdateSlotsAction={onUpdateSlotsAction}
      />,
    );

    expect(screen.getByText(/Reset Warning:/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save & Reset Approvals' }));

    await waitFor(() => {
      expect(onUpdateSlotsAction).toHaveBeenCalledWith(
        expect.objectContaining({
          proposalId: baseProposal.id,
          slots: expect.arrayContaining([
            expect.objectContaining({
              startsAt: expect.any(String),
              endsAt: expect.any(String),
            }),
          ]),
        }),
      );
    });
  });

  it('renders MockProposalCard Approve and Decline / Request Changes flows', async () => {
    const mockedCastDecision = vi.mocked(castMockDecision);
    mockedCastDecision.mockResolvedValue({
      ok: true,
      data: { ...baseProposal, status: 'CHANGES_REQUESTED' },
    });

    render(
      <TooltipProvider>
        <MockProposalCard
          bundle={{
            proposal: baseProposal,
            slots,
            availabilities: [],
            approvals: [],
            rubrics: [],
            linkedJob: null,
          }}
          members={members}
          currentUserId={MAYA_ID}
          viewerTimeZone="America/New_York"
        />
      </TooltipProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /^Approve$/i }));
    await waitFor(() => {
      expect(mockedCastDecision).toHaveBeenCalledWith({
        proposalId: baseProposal.id,
        decision: 'APPROVE',
        comment: null,
      });
    });

    fireEvent.click(screen.getByRole('button', { name: /Decline \/ Request Changes/i }));
    fireEvent.change(
      screen.getByPlaceholderText(/Explain why these times don't work/i),
      { target: { value: 'Need morning PST slots instead' } },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Decline' }));

    await waitFor(() => {
      expect(mockedCastDecision).toHaveBeenCalledWith({
        proposalId: baseProposal.id,
        decision: 'DECLINE',
        comment: 'Need morning PST slots instead',
      });
    });
  });

  it('renders MocksWorkspaceClient empty state, viewer TZ badge, and opens modal when initialAction is new', () => {
    render(
      <TooltipProvider>
        <MocksWorkspaceClient
          initialData={{
            squadId: SQUAD_ID,
            squadName: 'Seekrs Alpha',
            currentUserId: ALEX_ID,
            members,
            jobs: [],
            proposals: [],
          }}
          initialAction="new"
          initialViewerTimeZone="America/Los_Angeles"
        />
      </TooltipProvider>,
    );

    expect(screen.getByText('No mock interviews proposed yet')).toBeInTheDocument();
    expect(screen.getByText('America/Los_Angeles')).toBeInTheDocument();
    expect(screen.getByText('Propose Mock Interview')).toBeInTheDocument();
  });
});
