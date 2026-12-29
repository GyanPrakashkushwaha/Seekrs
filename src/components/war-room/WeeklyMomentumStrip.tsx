'use client';

import { Briefcase, CheckCircle2, FileCheck2, Video } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { WeeklyMomentum } from '@/lib/queries/war-room';

export interface WeeklyMomentumStripProps {
  momentum: WeeklyMomentum;
  className?: string;
}

export function WeeklyMomentumStrip({ momentum, className }: WeeklyMomentumStripProps) {
  const items = [
    {
      label: 'Jobs Added',
      shortLabel: 'Jobs',
      value: momentum.jobsAdded,
      icon: Briefcase,
      accentClass: 'text-signal-sky',
    },
    {
      label: 'Applications',
      shortLabel: 'Applied',
      value: momentum.applications,
      icon: FileCheck2,
      accentClass: 'text-signal-amber',
    },
    {
      label: 'Mocks Completed',
      shortLabel: 'Mocks',
      value: momentum.mocksCompleted,
      icon: Video,
      accentClass: 'text-primary',
    },
    {
      label: 'Questions Solved',
      shortLabel: 'Solved',
      value: momentum.questionsSolved,
      icon: CheckCircle2,
      accentClass: 'text-signal-emerald',
    },
  ];

  return (
    <div
      aria-label="Weekly Squad Momentum (7 days)"
      className={cn(
        'flex items-center gap-1.5 rounded-lg border border-border bg-elevated/70 px-2.5 py-1',
        className,
      )}
    >
      <span className="hidden rounded bg-card px-1.5 py-0.5 font-telemetry text-[10px] font-medium uppercase tracking-wider text-muted-foreground xl:inline-block">
        7d
      </span>
      <div className="flex items-center gap-3">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.label}
              title={`${item.label} (last 7 days)`}
              className="flex items-center gap-1.5 text-xs"
            >
              <Icon className={cn('h-3.5 w-3.5 shrink-0', item.accentClass)} aria-hidden="true" />
              <span className="font-telemetry font-semibold text-foreground">
                {item.value}
              </span>
              <span className="hidden text-muted-foreground 2xl:inline">
                {item.label}
              </span>
              <span className="text-muted-foreground 2xl:hidden">
                {item.shortLabel}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
