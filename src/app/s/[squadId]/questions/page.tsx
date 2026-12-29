import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { QuestionVaultClient } from '@/components/questions/QuestionVaultClient';
import { PageSkeleton } from '@/components/shared/PageSkeleton';
import { getQuestionVaultData } from '@/lib/queries/questions';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validators/common';

export const dynamic = 'force-dynamic';

export default async function SquadQuestionsPage({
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
    redirect(`/login?next=${encodeURIComponent(`/s/${squadId}/questions`)}`);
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

  const data = await getQuestionVaultData(squadId, user.id);

  return (
    <div className="mx-auto max-w-7xl p-4 sm:p-6">
      <Suspense fallback={<PageSkeleton variant="board" />}>
        <QuestionVaultClient
          squadId={squadId}
          viewerUserId={user.id}
          isSquadOwner={membership.role === 'owner'}
          questions={data.questions}
          jobs={data.jobs}
          members={data.members}
        />
      </Suspense>
    </div>
  );
}
