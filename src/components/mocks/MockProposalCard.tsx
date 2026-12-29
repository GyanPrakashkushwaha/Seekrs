'use client';

import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Briefcase,
  CalendarCog,
  CheckCircle2,
  Clock,
  MessageSquare,
  ThumbsDown,
  ThumbsUp,
  Users,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { cancelMockProposal, castMockDecision } from '@/lib/actions/mocks';
import { cn, getInitials } from '@/lib/utils';
import type { MockProposalStatus, SquadMemberWithProfile } from '@/types/domain';
import { EditSlotsModal } from './EditSlotsModal';
import { LockedSessionPanel } from './LockedSessionPanel';
import { MockRubricPad } from './MockRubricPad';
import { SlotOverlapHeatmap } from './SlotOverlapHeatmap';
import type { MockProposalBundle } from './types';

export interface MockProposalCardProps {
  bundle: MockProposalBundle;
  members: SquadMemberWithProfile[];
  currentUserId: string;
  viewerTimeZone: string;
  highlighted?: boolean;
}

function statusBadgeMeta(status: MockProposalStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'PROPOSED':
      return {
        label: 'Proposed',
        className: 'border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300',
      };
    case 'CHANGES_REQUESTED':
      return {
        label: 'Changes Requested',
        className: 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300',
      };
    case 'LOCKED':
      return {
        label: 'Locked',
        className: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
      };
    case 'COMPLETED':
      return {
        label: 'Completed',
        className: 'border-primary/40 bg-primary/15 text-primary',
      };
    case 'CANCELLED':
      return {
        label: 'Cancelled',
        className: 'border-border bg-muted text-muted-foreground',
      };
  }
}

