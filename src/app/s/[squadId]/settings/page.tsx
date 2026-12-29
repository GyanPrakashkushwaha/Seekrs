import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validators/common';
import { getSquadShellData } from '@/lib/queries/war-room';
import { getSquadWorkbookSettingsData } from '@/lib/queries/workbook';
import { SquadSettingsClient } from '@/components/squads/SquadSettingsClient';

export const dynamic = 'force-dynamic';

interface SquadSettingsPageProps {
  params: Promise<{ squadId: string }>;
}

export default async function SquadSettingsPage({ params }: SquadSettingsPageProps) {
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
    redirect(`/login?next=${encodeURIComponent(`/s/${parsedId.data}/settings`)}`);
  }

  const [shellData, workbookData] = await Promise.all([
    getSquadShellData(parsedId.data, user.id),
    getSquadWorkbookSettingsData(parsedId.data),
  ]);
  if (!shellData) {
    notFound();
  }

  return (
    <SquadSettingsClient
      squad={shellData.squad}
      userRole={shellData.userRole}
      members={shellData.members}
      workbookData={workbookData}
    />
  );
}
