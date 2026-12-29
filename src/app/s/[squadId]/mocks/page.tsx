import { notFound, redirect } from 'next/navigation';
import { MocksWorkspaceClient } from '@/components/mocks/MocksWorkspaceClient';
import { getMocksWorkspaceData } from '@/lib/queries/mocks';
import { uuidSchema } from '@/lib/validators/common';

export const dynamic = 'force-dynamic';

interface MocksPageProps {
  params: Promise<{ squadId: string }>;
  searchParams: Promise<{ action?: string; mock?: string }>;
}

export default async function MocksPage({ params, searchParams }: MocksPageProps) {
  const { squadId } = await params;
  const parsedSquadId = uuidSchema.safeParse(squadId);
  if (!parsedSquadId.success) {
    notFound();
  }

  const resolvedSearchParams = await searchParams;
  const result = await getMocksWorkspaceData(parsedSquadId.data);

  if (result.status === 'unauthenticated') {
    redirect(`/login?next=${encodeURIComponent(`/s/${parsedSquadId.data}/mocks`)}`);
  }

  if (result.status === 'forbidden') {
    notFound();
  }

  return (
    <MocksWorkspaceClient
      initialData={result.data}
      initialAction={resolvedSearchParams.action}
      initialMockId={resolvedSearchParams.mock}
    />
  );
}
