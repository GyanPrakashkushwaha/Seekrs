import { Skeleton } from '@/components/ui/skeleton';

export default function NewSquadLoading() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <div className="h-14 border-b border-border bg-surface" />
      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <Skeleton className="h-[420px] w-full max-w-lg rounded-xl" />
      </main>
    </div>
  );
}
