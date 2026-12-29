'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validators/common';
import { updateProfileSchema } from '@/lib/validators/profile';
import type { ActionResult, Profile } from '@/types/domain';

const updateProfileWithSquadSchema = updateProfileSchema.extend({
  squadId: uuidSchema.optional(),
});

function toFieldErrors(err: z.ZodError): Record<string, string[]> {
  const flattened = err.flatten().fieldErrors;
  const result: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(flattened)) {
    if (Array.isArray(v) && v.length > 0) {
      result[k] = v;
    }
  }
  return result;
}

export async function updateProfileAction(
  input: z.input<typeof updateProfileWithSquadSchema>,
): Promise<ActionResult<Profile>> {
  const parsed = updateProfileWithSquadSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: 'Validation failed. Please check your profile details.',
      fieldErrors: toFieldErrors(parsed.error),
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'You must be signed in to update your profile.' };
  }

  const data = parsed.data;

  const { data: profile, error } = await supabase
    .from('profiles')
    .update({
      display_name: data.displayName,
      bio: data.bio,
      target_roles: data.targetRoles,
      graduation_window: data.graduationWindow,
      timezone: data.timezone,
      github_url: data.githubUrl,
      linkedin_url: data.linkedinUrl,
      leetcode_url: data.leetcodeUrl,
      portfolio_url: data.portfolioUrl,
      other_url: data.otherUrl,
    })
    .eq('id', user.id)
    .select('*')
    .single();

  if (error || !profile) {
    return { ok: false, error: error?.message ?? 'Failed to update profile.' };
  }

  if (data.squadId) {
    revalidatePath(`/s/${data.squadId}/roster`);
  }

  return { ok: true, data: profile };
}
