import { Suspense } from 'react';
import { notFound, redirect } from 'next/navigation';
import { PageSkeleton } from '@/components/shared/PageSkeleton';
import { JobsBoardClient } from '@/components/jobs/JobsBoardClient';
import { getSquadJobsBoardData } from '@/lib/queries/jobs';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validators/common';

export const dynamic = 'force-dynamic';

export default async function SquadJobsPage({
  params,
}: {
  params: Promise<{ squadId: string }>;
}) {
  const { squadId } = await params;
  if (!uuidSchema.safeParse(squadId).success) {
    notFound();
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect(`/login?next=${encodeURIComponent(`/s/${squadId}/jobs`)}`);
  }

  const boardData = await getSquadJobsBoardData(squadId);
  if (!boardData) {
    notFound();
  }

  return (
    <Suspense fallback={<PageSkeleton variant="board" />}>
      <JobsBoardClient
        squad={boardData.squad}
        currentUserId={boardData.currentUserId}
        currentUserRole={boardData.currentUserRole}
        members={boardData.members}
        initialJobs={boardData.jobs}
        initialOffers={boardData.recentOffers}
        workbookSync={boardData.workbookSync}
      />
    </Suspense>
  );
}
