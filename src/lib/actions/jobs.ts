'use server';

import { revalidatePath } from 'next/cache';
import type { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { recordActivityEvent } from '@/lib/activity';
import { enqueueJobOutbox } from '@/lib/workbook/outbox';
import { normalizeJobUrl, uuidSchema } from '@/lib/validators/common';
import {
  createJobSchema,
  toggleJobPinSchema,
  updateJobSchema,
  updateJobStatusSchema,
} from '@/lib/validators/job';
import type { ActionResult, Job, JobStatus } from '@/types/domain';

function toFieldErrors(
  flattened: Record<string, string[] | undefined>,
): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const [key, messages] of Object.entries(flattened)) {
    if (messages && messages.length > 0) {
      result[key] = messages;
    }
  }
  return result;
}

export async function createJob(
  input: z.input<typeof createJobSchema>,
): Promise<ActionResult<Job>> {
  const parsed = createJobSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid job opportunity input.',
      fieldErrors: toFieldErrors(parsed.error.flatten().fieldErrors),
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: 'You must be signed in to post a job.' };
  }

  const data = parsed.data;
  const normalizedUrl = data.url ? normalizeJobUrl(data.url) : null;

  const { data: created, error } = await supabase
    .from('jobs')
    .insert({
      squad_id: data.squadId,
      created_by: user.id,
      url: data.url,
      normalized_url: normalizedUrl,
      company: data.company,
      title: data.title,
      location: data.location,
      work_mode: data.workMode,
      compensation: data.compensation,
      deadline_at: data.deadlineAt,
      notes: data.notes,
      tags: data.tags,
      bucket: data.bucket,
      stage: data.stage,
      eligibility: data.eligibility,
      fit_score: data.fitScore,
      sheet_tag: data.sheetTag,
      posted_deadline_raw: data.postedDeadlineRaw,
      action_note: data.actionNote,
      sheet_status: data.sheetStatus,
      added_on: data.addedOn,
    })
    .select('*')
    .single();

  if (error || !created) {
    return {
      ok: false,
      error: error?.message ?? 'Failed to create job opportunity.',
    };
  }

  await recordActivityEvent(supabase, {
    squadId: data.squadId,
    actorId: user.id,
    eventType: 'JOB_POSTED',
    entityType: 'job',
    entityId: created.id,
    metadata: {
      company: created.company,
      title: created.title,
      workMode: created.work_mode,
      targetPath: `/s/${data.squadId}/jobs?job=${created.id}`,
    },
  });

  try {
    await enqueueJobOutbox(supabase, data.squadId, created.id, 'INSERT_ROW', {
      company: created.company,
      title: created.title,
      url: created.url,
      location: created.location,
      workMode: created.work_mode,
      compensation: created.compensation,
      deadlineAt: created.deadline_at,
      notes: created.notes,
      bucket: created.bucket,
      stage: created.stage,
      eligibility: created.eligibility,
      fitScore: created.fit_score,
      sheetTag: created.sheet_tag,
      postedDeadlineRaw: created.posted_deadline_raw,
      actionNote: created.action_note,
      sheetStatus: created.sheet_status,
      addedOn: created.added_on,
      sourceTab: created.source_tab,
      externalKey: created.external_key,
    });
  } catch {
    // Missing outbox table or no active workbook connection must never fail normal job creation
  }

  revalidatePath(`/s/${data.squadId}/jobs`);
  return { ok: true, data: created };
}

export async function updateJob(
  input: z.input<typeof updateJobSchema>,
): Promise<ActionResult<Job>> {
  const parsed = updateJobSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid job update input.',
      fieldErrors: toFieldErrors(parsed.error.flatten().fieldErrors),
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: 'You must be signed in to update a job.' };
  }

  const data = parsed.data;
  const normalizedUrl = data.url ? normalizeJobUrl(data.url) : null;

  const { data: updated, error } = await supabase
    .from('jobs')
    .update({
      url: data.url,
      normalized_url: normalizedUrl,
      company: data.company,
      title: data.title,
      location: data.location,
      work_mode: data.workMode,
      compensation: data.compensation,
      deadline_at: data.deadlineAt,
      notes: data.notes,
      tags: data.tags,
      bucket: data.bucket,
      stage: data.stage,
      eligibility: data.eligibility,
      fit_score: data.fitScore,
      sheet_tag: data.sheetTag,
      posted_deadline_raw: data.postedDeadlineRaw,
      action_note: data.actionNote,
      sheet_status: data.sheetStatus,
      added_on: data.addedOn,
    })
    .eq('id', data.jobId)
    .eq('squad_id', data.squadId)
    .select('*')
    .maybeSingle();

  if (error || !updated) {
    return {
      ok: false,
      error: error?.message ?? 'Job opportunity not found or permission denied.',
    };
  }

  try {
    await enqueueJobOutbox(supabase, data.squadId, updated.id, 'UPDATE_ROW', {
      company: updated.company,
      title: updated.title,
      url: updated.url,
      location: updated.location,
      workMode: updated.work_mode,
      compensation: updated.compensation,
      deadlineAt: updated.deadline_at,
      notes: updated.notes,
      bucket: updated.bucket,
      stage: updated.stage,
      eligibility: updated.eligibility,
      fitScore: updated.fit_score,
      sheetTag: updated.sheet_tag,
      postedDeadlineRaw: updated.posted_deadline_raw,
      actionNote: updated.action_note,
      sheetStatus: updated.sheet_status,
      addedOn: updated.added_on,
      sourceTab: updated.source_tab,
      externalKey: updated.external_key,
    });
  } catch {
    // Missing outbox table or no active workbook connection must never fail normal job updates
  }

  revalidatePath(`/s/${data.squadId}/jobs`);
  return { ok: true, data: updated };
}

