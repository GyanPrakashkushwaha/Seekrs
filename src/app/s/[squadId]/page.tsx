import { redirect } from 'next/navigation';

interface SquadIndexPageProps {
  params: Promise<{ squadId: string }>;
}

export default async function SquadIndexPage({ params }: SquadIndexPageProps) {
  const { squadId } = await params;
  redirect(`/s/${squadId}/jobs`);
}
