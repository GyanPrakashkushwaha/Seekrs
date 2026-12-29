'use client';

import { useState } from 'react';
import {
  Archive,
  ArrowUp,
  Banknote,
  CalendarClock,
  Edit3,
  ExternalLink,
  MapPin,
  Pin,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { cn, getInitials, getSafeHttpHref } from '@/lib/utils';
import type { JobBoardItem, SquadJobMember } from '@/lib/deadline-radar';
import type { JobStatus } from '@/types/domain';
import {
  DeadlineBadge,
  JobStatusPill,
  JobStatusSelector,
  WorkModeBadge,
} from './JobStatusBadge';

export function JobDetailSheet({
  job,
  members,
  currentUserId,
  currentUserRole,
  open,
  onOpenChange,
  onEdit,
  onDelete,
  onTogglePin,
  onToggleUpvote,
  onUpdateStatus,
}: {
  job: JobBoardItem | null;
  members: ReadonlyArray<SquadJobMember>;
  currentUserId: string;
  currentUserRole: 'owner' | 'member';
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onEdit: (job: JobBoardItem) => void;
  onDelete: (jobId: string) => Promise<void>;
  onTogglePin: (jobId: string) => void;
  onToggleUpvote: (jobId: string) => void;
  onUpdateStatus: (jobId: string, status: JobStatus) => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  if (!job) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="w-full sm:max-w-lg" />
      </Sheet>
    );
  }

  const canDelete =
    job.createdBy === currentUserId || currentUserRole === 'owner';

  async function handleConfirmDelete() {
    if (!job) return;
    setIsDeleting(true);
    try {
      await onDelete(job.id);
      setConfirmDelete(false);
      onOpenChange(false);
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) setConfirmDelete(false);
        onOpenChange(next);
      }}
    >
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-lg">
        <SheetHeader className="border-b border-border bg-secondary/30 p-5">
          <div className="flex items-center gap-2 pr-8">
            <span className="text-xs font-semibold uppercase tracking-wider text-primary">
              {job.company}
            </span>
            <WorkModeBadge workMode={job.workMode} />
            <DeadlineBadge deadlineAt={job.deadlineAt} showDetail />
          </div>
          <SheetTitle className="mt-1 text-lg leading-snug">{job.title}</SheetTitle>
          <SheetDescription className="flex flex-wrap items-center gap-3 pt-1 text-xs">
            {job.location ? (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                {job.location}
              </span>
            ) : null}
            {job.compensation ? (
              <span className="font-telemetry inline-flex items-center gap-1 text-signal-emerald">
                <Banknote className="h-3.5 w-3.5" aria-hidden="true" />
                {job.compensation}
              </span>
            ) : null}
            {job.deadlineAt ? (
              <span className="font-telemetry inline-flex items-center gap-1">
                <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                {new Date(job.deadlineAt).toLocaleString()}
              </span>
            ) : null}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-5 p-5">
          {/* Action bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant={job.hasUserUpvoted ? 'secondary' : 'outline'}
                size="sm"
                onClick={() => onToggleUpvote(job.id)}
                className={cn(
                  'font-telemetry gap-1.5',
                  job.hasUserUpvoted && 'border-primary/45 bg-primary/15 text-primary',
                )}
              >
                <ArrowUp className="h-3.5 w-3.5" />
                <span>{job.upvotesCount}</span>
              </Button>

              <Button
                type="button"
                variant={job.isPinned ? 'secondary' : 'outline'}
                size="sm"
                onClick={() => onTogglePin(job.id)}
                className={cn(
                  'gap-1.5',
                  job.isPinned && 'border-primary/45 bg-primary/15 text-primary',
                )}
              >
                <Pin className="h-3.5 w-3.5" />
                <span>{job.isPinned ? 'Pinned' : 'Pin Priority'}</span>
              </Button>

              {(() => {
                const safeUrl = getSafeHttpHref(job.url);
                return safeUrl ? (
                  <Button asChild variant="outline" size="sm" className="gap-1.5">
                    <a href={safeUrl} target="_blank" rel="noopener noreferrer">
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Open Posting</span>
                    </a>
                  </Button>
                ) : null;
              })()}
            </div>

            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onEdit(job)}
                className="gap-1.5"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>Edit</span>
              </Button>

              {canDelete && !confirmDelete ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmDelete(true)}
                  className="gap-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete</span>
                </Button>
              ) : null}
            </div>
          </div>

          {confirmDelete ? (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs">
              <span className="font-medium text-foreground">
                Delete this opportunity for the entire squad?
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => setConfirmDelete(false)}
                  disabled={isDeleting}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="xs"
                  onClick={handleConfirmDelete}
                  disabled={isDeleting}
                >
                  {isDeleting ? 'Deleting...' : 'Confirm Delete'}
                </Button>
              </div>
            </div>
          ) : null}

          {/* Tags */}
          {job.tags.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {job.tags.map((tag) => (
                <Badge key={tag} variant="secondary" className="text-xs">
                  {tag}
                </Badge>
              ))}
            </div>
          ) : null}

          {/* Workbook & Fit Metadata */}
          {(() => {
            const hasFit = typeof job.fitScore === 'number' && Number.isFinite(job.fitScore);
            const hasWorkbookMeta = Boolean(
              hasFit ||
                job.bucket ||
                job.stage ||
                job.sheetTag ||
                job.eligibility ||
                job.postedDeadlineRaw ||
                job.sourceTab ||
                job.actionNote ||
                job.sheetStatus ||
                job.addedOn ||
                job.isArchivedInSheet,
            );

            if (!hasWorkbookMeta) return null;

            return (
              <div className="space-y-2.5 rounded-lg border border-border bg-secondary/20 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Workbook &amp; Fit Metadata
                  </h4>
                  <div className="flex items-center gap-1.5">
                    {hasFit ? (
                      <Badge
                        variant="outline"
                        className={cn(
                          'font-telemetry gap-1 text-[11px] font-semibold',
                          (job.fitScore as number) >= 8
                            ? 'border-signal-emerald/45 bg-signal-emerald/15 text-signal-emerald'
                            : (job.fitScore as number) >= 6
                              ? 'border-signal-amber/45 bg-signal-amber/15 text-signal-amber'
                              : 'border-border bg-secondary/70 text-muted-foreground',
                        )}
                      >
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                        Fit {job.fitScore}/10
                      </Badge>
                    ) : null}
                    {job.isArchivedInSheet ? (
                      <Badge
                        variant="outline"
                        className="gap-1 border-border bg-secondary/50 text-[11px] font-normal text-muted-foreground"
                      >
                        <Archive className="h-3 w-3" aria-hidden="true" />
                        Archived in sheet
                      </Badge>
                    ) : null}
                  </div>
                </div>

                <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-xs sm:grid-cols-2">
                  {job.bucket ? (
                    <div>
                      <dt className="text-muted-foreground">Bucket</dt>
                      <dd className="font-medium text-foreground">{job.bucket}</dd>
                    </div>
                  ) : null}
                  {job.stage ? (
                    <div>
                      <dt className="text-muted-foreground">Stage</dt>
                      <dd className="font-medium text-foreground">{job.stage}</dd>
                    </div>
                  ) : null}
                  {job.sheetTag ? (
                    <div>
                      <dt className="text-muted-foreground">Sheet Tag</dt>
                      <dd className="font-medium text-foreground">{job.sheetTag}</dd>
                    </div>
                  ) : null}
                  {job.sourceTab ? (
                    <div>
                      <dt className="text-muted-foreground">Source Tab</dt>
                      <dd className="font-telemetry font-medium text-foreground">{job.sourceTab}</dd>
                    </div>
                  ) : null}
                  {job.eligibility ? (
                    <div className="sm:col-span-2">
                      <dt className="text-muted-foreground">Eligibility</dt>
                      <dd className="text-foreground">{job.eligibility}</dd>
                    </div>
                  ) : null}
                  {job.postedDeadlineRaw ? (
                    <div>
                      <dt className="text-muted-foreground">Posted / Deadline Raw</dt>
                      <dd className="font-telemetry text-foreground">{job.postedDeadlineRaw}</dd>
                    </div>
                  ) : null}
                  {job.sheetStatus ? (
                    <div>
                      <dt className="text-muted-foreground">Sheet Status</dt>
                      <dd className="text-foreground">{job.sheetStatus}</dd>
                    </div>
                  ) : null}
                  {job.addedOn ? (
                    <div>
                      <dt className="text-muted-foreground">Added Date</dt>
                      <dd className="font-telemetry text-foreground">{job.addedOn}</dd>
                    </div>
                  ) : null}
                </dl>

                {job.actionNote ? (
                  <div className="space-y-1 border-t border-border/60 pt-2">
                    <p className="text-[11px] font-medium text-muted-foreground">Action Note</p>
                    <p className="text-xs leading-relaxed whitespace-pre-wrap text-foreground">
                      {job.actionNote}
                    </p>
                  </div>
                ) : null}
              </div>
            );
          })()}

          {/* Notes */}
          <div className="space-y-1.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Squad Notes
            </h4>
            <div className="rounded-lg border border-border bg-secondary/25 p-3 text-sm leading-relaxed whitespace-pre-wrap text-foreground">
              {job.notes || 'No notes added yet.'}
            </div>
          </div>

          <Separator />

          {/* Squad Status Matrix Breakdown */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Squad Pipeline Status
              </h4>
              <span className="font-telemetry text-[11px] text-muted-foreground">
                {members.length} members
              </span>
            </div>

            <div className="space-y-2">
              {members.map((member) => {
                const isMe = member.userId === currentUserId;
                const status = job.memberStatuses[member.userId] ?? 'Not Applied';

                return (
                  <div
                    key={member.userId}
                    className={cn(
                      'flex items-center justify-between gap-3 rounded-lg border px-3 py-2',
                      isMe ? 'border-primary/35 bg-primary/5' : 'border-border bg-card',
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar className="h-7 w-7 border border-border">
                        <AvatarImage
                          src={member.avatarUrl ?? undefined}
                          alt={member.displayName}
                        />
                        <AvatarFallback className="text-[10px]">
                          {getInitials(member.displayName)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">
                          {member.displayName}
                          {isMe ? (
                            <span className="ml-1.5 text-xs text-primary">(You)</span>
                          ) : null}
                        </p>
                        <p className="font-telemetry text-[11px] text-muted-foreground">
                          {member.timezone}
                        </p>
                      </div>
                    </div>

                    {isMe ? (
                      <JobStatusSelector
                        value={status}
                        onChange={(nextStatus) => onUpdateStatus(job.id, nextStatus)}
                        ariaLabel={`My status for ${job.company} ${job.title}`}
                      />
                    ) : (
                      <JobStatusPill status={status} />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
