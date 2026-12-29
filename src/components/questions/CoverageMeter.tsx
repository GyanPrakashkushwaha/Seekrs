'use client';

import { CheckCircle2, Target } from 'lucide-react';
import type { SquadCoverageStats } from '@/components/questions/question-utils';
import { cn } from '@/lib/utils';

export interface CoverageMeterProps {
  coverage: SquadCoverageStats;
  className?: string;
}

export function CoverageMeter({ coverage, className }: CoverageMeterProps) {
  return (
    <div
      className={cn(
        'rounded-xl border border-border bg-card p-4 shadow-xs',
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-secondary text-primary">
            <Target className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Squad Coverage Meter
            </p>
            <p className="font-telemetry text-lg font-semibold text-foreground">
              {coverage.squadSolvedCount}/{coverage.totalQuestions} solved{' '}
              <span className="text-xs font-normal text-muted-foreground">
                ({coverage.squadCoveragePct}%)
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 rounded-lg border border-border bg-secondary/60 px-3 py-1.5">
          <CheckCircle2 className="h-4 w-4 text-signal-emerald" aria-hidden="true" />
          <span className="text-xs text-muted-foreground">Your progress:</span>
          <span className="font-telemetry text-sm font-semibold text-foreground">
            {coverage.viewerSolvedCount}/{coverage.totalQuestions} solved
          </span>
        </div>
      </div>

      <div className="mt-3 space-y-1.5">
        <div
          role="progressbar"
          aria-label="Squad question coverage"
          aria-valuenow={coverage.squadCoveragePct}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-2 w-full overflow-hidden rounded-full bg-secondary"
        >
          <div
            className="h-full rounded-full bg-primary transition-all duration-300"
            style={{ width: `${coverage.squadCoveragePct}%` }}
          />
        </div>
        <div
          role="progressbar"
          aria-label="Personal question coverage"
          aria-valuenow={coverage.viewerCoveragePct}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-1 w-full overflow-hidden rounded-full bg-secondary/60"
        >
          <div
            className="h-full rounded-full bg-signal-emerald transition-all duration-300"
            style={{ width: `${coverage.viewerCoveragePct}%` }}
          />
        </div>
      </div>
    </div>
  );
}
