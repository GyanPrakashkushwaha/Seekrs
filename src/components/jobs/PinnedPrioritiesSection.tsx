'use client';

import { ArrowUp, ExternalLink, Pin, PinOff } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn, getSafeHttpHref } from '@/lib/utils';
import { sortPinnedPriorities, type JobBoardItem } from '@/lib/deadline-radar';
import type { JobStatus } from '@/types/domain';
import {
  DeadlineBadge,
  JobStatusSelector,
  WorkModeBadge,
} from './JobStatusBadge';

export function PinnedPrioritiesSection({
  jobs,
  highlightedJobId,
  onOpenDetail,
  onTogglePin,
  onToggleUpvote,
  onUpdateStatus,
}: {
  jobs: ReadonlyArray<JobBoardItem>;
  highlightedJobId: string | null;
  onOpenDetail: (jobId: string) => void;
  onTogglePin: (jobId: string) => void;
  onToggleUpvote: (jobId: string) => void;
  onUpdateStatus: (jobId: string, status: JobStatus) => void;
}) {
  const pinnedJobs = sortPinnedPriorities(jobs);
  if (pinnedJobs.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="Pinned Priorities"
      className="rounded-xl border border-primary/30 bg-card/90 p-3.5"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-primary/35 bg-primary/15 text-primary">
            <Pin className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-foreground">
              Pinned Priorities
            </h2>
            <p className="text-[11px] text-muted-foreground">
              Top squad targets ordered by pin priority, votes &amp; urgency
            </p>
          </div>
        </div>
        <Badge variant="secondary" className="font-telemetry text-[11px]">
          {pinnedJobs.length} pinned
        </Badge>
      </div>

      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
        {pinnedJobs.map((job, idx) => (
          <div
            key={job.id}
            className={cn(
              'group flex flex-col justify-between gap-2.5 rounded-lg border border-border bg-background/70 p-3 transition-all hover:border-primary/45',
              highlightedJobId === job.id && 'ring-2 ring-primary shadow-md shadow-primary/15',
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <button
                type="button"
                onClick={() => onOpenDetail(job.id)}
                className="min-w-0 flex-1 text-left focus-visible:outline-2 focus-visible:outline-ring"
              >
                <div className="flex items-center gap-1.5">
                  <span className="font-telemetry rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                    #{idx + 1}
                  </span>
                  <span className="truncate text-xs font-medium text-muted-foreground">
                    {job.company}
                  </span>
                </div>
                <p className="mt-1 line-clamp-1 text-sm font-semibold text-foreground group-hover:text-primary">
                  {job.title}
                </p>
              </button>

              <div className="flex shrink-0 items-center gap-1">
                {(() => {
                  const safeUrl = getSafeHttpHref(job.url);
                  return safeUrl ? (
                    <a
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open ${job.company} posting`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  ) : null;
                })()}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => onTogglePin(job.id)}
                  aria-label={`Unpin ${job.company} ${job.title}`}
                  title="Unpin priority"
                  className="text-primary hover:text-destructive"
                >
                  <PinOff className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <DeadlineBadge deadlineAt={job.deadlineAt} />
                <WorkModeBadge workMode={job.workMode} />
              </div>

              <div className="flex items-center gap-1.5">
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

                <JobStatusSelector
                  value={job.myStatus}
                  onChange={(status) => onUpdateStatus(job.id, status)}
                  compact
                  ariaLabel={`Status for ${job.company} ${job.title}`}
                />
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
