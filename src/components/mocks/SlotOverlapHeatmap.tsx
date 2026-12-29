'use client';

import { useMemo, useState } from 'react';
import { Check, Clock, Globe, Sparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { toggleMockSlotAvailability } from '@/lib/actions/mocks';
import {
  buildSquadTimezoneBreakdown,
  computeSlotOverlap,
  formatSlotInTimeZone,
  formatUtcDateTimeCompact,
  selectWinningSlot,
  type SquadParticipantTimezoneInput,
} from '@/lib/timezone';
import { cn } from '@/lib/utils';
import type {
  ActionResult,
  MockAvailabilityStatus,
  MockProposal,
  MockSlot,
  MockSlotAvailability,
  SquadMemberWithProfile,
} from '@/types/domain';

export interface SlotOverlapHeatmapProps {
  proposal: MockProposal;
  slots: MockSlot[];
  availabilities: MockSlotAvailability[];
  members: SquadMemberWithProfile[];
  currentUserId: string;
  viewerTimeZone: string;
  onToggleAvailability?: (input: {
    slotId: string;
    status: MockAvailabilityStatus;
  }) => Promise<ActionResult<{ slotId: string; status: MockAvailabilityStatus }>>;
}

export function SlotOverlapHeatmap({
  proposal,
  slots,
  availabilities,
  members,
  currentUserId,
  viewerTimeZone,
  onToggleAvailability = toggleMockSlotAvailability,
}: SlotOverlapHeatmapProps) {
  const [pendingSlotId, setPendingSlotId] = useState<string | null>(null);
  const [expandedTzSlotId, setExpandedTzSlotId] = useState<string | null>(null);

  const memberById = useMemo(() => {
    const map = new Map<string, SquadMemberWithProfile>();
    for (const member of members) {
      map.set(member.user_id, member);
    }
    return map;
  }, [members]);

  const requiredUserIds = useMemo(
    () => [proposal.interviewer_id, proposal.interviewee_id],
    [proposal.interviewer_id, proposal.interviewee_id],
  );

  const participantsForTz = useMemo<SquadParticipantTimezoneInput[]>(() => {
    const list: SquadParticipantTimezoneInput[] = [];
    const interviewer = memberById.get(proposal.interviewer_id);
    const interviewee = memberById.get(proposal.interviewee_id);

    list.push({
      userId: proposal.interviewer_id,
      displayName: interviewer?.profile.display_name || 'Interviewer',
      role: 'Interviewer',
      timezone: interviewer?.profile.timezone || 'UTC',
    });

    list.push({
      userId: proposal.interviewee_id,
      displayName: interviewee?.profile.display_name || 'Interviewee',
      role: 'Interviewee',
      timezone: interviewee?.profile.timezone || 'UTC',
    });

    for (const obsId of proposal.observer_ids) {
      const obs = memberById.get(obsId);
      list.push({
        userId: obsId,
        displayName: obs?.profile.display_name || 'Observer',
        role: 'Observer',
        timezone: obs?.profile.timezone || 'UTC',
      });
    }

    return list;
  }, [memberById, proposal.interviewer_id, proposal.interviewee_id, proposal.observer_ids]);

  const sortedSlots = useMemo(
    () =>
      [...slots].sort((a, b) => {
        const startDiff = Date.parse(a.starts_at) - Date.parse(b.starts_at);
        if (startDiff !== 0) return startDiff;
        if (a.slot_order !== b.slot_order) return a.slot_order - b.slot_order;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      }),
    [slots],
  );

  const winningSlot = useMemo(
    () => selectWinningSlot(sortedSlots, requiredUserIds, availabilities),
    [sortedSlots, requiredUserIds, availabilities],
  );

  const isCurrentUserParticipant =
    currentUserId === proposal.interviewer_id ||
    currentUserId === proposal.interviewee_id ||
    proposal.observer_ids.includes(currentUserId);

  const canMutateAvailability =
    isCurrentUserParticipant &&
    (proposal.status === 'PROPOSED' || proposal.status === 'CHANGES_REQUESTED');

  const handleToggle = async (slotId: string, status: MockAvailabilityStatus) => {
    setPendingSlotId(slotId);
    try {
      const result = await onToggleAvailability({ slotId, status });
      if (!result.ok) {
        toast.error(result.error ?? 'Could not update availability');
      } else {
        toast.success(status === 'AVAILABLE' ? 'Marked available' : 'Marked unavailable');
      }
    } finally {
      setPendingSlotId(null);
    }
  };

  return (
    <div className="space-y-2.5" data-testid="slot-overlap-heatmap">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">Timezone-Smart Overlap Heatmap</span>
        <span className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary px-2 py-0.5 font-mono text-[11px]">
          <Globe className="h-3 w-3 text-primary" aria-hidden="true" />
          Viewer TZ: {viewerTimeZone}
        </span>
      </div>

      <div className="space-y-2">
        {sortedSlots.map((slot) => {
          const overlap = computeSlotOverlap(
            slot.id,
            requiredUserIds,
            availabilities,
            proposal.observer_ids,
          );
          const localRange = formatSlotInTimeZone(slot.starts_at, slot.ends_at, viewerTimeZone);
          const tzBreakdown = buildSquadTimezoneBreakdown(
            slot.starts_at,
            slot.ends_at,
            participantsForTz,
          );
          const isWinner = winningSlot?.id === slot.id;
          const myStatus = overlap.participantStatuses[currentUserId] ?? 'PENDING';
          const isMutating = pendingSlotId === slot.id;
          const isExpanded = expandedTzSlotId === slot.id;

          return (
            <div
              key={slot.id}
              data-testid={`heatmap-slot-${slot.id}`}
              data-quorum-ready={overlap.isQuorumReady ? 'true' : 'false'}
              className={cn(
                'rounded-xl border p-3 transition-all',
                overlap.isQuorumReady
                  ? 'border-emerald-500/60 bg-emerald-500/5 shadow-[0_0_20px_rgba(16,185,129,0.16)]'
                  : 'border-border bg-secondary/25',
              )}
            >
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-telemetry rounded bg-secondary px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                      Slot #{slot.slot_order}
                    </span>
                    <span className="font-telemetry text-sm font-semibold text-foreground">
                      {localRange.fullLabel}
                    </span>
                    {overlap.isQuorumReady ? (
                      <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                        Quorum Ready
                      </Badge>
                    ) : null}
                    {isWinner ? (
                      <Badge
                        variant="outline"
                        className="border-emerald-500/50 text-emerald-600 dark:text-emerald-400"
                      >
                        Auto-Lock Winner
                      </Badge>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="font-telemetry">{formatUtcDateTimeCompact(slot.starts_at)}</span>
                    <span>•</span>
                    <span className="font-telemetry">
                      {overlap.availableCount}/{overlap.totalRequired} required available (
                      {Math.round(overlap.overlapRatio * 100)}%)
                    </span>

                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedTzSlotId((prev) => (prev === slot.id ? null : slot.id))
                          }
                          className="inline-flex items-center gap-1 rounded border border-border bg-background/60 px-1.5 py-0.5 text-[11px] text-foreground transition-colors hover:bg-secondary"
                        >
                          <Globe className="h-3 w-3 text-primary" aria-hidden="true" />
                          Squad TZs
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="max-w-sm p-3 text-left">
                        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide opacity-80">
                          Distributed Squad Timezones
                        </p>
                        <ul className="space-y-1 text-xs">
                          {tzBreakdown.map((entry) => (
                            <li key={`${entry.userId}-${entry.role}`} className="flex justify-between gap-3">
                              <span className="font-medium">
                                {entry.displayName} ({entry.role})
                              </span>
                              <span className="font-telemetry">{entry.fullLabel}</span>
                            </li>
                          ))}
                        </ul>
                      </TooltipContent>
                    </Tooltip>
                  </div>
                </div>

                {canMutateAvailability ? (
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant={myStatus === 'AVAILABLE' ? 'default' : 'outline'}
                      className={cn(
                        myStatus === 'AVAILABLE' &&
                          'bg-emerald-600 text-white hover:bg-emerald-700',
                      )}
                      disabled={isMutating}
                      onClick={() => handleToggle(slot.id, 'AVAILABLE')}
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Available
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={myStatus === 'UNAVAILABLE' ? 'destructive' : 'outline'}
                      disabled={isMutating}
                      onClick={() => handleToggle(slot.id, 'UNAVAILABLE')}
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      Unavailable
                    </Button>
                  </div>
                ) : null}
              </div>

              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {participantsForTz.map((participant) => {
                  const status = overlap.participantStatuses[participant.userId] ?? 'PENDING';
                  return (
                    <div
                      key={`${slot.id}-${participant.userId}`}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs',
                        status === 'AVAILABLE' &&
                          'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
                        status === 'UNAVAILABLE' &&
                          'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300',
                        status === 'PENDING' &&
                          'border-border bg-background/60 text-muted-foreground',
                      )}
                    >
                      {status === 'AVAILABLE' ? (
                        <Check className="h-3 w-3" aria-hidden="true" />
                      ) : status === 'UNAVAILABLE' ? (
                        <X className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <Clock className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span className="font-medium">{participant.displayName}</span>
                      <span className="text-[10px] opacity-75">
                        {participant.role === 'Observer'
                          ? 'Obs'
                          : participant.role === 'Interviewer'
                            ? 'Int'
                            : 'Cand'}
                      </span>
                      <span className="text-[10px] font-semibold uppercase">{status}</span>
                    </div>
                  );
                })}
              </div>

              {isExpanded ? (
                <div className="mt-2.5 rounded-lg border border-border bg-background/70 p-2.5 text-xs">
                  <p className="mb-1.5 font-medium text-foreground">
                    Distributed Squad Timezone Preview
                  </p>
                  <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                    {tzBreakdown.map((entry) => (
                      <div
                        key={`expanded-${entry.userId}-${entry.role}`}
                        className="flex items-center justify-between gap-2 rounded bg-secondary/50 px-2 py-1"
                      >
                        <span className="truncate text-muted-foreground">
                          {entry.displayName} ({entry.role})
                        </span>
                        <span className="font-telemetry shrink-0 text-foreground">
                          {entry.fullLabel}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
