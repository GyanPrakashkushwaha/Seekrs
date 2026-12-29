'use client';

import { useState } from 'react';
import {
  Archive,
  ArrowUp,
  Banknote,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  MapPin,
  Pin,
  Sparkles,
  Users,
} from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn, getInitials, getSafeHttpHref } from '@/lib/utils';
import type { JobBoardItem, SquadJobMember } from '@/lib/deadline-radar';
import type { JobStatus } from '@/types/domain';
import {
  DeadlineBadge,
  JobStatusSelector,
  WorkModeBadge,
} from './JobStatusBadge';

function getFitScoreClasses(score: number): string {
  if (score >= 8) {
    return 'border-signal-emerald/45 bg-signal-emerald/15 text-signal-emerald';
  }
  if (score >= 6) {
    return 'border-signal-amber/45 bg-signal-amber/15 text-signal-amber';
  }
  return 'border-border bg-secondary/70 text-muted-foreground';
}

export function JobCard({
  job,
  members,
  isHighlighted,
  onOpenDetail,
  onTogglePin,
  onToggleUpvote,
  onUpdateStatus,
}: {
  job: JobBoardItem;
  members: ReadonlyArray<SquadJobMember>;
  isHighlighted: boolean;
  onOpenDetail: (jobId: string) => void;
  onTogglePin: (jobId: string) => void;
  onToggleUpvote: (jobId: string) => void;
  onUpdateStatus: (jobId: string, status: JobStatus) => void;
}) {
  const [actionNoteOpen, setActionNoteOpen] = useState(false);

  const activeApplicants = members.filter((m) => {
    const st = job.memberStatuses[m.userId] ?? 'Not Applied';
    return st !== 'Not Applied';
  });

  const hasFitScore = typeof job.fitScore === 'number' && Number.isFinite(job.fitScore);
  const bucketText = job.bucket?.trim() || '';
  const stageText = job.stage?.trim() || '';
  const sheetTagText = job.sheetTag?.trim() || '';
  const eligibilityText = job.eligibility?.trim() || '';
  const postedDeadlineRawText = job.postedDeadlineRaw?.trim() || '';
  const actionNoteText = job.actionNote?.trim() || '';

  return (
    <article
      id={`job-card-${job.id}`}
      data-job-id={job.id}
      className={cn(
        'flex flex-col justify-between rounded-xl border border-border bg-card p-4 transition-all duration-300 hover:border-primary/40',
        job.isArchivedInSheet && 'opacity-75',
        isHighlighted &&
          'ring-2 ring-primary border-primary/60 shadow-lg shadow-primary/20',
      )}
    >
      <div>
        {/* Top Row: Company + Pin/External */}
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={() => onOpenDetail(job.id)}
            className="min-w-0 flex-1 text-left focus-visible:outline-2 focus-visible:outline-ring"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="truncate text-xs font-semibold uppercase tracking-wide text-primary">
                {job.company}
              </span>
              {job.isPinned ? (
                <Badge
                  variant="secondary"
                  className="h-4 gap-0.5 px-1.5 text-[10px] text-primary"
                >
                  <Pin className="h-2.5 w-2.5" aria-hidden="true" />
                  Pinned
                </Badge>
              ) : null}
              {job.isArchivedInSheet ? (
                <Badge
                  variant="outline"
                  className="h-4 gap-0.5 border-border/80 bg-secondary/50 px-1.5 text-[10px] font-normal text-muted-foreground"
                >
                  <Archive className="h-2.5 w-2.5" aria-hidden="true" />
                  Archived in sheet
                </Badge>
              ) : null}
            </div>
            <h3 className="mt-1 line-clamp-2 text-base font-semibold tracking-tight text-foreground hover:text-primary">
              {job.title}
            </h3>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            {(() => {
              const safeUrl = getSafeHttpHref(job.url);
              return safeUrl ? (
                <a
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open ${job.company} job link`}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-transparent text-muted-foreground transition-colors hover:border-border hover:bg-accent hover:text-foreground"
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
              aria-label={
                job.isPinned
                  ? `Unpin ${job.company} ${job.title}`
                  : `Pin ${job.company} ${job.title}`
              }
              title={job.isPinned ? 'Unpin priority' : 'Pin priority'}
              className={cn(
                job.isPinned
                  ? 'bg-primary/15 text-primary hover:bg-primary/20'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Pin className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        {/* Metadata row: WorkMode, Location, Compensation, Deadline, Fit */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {hasFitScore ? (
            <span
              className={cn(
                'font-telemetry inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold',
                getFitScoreClasses(job.fitScore as number),
              )}
            >
              <Sparkles className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
              Fit {job.fitScore}/10
            </span>
          ) : null}
          <DeadlineBadge deadlineAt={job.deadlineAt} showDetail />
          <WorkModeBadge workMode={job.workMode} />
          {job.location ? (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="max-w-[160px] truncate">{job.location}</span>
            </span>
          ) : null}
          {job.compensation ? (
            <span className="font-telemetry inline-flex items-center gap-1 rounded-md border border-border/80 bg-secondary/40 px-1.5 py-0.5 text-[11px] text-foreground">
              <Banknote className="h-3 w-3 shrink-0 text-signal-emerald" aria-hidden="true" />
              <span className="max-w-[140px] truncate">{job.compensation}</span>
            </span>
          ) : null}
        </div>

        {/* Workbook metadata pills: Bucket, Stage, Sheet Tag */}
        {bucketText || stageText || sheetTagText ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {bucketText ? (
              <Badge
                variant="outline"
                className="h-5 border-border/80 bg-secondary/40 px-1.5 text-[10px] font-medium text-foreground"
              >
                {bucketText}
              </Badge>
            ) : null}
            {stageText ? (
              <Badge
                variant="outline"
                className="h-5 border-primary/30 bg-primary/10 px-1.5 text-[10px] font-medium text-primary"
              >
                {stageText}
              </Badge>
            ) : null}
            {sheetTagText ? (
              <Badge
                variant="secondary"
                className="h-5 border border-border/60 bg-elevated px-1.5 text-[10px] font-normal text-muted-foreground"
              >
                {sheetTagText}
              </Badge>
            ) : null}
          </div>
        ) : null}

        {/* Posted / Deadline raw subline */}
        {postedDeadlineRawText ? (
          <p
            className="mt-1.5 truncate font-telemetry text-[11px] text-muted-foreground"
            title={postedDeadlineRawText}
          >
            {postedDeadlineRawText}
          </p>
        ) : null}

        {/* Eligibility snippet */}
        {eligibilityText ? (
          <p className="mt-1.5 line-clamp-1 text-[11px] text-muted-foreground">
            <span className="font-medium text-foreground/80">Eligibility:</span>{' '}
            {eligibilityText}
          </p>
        ) : null}

        {/* Notes preview */}
        {job.notes ? (
          <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
            {job.notes}
          </p>
        ) : null}

        {/* Collapsible Action Note pitch box */}
        {actionNoteText ? (
          <div className="mt-2.5 rounded-lg border border-border/80 bg-secondary/30">
            <button
              type="button"
              onClick={() => setActionNoteOpen((prev) => !prev)}
              aria-expanded={actionNoteOpen}
              className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-[11px] font-medium text-foreground/90 hover:text-foreground"
            >
              <span>Action Note</span>
              {actionNoteOpen ? (
                <ChevronUp className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              )}
            </button>
            {actionNoteOpen ? (
              <div className="border-t border-border/60 px-2.5 py-2 text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">
                {actionNoteText}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Tags */}
        {job.tags.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-1">
            {job.tags.slice(0, 5).map((tag) => (
              <Badge
                key={tag}
                variant="secondary"
                className="border border-border/60 bg-secondary/70 px-1.5 py-0 text-[10px] font-normal text-muted-foreground"
              >
                {tag}
              </Badge>
            ))}
            {job.tags.length > 5 ? (
              <Badge variant="secondary" className="px-1.5 py-0 text-[10px] text-muted-foreground">
                +{job.tags.length - 5}
              </Badge>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Footer: Squad Pulse Avatars + Upvote + My Status Selector */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant={job.hasUserUpvoted ? 'secondary' : 'outline'}
            size="xs"
            onClick={() => onToggleUpvote(job.id)}
            aria-label={`Upvote ${job.company} ${job.title}`}
            className={cn(
              'font-telemetry h-7 gap-1 px-2 text-xs',
              job.hasUserUpvoted &&
                'border-primary/45 bg-primary/15 text-primary hover:bg-primary/20',
            )}
          >
            <ArrowUp className="h-3.5 w-3.5" />
            <span>{job.upvotesCount}</span>
          </Button>

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => onOpenDetail(job.id)}
                aria-label={`${activeApplicants.length} of ${members.length} squad members tracking`}
                className="flex items-center gap-1 rounded-full border border-border/70 bg-secondary/40 px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-border hover:text-foreground"
              >
                {activeApplicants.length > 0 ? (
                  <span className="flex -space-x-1.5">
                    {activeApplicants.slice(0, 3).map((m) => (
                      <Avatar key={m.userId} className="h-4 w-4 border border-card">
                        <AvatarImage src={m.avatarUrl ?? undefined} alt={m.displayName} />
                        <AvatarFallback className="text-[8px]">
                          {getInitials(m.displayName)}
                        </AvatarFallback>
                      </Avatar>
                    ))}
                  </span>
                ) : (
                  <Users className="h-3 w-3" aria-hidden="true" />
                )}
                <span className="font-telemetry">
                  {activeApplicants.length}/{members.length}
                </span>
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" className="text-xs">
              <div className="space-y-1">
                {members.map((m) => (
                  <div key={m.userId} className="flex items-center justify-between gap-3">
                    <span>{m.displayName}</span>
                    <span className="font-telemetry text-muted-foreground">
                      {job.memberStatuses[m.userId] ?? 'Not Applied'}
                    </span>
                  </div>
                ))}
              </div>
            </TooltipContent>
          </Tooltip>
        </div>

        <JobStatusSelector
          value={job.myStatus}
          onChange={(status) => onUpdateStatus(job.id, status)}
          compact
          ariaLabel={`My status for ${job.company} ${job.title}`}
        />
      </div>
    </article>
  );
}
