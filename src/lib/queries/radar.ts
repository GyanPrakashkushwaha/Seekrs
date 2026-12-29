import 'server-only';
import { createClient } from '@/lib/supabase/server';
import type { CompanyRadar, Squad } from '@/types/domain';

export interface SquadRadarMember {
  userId: string;
  role: 'owner' | 'member';
  displayName: string;
  avatarUrl: string | null;
}

export interface SquadRadarData {
  squad: Pick<Squad, 'id' | 'name' | 'target_season' | 'role_focus'>;
  currentUserId: string;
  currentUserRole: 'owner' | 'member';
  members: SquadRadarMember[];
  items: CompanyRadar[];
}

export async function getSquadRadarData(
  squadId: string,
): Promise<SquadRadarData | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return null;
  }

  const [squadResult, membersResult, radarResult] = await Promise.all([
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
      .from('company_radar')
      .select('*')
      .eq('squad_id', squadId)
      .order('created_at', { ascending: false }),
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
          .select('id, display_name, avatar_url')
          .in('id', memberIds)
      : { data: [] };

  const profileMap = new Map((profilesData ?? []).map((p) => [p.id, p]));

  const members: SquadRadarMember[] = rawMembers.map((m) => {
    const profile = profileMap.get(m.user_id);
    return {
      userId: m.user_id,
      role: m.role,
      displayName: profile?.display_name?.trim() || 'Squad Member',
      avatarUrl: profile?.avatar_url ?? null,
    };
  });

  return {
    squad: squadResult.data,
    currentUserId: user.id,
    currentUserRole: currentMembership.role,
    members,
    items: radarResult.data ?? [],
  };
}
