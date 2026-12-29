import { NextResponse } from 'next/server';
import { generateMockIcs } from '@/lib/ics';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validators/common';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  context: { params: Promise<{ proposalId: string }> },
) {
  const { proposalId } = await context.params;
  const parsedId = uuidSchema.safeParse(proposalId);
  if (!parsedId.success) {
    return NextResponse.json({ error: 'Invalid proposal ID' }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { data: proposal, error: proposalError } = await supabase
    .from('mock_proposals')
    .select(
      'id, squad_id, title, focus_topic, custom_topic, linked_job_id, interviewer_id, interviewee_id, observer_ids, duration_minutes, meeting_link, status, locked_slot_id, version',
    )
    .eq('id', parsedId.data)
    .maybeSingle();

  if (proposalError || !proposal) {
    return NextResponse.json({ error: 'Mock proposal not found' }, { status: 404 });
  }

  const { data: membership } = await supabase
    .from('squad_members')
    .select('id')
    .eq('squad_id', proposal.squad_id)
    .eq('user_id', user.id)
    .maybeSingle();

  if (!membership) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  if (
    (proposal.status !== 'LOCKED' && proposal.status !== 'COMPLETED') ||
    !proposal.locked_slot_id
  ) {
    return NextResponse.json(
      { error: 'Calendar export is only available once a mock slot is locked' },
      { status: 409 },
    );
  }

  const { data: lockedSlot, error: slotError } = await supabase
    .from('mock_slots')
    .select('id, starts_at, ends_at')
    .eq('id', proposal.locked_slot_id)
    .eq('proposal_id', proposal.id)
    .maybeSingle();

  if (slotError || !lockedSlot) {
    return NextResponse.json({ error: 'Locked slot not found' }, { status: 404 });
  }

  const participantIds = Array.from(
    new Set([proposal.interviewer_id, proposal.interviewee_id, ...proposal.observer_ids]),
  );

  const [{ data: profiles }, { data: linkedJob }] = await Promise.all([
    supabase.from('profiles').select('id, display_name').in('id', participantIds),
    proposal.linked_job_id
      ? supabase
          .from('jobs')
          .select('company, title')
          .eq('id', proposal.linked_job_id)
          .eq('squad_id', proposal.squad_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const nameById = new Map<string, string>();
  for (const profile of profiles ?? []) {
    nameById.set(profile.id, profile.display_name || 'Squad Member');
  }

  const topicLabel =
    proposal.focus_topic === 'Custom' && proposal.custom_topic
      ? proposal.custom_topic
      : proposal.focus_topic;

  const descriptionLines = [
    `Topic: ${topicLabel} (${proposal.duration_minutes} min)`,
    `Interviewer: ${nameById.get(proposal.interviewer_id) ?? 'Squad Member'}`,
    `Interviewee: ${nameById.get(proposal.interviewee_id) ?? 'Squad Member'}`,
  ];

  if (proposal.observer_ids.length > 0) {
    const observerNames = proposal.observer_ids
      .map((id) => nameById.get(id) ?? 'Squad Member')
      .join(', ');
    descriptionLines.push(`Observers: ${observerNames}`);
  }

  if (linkedJob) {
    descriptionLines.push(`Linked Job: ${linkedJob.company} — ${linkedJob.title}`);
  }

  if (proposal.meeting_link) {
    descriptionLines.push(`Meeting Link: ${proposal.meeting_link}`);
  }

  const icsBody = generateMockIcs({
    proposalId: proposal.id,
    version: proposal.version,
    title: `Seekrs Mock: ${proposal.title}`,
    startsAt: lockedSlot.starts_at,
    endsAt: lockedSlot.ends_at,
    description: descriptionLines.join('\n'),
    location: proposal.meeting_link ?? 'Seekrs War Room',
    url: proposal.meeting_link,
  });

  return new NextResponse(icsBody, {
    status: 200,
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="seekrs-mock-${proposal.id}.ics"`,
      'Cache-Control': 'no-store',
    },
  });
}
