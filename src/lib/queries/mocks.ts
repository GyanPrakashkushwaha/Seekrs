import 'server-only';
import { createClient } from '@/lib/supabase/server';
import type { LinkedJobOption, MockProposalBundle, MocksWorkspaceData } from '@/components/mocks/types';
import type {
  MockApproval,
  MockProposal,
  MockRubric,
  MockSlot,
  MockSlotAvailability,
  Profile,
  SquadMemberWithProfile,
} from '@/types/domain';

export type MocksWorkspaceLoadResult =
  | { status: 'unauthenticated' }
  | { status: 'forbidden' }
  | { status: 'ok'; data: MocksWorkspaceData };

export async function getMocksWorkspaceData(squadId: string): Promise<MocksWorkspaceLoadResult> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { status: 'unauthenticated' };
  }

  const { data: squad, error: squadError } = await supabase
    .from('squads')
    .select('id, name')
    .eq('id', squadId)
    .maybeSingle();

  if (squadError || !squad) {
    return { status: 'forbidden' };
  }

  const { data: memberRows, error: membersError } = await supabase
    .from('squad_members')
    .select('*')
    .eq('squad_id', squadId)
    .order('joined_at', { ascending: true });

  if (membersError || !memberRows) {
    return { status: 'forbidden' };
  }

  const isMember = memberRows.some((m) => m.user_id === user.id);
  if (!isMember) {
    return { status: 'forbidden' };
  }

  const memberUserIds = memberRows.map((m) => m.user_id);
  const { data: profileRows } =
    memberUserIds.length > 0
      ? await supabase
          .from('profiles')
          .select(
            'id, display_name, avatar_url, bio, target_roles, graduation_window, timezone, github_url, linkedin_url, leetcode_url, portfolio_url, other_url',
          )
          .in('id', memberUserIds)
      : { data: [] };

  const profileById = new Map<string, SquadMemberWithProfile['profile']>();
  for (const profile of (profileRows ?? []) as Array<
    Pick<
      Profile,
      | 'id'
      | 'display_name'
      | 'avatar_url'
      | 'bio'
      | 'target_roles'
      | 'graduation_window'
      | 'timezone'
      | 'github_url'
      | 'linkedin_url'
      | 'leetcode_url'
      | 'portfolio_url'
      | 'other_url'
    >
  >) {
    profileById.set(profile.id, profile);
  }

  const members: SquadMemberWithProfile[] = memberRows.map((member) => {
    const profile = profileById.get(member.user_id) ?? {
      id: member.user_id,
      display_name: 'Squad Member',
      avatar_url: null,
      bio: '',
      target_roles: [],
      graduation_window: '',
      timezone: 'UTC',
      github_url: null,
      linkedin_url: null,
      leetcode_url: null,
      portfolio_url: null,
      other_url: null,
    };

    return {
      ...member,
      profile,
    };
  });

  const [jobsRes, proposalsRes, slotsRes, availRes, approvalsRes, rubricsRes] = await Promise.all([
    supabase
      .from('jobs')
      .select('id, company, title, work_mode')
      .eq('squad_id', squadId)
      .order('created_at', { ascending: false }),
    supabase
      .from('mock_proposals')
      .select('*')
      .eq('squad_id', squadId)
      .order('created_at', { ascending: false }),
    supabase
      .from('mock_slots')
      .select('*')
      .eq('squad_id', squadId)
      .order('starts_at', { ascending: true })
      .order('slot_order', { ascending: true })
      .order('id', { ascending: true }),
    supabase.from('mock_slot_availability').select('*').eq('squad_id', squadId),
    supabase.from('mock_approvals').select('*').eq('squad_id', squadId),
    supabase
      .from('mock_rubrics')
      .select('*')
      .eq('squad_id', squadId)
      .order('created_at', { ascending: false }),
  ]);

  const jobs: LinkedJobOption[] = jobsRes.data ?? [];
  const jobById = new Map<string, LinkedJobOption>();
  for (const job of jobs) {
    jobById.set(job.id, job);
  }

  const slotsByProposal = new Map<string, MockSlot[]>();
  for (const slot of slotsRes.data ?? []) {
    const existing = slotsByProposal.get(slot.proposal_id) ?? [];
    existing.push(slot);
    slotsByProposal.set(slot.proposal_id, existing);
  }

  const availByProposal = new Map<string, MockSlotAvailability[]>();
  for (const avail of availRes.data ?? []) {
    const existing = availByProposal.get(avail.proposal_id) ?? [];
    existing.push(avail);
    availByProposal.set(avail.proposal_id, existing);
  }

  const approvalsByProposal = new Map<string, MockApproval[]>();
  for (const approval of approvalsRes.data ?? []) {
    const existing = approvalsByProposal.get(approval.proposal_id) ?? [];
    existing.push(approval);
    approvalsByProposal.set(approval.proposal_id, existing);
  }

  const rubricsByProposal = new Map<string, MockRubric[]>();
  for (const rubric of rubricsRes.data ?? []) {
    const existing = rubricsByProposal.get(rubric.proposal_id) ?? [];
    existing.push(rubric);
    rubricsByProposal.set(rubric.proposal_id, existing);
  }

  const proposals: MockProposalBundle[] = ((proposalsRes.data ?? []) as MockProposal[]).map(
    (proposal) => ({
      proposal,
      slots: slotsByProposal.get(proposal.id) ?? [],
      availabilities: availByProposal.get(proposal.id) ?? [],
      approvals: approvalsByProposal.get(proposal.id) ?? [],
      rubrics: rubricsByProposal.get(proposal.id) ?? [],
      linkedJob: proposal.linked_job_id ? (jobById.get(proposal.linked_job_id) ?? null) : null,
    }),
  );

  return {
    status: 'ok',
    data: {
      squadId: squad.id,
      squadName: squad.name,
      currentUserId: user.id,
      members,
      jobs,
      proposals,
    },
  };
}
