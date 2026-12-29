import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export type PageSkeletonVariant = 'board' | 'heatmap' | 'split' | 'list';

export interface PageSkeletonProps {
  variant?: PageSkeletonVariant;
  className?: string;
}

export function PageSkeleton({ variant = 'board', className }: PageSkeletonProps) {
  if (variant === 'heatmap') {
    return (
      <div className={cn('space-y-4', className)} aria-busy="true" aria-label="Loading schedule">
        <div className="flex items-center justify-between">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-9 w-36" />
        </div>
        <Skeleton className="h-44 w-full rounded-xl" />
        <Skeleton className="h-44 w-full rounded-xl" />
      </div>
    );
  }

  if (variant === 'split') {
    return (
      <div
        className={cn('grid grid-cols-1 gap-4 lg:grid-cols-12', className)}
        aria-busy="true"
        aria-label="Loading workspace"
      >
        <Skeleton className="h-[520px] rounded-xl lg:col-span-7" />
        <div className="space-y-3 lg:col-span-5">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  if (variant === 'list') {
    return (
      <div className={cn('space-y-3', className)} aria-busy="true" aria-label="Loading items">
        <Skeleton className="h-10 w-full rounded-lg" />
        <Skeleton className="h-20 w-full rounded-xl" />
        <Skeleton className="h-20 w-full rounded-xl" />
        <Skeleton className="h-20 w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div className={cn('space-y-5', className)} aria-busy="true" aria-label="Loading board">
      <Skeleton className="h-14 w-full rounded-xl" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Skeleton className="h-44 rounded-xl" />
        <Skeleton className="h-44 rounded-xl" />
        <Skeleton className="h-44 rounded-xl" />
        <Skeleton className="h-44 rounded-xl" />
        <Skeleton className="h-44 rounded-xl" />
        <Skeleton className="h-44 rounded-xl" />
      </div>
    </div>
  );
}
