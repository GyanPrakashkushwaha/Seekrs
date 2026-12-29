'use client';

import { useMemo } from 'react';
import { CalendarClock, Radar } from 'lucide-react';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import {
  buildDeadlineRadarData,
  type JobBoardItem,
  type RadarDotItem,
} from '@/lib/deadline-radar';

function getDotColorClass(urgency: RadarDotItem['urgency']): string {
  switch (urgency) {
    case 'urgent':
      return 'bg-signal-rose ring-signal-rose/30';
    case 'warning':
      return 'bg-signal-amber ring-signal-amber/30';
    case 'upcoming':
      return 'bg-signal-sky ring-signal-sky/30';
    case 'expired':
      return 'bg-muted-foreground/70 ring-signal-rose/25';
  }
}

export function DeadlineRadarRibbon({
  jobs,
  onSelectJob,
}: {
  jobs: ReadonlyArray<JobBoardItem>;
  onSelectJob: (jobId: string) => void;
}) {
  const radar = useMemo(() => buildDeadlineRadarData(jobs), [jobs]);

  return (
    <section
      aria-label="14-Day Deadline Radar"
      className="rounded-xl border border-border bg-card/80 p-3.5"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-secondary text-primary">
            <Radar className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-foreground">
              14-Day Deadline Radar
            </h2>
            <p className="text-[11px] text-muted-foreground">
              Click any urgency dot to jump directly to the opportunity
            </p>
          </div>
        </div>

        <div className="font-telemetry flex flex-wrap items-center gap-3 text-[11px]">
          <span className="inline-flex items-center gap-1.5 text-signal-rose">
            <span className="h-2 w-2 rounded-full bg-signal-rose" />
            &lt;48h: {radar.urgentCount}
          </span>
          <span className="inline-flex items-center gap-1.5 text-signal-amber">
            <span className="h-2 w-2 rounded-full bg-signal-amber" />
            &lt;7d: {radar.warningCount}
          </span>
          <span className="inline-flex items-center gap-1.5 text-signal-sky">
            <span className="h-2 w-2 rounded-full bg-signal-sky" />
            7–14d: {radar.upcomingCount}
          </span>
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <CalendarClock className="h-3 w-3" aria-hidden="true" />
            Expired: {radar.expiredCount}
          </span>
        </div>
      </div>

      <div className="flex items-stretch gap-1.5 overflow-x-auto pb-1">
        {/* Expired Pill */}
        <div
          className={cn(
            'flex min-w-[78px] shrink-0 flex-col justify-between rounded-lg border px-2.5 py-2',
            radar.expiredCount > 0
              ? 'border-signal-rose/30 bg-signal-rose/5'
              : 'border-border/70 bg-secondary/30',
          )}
        >
          <span className="font-telemetry text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            Expired
          </span>
          <div className="mt-1.5 flex min-h-[18px] flex-wrap items-center gap-1">
            {radar.expiredItems.length === 0 ? (
              <span className="font-telemetry text-[10px] text-muted-foreground/60">0</span>
            ) : (
              radar.expiredItems.map((item) => (
                <Tooltip key={item.jobId}>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => onSelectJob(item.jobId)}
                      aria-label={`${item.company} — ${item.title} (${item.detailLabel})`}
                      className={cn(
                        'h-2.5 w-2.5 rounded-full ring-2 transition-transform hover:scale-125 focus-visible:outline-2 focus-visible:outline-ring',
                        getDotColorClass(item.urgency),
                      )}
                    />
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="text-xs">
                    <p className="font-semibold">{item.company}</p>
                    <p className="text-muted-foreground">{item.title}</p>
                    <p className="font-telemetry mt-0.5 text-[11px] text-signal-rose">
                      {item.detailLabel}
                    </p>
                  </TooltipContent>
                </Tooltip>
              ))
            )}
          </div>
        </div>

        {/* Today .. D+14 Columns */}
        {radar.days.map((day) => {
          const isToday = day.dayOffset === 0;
          const hasUrgent = day.items.some((i) => i.urgency === 'urgent');
          return (
            <div
              key={day.dayOffset}
              className={cn(
                'flex min-w-[54px] flex-1 flex-col justify-between rounded-lg border px-2 py-2 transition-colors',
                isToday
                  ? 'border-primary/45 bg-primary/8'
                  : hasUrgent
                    ? 'border-signal-rose/35 bg-signal-rose/5'
                    : 'border-border/70 bg-background/50',
              )}
            >
              <span
                className={cn(
                  'font-telemetry text-[10px] font-medium',
                  isToday ? 'text-primary' : 'text-muted-foreground',
                )}
              >
                {day.label}
              </span>
              <div className="mt-1.5 flex min-h-[18px] flex-wrap items-center gap-1">
                {day.items.length === 0 ? (
                  <span className="h-1 w-1 rounded-full bg-border" aria-hidden="true" />
                ) : (
                  day.items.map((item) => (
                    <Tooltip key={item.jobId}>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => onSelectJob(item.jobId)}
                          aria-label={`${item.company} — ${item.title} (${item.detailLabel})`}
                          className={cn(
                            'h-2.5 w-2.5 rounded-full ring-2 transition-transform hover:scale-125 focus-visible:outline-2 focus-visible:outline-ring',
                            getDotColorClass(item.urgency),
                          )}
                        />
                      </TooltipTrigger>
                      <TooltipContent side="bottom" className="text-xs">
                        <p className="font-semibold">{item.company}</p>
                        <p className="text-muted-foreground">{item.title}</p>
                        <p className="font-telemetry mt-0.5 text-[11px]">
                          {item.detailLabel}
                        </p>
                      </TooltipContent>
                    </Tooltip>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
