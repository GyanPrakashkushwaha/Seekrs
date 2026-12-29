import { Skeleton } from '@/components/ui/skeleton';
import { PageSkeleton } from '@/components/shared/PageSkeleton';

export default function SquadJobsLoading() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading jobs board">
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-2">
          <Skeleton className="h-7 w-52" />
          <Skeleton className="h-4 w-40" />
        </div>
        <Skeleton className="h-9 w-28 rounded-md" />
      </div>

      {/* Deadline Radar Ribbon skeleton */}
      <Skeleton className="h-24 w-full rounded-xl" />

      {/* Pinned Priorities skeleton */}
      <Skeleton className="h-28 w-full rounded-xl" />

      {/* Filter bar + Board cards */}
      <PageSkeleton variant="board" />
    </div>
  );
}
