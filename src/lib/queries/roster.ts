import 'server-only';
import { createClient } from '@/lib/supabase/server';
import { mapCacheRowToEntry, type ExternalStatsEntry } from '@/lib/external-stats';
import type { ResumeComment, SquadMemberWithProfile } from '@/types/domain';

export interface ResumeCommentAuthor {
  id: string;
  display_name: string;
  avatar_url: string | null;
}

export interface ResumeCommentWithAuthors extends ResumeComment {
  author: ResumeCommentAuthor;
  resolver: { id: string; display_name: string } | null;
}

export interface RosterMemberData extends SquadMemberWithProfile {
  stats: {
    github?: ExternalStatsEntry;
    leetcode?: ExternalStatsEntry;
  };
  comments: ResumeCommentWithAuthors[];
  openCommentsCount: number;
  resolvedCommentsCount: number;
}

export interface SquadRosterData {
  members: RosterMemberData[];
}

export async function getSquadRosterData(squadId: string): Promise<SquadRosterData> {
  const supabase = await createClient();

  const [membersRes, statsRes, commentsRes] = await Promise.all([
    supabase
      .from('squad_members')
      .select(
        `
        id,
        squad_id,
        user_id,
        role,
        resume_path,
        resume_file_name,
        resume_size_bytes,
        resume_updated_at,
        joined_at,
        profile:profiles!squad_members_user_id_fkey(
          id,
          display_name,
          avatar_url,
          bio,
          target_roles,
          graduation_window,
          timezone,
          github_url,
          linkedin_url,
          leetcode_url,
          portfolio_url,
          other_url
        )
      `,
      )
      .eq('squad_id', squadId)
      .order('joined_at', { ascending: true }),
    supabase.from('external_stats_cache').select('*').eq('squad_id', squadId),
    supabase
      .from('resume_comments')
      .select('*')
      .eq('squad_id', squadId)
      .order('created_at', { ascending: true }),
  ]);

  if (membersRes.error) {
    throw new Error(`Failed to load squad roster: ${membersRes.error.message}`);
  }

  const profilesById = new Map<string, SquadMemberWithProfile['profile']>();
  const rawMembers = membersRes.data ?? [];

  for (const row of rawMembers) {
    const rawProfile = row.profile as
      | SquadMemberWithProfile['profile']
      | Array<SquadMemberWithProfile['profile']>
      | null;
    const p = Array.isArray(rawProfile) ? rawProfile[0] : rawProfile;
    const profile: SquadMemberWithProfile['profile'] = p ?? {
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
    profilesById.set(row.user_id, profile);
  }

  const now = new Date();
  const statsByUser = new Map<
    string,
    { github?: ExternalStatsEntry; leetcode?: ExternalStatsEntry }
  >();
  for (const row of statsRes.data ?? []) {
    const existing = statsByUser.get(row.user_id) ?? {};
    existing[row.provider] = mapCacheRowToEntry(row, now);
    statsByUser.set(row.user_id, existing);
  }

  const commentsByTarget = new Map<string, ResumeCommentWithAuthors[]>();
  for (const c of commentsRes.data ?? []) {
    const authorProfile = profilesById.get(c.author_id);
    const resolverProfile = c.resolved_by ? profilesById.get(c.resolved_by) : undefined;
    const item: ResumeCommentWithAuthors = {
      ...c,
      author: {
        id: c.author_id,
        display_name: authorProfile?.display_name ?? 'Squad Member',
        avatar_url: authorProfile?.avatar_url ?? null,
      },
      resolver: c.resolved_by
        ? {
            id: c.resolved_by,
            display_name: resolverProfile?.display_name ?? 'Squad Member',
          }
        : null,
    };
    const list = commentsByTarget.get(c.target_user_id) ?? [];
    list.push(item);
    commentsByTarget.set(c.target_user_id, list);
  }

  const members: RosterMemberData[] = rawMembers
    .map((row) => {
      const profile = profilesById.get(row.user_id)!;
      const comments = commentsByTarget.get(row.user_id) ?? [];
      return {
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
        stats: statsByUser.get(row.user_id) ?? {},
        comments,
        openCommentsCount: comments.filter((c) => c.status === 'OPEN').length,
        resolvedCommentsCount: comments.filter((c) => c.status === 'RESOLVED').length,
      };
    })
    .sort((a, b) => {
      if (a.role !== b.role) return a.role === 'owner' ? -1 : 1;
      return a.profile.display_name.localeCompare(b.profile.display_name);
    });

  return { members };
}
