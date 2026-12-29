'use client';

import { ArrowUp, Calendar, ExternalLink, Pin } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn, getSafeHttpHref } from '@/lib/utils';
import {
  classifyDeadline,
  type DeadlineUrgency,
  type JobBoardItem,
} from '@/lib/deadline-radar';
import type { JobStatus } from '@/types/domain';
import {
  DeadlineBadge,
  JobStatusSelector,
  WorkModeBadge,
} from './JobStatusBadge';

interface AgendaGroup {
  key: string;
  title: string;
  accentClass: string;
  items: JobBoardItem[];
}

function formatDeadlineDate(iso: string | null): string {
  if (!iso) return 'Rolling / No fixed deadline';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Rolling';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d);
}

export function JobAgendaView({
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
  const buckets: Record<DeadlineUrgency, JobBoardItem[]> = {
    urgent: [],
    warning: [],
    upcoming: [],
    later: [],
    none: [],
    expired: [],
  };

  for (const job of jobs) {
    const { urgency } = classifyDeadline(job.deadlineAt);
    buckets[urgency].push(job);
  }

  const byDateAsc = (a: JobBoardItem, b: JobBoardItem) =>
    (a.deadlineAt ? Date.parse(a.deadlineAt) : Number.MAX_SAFE_INTEGER) -
    (b.deadlineAt ? Date.parse(b.deadlineAt) : Number.MAX_SAFE_INTEGER);

  buckets.urgent.sort(byDateAsc);
  buckets.warning.sort(byDateAsc);
  buckets.upcoming.sort(byDateAsc);
  buckets.later.sort(byDateAsc);
  buckets.expired.sort((a, b) =>
    (b.deadlineAt ? Date.parse(b.deadlineAt) : 0) -
    (a.deadlineAt ? Date.parse(a.deadlineAt) : 0),
  );

  const groups: AgendaGroup[] = [
    {
      key: 'urgent',
      title: 'Due < 48 Hours — Urgent',
      accentClass: 'text-signal-rose border-signal-rose/30',
      items: buckets.urgent,
    },
    {
      key: 'warning',
      title: 'Due Within 7 Days',
      accentClass: 'text-signal-amber border-signal-amber/30',
      items: buckets.warning,
    },
    {
      key: 'upcoming',
      title: 'Next 7–14 Days',
      accentClass: 'text-signal-sky border-signal-sky/30',
      items: buckets.upcoming,
    },
    {
      key: 'later',
      title: 'Later & Rolling Deadlines',
      accentClass: 'text-muted-foreground border-border',
      items: [...buckets.later, ...buckets.none],
    },
    {
      key: 'expired',
      title: 'Expired',
      accentClass: 'text-muted-foreground border-border/70',
      items: buckets.expired,
    },
  ].filter((g) => g.items.length > 0);

  return (
    <div data-testid="job-agenda-view" className="space-y-4">
      {groups.map((group) => (
        <section
          key={group.key}
          className="rounded-xl border border-border bg-card overflow-hidden"
        >
          <div
            className={cn(
              'flex items-center justify-between border-b bg-secondary/40 px-4 py-2.5',
              group.accentClass,
            )}
          >
            <h3 className="text-xs font-semibold uppercase tracking-wider">
              {group.title}
            </h3>
            <Badge variant="secondary" className="font-telemetry text-[11px]">
              {group.items.length}
            </Badge>
          </div>

          <div className="divide-y divide-border/70">
            {group.items.map((job) => (
              <div
                key={job.id}
                id={`job-card-${job.id}`}
                className={cn(
                  'flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-secondary/20',
                  highlightedJobId === job.id && 'bg-primary/10 ring-1 ring-inset ring-primary',
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-telemetry inline-flex items-center gap-1 text-xs text-muted-foreground">
                      <Calendar className="h-3 w-3 shrink-0" aria-hidden="true" />
                      {formatDeadlineDate(job.deadlineAt)}
                    </span>
                    <DeadlineBadge deadlineAt={job.deadlineAt} />
                    <WorkModeBadge workMode={job.workMode} />
                    {job.compensation ? (
                      <span className="font-telemetry text-xs text-signal-emerald">
                        {job.compensation}
                      </span>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenDetail(job.id)}
                    className="mt-1 flex flex-wrap items-baseline gap-2 text-left focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <span className="text-sm font-semibold text-primary">
                      {job.company}
                    </span>
                    <span className="text-sm font-medium text-foreground hover:underline">
                      {job.title}
                    </span>
                    {job.location ? (
                      <span className="text-xs text-muted-foreground">
                        · {job.location}
                      </span>
                    ) : null}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(() => {
                    const safeUrl = getSafeHttpHref(job.url);
                    return safeUrl ? (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Open ${job.company} posting`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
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
                    aria-label={job.isPinned ? `Unpin ${job.title}` : `Pin ${job.title}`}
                    className={cn(
                      job.isPinned ? 'text-primary' : 'text-muted-foreground',
                    )}
                  >
                    <Pin className="h-3.5 w-3.5" />
                  </Button>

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
                    ariaLabel={`My status for ${job.company} ${job.title}`}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
