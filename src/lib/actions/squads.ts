'use server';

import crypto from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validators/common';
import {
  createSquadSchema,
  joinSquadSchema,
  updateSquadSchema,
} from '@/lib/validators/squad';
import type { ActionResult, Squad } from '@/types/domain';

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateInviteCode(length = 8): string {
  const bytes = crypto.randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i += 1) {
    const byte = bytes[i] ?? 0;
    code += INVITE_ALPHABET[byte % INVITE_ALPHABET.length] ?? 'A';
  }
  return code;
}

export async function createSquadAction(input: {
  name: string;
  targetSeason?: string;
  roleFocus?: string;
}): Promise<ActionResult<Squad>> {
  const parsed = createSquadSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid squad details',
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: 'You must be signed in to create a squad.' };
  }

  const { data, error } = await supabase.rpc('create_squad_with_owner', {
    p_name: parsed.data.name,
    p_target_season: parsed.data.targetSeason,
    p_role_focus: parsed.data.roleFocus,
  });

  if (error || !data) {
    return {
      ok: false,
      error: error?.message ?? 'Failed to create squad. Please try again.',
    };
  }

  revalidatePath('/');
  return { ok: true, data };
}

export async function joinSquadAction(input: {
  inviteCode: string;
}): Promise<ActionResult<Squad>> {
  const parsed = joinSquadSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid invite code format',
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: 'Please sign in before joining a squad.' };
  }

  const { data, error } = await supabase.rpc('join_squad_by_invite_code', {
    p_invite_code: parsed.data.inviteCode,
  });

  if (error || !data) {
    const message =
      error?.message?.includes('INVALID_INVITE_CODE') || error?.code === 'P0002'
        ? 'Invite code was not found or is no longer active.'
        : (error?.message ?? 'Failed to join squad.');
    return { ok: false, error: message };
  }

  revalidatePath('/');
  revalidatePath(`/s/${data.id}`);
  return { ok: true, data };
}

export async function updateSquadSettingsAction(input: {
  squadId: string;
  name: string;
  targetSeason: string;
  roleFocus: string;
}): Promise<ActionResult<Squad>> {
  const parsed = updateSquadSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid squad settings',
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: 'Authentication required.' };
  }

  const { data: membership } = await supabase
    .from('squad_members')
    .select('role')
    .eq('squad_id', parsed.data.squadId)
    .eq('user_id', user.id)
    .maybeSingle();

  if (!membership || membership.role !== 'owner') {
    return { ok: false, error: 'Only squad owners can update squad settings.' };
  }

  const { data, error } = await supabase
    .from('squads')
    .update({
      name: parsed.data.name,
      target_season: parsed.data.targetSeason,
      role_focus: parsed.data.roleFocus,
    })
    .eq('id', parsed.data.squadId)
    .select('*')
    .single();

  if (error || !data) {
    return {
      ok: false,
      error: error?.message ?? 'Unable to update squad settings.',
    };
  }

  revalidatePath(`/s/${parsed.data.squadId}`);
  revalidatePath(`/s/${parsed.data.squadId}/settings`);
  return { ok: true, data };
}

export async function regenerateInviteCodeAction(
  squadId: string,
): Promise<ActionResult<{ inviteCode: string }>> {
  const parsedId = uuidSchema.safeParse(squadId);
  if (!parsedId.success) {
    return { ok: false, error: 'Invalid squad ID.' };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: 'Authentication required.' };
  }

  const { data: membership } = await supabase
    .from('squad_members')
    .select('role')
    .eq('squad_id', parsedId.data)
    .eq('user_id', user.id)
    .maybeSingle();

  if (!membership || membership.role !== 'owner') {
    return { ok: false, error: 'Only squad owners can regenerate the invite code.' };
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const newCode = generateInviteCode(8);
    const { data, error } = await supabase
      .from('squads')
      .update({ invite_code: newCode })
      .eq('id', parsedId.data)
      .select('invite_code')
      .single();

    if (!error && data) {
      revalidatePath(`/s/${parsedId.data}/settings`);
      return { ok: true, data: { inviteCode: data.invite_code } };
    }

    if (error?.code !== '23505') {
      return {
        ok: false,
        error: error?.message ?? 'Failed to regenerate invite code.',
      };
    }
  }

  return {
    ok: false,
    error: 'Could not generate a unique invite code. Please try again.',
  };
}

export async function signOutAction(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect('/login');
}
