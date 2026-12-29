'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  CalendarCheck,
  CalendarPlus,
  CheckCircle2,
  Download,
  ExternalLink,
  Timer,
  Video,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { markMockCompleted } from '@/lib/actions/mocks';
import { buildGoogleCalendarUrl } from '@/lib/gcal';
import {
  formatCountdownParts,
  formatSlotInTimeZone,
  formatUtcDateTimeCompact,
} from '@/lib/timezone';
import type { ActionResult, MockProposal, MockProposalStatus, MockSlot, SquadMemberWithProfile } from '@/types/domain';
import type { LinkedJobOption } from './types';

export interface LockedSessionPanelProps {
  proposal: MockProposal;
  lockedSlot: MockSlot | null;
  members: SquadMemberWithProfile[];
  linkedJob: LinkedJobOption | null;
  viewerTimeZone: string;
  currentUserId: string;
  onMarkCompleted?: (proposalId: unknown) => Promise<ActionResult<{ status: MockProposalStatus }>>;
}

export function LockedSessionPanel({
  proposal,
  lockedSlot,
  members,
  linkedJob,
  viewerTimeZone,
  currentUserId,
  onMarkCompleted = markMockCompleted,
}: LockedSessionPanelProps) {
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [completing, setCompleting] = useState(false);

  useEffect(() => {
    if (!lockedSlot || proposal.status !== 'LOCKED') return;
    const initTimer = setTimeout(() => {
      setNowMs(Date.now());
    }, 0);
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      clearTimeout(initTimer);
      clearInterval(interval);
    };
  }, [lockedSlot, proposal.status]);

  const memberNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) {
      map.set(m.user_id, m.profile.display_name || 'Squad Member');
    }
    return map;
  }, [members]);

  if (!lockedSlot) {
    return null;
  }

  const localRange = formatSlotInTimeZone(lockedSlot.starts_at, lockedSlot.ends_at, viewerTimeZone);
  const countdown = nowMs !== null ? formatCountdownParts(lockedSlot.starts_at, nowMs) : null;
  const endPassed = nowMs !== null ? Date.parse(lockedSlot.ends_at) <= nowMs : false;

  const topicLabel =
    proposal.focus_topic === 'Custom' && proposal.custom_topic
      ? proposal.custom_topic
      : proposal.focus_topic;

  const gcalDetails = [
    `Topic: ${topicLabel} (${proposal.duration_minutes}m)`,
    `Interviewer: ${memberNameById.get(proposal.interviewer_id) ?? 'Squad Member'}`,
    `Interviewee: ${memberNameById.get(proposal.interviewee_id) ?? 'Squad Member'}`,
    linkedJob ? `Linked Job: ${linkedJob.company} — ${linkedJob.title}` : null,
    proposal.meeting_link ? `Meeting Link: ${proposal.meeting_link}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const gcalUrl = buildGoogleCalendarUrl({
    title: `Seekrs Mock: ${proposal.title}`,
    startsAt: lockedSlot.starts_at,
    endsAt: lockedSlot.ends_at,
    details: gcalDetails,
    location: proposal.meeting_link ?? 'Seekrs War Room',
  });

  const canComplete =
    proposal.status === 'LOCKED' &&
    (currentUserId === proposal.created_by ||
      currentUserId === proposal.interviewer_id ||
      currentUserId === proposal.interviewee_id);

  const handleComplete = async () => {
    setCompleting(true);
    try {
      const result = await onMarkCompleted(proposal.id);
      if (!result.ok) {
        toast.error(result.error ?? 'Failed to mark session completed');
      } else {
        toast.success('Mock session marked as Completed');
      }
    } finally {
      setCompleting(false);
    }
  };

  return (
    <div
      data-testid="locked-session-panel"
      className="rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-4"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">
              <CalendarCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Winning Locked Slot
            </Badge>
            <span className="font-telemetry text-xs text-muted-foreground">
              Slot #{lockedSlot.slot_order} · v{proposal.version}
            </span>
          </div>

          <p className="font-telemetry text-base font-semibold text-foreground">
            {localRange.fullLabel}
          </p>
          <p className="font-telemetry text-xs text-muted-foreground">
            {formatUtcDateTimeCompact(lockedSlot.starts_at)} —{' '}
            {formatUtcDateTimeCompact(lockedSlot.ends_at)}
          </p>
        </div>

        <div className="flex flex-col items-start gap-1 rounded-lg border border-border bg-background/80 px-3 py-2 sm:items-end">
          <span className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            <Timer className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            {proposal.status === 'COMPLETED'
              ? 'Session Status'
              : !countdown
                ? 'Starts In'
                : countdown.isPast
                  ? endPassed
                    ? 'Window Elapsed'
                    : 'In Progress'
                  : 'Starts In'}
          </span>
          <span className="font-telemetry text-base font-semibold text-foreground">
            {proposal.status === 'COMPLETED'
              ? 'Completed'
              : !countdown
                ? '--h --m --s'
                : countdown.isPast
                  ? endPassed
                    ? 'Ready for Rubric'
                    : 'Live Now'
                  : countdown.formatted}
          </span>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button asChild size="sm" variant="outline">
          <a href={`/api/mocks/${proposal.id}/ics`} download={`seekrs-mock-${proposal.id}.ics`}>
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Download .ics
          </a>
        </Button>

        <Button asChild size="sm" variant="outline">
          <a href={gcalUrl} target="_blank" rel="noopener noreferrer">
            <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
            Open in Google Calendar
            <ExternalLink className="h-3 w-3 opacity-70" aria-hidden="true" />
          </a>
        </Button>

        {proposal.meeting_link ? (
          <Button asChild size="sm" variant="default">
            <a href={proposal.meeting_link} target="_blank" rel="noopener noreferrer">
              <Video className="h-3.5 w-3.5" aria-hidden="true" />
              Join Meeting
              <ExternalLink className="h-3 w-3 opacity-70" aria-hidden="true" />
            </a>
          </Button>
        ) : null}

        {canComplete ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={completing}
            onClick={handleComplete}
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            {completing ? 'Completing...' : 'Mark Completed'}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