export function MockProposalCard({
  bundle,
  members,
  currentUserId,
  viewerTimeZone,
  highlighted = false,
}: MockProposalCardProps) {
  const { proposal, slots, availabilities, approvals, rubrics, linkedJob } = bundle;

  const [editSlotsOpen, setEditSlotsOpen] = useState(false);
  const [declineBoxOpen, setDeclineBoxOpen] = useState(false);
  const [decisionComment, setDecisionComment] = useState('');
  const [deciding, setDeciding] = useState<'APPROVE' | 'DECLINE' | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const memberById = useMemo(() => {
    const map = new Map<string, SquadMemberWithProfile>();
    for (const m of members) {
      map.set(m.user_id, m);
    }
    return map;
  }, [members]);

  const approvalByUserId = useMemo(() => {
    const map = new Map<string, (typeof approvals)[number]>();
    for (const a of approvals) {
      map.set(a.user_id, a);
    }
    return map;
  }, [approvals]);

  const interviewer = memberById.get(proposal.interviewer_id);
  const interviewee = memberById.get(proposal.interviewee_id);
  const interviewerApproval = approvalByUserId.get(proposal.interviewer_id);
  const intervieweeApproval = approvalByUserId.get(proposal.interviewee_id);

  const isRequiredParticipant =
    currentUserId === proposal.interviewer_id || currentUserId === proposal.interviewee_id;
  const canEditSlots =
    (proposal.status === 'PROPOSED' || proposal.status === 'CHANGES_REQUESTED') &&
    (currentUserId === proposal.created_by || isRequiredParticipant);

  const myApproval = approvalByUserId.get(currentUserId);
  const topicLabel =
    proposal.focus_topic === 'Custom' && proposal.custom_topic
      ? proposal.custom_topic
      : proposal.focus_topic;

  const lockedSlot = useMemo(
    () =>
      proposal.locked_slot_id
        ? (slots.find((s) => s.id === proposal.locked_slot_id) ?? null)
        : null,
    [proposal.locked_slot_id, slots],
  );

  const statusBadge = statusBadgeMeta(proposal.status);

  const handleDecision = async (decision: 'APPROVE' | 'DECLINE') => {
    setDeciding(decision);
    try {
      const result = await castMockDecision({
        proposalId: proposal.id,
        decision,
        comment: decisionComment || null,
      });

      if (!result.ok || !result.data) {
        toast.error(result.error ?? 'Failed to record decision');
        return;
      }

      if (result.data.status === 'LOCKED') {
        toast.success('100% overlap + mutual approval reached — Mock session LOCKED!');
      } else if (decision === 'DECLINE') {
        toast.info('Changes requested. Prior approvals cleared cleanly.');
      } else {
        toast.success('Approval recorded.');
      }

      setDeclineBoxOpen(false);
      setDecisionComment('');
    } finally {
      setDeciding(null);
    }
  };

  const handleCancel = async () => {
    setCancelling(true);
    try {
      const result = await cancelMockProposal(proposal.id);
      if (!result.ok) {
        toast.error(result.error ?? 'Failed to cancel proposal');
        return;
      }
      toast.success('Mock proposal cancelled.');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <Card
      id={`mock-${proposal.id}`}
      data-testid={`mock-proposal-card-${proposal.id}`}
      className={cn(
        'border-border bg-card transition-shadow',
        highlighted && 'ring-2 ring-primary/70',
      )}
    >
      <CardHeader className="gap-3 border-b border-border/70 pb-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className={statusBadge.className}>
                {statusBadge.label}
              </Badge>
              <Badge variant="secondary">{topicLabel}</Badge>
              <Badge variant="outline" className="font-telemetry">
                <Clock className="h-3 w-3" aria-hidden="true" />
                {proposal.duration_minutes}m
              </Badge>
              {linkedJob ? (
                <Badge variant="outline" className="gap-1">
                  <Briefcase className="h-3 w-3 text-primary" aria-hidden="true" />
                  {linkedJob.company} — {linkedJob.title}
                </Badge>
              ) : null}
            </div>
            <CardTitle className="text-lg font-semibold tracking-tight text-foreground">
              {proposal.title}
            </CardTitle>
          </div>

          {canEditSlots ? (
            <div className="flex shrink-0 items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setEditSlotsOpen(true)}
              >
                <CalendarCog className="h-3.5 w-3.5" aria-hidden="true" />
                Edit Slots
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={cancelling}
                onClick={handleCancel}
              >
                <XCircle className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                Cancel
              </Button>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          {[
            {
              role: 'Interviewer',
              member: interviewer,
              approval: interviewerApproval,
            },
            {
              role: 'Interviewee',
              member: interviewee,
              approval: intervieweeApproval,
            },
          ].map(({ role, member, approval }) => {
            const name = member?.profile.display_name || 'Squad Member';
            return (
              <div
                key={role}
                className="flex items-center gap-2 rounded-lg border border-border bg-secondary/40 px-2.5 py-1.5"
              >
                <Avatar size="sm">
                  {member?.profile.avatar_url ? (
                    <AvatarImage src={member.profile.avatar_url} alt={name} />
                  ) : null}
                  <AvatarFallback>{getInitials(name)}</AvatarFallback>
                </Avatar>
                <div>
                  <p className="font-medium text-foreground">
                    {name}{' '}
                    <span className="text-[11px] font-normal text-muted-foreground">({role})</span>
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {approval?.decision === 'APPROVE' ? (
                      <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        Approved
                      </span>
                    ) : approval?.decision === 'DECLINE' ? (
                      <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400">
                        <AlertCircle className="h-3 w-3" aria-hidden="true" />
                        Requested changes
                      </span>
                    ) : (
                      <span>Awaiting decision</span>
                    )}
                  </p>
                </div>
              </div>
            );
          })}

          {proposal.observer_ids.length > 0 ? (
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-secondary/20 px-2.5 py-1.5 text-muted-foreground">
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                Observers:{' '}
                {proposal.observer_ids
                  .map((id) => memberById.get(id)?.profile.display_name || 'Member')
                  .join(', ')}
              </span>
            </div>
          ) : null}
        </div>

        {approvals.some((a) => Boolean(a.comment)) ? (
          <div className="space-y-1.5 rounded-lg border border-border bg-secondary/25 p-2.5 text-xs">
            {approvals
              .filter((a) => Boolean(a.comment))
              .map((a) => {
                const authorName = memberById.get(a.user_id)?.profile.display_name || 'Member';
                return (
                  <div key={a.id} className="flex items-start gap-2">
                    <MessageSquare
                      className={cn(
                        'mt-0.5 h-3.5 w-3.5 shrink-0',
                        a.decision === 'DECLINE' ? 'text-rose-500' : 'text-emerald-500',
                      )}
                      aria-hidden="true"
                    />
                    <p className="text-foreground">
                      <span className="font-semibold">{authorName}</span>{' '}
                      <span className="text-muted-foreground">
                        ({a.decision === 'DECLINE' ? 'requested changes' : 'note'}):
                      </span>{' '}
                      {a.comment}
                    </p>
                  </div>
                );
              })}
          </div>
        ) : null}
      </CardHeader>

      <CardContent className="space-y-5 pt-4">
        {proposal.status === 'PROPOSED' || proposal.status === 'CHANGES_REQUESTED' ? (
          <>
            <SlotOverlapHeatmap
              proposal={proposal}
              slots={slots}
              availabilities={availabilities}
              members={members}
              currentUserId={currentUserId}
              viewerTimeZone={viewerTimeZone}
            />

            {isRequiredParticipant ? (
              <div className="space-y-3 rounded-xl border border-border bg-secondary/25 p-3.5">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div className="text-xs">
                    <p className="font-semibold text-foreground">Final Lock Decision</p>
                    <p className="text-muted-foreground">
                      When both Interviewer &amp; Interviewee approve and at least one slot has 100%
                      overlap, the earliest quorum slot auto-locks immediately.
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant={myApproval?.decision === 'APPROVE' ? 'default' : 'outline'}
                      className={cn(
                        myApproval?.decision !== 'APPROVE' &&
                          'border-emerald-500/40 text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400',
                      )}
                      disabled={deciding !== null}
                      onClick={() => handleDecision('APPROVE')}
                    >
                      <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
                      {deciding === 'APPROVE'
                        ? 'Approving...'
                        : myApproval?.decision === 'APPROVE'
                          ? 'Approved'
                          : 'Approve'}
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="border-rose-500/40 text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                      disabled={deciding !== null}
                      onClick={() => setDeclineBoxOpen((prev) => !prev)}
                    >
                      <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
                      Decline / Request Changes
                    </Button>
                  </div>
                </div>

                {declineBoxOpen ? (
                  <div className="space-y-2 border-t border-border/70 pt-3">
                    <Textarea
                      rows={2}
                      value={decisionComment}
                      onChange={(e) => setDecisionComment(e.target.value)}
                      placeholder="Explain why these times don't work or suggest new windows (resets prior approvals)..."
                      maxLength={1000}
                    />
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setDeclineBoxOpen(false)}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={deciding !== null}
                        onClick={() => handleDecision('DECLINE')}
                      >
                        {deciding === 'DECLINE' ? 'Submitting...' : 'Confirm Decline'}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </>
        ) : null}

        {proposal.status === 'LOCKED' || proposal.status === 'COMPLETED' ? (
          <>
            <LockedSessionPanel
              proposal={proposal}
              lockedSlot={lockedSlot}
              members={members}
              linkedJob={linkedJob}
              viewerTimeZone={viewerTimeZone}
              currentUserId={currentUserId}
            />
            <MockRubricPad
              squadId={proposal.squad_id}
              proposal={proposal}
              rubrics={rubrics}
              members={members}
              currentUserId={currentUserId}
            />
          </>
        ) : null}
      </CardContent>

      <EditSlotsModal
        open={editSlotsOpen}
        onOpenChange={setEditSlotsOpen}
        proposalId={proposal.id}
        proposalTitle={proposal.title}
        durationMinutes={proposal.duration_minutes}
        existingSlots={slots}
        viewerTimeZone={viewerTimeZone}
      />
    </Card>
  );
}
