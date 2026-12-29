import { Skeleton } from '@/components/ui/skeleton';

export default function SquadSettingsLoading() {
  return (
    <div
      className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6"
      aria-busy="true"
      aria-label="Loading squad settings"
    >
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <Skeleton className="h-8 w-44" />
          <Skeleton className="h-4 w-72" />
        </div>
        <Skeleton className="h-6 w-28 rounded-full" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Skeleton className="h-72 rounded-xl lg:col-span-7" />
        <Skeleton className="h-72 rounded-xl lg:col-span-5" />
      </div>

      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}
