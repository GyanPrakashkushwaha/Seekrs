'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { recordActivityEvent } from '@/lib/activity';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validators/common';
import {
  createQuestionCommentSchema,
  createQuestionSchema,
  updateQuestionSchema,
  upsertQuestionProgressSchema,
} from '@/lib/validators/question';
import type {
  ActionResult,
  InterviewQuestion,
  QuestionComment,
  QuestionProgress,
} from '@/types/domain';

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

export async function createQuestionAction(
  input: z.input<typeof createQuestionSchema>,
): Promise<ActionResult<InterviewQuestion>> {
  const parsed = createQuestionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: 'Validation failed. Please check your question fields.',
      fieldErrors: toFieldErrors(parsed.error),
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'You must be signed in to post a question.' };
  }

  const data = parsed.data;

  const { data: question, error } = await supabase
    .from('interview_questions')
    .insert({
      squad_id: data.squadId,
      created_by: user.id,
      title: data.title,
      prompt_markdown: data.promptMarkdown,
      company: data.company,
      linked_job_id: data.linkedJobId,
      round_type: data.roundType,
      difficulty: data.difficulty,
      tags: data.tags,
      solution_markdown: data.solutionMarkdown,
      asked_at: data.askedAt,
    })
    .select('*')
    .single();

  if (error || !question) {
    return {
      ok: false,
      error: error?.message ?? 'Failed to create interview question.',
    };
  }

  await recordActivityEvent(supabase, {
    squadId: data.squadId,
    actorId: user.id,
    eventType: 'QUESTION_POSTED',
    entityType: 'interview_question',
    entityId: question.id,
    metadata: {
      title: question.title,
      company: question.company,
      roundType: question.round_type,
      difficulty: question.difficulty,
      targetPath: `/s/${data.squadId}/questions?q=${question.id}`,
    },
  });

  revalidatePath(`/s/${data.squadId}/questions`);
  return { ok: true, data: question };
}

export async function updateQuestionAction(
  input: z.input<typeof updateQuestionSchema>,
): Promise<ActionResult<InterviewQuestion>> {
  const parsed = updateQuestionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: 'Validation failed. Please check your question fields.',
      fieldErrors: toFieldErrors(parsed.error),
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'You must be signed in to update a question.' };
  }

  const data = parsed.data;

  const { data: question, error } = await supabase
    .from('interview_questions')
    .update({
      title: data.title,
      prompt_markdown: data.promptMarkdown,
      company: data.company,
      linked_job_id: data.linkedJobId,
      round_type: data.roundType,
      difficulty: data.difficulty,
      tags: data.tags,
      solution_markdown: data.solutionMarkdown,
      asked_at: data.askedAt,
    })
    .eq('id', data.questionId)
    .eq('squad_id', data.squadId)
    .select('*')
    .single();

  if (error || !question) {
    return {
      ok: false,
      error: error?.message ?? 'Failed to update interview question.',
    };
  }

  revalidatePath(`/s/${data.squadId}/questions`);
  return { ok: true, data: question };
}

const deleteQuestionSchema = z.object({
  squadId: uuidSchema,
  questionId: uuidSchema,
});

export async function deleteQuestionAction(
  input: z.input<typeof deleteQuestionSchema>,
): Promise<ActionResult> {
  const parsed = deleteQuestionSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: 'Invalid question identifier.' };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'You must be signed in to delete a question.' };
  }

  const { data: deleted, error } = await supabase
    .from('interview_questions')
    .delete()
    .eq('id', parsed.data.questionId)
    .eq('squad_id', parsed.data.squadId)
    .select('id')
    .maybeSingle();

  if (error) {
    return { ok: false, error: error.message };
  }
  if (!deleted) {
    return { ok: false, error: 'Question not found or you lack permission to delete it.' };
  }

  revalidatePath(`/s/${parsed.data.squadId}/questions`);
  return { ok: true };
}

export async function upsertQuestionProgressAction(
  input: z.input<typeof upsertQuestionProgressSchema>,
): Promise<ActionResult<QuestionProgress>> {
  const parsed = upsertQuestionProgressSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: 'Invalid progress update.',
      fieldErrors: toFieldErrors(parsed.error),
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'You must be signed in to update question progress.' };
  }

  const { squadId, questionId, status, isBookmarked } = parsed.data;

  const { data: existing } = await supabase
    .from('question_progress')
    .select('status')
    .eq('question_id', questionId)
    .eq('user_id', user.id)
    .maybeSingle();

  const { data: progress, error } = await supabase
    .from('question_progress')
    .upsert(
      {
        squad_id: squadId,
        question_id: questionId,
        user_id: user.id,
        status,
        is_bookmarked: isBookmarked,
      },
      { onConflict: 'question_id,user_id' },
    )
    .select('*')
    .single();

  if (error || !progress) {
    return { ok: false, error: error?.message ?? 'Failed to update progress.' };
  }

  if (status === 'SOLVED' && existing?.status !== 'SOLVED') {
    const { data: q } = await supabase
      .from('interview_questions')
      .select('title, company')
      .eq('id', questionId)
      .eq('squad_id', squadId)
      .maybeSingle();

    await recordActivityEvent(supabase, {
      squadId,
      actorId: user.id,
      eventType: 'QUESTION_SOLVED',
      entityType: 'interview_question',
      entityId: questionId,
      metadata: {
        title: q?.title ?? 'Interview Question',
        company: q?.company ?? '',
        targetPath: `/s/${squadId}/questions?q=${questionId}`,
      },
    });
  }

  revalidatePath(`/s/${squadId}/questions`);
  return { ok: true, data: progress };
}

export async function createQuestionCommentAction(
  input: z.input<typeof createQuestionCommentSchema>,
): Promise<ActionResult<QuestionComment>> {
  const parsed = createQuestionCommentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: 'Validation failed. Please check your comment.',
      fieldErrors: toFieldErrors(parsed.error),
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'You must be signed in to post a comment.' };
  }

  const { squadId, questionId, parentCommentId, body } = parsed.data;

  const { data: comment, error } = await supabase
    .from('question_comments')
    .insert({
      squad_id: squadId,
      question_id: questionId,
      parent_comment_id: parentCommentId,
      author_id: user.id,
      body,
    })
    .select('*')
    .single();

  if (error || !comment) {
    return { ok: false, error: error?.message ?? 'Failed to post comment.' };
  }

  revalidatePath(`/s/${squadId}/questions`);
  return { ok: true, data: comment };
}

const deleteQuestionCommentSchema = z.object({
  squadId: uuidSchema,
  commentId: uuidSchema,
});

export async function deleteQuestionCommentAction(
  input: z.input<typeof deleteQuestionCommentSchema>,
): Promise<ActionResult> {
  const parsed = deleteQuestionCommentSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: 'Invalid comment identifier.' };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'You must be signed in to delete a comment.' };
  }

  const { data: deleted, error } = await supabase
    .from('question_comments')
    .delete()
    .eq('id', parsed.data.commentId)
    .eq('squad_id', parsed.data.squadId)
    .select('id')
    .maybeSingle();

  if (error) {
    return { ok: false, error: error.message };
  }
  if (!deleted) {
    return { ok: false, error: 'Comment not found or you lack permission to delete it.' };
  }

  revalidatePath(`/s/${parsed.data.squadId}/questions`);
  return { ok: true };
}
