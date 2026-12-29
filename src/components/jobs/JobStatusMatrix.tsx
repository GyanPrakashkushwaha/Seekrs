'use client';

import { ArrowUp, Pin } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { cn, getInitials } from '@/lib/utils';
import type { JobBoardItem, SquadJobMember } from '@/lib/deadline-radar';
import type { JobStatus } from '@/types/domain';
import {
  DeadlineBadge,
  JobStatusPill,
  JobStatusSelector,
  WorkModeBadge,
} from './JobStatusBadge';

export function JobStatusMatrix({
  jobs,
  members,
  currentUserId,
  highlightedJobId,
  onOpenDetail,
  onTogglePin,
  onToggleUpvote,
  onUpdateStatus,
}: {
  jobs: ReadonlyArray<JobBoardItem>;
  members: ReadonlyArray<SquadJobMember>;
  currentUserId: string;
  highlightedJobId: string | null;
  onOpenDetail: (jobId: string) => void;
  onTogglePin: (jobId: string) => void;
  onToggleUpvote: (jobId: string) => void;
  onUpdateStatus: (jobId: string, status: JobStatus) => void;
}) {
  return (
    <div
      data-testid="job-status-matrix"
      className="overflow-x-auto rounded-xl border border-border bg-card"
    >
      <table className="w-full min-w-[780px] border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-border bg-secondary/50 text-xs text-muted-foreground">
            <th className="sticky left-0 z-10 min-w-[270px] bg-secondary/95 px-4 py-3 font-semibold text-foreground backdrop-blur-xs">
              Opportunity
            </th>
            <th className="px-3 py-3 font-semibold">Deadline</th>
            <th className="px-3 py-3 font-semibold text-center">Votes</th>
            {members.map((member) => {
              const isMe = member.userId === currentUserId;
              return (
                <th key={member.userId} className="min-w-[148px] px-3 py-3 font-medium">
                  <div className="flex items-center gap-2">
                    <Avatar className="h-6 w-6 border border-border">
                      <AvatarImage
                        src={member.avatarUrl ?? undefined}
                        alt={member.displayName}
                      />
                      <AvatarFallback className="text-[10px]">
                        {getInitials(member.displayName)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-foreground">
                        {member.displayName}
                        {isMe ? (
                          <span className="ml-1 text-[10px] font-normal text-primary">
                            (You)
                          </span>
                        ) : null}
                      </p>
                    </div>
                  </div>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/70">
          {jobs.map((job) => (
            <tr
              key={job.id}
              id={`job-card-${job.id}`}
              className={cn(
                'transition-colors hover:bg-secondary/25',
                highlightedJobId === job.id && 'bg-primary/10',
              )}
            >
              <td className="sticky left-0 z-10 bg-card/95 px-4 py-3 backdrop-blur-xs">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenDetail(job.id)}
                    className="min-w-0 text-left focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-primary">
                        {job.company}
                      </span>
                      <WorkModeBadge workMode={job.workMode} className="px-1.5 py-0 text-[10px]" />
                    </div>
                    <p className="mt-0.5 line-clamp-1 font-medium text-foreground hover:text-primary">
                      {job.title}
                    </p>
                  </button>

                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => onTogglePin(job.id)}
                    aria-label={job.isPinned ? `Unpin ${job.title}` : `Pin ${job.title}`}
                    className={cn(
                      'shrink-0',
                      job.isPinned ? 'text-primary' : 'text-muted-foreground',
                    )}
                  >
                    <Pin className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </td>

              <td className="px-3 py-3 whitespace-nowrap">
                <DeadlineBadge deadlineAt={job.deadlineAt} />
              </td>

              <td className="px-3 py-3 text-center">
                <Button
                  type="button"
                  variant={job.hasUserUpvoted ? 'secondary' : 'outline'}
                  size="xs"
                  onClick={() => onToggleUpvote(job.id)}
                  aria-label={`Upvote ${job.company} ${job.title}`}
                  className={cn(
                    'font-telemetry h-7 gap-1 px-2 text-xs',
                    job.hasUserUpvoted && 'border-primary/40 bg-primary/15 text-primary',
                  )}
                >
                  <ArrowUp className="h-3 w-3" />
                  <span>{job.upvotesCount}</span>
                </Button>
              </td>

              {members.map((member) => {
                const status = job.memberStatuses[member.userId] ?? 'Not Applied';
                const isMe = member.userId === currentUserId;

                return (
                  <td key={member.userId} className="px-3 py-3">
                    {isMe ? (
                      <JobStatusSelector
                        value={status}
                        onChange={(nextStatus) => onUpdateStatus(job.id, nextStatus)}
                        compact
                        ariaLabel={`My status for ${job.company} ${job.title}`}
                      />
                    ) : (
                      <JobStatusPill status={status} />
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
