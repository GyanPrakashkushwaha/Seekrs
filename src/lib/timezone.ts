import type { MockAvailabilityStatus, MockSlot, MockSlotAvailability } from '@/types/domain';

export interface FormattedSlotRange {
  dateLabel: string;
  timeRangeLabel: string;
  tzLabel: string;
  fullLabel: string;
  isoStart: string;
  isoEnd: string;
}

export interface SquadParticipantTimezoneInput {
  userId: string;
  displayName: string;
  role: 'Interviewer' | 'Interviewee' | 'Observer';
  timezone: string;
}

export interface SquadTimezoneSlotPreview {
  userId: string;
  displayName: string;
  role: 'Interviewer' | 'Interviewee' | 'Observer';
  timezone: string;
  dateLabel: string;
  timeRangeLabel: string;
  tzLabel: string;
  fullLabel: string;
}

export interface SlotOverlapSummary {
  slotId: string;
  availableCount: number;
  totalRequired: number;
  overlapRatio: number;
  isQuorumReady: boolean;
  participantStatuses: Record<string, MockAvailabilityStatus | 'PENDING'>;
}

export interface CountdownParts {
  isPast: boolean;
  totalMs: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  formatted: string;
}

export function isValidTimeZone(timeZone: string): boolean {
  if (!timeZone || typeof timeZone !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

export function normalizeTimeZone(timeZone: string | null | undefined, fallback = 'UTC'): string {
  if (timeZone && isValidTimeZone(timeZone)) {
    return timeZone;
  }
  return isValidTimeZone(fallback) ? fallback : 'UTC';
}

export function getViewerTimeZone(): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return normalizeTimeZone(resolved, 'UTC');
  } catch {
    return 'UTC';
  }
}

function toValidDate(value: string | Date): Date {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid date value: ${String(value)}`);
  }
  return date;
}

export function formatTimeZoneOffsetLabel(value: string | Date, timeZone: string): string {
  const date = toValidDate(value);
  const safeTz = normalizeTimeZone(timeZone, 'UTC');
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    timeZoneName: 'short',
  }).formatToParts(date);
  const tzPart = parts.find((part) => part.type === 'timeZoneName')?.value;
  return tzPart ?? safeTz;
}

export function formatSlotInTimeZone(
  startsAt: string | Date,
  endsAt: string | Date,
  timeZone: string,
): FormattedSlotRange {
  const startDate = toValidDate(startsAt);
  const endDate = toValidDate(endsAt);
  const safeTz = normalizeTimeZone(timeZone, 'UTC');

  const dateLabel = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(startDate);

  const timeFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    hour: 'numeric',
    minute: '2-digit',
  });

  const startTime = timeFormatter.format(startDate);
  const endTime = timeFormatter.format(endDate);
  const tzLabel = formatTimeZoneOffsetLabel(startDate, safeTz);
  const timeRangeLabel = `${startTime} – ${endTime}`;

  return {
    dateLabel,
    timeRangeLabel,
    tzLabel,
    fullLabel: `${dateLabel} · ${timeRangeLabel} ${tzLabel}`,
    isoStart: startDate.toISOString(),
    isoEnd: endDate.toISOString(),
  };
}

export function formatUtcDateTimeCompact(value: string | Date): string {
  const date = toValidDate(value);
  const formatted = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
  return `${formatted} UTC`;
}

export function localDateTimeInputToUtcIso(localDateTimeValue: string): string | null {
  if (!localDateTimeValue || typeof localDateTimeValue !== 'string') return null;
  const parsed = new Date(localDateTimeValue);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

export function utcIsoToLocalDateTimeInput(isoValue: string | Date): string {
  const date = toValidDate(isoValue);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

export function buildSquadTimezoneBreakdown(
  startsAt: string | Date,
  endsAt: string | Date,
  participants: SquadParticipantTimezoneInput[],
): SquadTimezoneSlotPreview[] {
  return participants.map((participant) => {
    const safeTz = normalizeTimeZone(participant.timezone, 'UTC');
    const formatted = formatSlotInTimeZone(startsAt, endsAt, safeTz);
    return {
      userId: participant.userId,
      displayName: participant.displayName,
      role: participant.role,
      timezone: safeTz,
      dateLabel: formatted.dateLabel,
      timeRangeLabel: formatted.timeRangeLabel,
      tzLabel: formatted.tzLabel,
      fullLabel: formatted.fullLabel,
    };
  });
}

export function computeSlotOverlap(
  slotId: string,
  requiredUserIds: readonly string[],
  availabilities: ReadonlyArray<Pick<MockSlotAvailability, 'slot_id' | 'user_id' | 'status'>>,
  observerUserIds: readonly string[] = [],
): SlotOverlapSummary {
  const slotAvailabilities = availabilities.filter((a) => a.slot_id === slotId);
  const statusByUser = new Map<string, MockAvailabilityStatus>();
  for (const row of slotAvailabilities) {
    statusByUser.set(row.user_id, row.status);
  }

  const participantStatuses: Record<string, MockAvailabilityStatus | 'PENDING'> = {};
  let availableCount = 0;

  for (const userId of requiredUserIds) {
    const status = statusByUser.get(userId) ?? 'PENDING';
    participantStatuses[userId] = status;
    if (status === 'AVAILABLE') {
      availableCount += 1;
    }
  }

  for (const observerId of observerUserIds) {
    if (!(observerId in participantStatuses)) {
      participantStatuses[observerId] = statusByUser.get(observerId) ?? 'PENDING';
    }
  }

  const totalRequired = requiredUserIds.length;
  const overlapRatio = totalRequired > 0 ? availableCount / totalRequired : 0;
  const isQuorumReady = totalRequired > 0 && availableCount === totalRequired;

  return {
    slotId,
    availableCount,
    totalRequired,
    overlapRatio,
    isQuorumReady,
    participantStatuses,
  };
}

export function selectWinningSlot<
  TSlot extends Pick<MockSlot, 'id' | 'slot_order' | 'starts_at'>,
>(
  slots: readonly TSlot[],
  requiredUserIds: readonly string[],
  availabilities: ReadonlyArray<Pick<MockSlotAvailability, 'slot_id' | 'user_id' | 'status'>>,
): TSlot | null {
  const quorumSlots = slots.filter(
    (slot) => computeSlotOverlap(slot.id, requiredUserIds, availabilities).isQuorumReady,
  );

  if (quorumSlots.length === 0) {
    return null;
  }

  const sorted = [...quorumSlots].sort((a, b) => {
    const startDiff = Date.parse(a.starts_at) - Date.parse(b.starts_at);
    if (startDiff !== 0) return startDiff;
    if (a.slot_order !== b.slot_order) return a.slot_order - b.slot_order;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return sorted[0] ?? null;
}

export function formatCountdownParts(targetIso: string | Date, nowMs = Date.now()): CountdownParts {
  const target = toValidDate(targetIso);
  const diffMs = target.getTime() - nowMs;

  if (diffMs <= 0) {
    return {
      isPast: true,
      totalMs: 0,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      formatted: '00h 00m 00s',
    };
  }

  const totalSeconds = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');

  const formatted = days > 0 ? `${days}d ${hh}h ${mm}m ${ss}s` : `${hh}h ${mm}m ${ss}s`;

  return {
    isPast: false,
    totalMs: diffMs,
    days,
    hours,
    minutes,
    seconds,
    formatted,
  };
}
