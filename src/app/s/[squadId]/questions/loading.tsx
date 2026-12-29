import { PageSkeleton } from '@/components/shared/PageSkeleton';
import { Skeleton } from '@/components/ui/skeleton';

export default function QuestionsLoading() {
  return (
    <div
      className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6"
      aria-busy="true"
      aria-label="Loading interview question vault"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-7 w-64" />
          <Skeleton className="h-4 w-96 max-w-full" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-9 w-36" />
          <Skeleton className="h-9 w-32" />
        </div>
      </div>
      <Skeleton className="h-24 w-full rounded-xl" />
      <PageSkeleton variant="board" />
    </div>
  );
}