export async function deleteJob(input: {
  squadId: string;
  jobId: string;
}): Promise<ActionResult> {
  const squadCheck = uuidSchema.safeParse(input.squadId);
  const jobCheck = uuidSchema.safeParse(input.jobId);
  if (!squadCheck.success || !jobCheck.success) {
    return { ok: false, error: 'Invalid squad or job identifier.' };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: 'You must be signed in to delete a job.' };
  }

  const { data: jobToArchive } = await supabase
    .from('jobs')
    .select('id, external_key, source_tab, company, title, url, normalized_url')
    .eq('id', jobCheck.data)
    .eq('squad_id', squadCheck.data)
    .maybeSingle();

  const { data: deleted, error } = await supabase
    .from('jobs')
    .delete()
    .eq('id', jobCheck.data)
    .eq('squad_id', squadCheck.data)
    .select('id')
    .maybeSingle();

  if (error) {
    return { ok: false, error: error.message };
  }

  if (!deleted) {
    return {
      ok: false,
      error: 'Only the job poster or squad owner can delete this opportunity.',
    };
  }

  if (jobToArchive) {
    try {
      let shouldEnqueueArchive = Boolean(jobToArchive.external_key);
      if (!shouldEnqueueArchive) {
        const { data: conn } = await supabase
          .from('workbook_connections')
          .select('id, is_enabled')
          .eq('squad_id', squadCheck.data)
          .maybeSingle();
        shouldEnqueueArchive = Boolean(conn?.is_enabled);
      }

      if (shouldEnqueueArchive) {
        await enqueueJobOutbox(supabase, squadCheck.data, jobToArchive.id, 'UPDATE_ROW', {
          archived: true,
          sheetStatus: 'Archived',
          company: jobToArchive.company,
          title: jobToArchive.title,
          url: jobToArchive.url,
          normalizedUrl: jobToArchive.normalized_url,
          sourceTab: jobToArchive.source_tab,
          externalKey: jobToArchive.external_key,
        });
      }
    } catch {
      // Never block deletion if workbook connection/outbox is unavailable
    }
  }

  revalidatePath(`/s/${squadCheck.data}/jobs`);
  return { ok: true };
}

export async function toggleJobUpvote(input: {
  squadId: string;
  jobId: string;
}): Promise<ActionResult<{ upvoted: boolean }>> {
  const squadCheck = uuidSchema.safeParse(input.squadId);
  const jobCheck = uuidSchema.safeParse(input.jobId);
  if (!squadCheck.success || !jobCheck.success) {
    return { ok: false, error: 'Invalid squad or job identifier.' };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: 'You must be signed in to upvote.' };
  }

  const { data: existing } = await supabase
    .from('job_upvotes')
    .select('id')
    .eq('squad_id', squadCheck.data)
    .eq('job_id', jobCheck.data)
    .eq('user_id', user.id)
    .maybeSingle();

  if (existing) {
    const { error } = await supabase
      .from('job_upvotes')
      .delete()
      .eq('id', existing.id);

    if (error) {
      return { ok: false, error: error.message };
    }

    revalidatePath(`/s/${squadCheck.data}/jobs`);
    return { ok: true, data: { upvoted: false } };
  }

  const { error } = await supabase.from('job_upvotes').insert({
    squad_id: squadCheck.data,
    job_id: jobCheck.data,
    user_id: user.id,
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  revalidatePath(`/s/${squadCheck.data}/jobs`);
  return { ok: true, data: { upvoted: true } };
}

export async function toggleJobPin(
  input: z.input<typeof toggleJobPinSchema>,
): Promise<ActionResult<{ pinned: boolean; pinOrder: number | null }>> {
  const parsed = toggleJobPinSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid pin request.',
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: 'You must be signed in to pin priorities.' };
  }

  const { squadId, jobId, pinOrder } = parsed.data;

  const { data: existing } = await supabase
    .from('job_pins')
    .select('id')
    .eq('squad_id', squadId)
    .eq('job_id', jobId)
    .maybeSingle();

  if (existing) {
    const { error } = await supabase.from('job_pins').delete().eq('id', existing.id);
    if (error) {
      return { ok: false, error: error.message };
    }

    try {
      await enqueueJobOutbox(supabase, squadId, jobId, 'UPDATE_ROW', {
        isPinned: false,
        pinOrder: null,
      });
    } catch {
      // Safe fallback when workbook sync is unavailable
    }

    revalidatePath(`/s/${squadId}/jobs`);
    return { ok: true, data: { pinned: false, pinOrder: null } };
  }

  let nextOrder = pinOrder;
  if (nextOrder <= 0) {
    const { data: topPin } = await supabase
      .from('job_pins')
      .select('pin_order')
      .eq('squad_id', squadId)
      .order('pin_order', { ascending: false })
      .limit(1)
      .maybeSingle();
    nextOrder = (topPin?.pin_order ?? 0) + 1;
  }

  const { error: insertError } = await supabase.from('job_pins').insert({
    squad_id: squadId,
    job_id: jobId,
    pinned_by: user.id,
    pin_order: nextOrder,
  });

  if (insertError) {
    return { ok: false, error: insertError.message };
  }

  const { data: jobInfo } = await supabase
    .from('jobs')
    .select('company, title')
    .eq('id', jobId)
    .eq('squad_id', squadId)
    .maybeSingle();

  await recordActivityEvent(supabase, {
    squadId,
    actorId: user.id,
    eventType: 'JOB_PINNED',
    entityType: 'job',
    entityId: jobId,
    metadata: {
      company: jobInfo?.company ?? '',
      title: jobInfo?.title ?? '',
      targetPath: `/s/${squadId}/jobs?job=${jobId}`,
    },
  });

  try {
    await enqueueJobOutbox(supabase, squadId, jobId, 'UPDATE_ROW', {
      isPinned: true,
      pinOrder: nextOrder,
      company: jobInfo?.company ?? '',
      title: jobInfo?.title ?? '',
    });
  } catch {
    // Safe fallback when workbook sync is unavailable
  }

  revalidatePath(`/s/${squadId}/jobs`);
  return { ok: true, data: { pinned: true, pinOrder: nextOrder } };
}

