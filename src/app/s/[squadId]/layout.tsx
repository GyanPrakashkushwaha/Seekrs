import type { ReactNode } from 'react';
import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validators/common';
import { getSquadShellData } from '@/lib/queries/war-room';
import { WarRoomShell } from '@/components/shell/WarRoomShell';

export const dynamic = 'force-dynamic';

interface SquadLayoutProps {
  children: ReactNode;
  params: Promise<{ squadId: string }>;
}

export default async function SquadLayout({ children, params }: SquadLayoutProps) {
  const { squadId } = await params;
  const parsedId = uuidSchema.safeParse(squadId);
  if (!parsedId.success) {
    notFound();
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect(`/login?next=${encodeURIComponent(`/s/${parsedId.data}/jobs`)}`);
  }

  const shellData = await getSquadShellData(parsedId.data, user.id);
  if (!shellData) {
    notFound();
  }

  return (
    <WarRoomShell
      squad={shellData.squad}
      currentUser={shellData.currentUser}
      userSquads={shellData.userSquads}
      membersById={shellData.membersById}
      weeklyMomentum={shellData.weeklyMomentum}
      initialActivities={shellData.recentActivities}
    >
      {children}
    </WarRoomShell>
  );
}
