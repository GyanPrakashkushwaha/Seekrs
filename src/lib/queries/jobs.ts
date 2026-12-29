import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database';
import type { Job, JobStatus, Squad } from '@/types/domain';
import { createClient } from '@/lib/supabase/server';
import {
  detectDuplicateJobs,
  type DuplicateJobCandidate,
  type DuplicateJobMatch,
  type JobBoardItem,
  type OfferCelebrationNotice,
  type SquadJobMember,
} from '@/lib/deadline-radar';

export interface WorkbookSyncSummary {
  connected: boolean;
  isEnabled: boolean;
  authMode: 'public_readonly' | 'service_account' | 'oauth' | null;
  lastSyncedAt: string | null;
  pendingOutboxCount: number;
  pendingConflictsCount: number;
}

export interface SquadJobsBoardData {
  squad: Pick<Squad, 'id' | 'name' | 'target_season' | 'role_focus'>;
  currentUserId: string;
  currentUserRole: 'owner' | 'member';
  members: SquadJobMember[];
  jobs: JobBoardItem[];
  recentOffers: OfferCelebrationNotice[];
  workbookSync: WorkbookSyncSummary;
}

export async function findDuplicateJobs(
  supabase: SupabaseClient<Database>,
  squadId: string,
  candidate: DuplicateJobCandidate,
): Promise<DuplicateJobMatch<Job>[]> {
  const { data, error } = await supabase
    .from('jobs')
    .select('*')
    .eq('squad_id', squadId);

  if (error || !data) {
    return [];
  }

  return detectDuplicateJobs(data, candidate);
}

