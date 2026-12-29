'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { recordActivityEvent } from '@/lib/activity';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validators/common';
import {
  createResumeCommentSchema,
  updateResumeCommentSchema,
} from '@/lib/validators/profile';
import type { ActionResult, ResumeComment } from '@/types/domain';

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

export async function createResumeCommentAction(
  input: z.input<typeof createResumeCommentSchema>,
): Promise<ActionResult<ResumeComment>> {
  const parsed = createResumeCommentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: 'Validation failed. Please check your resume comment.',
      fieldErrors: toFieldErrors(parsed.error),
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'You must be signed in to leave feedback.' };
  }

  const { squadId, targetUserId, anchorSection, pageNumber, body } = parsed.data;

  const { data: comment, error } = await supabase
    .from('resume_comments')
    .insert({
      squad_id: squadId,
      target_user_id: targetUserId,
      author_id: user.id,
      anchor_section: anchorSection,
      page_number: pageNumber,
      body,
      status: 'OPEN',
    })
    .select('*')
    .single();

  if (error || !comment) {
    return { ok: false, error: error?.message ?? 'Failed to add resume comment.' };
  }

  await recordActivityEvent(supabase, {
    squadId,
    actorId: user.id,
    eventType: 'RESUME_COMMENT_ADDED',
    entityType: 'resume',
    entityId: targetUserId,
    metadata: {
      anchorSection,
      targetUserId,
      targetPath: `/s/${squadId}/roster?member=${targetUserId}`,
    },
  });

  revalidatePath(`/s/${squadId}/roster`);
  return { ok: true, data: comment };
}

export async function updateResumeCommentStatusAction(
  input: z.input<typeof updateResumeCommentSchema>,
): Promise<ActionResult<ResumeComment>> {
  const parsed = updateResumeCommentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: 'Invalid status update.',
      fieldErrors: toFieldErrors(parsed.error),
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'You must be signed in to update feedback status.' };
  }

  const { commentId, squadId, status } = parsed.data;

  const updateFields =
    status === 'RESOLVED'
      ? {
          status: 'RESOLVED' as const,
          resolved_by: user.id,
          resolved_at: new Date().toISOString(),
        }
      : {
          status: 'OPEN' as const,
          resolved_by: null,
          resolved_at: null,
        };

  const { data: updated, error } = await supabase
    .from('resume_comments')
    .update(updateFields)
    .eq('id', commentId)
    .eq('squad_id', squadId)
    .select('*')
    .single();

  if (error || !updated) {
    return { ok: false, error: error?.message ?? 'Failed to update comment status.' };
  }

  if (status === 'RESOLVED') {
    await recordActivityEvent(supabase, {
      squadId,
      actorId: user.id,
      eventType: 'RESUME_COMMENT_RESOLVED',
      entityType: 'resume',
      entityId: updated.target_user_id,
      metadata: {
        anchorSection: updated.anchor_section,
        targetUserId: updated.target_user_id,
        targetPath: `/s/${squadId}/roster?member=${updated.target_user_id}`,
      },
    });
  }

  revalidatePath(`/s/${squadId}/roster`);
  return { ok: true, data: updated };
}

const deleteResumeCommentSchema = z.object({
  squadId: uuidSchema,
  commentId: uuidSchema,
});

export async function deleteResumeCommentAction(
  input: z.input<typeof deleteResumeCommentSchema>,
): Promise<ActionResult> {
  const parsed = deleteResumeCommentSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: 'Invalid comment identifier.' };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'You must be signed in to delete feedback.' };
  }

  const { data: deleted, error } = await supabase
    .from('resume_comments')
    .delete()
    .eq('id', parsed.data.commentId)
    .eq('squad_id', parsed.data.squadId)
    .select('id')
    .maybeSingle();

  if (error) {
    return { ok: false, error: error.message };
  }
  if (!deleted) {
    return { ok: false, error: 'Feedback comment not found or you lack permission to delete it.' };
  }

  revalidatePath(`/s/${parsed.data.squadId}/roster`);
  return { ok: true };
}
