import 'server-only';

import { createClient } from '@/lib/supabase/server';
import type {
  ActivityEvent,
  Squad,
  SquadMemberWithProfile,
} from '@/types/domain';

export interface UserSquadSummary {
  squad: Squad;
  role: 'owner' | 'member';
  joinedAt: string;
}

export interface WeeklyMomentum {
  jobsAdded: number;
  applications: number;
  mocksCompleted: number;
  questionsSolved: number;
}

export interface ActivityEventWithActor extends ActivityEvent {
  actorName: string;
  actorAvatarUrl: string | null;
}

export interface SquadMemberLookup {
  displayName: string;
  avatarUrl: string | null;
}

export interface SquadShellData {
  squad: Squad;
  userRole: 'owner' | 'member';
  currentUser: {
    id: string;
    displayName: string;
    avatarUrl: string | null;
  };
  userSquads: UserSquadSummary[];
  members: SquadMemberWithProfile[];
  membersById: Record<string, SquadMemberLookup>;
  weeklyMomentum: WeeklyMomentum;
  recentActivities: ActivityEventWithActor[];
}

export async function getUserSquads(userId: string): Promise<UserSquadSummary[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('squad_members')
    .select(
      'role, joined_at, squad:squads(id, name, target_season, role_focus, invite_code, created_by, created_at, updated_at)',
    )
    .eq('user_id', userId)
    .order('joined_at', { ascending: false });

  if (error || !data) {
    return [];
  }

  const summaries: UserSquadSummary[] = [];
  for (const row of data) {
    const squadData = Array.isArray(row.squad) ? row.squad[0] : row.squad;
    if (squadData) {
      summaries.push({
        squad: squadData,
        role: row.role,
        joinedAt: row.joined_at,
      });
    }
  }
  return summaries;
}

export async function getSquadShellData(
  squadId: string,
  userId: string,
): Promise<SquadShellData | null> {
  const supabase = await createClient();

  const { data: membership, error: membershipError } = await supabase
    .from('squad_members')
    .select('role')
    .eq('squad_id', squadId)
    .eq('user_id', userId)
    .maybeSingle();

  if (membershipError || !membership) {
    return null;
  }

  const sevenDaysAgoIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const [
    squadResult,
    userSquads,
    membersResult,
    jobsCountResult,
    applicationsCountResult,
    mocksCompletedCountResult,
    questionsSolvedCountResult,
    activitiesResult,
  ] = await Promise.all([
    supabase.from('squads').select('*').eq('id', squadId).single(),
    getUserSquads(userId),
    supabase
      .from('squad_members')
      .select(
        'id, squad_id, user_id, role, resume_path, resume_file_name, resume_size_bytes, resume_updated_at, joined_at, profile:profiles(id, display_name, avatar_url, bio, target_roles, graduation_window, timezone, github_url, linkedin_url, leetcode_url, portfolio_url, other_url)',
      )
      .eq('squad_id', squadId)
      .order('joined_at', { ascending: true }),
    supabase
      .from('jobs')
      .select('id', { count: 'exact', head: true })
      .eq('squad_id', squadId)
      .gte('created_at', sevenDaysAgoIso),
    supabase
      .from('job_member_statuses')
      .select('id', { count: 'exact', head: true })
      .eq('squad_id', squadId)
      .neq('status', 'Not Applied')
      .gte('updated_at', sevenDaysAgoIso),
    supabase
      .from('mock_proposals')
      .select('id', { count: 'exact', head: true })
      .eq('squad_id', squadId)
      .eq('status', 'COMPLETED')
      .gte('updated_at', sevenDaysAgoIso),
    supabase
      .from('question_progress')
      .select('id', { count: 'exact', head: true })
      .eq('squad_id', squadId)
      .eq('status', 'SOLVED')
      .gte('updated_at', sevenDaysAgoIso),
    supabase
      .from('activity_events')
      .select('*')
      .eq('squad_id', squadId)
      .order('created_at', { ascending: false })
      .limit(30),
  ]);

  if (squadResult.error || !squadResult.data) {
    return null;
  }

  const members: SquadMemberWithProfile[] = [];
  const membersById: Record<string, SquadMemberLookup> = {};

  for (const row of membersResult.data ?? []) {
    const profileRaw = Array.isArray(row.profile) ? row.profile[0] : row.profile;
    const profile = profileRaw ?? {
      id: row.user_id,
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

    const displayName = profile.display_name.trim() || 'Squad Member';
    membersById[row.user_id] = {
      displayName,
      avatarUrl: profile.avatar_url,
    };

    members.push({
      id: row.id,
      squad_id: row.squad_id,
      user_id: row.user_id,
      role: row.role,
      resume_path: row.resume_path,
      resume_file_name: row.resume_file_name,
      resume_size_bytes: row.resume_size_bytes,
      resume_updated_at: row.resume_updated_at,
      joined_at: row.joined_at,
      profile,
    });
  }

  const currentMemberLookup = membersById[userId];
  const currentUser = {
    id: userId,
    displayName: currentMemberLookup?.displayName ?? 'Squad Member',
    avatarUrl: currentMemberLookup?.avatarUrl ?? null,
  };

  const weeklyMomentum: WeeklyMomentum = {
    jobsAdded: jobsCountResult.count ?? 0,
    applications: applicationsCountResult.count ?? 0,
    mocksCompleted: mocksCompletedCountResult.count ?? 0,
    questionsSolved: questionsSolvedCountResult.count ?? 0,
  };

  const recentActivities: ActivityEventWithActor[] = (activitiesResult.data ?? []).map((ev) => {
    const actor = membersById[ev.actor_id];
    return {
      ...ev,
      actorName: actor?.displayName ?? 'Squad Member',
      actorAvatarUrl: actor?.avatarUrl ?? null,
    };
  });

  return {
    squad: squadResult.data,
    userRole: membership.role,
    currentUser,
    userSquads,
    members,
    membersById,
    weeklyMomentum,
    recentActivities,
  };
}