export async function getSquadJobsBoardData(
  squadId: string,
): Promise<SquadJobsBoardData | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return null;
  }

  const [
    squadResult,
    membersResult,
    jobsResult,
    pinsResult,
    upvotesResult,
    statusesResult,
    offersResult,
  ] = await Promise.all([
    supabase
      .from('squads')
      .select('id, name, target_season, role_focus')
      .eq('id', squadId)
      .maybeSingle(),
    supabase
      .from('squad_members')
      .select('user_id, role, joined_at')
      .eq('squad_id', squadId)
      .order('joined_at', { ascending: true }),
    supabase
      .from('jobs')
      .select('*')
      .eq('squad_id', squadId)
      .order('created_at', { ascending: false }),
    supabase
      .from('job_pins')
      .select('*')
      .eq('squad_id', squadId)
      .order('pin_order', { ascending: true })
      .order('created_at', { ascending: true }),
    supabase
      .from('job_upvotes')
      .select('*')
      .eq('squad_id', squadId),
    supabase
      .from('job_member_statuses')
      .select('*')
      .eq('squad_id', squadId),
    supabase
      .from('activity_events')
      .select('id, actor_id, entity_id, metadata, created_at')
      .eq('squad_id', squadId)
      .eq('event_type', 'JOB_OFFER_CELEBRATION')
      .order('created_at', { ascending: false })
      .limit(5),
  ]);

  if (squadResult.error || !squadResult.data) {
    return null;
  }

  const rawMembers = membersResult.data ?? [];
  const currentMembership = rawMembers.find((m) => m.user_id === user.id);
  if (!currentMembership) {
    return null;
  }

  const memberIds = rawMembers.map((m) => m.user_id);
  const { data: profilesData } =
    memberIds.length > 0
      ? await supabase
          .from('profiles')
          .select('id, display_name, avatar_url, timezone')
          .in('id', memberIds)
      : { data: [] };

  const profileMap = new Map(
    (profilesData ?? []).map((p) => [p.id, p]),
  );

  const members: SquadJobMember[] = rawMembers.map((m) => {
    const profile = profileMap.get(m.user_id);
    return {
      userId: m.user_id,
      role: m.role,
      displayName: profile?.display_name?.trim() || 'Squad Member',
      avatarUrl: profile?.avatar_url ?? null,
      timezone: profile?.timezone ?? 'UTC',
    };
  });

  const pinByJobId = new Map(
    (pinsResult.data ?? []).map((pin) => [pin.job_id, pin]),
  );

  const upvotesByJobId = new Map<string, Set<string>>();
  for (const upvote of upvotesResult.data ?? []) {
    let set = upvotesByJobId.get(upvote.job_id);
    if (!set) {
      set = new Set<string>();
      upvotesByJobId.set(upvote.job_id, set);
    }
    set.add(upvote.user_id);
  }

  const statusesByJobId = new Map<string, Record<string, JobStatus>>();
  for (const row of statusesResult.data ?? []) {
    let map = statusesByJobId.get(row.job_id);
    if (!map) {
      map = {};
      statusesByJobId.set(row.job_id, map);
    }
    map[row.user_id] = row.status;
  }

  const jobs: JobBoardItem[] = (jobsResult.data ?? []).map((job) => {
    const pin = pinByJobId.get(job.id);
    const upvoters = upvotesByJobId.get(job.id);
    const memberStatuses: Record<string, JobStatus> = {};

    const jobStatusMap = statusesByJobId.get(job.id) ?? {};
    for (const member of members) {
      memberStatuses[member.userId] = jobStatusMap[member.userId] ?? 'Not Applied';
    }
    for (const [uid, status] of Object.entries(jobStatusMap)) {
      memberStatuses[uid] = status;
    }

    return {
      id: job.id,
      squadId: job.squad_id,
      createdBy: job.created_by,
      url: job.url,
      normalizedUrl: job.normalized_url,
      company: job.company,
      title: job.title,
      location: job.location,
      workMode: job.work_mode,
      compensation: job.compensation,
      deadlineAt: job.deadline_at,
      notes: job.notes,
      tags: job.tags,
      createdAt: job.created_at,
      updatedAt: job.updated_at,
      isPinned: Boolean(pin),
      pinOrder: pin ? pin.pin_order : null,
      pinnedBy: pin ? pin.pinned_by : null,
      upvotesCount: upvoters ? upvoters.size : 0,
      hasUserUpvoted: upvoters ? upvoters.has(user.id) : false,
      myStatus: memberStatuses[user.id] ?? 'Not Applied',
      memberStatuses,
      bucket: job.bucket ?? '',
      stage: job.stage ?? '',
      eligibility: job.eligibility ?? '',
      fitScore:
        job.fit_score === null || job.fit_score === undefined
          ? null
          : Number.isFinite(Number(job.fit_score))
            ? Number(job.fit_score)
            : null,
      sheetTag: job.sheet_tag ?? '',
      postedDeadlineRaw: job.posted_deadline_raw ?? '',
      actionNote: job.action_note ?? '',
      sheetStatus: job.sheet_status ?? '',
      addedOn: job.added_on ?? null,
      externalKey: job.external_key ?? null,
      sourceTab: job.source_tab ?? null,
      isArchivedInSheet: job.is_archived_in_sheet ?? false,
    };
  });

  const workbookSync: WorkbookSyncSummary = {
    connected: false,
    isEnabled: false,
    authMode: null,
    lastSyncedAt: null,
    pendingOutboxCount: 0,
    pendingConflictsCount: 0,
  };

  try {
    const [connRes, outboxRes, conflictsRes] = await Promise.all([
      supabase
        .from('workbook_connections')
        .select('id, is_enabled, auth_mode, last_synced_at')
        .eq('squad_id', squadId)
        .maybeSingle(),
      supabase
        .from('sheet_write_outbox')
        .select('id', { count: 'exact', head: true })
        .eq('squad_id', squadId)
        .in('status', ['PENDING', 'FAILED']),
      supabase
        .from('workbook_sync_conflicts')
        .select('id', { count: 'exact', head: true })
        .eq('squad_id', squadId)
        .eq('resolved_choice', 'PENDING'),
    ]);

    if (!connRes.error && connRes.data) {
      workbookSync.connected = true;
      workbookSync.isEnabled = connRes.data.is_enabled;
      workbookSync.authMode = connRes.data.auth_mode;
      workbookSync.lastSyncedAt = connRes.data.last_synced_at;
    }
    if (!outboxRes.error && typeof outboxRes.count === 'number') {
      workbookSync.pendingOutboxCount = outboxRes.count;
    }
    if (!conflictsRes.error && typeof conflictsRes.count === 'number') {
      workbookSync.pendingConflictsCount = conflictsRes.count;
    }
  } catch {
    // Graceful fallback if workbook tables are not yet migrated in an environment
  }

  const jobLookup = new Map(jobs.map((j) => [j.id, j]));
  const recentOffers: OfferCelebrationNotice[] = (offersResult.data ?? []).map((ev) => {
    const meta =
      ev.metadata && typeof ev.metadata === 'object' && !Array.isArray(ev.metadata)
        ? (ev.metadata as Record<string, unknown>)
        : {};
    const job = jobLookup.get(ev.entity_id);
    const actorProfile = profileMap.get(ev.actor_id);

    const company =
      typeof meta.company === 'string' && meta.company
        ? meta.company
        : (job?.company ?? 'Unknown Company');
    const title =
      typeof meta.title === 'string' && meta.title
        ? meta.title
        : (job?.title ?? 'Role');
    const memberName =
      typeof meta.memberName === 'string' && meta.memberName
        ? meta.memberName
        : (actorProfile?.display_name?.trim() || 'A squad member');

    return {
      id: ev.id,
      jobId: ev.entity_id,
      actorId: ev.actor_id,
      memberName,
      company,
      title,
      createdAt: ev.created_at,
    };
  });

  return {
    squad: squadResult.data,
    currentUserId: user.id,
    currentUserRole: currentMembership.role,
    members,
    jobs,
    recentOffers,
    workbookSync,
  };
}
