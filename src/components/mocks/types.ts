import type {
  Job,
  MockApproval,
  MockProposal,
  MockRubric,
  MockSlot,
  MockSlotAvailability,
  SquadMemberWithProfile,
} from '@/types/domain';

export type LinkedJobOption = Pick<Job, 'id' | 'company' | 'title' | 'work_mode'>;

export interface MockProposalBundle {
  proposal: MockProposal;
  slots: MockSlot[];
  availabilities: MockSlotAvailability[];
  approvals: MockApproval[];
  rubrics: MockRubric[];
  linkedJob: LinkedJobOption | null;
}

export interface MocksWorkspaceData {
  squadId: string;
  squadName: string;
  currentUserId: string;
  members: SquadMemberWithProfile[];
  jobs: LinkedJobOption[];
  proposals: MockProposalBundle[];
}
