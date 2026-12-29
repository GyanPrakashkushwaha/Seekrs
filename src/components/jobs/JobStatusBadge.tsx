'use client';

import {
  CheckCircle2,
  Clock,
  FileCode2,
  Flame,
  Send,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { JOB_STATUSES } from '@/lib/validators/job';
import { classifyDeadline } from '@/lib/deadline-radar';
import type { JobStatus, WorkMode } from '@/types/domain';

const STATUS_STYLE_MAP: Record<JobStatus, string> = {
  'Not Applied':
    'border-border bg-secondary/70 text-muted-foreground hover:bg-secondary',
  Applied:
    'border-signal-sky/40 bg-signal-sky/10 text-signal-sky hover:bg-signal-sky/15',
  OA: 'border-signal-amber/40 bg-signal-amber/10 text-signal-amber hover:bg-signal-amber/15',
  Interview:
    'border-primary/45 bg-primary/15 text-primary hover:bg-primary/20',
  Offer:
    'border-signal-emerald/50 bg-signal-emerald/15 text-signal-emerald font-semibold hover:bg-signal-emerald/20',
  Rejected:
    'border-signal-rose/35 bg-signal-rose/10 text-signal-rose hover:bg-signal-rose/15',
};

function StatusIcon({ status }: { status: JobStatus }) {
  switch (status) {
    case 'Applied':
      return <Send className="h-3 w-3 shrink-0" aria-hidden="true" />;
    case 'OA':
      return <FileCode2 className="h-3 w-3 shrink-0" aria-hidden="true" />;
    case 'Interview':
      return <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />;
    case 'Offer':
      return <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />;
    case 'Rejected':
      return <XCircle className="h-3 w-3 shrink-0" aria-hidden="true" />;
    default:
      return <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
}

export function JobStatusPill({
  status,
  className,
}: {
  status: JobStatus;
  className?: string;
}) {
  return (
    <Badge
      variant="outline"
      className={cn('gap-1 px-2 py-0.5 text-[11px]', STATUS_STYLE_MAP[status], className)}
    >
      <StatusIcon status={status} />
      <span>{status}</span>
    </Badge>
  );
}

export function JobStatusSelector({
  value,
  onChange,
  disabled = false,
  compact = false,
  ariaLabel = 'Update my application status',
}: {
  value: JobStatus;
  onChange: (nextStatus: JobStatus) => void;
  disabled?: boolean;
  compact?: boolean;
  ariaLabel?: string;
}) {
  return (
    <Select
      value={value}
      onValueChange={(next) => onChange(next as JobStatus)}
      disabled={disabled}
    >
      <SelectTrigger
        size="sm"
        aria-label={ariaLabel}
        className={cn(
          'h-7 rounded-full border px-2.5 text-xs font-medium shadow-none transition-colors',
          STATUS_STYLE_MAP[value],
          compact ? 'w-[128px]' : 'w-[138px]',
        )}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        {JOB_STATUSES.map((status) => (
          <SelectItem key={status} value={status} className="text-xs">
            <span className="flex items-center gap-1.5">
              <StatusIcon status={status} />
              <span>{status}</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function DeadlineBadge({
  deadlineAt,
  showDetail = false,
  className,
}: {
  deadlineAt: string | null;
  showDetail?: boolean;
  className?: string;
}) {
  const info = classifyDeadline(deadlineAt);

  if (info.urgency === 'none') {
    return (
      <Badge
        variant="outline"
        className={cn(
          'font-telemetry border-border/80 bg-secondary/40 text-[11px] text-muted-foreground',
          className,
        )}
      >
        Rolling
      </Badge>
    );
  }

  const toneClass =
    info.urgency === 'urgent'
      ? 'border-signal-rose/50 bg-signal-rose/15 text-signal-rose font-semibold'
      : info.urgency === 'warning'
        ? 'border-signal-amber/50 bg-signal-amber/15 text-signal-amber'
        : info.urgency === 'upcoming'
          ? 'border-signal-sky/45 bg-signal-sky/10 text-signal-sky'
          : info.urgency === 'expired'
            ? 'border-border bg-muted/70 text-muted-foreground line-through decoration-signal-rose/60'
            : 'border-border bg-secondary/60 text-muted-foreground';

  return (
    <Badge
      variant="outline"
      title={info.detailLabel}
      className={cn('font-telemetry gap-1 text-[11px]', toneClass, className)}
    >
      {info.urgency === 'urgent' ? (
        <Flame className="h-3 w-3 shrink-0" aria-hidden="true" />
      ) : null}
      <span>{showDetail ? info.detailLabel : info.label}</span>
    </Badge>
  );
}

export function WorkModeBadge({
  workMode,
  className,
}: {
  workMode: WorkMode;
  className?: string;
}) {
  const style =
    workMode === 'Remote'
      ? 'border-signal-emerald/35 bg-signal-emerald/10 text-signal-emerald'
      : workMode === 'Hybrid'
        ? 'border-primary/35 bg-primary/10 text-primary'
        : 'border-border bg-secondary/70 text-foreground';

  return (
    <Badge variant="outline" className={cn('text-[11px] font-medium', style, className)}>
      {workMode}
    </Badge>
  );
}
