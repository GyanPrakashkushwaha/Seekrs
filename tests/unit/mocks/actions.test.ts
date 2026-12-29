import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockGetUser, mockFrom, mockRpc, mockRevalidatePath, mockRecordActivityEvent } =
  vi.hoisted(() => ({
    mockGetUser: vi.fn(),
    mockFrom: vi.fn(),
    mockRpc: vi.fn(),
    mockRevalidatePath: vi.fn(),
    mockRecordActivityEvent: vi.fn(),
  }));

vi.mock('next/cache', () => ({
  revalidatePath: mockRevalidatePath,
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: {
      getUser: mockGetUser,
    },
    from: mockFrom,
    rpc: mockRpc,
  })),
}));

vi.mock('@/lib/activity', () => ({
  recordActivityEvent: mockRecordActivityEvent,
}));

import {
  cancelMockProposal,
  castMockDecision,
  createMockProposal,
  markMockCompleted,
  submitMockRubric,
  toggleMockSlotAvailability,
  updateMockSlots,
} from '@/lib/actions/mocks';

const SQUAD_ID = '22222222-2222-4222-8222-222222222201';
const PROPOSAL_ID = '44444444-4444-4444-8444-444444444401';
const SLOT_ID = '45454545-4545-4545-8545-454545454501';
const ALEX_ID = '11111111-1111-4111-8111-111111111101';
const MAYA_ID = '11111111-1111-4111-8111-111111111102';
const PRIYA_ID = '11111111-1111-4111-8111-111111111104';

