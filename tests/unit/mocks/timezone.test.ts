import { describe, expect, it } from 'vitest';
import {
  buildSquadTimezoneBreakdown,
  computeSlotOverlap,
  formatCountdownParts,
  formatSlotInTimeZone,
  getViewerTimeZone,
  isValidTimeZone,
  normalizeTimeZone,
  selectWinningSlot,
} from '@/lib/timezone';

describe('timezone utilities, overlap quorum & deterministic winner selection', () => {
  it('validates and normalizes IANA timezone strings with UTC fallback', () => {
    expect(isValidTimeZone('America/Los_Angeles')).toBe(true);
    expect(isValidTimeZone('Europe/London')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
    expect(normalizeTimeZone('Mars/Olympus', 'UTC')).toBe('UTC');
    expect(isValidTimeZone(getViewerTimeZone())).toBe(true);
  });

  it('formats UTC slots into target local timezones with short offset labels', () => {
    // 2026-05-01T16:00:00Z -> 09:00 AM PDT in Los Angeles, 5:00 PM BST/GMT+1 in London
    const la = formatSlotInTimeZone(
      '2026-05-01T16:00:00Z',
      '2026-05-01T17:00:00Z',
      'America/Los_Angeles',
    );
    expect(la.timeRangeLabel).toContain('9:00');
    expect(la.tzLabel).toMatch(/PDT|GMT-7/);
    expect(la.fullLabel).toContain(la.tzLabel);

    const utc = formatSlotInTimeZone('2026-05-01T16:00:00Z', '2026-05-01T17:00:00Z', 'UTC');
    expect(utc.tzLabel).toBe('UTC');
    expect(utc.timeRangeLabel).toContain('4:00');
  });

  it('builds distributed squad timezone breakdown across participants', () => {
    const breakdown = buildSquadTimezoneBreakdown(
      '2026-05-01T16:00:00Z',
      '2026-05-01T17:00:00Z',
      [
        {
          userId: 'u1',
          displayName: 'Alex Chen',
          role: 'Interviewee',
          timezone: 'America/Los_Angeles',
        },
        {
          userId: 'u2',
          displayName: 'Maya Patel',
          role: 'Interviewer',
          timezone: 'America/New_York',
        },
        {
          userId: 'u3',
          displayName: 'Priya Nair',
          role: 'Observer',
          timezone: 'Invalid/Zone',
        },
      ],
    );

    expect(breakdown).toHaveLength(3);
    expect(breakdown[0]!.timezone).toBe('America/Los_Angeles');
    expect(breakdown[1]!.timezone).toBe('America/New_York');
    expect(breakdown[2]!.timezone).toBe('UTC');
    expect(breakdown[0]!.timeRangeLabel).not.toBe(breakdown[1]!.timeRangeLabel);
  });

  it('computes per-slot overlap ratio and requires 100% of required participants for quorum', () => {
    const required = ['interviewer-1', 'interviewee-1'];
    const observers = ['observer-1'];
    const availabilities = [
      { slot_id: 's1', user_id: 'interviewer-1', status: 'AVAILABLE' as const },
      { slot_id: 's1', user_id: 'observer-1', status: 'AVAILABLE' as const },
      { slot_id: 's2', user_id: 'interviewer-1', status: 'AVAILABLE' as const },
      { slot_id: 's2', user_id: 'interviewee-1', status: 'UNAVAILABLE' as const },
      { slot_id: 's3', user_id: 'interviewer-1', status: 'AVAILABLE' as const },
      { slot_id: 's3', user_id: 'interviewee-1', status: 'AVAILABLE' as const },
    ];

    const s1 = computeSlotOverlap('s1', required, availabilities, observers);
    expect(s1.availableCount).toBe(1);
    expect(s1.overlapRatio).toBe(0.5);
    expect(s1.isQuorumReady).toBe(false);
    expect(s1.participantStatuses['interviewee-1']).toBe('PENDING');
    expect(s1.participantStatuses['observer-1']).toBe('AVAILABLE');

    const s2 = computeSlotOverlap('s2', required, availabilities, observers);
    expect(s2.isQuorumReady).toBe(false);
    expect(s2.overlapRatio).toBe(0.5);

    // Observer is pending on s3, but both required participants are available -> quorum ready!
    const s3 = computeSlotOverlap('s3', required, availabilities, observers);
    expect(s3.isQuorumReady).toBe(true);
    expect(s3.overlapRatio).toBe(1);
  });

  it('selects deterministic winning slot ordered by starts_at ASC, slot_order ASC, id ASC', () => {
    const required = ['u1', 'u2'];
    const slots = [
      { id: 'slot-c', slot_order: 2, starts_at: '2026-05-03T16:00:00Z' },
      { id: 'slot-b', slot_order: 2, starts_at: '2026-05-02T16:00:00Z' },
      { id: 'slot-a', slot_order: 1, starts_at: '2026-05-02T16:00:00Z' },
    ];

    // Both slot-a and slot-b share earliest starts_at; slot_order 1 wins over slot_order 2
    const winner = selectWinningSlot(slots, required, [
      { slot_id: 'slot-c', user_id: 'u1', status: 'AVAILABLE' },
      { slot_id: 'slot-c', user_id: 'u2', status: 'AVAILABLE' },
      { slot_id: 'slot-b', user_id: 'u1', status: 'AVAILABLE' },
      { slot_id: 'slot-b', user_id: 'u2', status: 'AVAILABLE' },
      { slot_id: 'slot-a', user_id: 'u1', status: 'AVAILABLE' },
      { slot_id: 'slot-a', user_id: 'u2', status: 'AVAILABLE' },
    ]);
    expect(winner?.id).toBe('slot-a');

    // If same starts_at and slot_order, lexicographical id ASC breaks the tie
    const tieWinner = selectWinningSlot(
      [
        { id: 'bbbb', slot_order: 1, starts_at: '2026-05-02T16:00:00Z' },
        { id: 'aaaa', slot_order: 1, starts_at: '2026-05-02T16:00:00Z' },
      ],
      required,
      [
        { slot_id: 'bbbb', user_id: 'u1', status: 'AVAILABLE' },
        { slot_id: 'bbbb', user_id: 'u2', status: 'AVAILABLE' },
        { slot_id: 'aaaa', user_id: 'u1', status: 'AVAILABLE' },
        { slot_id: 'aaaa', user_id: 'u2', status: 'AVAILABLE' },
      ],
    );
    expect(tieWinner?.id).toBe('aaaa');

    // No quorum slot -> null
    expect(
      selectWinningSlot(slots, required, [{ slot_id: 'slot-a', user_id: 'u1', status: 'AVAILABLE' }]),
    ).toBeNull();
  });

  it('computes countdown parts cleanly for future and past dates', () => {
    const now = Date.parse('2026-05-01T12:00:00Z');
    const future = formatCountdownParts('2026-05-02T14:05:09Z', now);
    expect(future.isPast).toBe(false);
    expect(future.days).toBe(1);
    expect(future.hours).toBe(2);
    expect(future.minutes).toBe(5);
    expect(future.seconds).toBe(9);
    expect(future.formatted).toBe('1d 02h 05m 09s');

    const past = formatCountdownParts('2026-05-01T11:59:59Z', now);
    expect(past.isPast).toBe(true);
    expect(past.formatted).toBe('00h 00m 00s');
  });
});
