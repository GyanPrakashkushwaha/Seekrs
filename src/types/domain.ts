import type { TableRow } from './database';

export type Profile = TableRow<'profiles'>;
export type Squad = TableRow<'squads'>;
export type SquadMember = TableRow<'squad_members'>;
export type Job = TableRow<'jobs'>;
export type JobPin = TableRow<'job_pins'>;
export type JobUpvote = TableRow<'job_upvotes'>;
export type JobMemberStatus = TableRow<'job_member_statuses'>;
export type MockProposal = TableRow<'mock_proposals'>;
export type MockSlot = TableRow<'mock_slots'>;
export type MockSlotAvailability = TableRow<'mock_slot_availability'>;
export type MockApproval = TableRow<'mock_approvals'>;
export type MockRubric = TableRow<'mock_rubrics'>;
export type InterviewQuestion = TableRow<'interview_questions'>;
export type QuestionProgress = TableRow<'question_progress'>;
export type QuestionComment = TableRow<'question_comments'>;
export type ResumeComment = TableRow<'resume_comments'>;
export type ActivityEvent = TableRow<'activity_events'>;
export type ExternalStatsCache = TableRow<'external_stats_cache'>;
export type CompanyRadar = TableRow<'company_radar'>;
export type WorkbookConnection = Omit<TableRow<'workbook_connections'>, 'encrypted_credentials'>;
export type WorkbookTabMapping = TableRow<'workbook_tab_mappings'>;
export type SheetWriteOutboxItem = TableRow<'sheet_write_outbox'>;
export type WorkbookSyncLog = TableRow<'workbook_sync_logs'>;
export type WorkbookSyncConflict = TableRow<'workbook_sync_conflicts'>;

export type WorkMode = Job['work_mode'];
export type JobStatus = JobMemberStatus['status'];
export type MockFocusTopic = MockProposal['focus_topic'];
export type MockProposalStatus = MockProposal['status'];
export type MockDecision = MockApproval['decision'];
export type MockAvailabilityStatus = MockSlotAvailability['status'];
export type MockRecommendation = MockRubric['overall_recommendation'];
export type QuestionRoundType = InterviewQuestion['round_type'];
export type QuestionDifficulty = InterviewQuestion['difficulty'];
export type QuestionProgressStatus = QuestionProgress['status'];
export type ResumeCommentStatus = ResumeComment['status'];
export type ActivityEventType = ActivityEvent['event_type'];
export type ActivityEntityType = ActivityEvent['entity_type'];
export type StatsProvider = ExternalStatsCache['provider'];
export type StatsFetchStatus = ExternalStatsCache['fetch_status'];
export type RadarOutreachStatus = CompanyRadar['outreach_status'];
export type WorkbookAuthMode = WorkbookConnection['auth_mode'];
export type WorkbookStatusSyncMode = WorkbookConnection['status_sync_mode'];
export type WorkbookConflictPolicy = WorkbookConnection['conflict_policy'];
export type WorkbookTabType = WorkbookTabMapping['tab_type'];
export type OutboxEntityType = SheetWriteOutboxItem['entity_type'];
export type OutboxOperation = SheetWriteOutboxItem['operation'];
export type OutboxStatus = SheetWriteOutboxItem['status'];
export type SyncDirection = WorkbookSyncLog['direction'];
export type SyncLogStatus = WorkbookSyncLog['status'];
export type SyncConflictChoice = WorkbookSyncConflict['resolved_choice'];

export type WorkspaceSection =
  | 'jobs'
  | 'radar'
  | 'mocks'
  | 'questions'
  | 'roster'
  | 'settings';

export interface InvitePreview {
  squad_id: string;
  name: string;
  target_season: string;
  role_focus: string;
  member_count: number;
}

export interface SquadMemberWithProfile extends SquadMember {
  profile: Pick<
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
  >;
}

export interface PresencePeerState {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  activeSection: WorkspaceSection;
  onlineAt: string;
}

export interface ParsedJobResult {
  url: string;
  normalizedUrl: string;
  company?: string;
  title?: string;
  location?: string;
  workMode?: WorkMode;
  compensation?: string;
  deadlineAt?: string;
  notes?: string;
}

export interface ParseJobUrlResponse {
  ok: boolean;
  code:
    | 'PARSED'
    | 'INVALID_URL'
    | 'SSRF_BLOCKED'
    | 'TOO_MANY_REDIRECTS'
    | 'TIMEOUT'
    | 'BODY_TOO_LARGE'
    | 'FETCH_FAILED';
  fallbackRequired: boolean;
  message?: string;
  data: ParsedJobResult | { url: string; normalizedUrl: string | null } | null;
}

export interface ActionResult<T = void> {
  ok: boolean;
  data?: T;
  error?: string;
  fieldErrors?: Record<string, string[]>;
}