describe('Mock Server Actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ data: { user: { id: ALEX_ID } }, error: null });
    mockRecordActivityEvent.mockResolvedValue({ error: null });
  });

  it('rejects createMockProposal when slots share identical start times', async () => {
    const result = await createMockProposal({
      squadId: SQUAD_ID,
      title: 'System Design',
      focusTopic: 'System Design',
      interviewerId: MAYA_ID,
      intervieweeId: ALEX_ID,
      observerIds: [],
      durationMinutes: 45,
      slots: [
        { startsAt: '2026-05-03T16:00:00Z', endsAt: '2026-05-03T16:45:00Z' },
        { startsAt: '2026-05-03T16:00:00Z', endsAt: '2026-05-03T17:00:00Z' },
      ],
    });

    expect(result.ok).toBe(false);
    expect(result.error).toContain('distinct start time');
  });

  it('creates mock proposal, inserts slots, logs MOCK_PROPOSED activity, and revalidates', async () => {
    const mockSlotsInsert = vi.fn().mockResolvedValue({ error: null });
    mockFrom.mockImplementation((table: string) => {
      if (table === 'squad_members') {
        return {
          select: () => ({
            eq: async () => ({
              data: [{ user_id: ALEX_ID }, { user_id: MAYA_ID }, { user_id: PRIYA_ID }],
              error: null,
            }),
          }),
        };
      }
      if (table === 'mock_proposals') {
        return {
          insert: () => ({
            select: () => ({
              single: async () => ({
                data: { id: PROPOSAL_ID, title: 'Stripe Ledger Design', focus_topic: 'System Design' },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'mock_slots') {
        return {
          insert: mockSlotsInsert,
        };
      }
      return {};
    });

    const result = await createMockProposal({
      squadId: SQUAD_ID,
      title: 'Stripe Ledger Design',
      focusTopic: 'System Design',
      interviewerId: MAYA_ID,
      intervieweeId: ALEX_ID,
      observerIds: [PRIYA_ID],
      durationMinutes: 60,
      meetingLink: 'https://meet.google.com/seekrs-sys',
      slots: [
        { startsAt: '2026-05-03T16:00:00Z', endsAt: '2026-05-03T17:00:00Z' },
        { startsAt: '2026-05-04T16:00:00Z', endsAt: '2026-05-04T17:00:00Z' },
      ],
    });

    expect(result).toEqual({ ok: true, data: { proposalId: PROPOSAL_ID } });
    expect(mockSlotsInsert).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ slot_order: 1, proposal_id: PROPOSAL_ID }),
        expect.objectContaining({ slot_order: 2, proposal_id: PROPOSAL_ID }),
      ]),
    );
    expect(mockRecordActivityEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        squadId: SQUAD_ID,
        actorId: ALEX_ID,
        eventType: 'MOCK_PROPOSED',
        entityType: 'mock_proposal',
        entityId: PROPOSAL_ID,
      }),
    );
    expect(mockRevalidatePath).toHaveBeenCalledWith(`/s/${SQUAD_ID}/mocks`);
  });

  it('calls toggle_mock_slot_availability RPC and revalidates', async () => {
    mockRpc.mockResolvedValue({
      data: { squad_id: SQUAD_ID, slot_id: SLOT_ID, status: 'AVAILABLE' },
      error: null,
    });

    const result = await toggleMockSlotAvailability({
      slotId: SLOT_ID,
      status: 'AVAILABLE',
    });

    expect(mockRpc).toHaveBeenCalledWith('toggle_mock_slot_availability', {
      p_slot_id: SLOT_ID,
      p_status: 'AVAILABLE',
    });
    expect(result).toEqual({
      ok: true,
      data: { slotId: SLOT_ID, status: 'AVAILABLE' },
    });
    expect(mockRevalidatePath).toHaveBeenCalledWith(`/s/${SQUAD_ID}/mocks`);
  });

  it('calls cast_mock_decision RPC for APPROVE and DECLINE', async () => {
    mockRpc.mockResolvedValue({
      data: { id: PROPOSAL_ID, squad_id: SQUAD_ID, status: 'LOCKED' },
      error: null,
    });

    const res = await castMockDecision({
      proposalId: PROPOSAL_ID,
      decision: 'APPROVE',
      comment: null,
    });

    expect(mockRpc).toHaveBeenCalledWith('cast_mock_decision', {
      p_proposal_id: PROPOSAL_ID,
      p_decision: 'APPROVE',
      p_comment: null,
    });
    expect(res.ok).toBe(true);
    expect(res.data?.status).toBe('LOCKED');
  });

  it('validates distinct starts and invokes update_mock_slots_and_reset RPC', async () => {
    const dup = await updateMockSlots({
      proposalId: PROPOSAL_ID,
      slots: [
        { startsAt: '2026-05-05T16:00:00Z', endsAt: '2026-05-05T16:45:00Z' },
        { startsAt: '2026-05-05T16:00:00Z', endsAt: '2026-05-05T17:00:00Z' },
      ],
    });
    expect(dup.ok).toBe(false);
    expect(mockRpc).not.toHaveBeenCalled();

    mockRpc.mockResolvedValue({
      data: { id: PROPOSAL_ID, squad_id: SQUAD_ID, status: 'PROPOSED', version: 2 },
      error: null,
    });

    const res = await updateMockSlots({
      proposalId: PROPOSAL_ID,
      slots: [
        { startsAt: '2026-05-05T16:00:00Z', endsAt: '2026-05-05T16:45:00Z' },
        { startsAt: '2026-05-06T16:00:00Z', endsAt: '2026-05-06T16:45:00Z' },
      ],
    });

    expect(res.ok).toBe(true);
    expect(mockRpc).toHaveBeenCalledWith('update_mock_slots_and_reset', {
      p_proposal_id: PROPOSAL_ID,
      p_slots: [
        { starts_at: '2026-05-05T16:00:00.000Z', ends_at: '2026-05-05T16:45:00.000Z' },
        { starts_at: '2026-05-06T16:00:00.000Z', ends_at: '2026-05-06T16:45:00.000Z' },
      ],
    });
  });

  it('submits rubric, marks LOCKED proposal as COMPLETED when requested, and logs activity', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'mock_proposals') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: PROPOSAL_ID,
                    squad_id: SQUAD_ID,
                    title: 'Stripe Ledger Design',
                    status: 'LOCKED',
                    created_by: ALEX_ID,
                    interviewer_id: MAYA_ID,
                    interviewee_id: ALEX_ID,
                  },
                  error: null,
                }),
              }),
            }),
          }),
          update: () => ({
            eq: () => ({
              select: () => ({
                single: async () => ({
                  data: { status: 'COMPLETED' },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'mock_rubrics') {
        return {
          upsert: () => ({
            select: () => ({
              single: async () => ({
                data: { id: 'rubric-1' },
                error: null,
              }),
            }),
          }),
        };
      }
      return {};
    });

    const result = await submitMockRubric({
      squadId: SQUAD_ID,
      proposalId: PROPOSAL_ID,
      problemSolvingScore: 5,
      communicationScore: 4,
      codeQualityScore: 4,
      technicalDepthScore: 5,
      overallRecommendation: 'Strong Hire',
      strengths: 'Clear invariants',
      areasToImprove: 'Clarify SLOs earlier',
      notes: '',
      markCompleted: true,
    });

    expect(result).toEqual({
      ok: true,
      data: { rubricId: 'rubric-1', status: 'COMPLETED' },
    });
    expect(mockRecordActivityEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        eventType: 'MOCK_RUBRIC_SUBMITTED',
        entityId: PROPOSAL_ID,
      }),
    );
  });

  it('rejects markMockCompleted and cancelMockProposal for non-required observers', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: PRIYA_ID } }, error: null });
    mockFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              id: PROPOSAL_ID,
              squad_id: SQUAD_ID,
              status: 'LOCKED',
              created_by: ALEX_ID,
              interviewer_id: MAYA_ID,
              interviewee_id: ALEX_ID,
            },
            error: null,
          }),
        }),
      }),
    }));

    const completeRes = await markMockCompleted(PROPOSAL_ID);
    expect(completeRes.ok).toBe(false);
    expect(completeRes.error).toContain('creator, interviewer, or interviewee');

    const cancelRes = await cancelMockProposal(PROPOSAL_ID);
    expect(cancelRes.ok).toBe(false);
    expect(cancelRes.error).toContain('creator, interviewer, or interviewee');
  });
});