export async function updateJobMemberStatus(
  input: z.input<typeof updateJobStatusSchema>,
): Promise<
  ActionResult<{
    status: JobStatus;
    isOfferCelebration: boolean;
    memberName: string;
    company: string;
    title: string;
  }>
> {
  const parsed = updateJobStatusSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid status update.',
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: 'You must be signed in to update status.' };
  }

  const { squadId, jobId, status } = parsed.data;

  const [prevStatusRes, jobRes, profileRes] = await Promise.all([
    supabase
      .from('job_member_statuses')
      .select('status')
      .eq('squad_id', squadId)
      .eq('job_id', jobId)
      .eq('user_id', user.id)
      .maybeSingle(),
    supabase
      .from('jobs')
      .select('company, title')
      .eq('id', jobId)
      .eq('squad_id', squadId)
      .maybeSingle(),
    supabase
      .from('profiles')
      .select('display_name')
      .eq('id', user.id)
      .maybeSingle(),
  ]);

  if (!jobRes.data) {
    return { ok: false, error: 'Job opportunity not found in this squad.' };
  }

  const previousStatus: JobStatus = prevStatusRes.data?.status ?? 'Not Applied';
  const company = jobRes.data.company;
  const title = jobRes.data.title;
  const memberName = profileRes.data?.display_name?.trim() || 'Squad Member';

  const { error: upsertError } = await supabase.from('job_member_statuses').upsert(
    {
      squad_id: squadId,
      job_id: jobId,
      user_id: user.id,
      status,
    },
    { onConflict: 'job_id,user_id' },
  );

  if (upsertError) {
    return { ok: false, error: upsertError.message };
  }

  const isOfferCelebration = status === 'Offer' && previousStatus !== 'Offer';

  await recordActivityEvent(supabase, {
    squadId,
    actorId: user.id,
    eventType: 'JOB_STATUS_UPDATED',
    entityType: 'job',
    entityId: jobId,
    metadata: {
      company,
      title,
      status,
      previousStatus,
      memberName,
      targetPath: `/s/${squadId}/jobs?job=${jobId}`,
    },
  });

  if (isOfferCelebration) {
    await recordActivityEvent(supabase, {
      squadId,
      actorId: user.id,
      eventType: 'JOB_OFFER_CELEBRATION',
      entityType: 'job',
      entityId: jobId,
      metadata: {
        company,
        title,
        status: 'Offer',
        memberName,
        targetPath: `/s/${squadId}/jobs?job=${jobId}`,
      },
    });
  }

  try {
    await enqueueJobOutbox(supabase, squadId, jobId, 'UPDATE_ROW', {
      status,
      previousStatus,
      memberName,
      company,
      title,
      actorId: user.id,
    });
  } catch {
    // Safe fallback when workbook sync is unavailable
  }

  revalidatePath(`/s/${squadId}/jobs`);
  return {
    ok: true,
    data: {
      status,
      isOfferCelebration,
      memberName,
      company,
      title,
    },
  };
}
