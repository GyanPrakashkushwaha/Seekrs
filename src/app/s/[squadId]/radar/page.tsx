import { Suspense } from 'react';
import { notFound, redirect } from 'next/navigation';
import { PageSkeleton } from '@/components/shared/PageSkeleton';
import { RadarBoardClient } from '@/components/radar/RadarBoardClient';
import { getSquadRadarData } from '@/lib/queries/radar';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validators/common';

export const dynamic = 'force-dynamic';

export default async function SquadRadarPage({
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
    redirect(`/login?next=${encodeURIComponent(`/s/${squadId}/radar`)}`);
  }

  const radarData = await getSquadRadarData(squadId);
  if (!radarData) {
    notFound();
  }

  return (
    <Suspense fallback={<PageSkeleton variant="board" />}>
      <RadarBoardClient
        squad={radarData.squad}
        currentUserId={radarData.currentUserId}
        currentUserRole={radarData.currentUserRole}
        members={radarData.members}
        initialItems={radarData.items}
      />
    </Suspense>
  );
}
