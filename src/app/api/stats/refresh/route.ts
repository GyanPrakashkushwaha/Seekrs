import { NextResponse } from 'next/server';
import { getOrRefreshMemberStats } from '@/lib/external-stats';
import { createClient } from '@/lib/supabase/server';
import { refreshStatsSchema } from '@/lib/validators/profile';

export async function POST(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 });
    }

    const parsed = refreshStatsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: 'Invalid request parameters', issues: parsed.error.issues },
        { status: 400 },
      );
    }

    const { squadId, userId, force } = parsed.data;

    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { data: viewerMember } = await supabase
      .from('squad_members')
      .select('id')
      .eq('squad_id', squadId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!viewerMember) {
      return NextResponse.json({ ok: false, error: 'Forbidden' }, { status: 403 });
    }

    const { data: targetMember } = await supabase
      .from('squad_members')
      .select('user_id')
      .eq('squad_id', squadId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!targetMember) {
      return NextResponse.json(
        { ok: false, error: 'Target user is not a member of this squad' },
        { status: 404 },
      );
    }

    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('github_url, leetcode_url')
      .eq('id', userId)
      .maybeSingle();

    if (profileError || !profile) {
      return NextResponse.json({ ok: false, error: 'Profile not found' }, { status: 404 });
    }

    const bundle = await getOrRefreshMemberStats(supabase, {
      squadId,
      userId,
      profile,
      force,
    });

    return NextResponse.json({
      ok: true,
      cached: bundle.cached,
      stale: bundle.stale,
      providers: bundle.providers,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to refresh stats';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
