import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { RosterClient } from '@/components/roster/RosterClient';
import { PageSkeleton } from '@/components/shared/PageSkeleton';
import { getSquadRosterData } from '@/lib/queries/roster';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validators/common';

export const dynamic = 'force-dynamic';

export default async function SquadRosterPage({
  params,
}: {
  params: Promise<{ squadId: string }>;
}) {
  const { squadId } = await params;

  if (!uuidSchema.safeParse(squadId).success) {
    redirect('/');
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect(`/login?next=${encodeURIComponent(`/s/${squadId}/roster`)}`);
  }

  const { data: membership } = await supabase
    .from('squad_members')
    .select('role')
    .eq('squad_id', squadId)
    .eq('user_id', user.id)
    .maybeSingle();

  if (!membership) {
    redirect('/');
  }

  const data = await getSquadRosterData(squadId);

  return (
    <div className="mx-auto max-w-7xl p-4 sm:p-6">
      <Suspense fallback={<PageSkeleton variant="split" />}>
        <RosterClient
          squadId={squadId}
          viewerUserId={user.id}
          isSquadOwner={membership.role === 'owner'}
          members={data.members}
        />
      </Suspense>
    </div>
  );
}
