'use server';

import { revalidatePath } from 'next/cache';
import type { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { recordActivityEvent } from '@/lib/activity';
import { enqueueJobOutbox, enqueueRadarOutbox } from '@/lib/workbook/outbox';
import { normalizeJobUrl, uuidSchema } from '@/lib/validators/common';
import {
  claimRadarOwnerSchema,
  createRadarItemSchema,
  promoteRadarToJobSchema,
  updateRadarItemSchema,
  updateRadarStatusSchema,
} from '@/lib/validators/radar';
import type { ActionResult, CompanyRadar, Job } from '@/types/domain';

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

export async function createRadarItem(
  input: z.input<typeof createRadarItemSchema>,
): Promise<ActionResult<CompanyRadar>> {
  const parsed = createRadarItemSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid radar company input.',
      fieldErrors: toFieldErrors(parsed.error.flatten().fieldErrors),
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: 'You must be signed in to add a radar company.' };
  }

  const data = parsed.data;
  const normalizedUrl = data.careersUrl ? normalizeJobUrl(data.careersUrl) : null;

  const { data: created, error } = await supabase
    .from('company_radar')
    .insert({
      squad_id: data.squadId,
      created_by: user.id,
      startup: data.startup,
      bucket: data.bucket,
      stage: data.stage,
      why_watch: data.whyWatch,
      careers_url: data.careersUrl,
      normalized_url: normalizedUrl,
      outreach_status: data.outreachStatus,
      owner_user_id: data.ownerUserId,
      notes: data.notes,
      added_on: data.addedOn ?? null,
    })
    .select('*')
    .single();

  if (error || !created) {
    return {
      ok: false,
      error: error?.message ?? 'Failed to add company to radar.',
    };
  }

  await recordActivityEvent(supabase, {
    squadId: data.squadId,
    actorId: user.id,
    eventType: 'RADAR_ADDED',
    entityType: 'company_radar',
    entityId: created.id,
    metadata: {
      company: created.startup,
      startup: created.startup,
      bucket: created.bucket,
      outreachStatus: created.outreach_status,
      targetPath: `/s/${data.squadId}/radar?radar=${created.id}`,
    },
  });

  try {
    await enqueueRadarOutbox(supabase, data.squadId, created.id, 'INSERT_ROW', {
      startup: created.startup,
      bucket: created.bucket,
      stage: created.stage,
      whyWatch: created.why_watch,
      careersUrl: created.careers_url,
      outreachStatus: created.outreach_status,
      notes: created.notes,
      addedOn: created.added_on,
      sourceTab: created.source_tab,
    });
  } catch {
    // Outbox enqueue must never fail primary mutation
  }

  revalidatePath(`/s/${data.squadId}/radar`);
  return { ok: true, data: created };
}

export async function updateRadarItem(
  input: z.input<typeof updateRadarItemSchema>,
): Promise<ActionResult<CompanyRadar>> {
  const parsed = updateRadarItemSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid radar update input.',
      fieldErrors: toFieldErrors(parsed.error.flatten().fieldErrors),
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: 'You must be signed in to update a radar company.' };
  }

  const data = parsed.data;
  const normalizedUrl = data.careersUrl ? normalizeJobUrl(data.careersUrl) : null;

  const { data: updated, error } = await supabase
    .from('company_radar')
    .update({
      startup: data.startup,
      bucket: data.bucket,
      stage: data.stage,
      why_watch: data.whyWatch,
      careers_url: data.careersUrl,
      normalized_url: normalizedUrl,
      outreach_status: data.outreachStatus,
      owner_user_id: data.ownerUserId,
      notes: data.notes,
      added_on: data.addedOn ?? null,
    })
    .eq('id', data.radarId)
    .eq('squad_id', data.squadId)
    .select('*')
    .maybeSingle();

  if (error || !updated) {
    return {
      ok: false,
      error: error?.message ?? 'Radar target not found or permission denied.',
    };
  }

  await recordActivityEvent(supabase, {
    squadId: data.squadId,
    actorId: user.id,
    eventType: 'RADAR_UPDATED',
    entityType: 'company_radar',
    entityId: updated.id,
    metadata: {
      company: updated.startup,
      startup: updated.startup,
      status: updated.outreach_status,
      targetPath: `/s/${data.squadId}/radar?radar=${updated.id}`,
    },
  });

  try {
    await enqueueRadarOutbox(supabase, data.squadId, updated.id, 'UPDATE_ROW', {
      startup: updated.startup,
      bucket: updated.bucket,
      stage: updated.stage,
      whyWatch: updated.why_watch,
      careersUrl: updated.careers_url,
      outreachStatus: updated.outreach_status,
      notes: updated.notes,
      addedOn: updated.added_on,
      externalKey: updated.external_key,
      sourceTab: updated.source_tab,
    });
  } catch {
    // Outbox enqueue must never fail primary mutation
  }

  revalidatePath(`/s/${data.squadId}/radar`);
  return { ok: true, data: updated };
}

export async function deleteRadarItem(input: {
  squadId: string;
  radarId: string;
}): Promise<ActionResult> {
  const squadCheck = uuidSchema.safeParse(input.squadId);
  const radarCheck = uuidSchema.safeParse(input.radarId);
  if (!squadCheck.success || !radarCheck.success) {
    return { ok: false, error: 'Invalid squad or radar identifier.' };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: 'You must be signed in to remove a radar company.' };
  }

  const { data: existing } = await supabase
    .from('company_radar')
    .select('id, startup, source_tab, external_key, careers_url, normalized_url')
    .eq('id', radarCheck.data)
    .eq('squad_id', squadCheck.data)
    .maybeSingle();

  const { data: deleted, error } = await supabase
    .from('company_radar')
    .delete()
    .eq('id', radarCheck.data)
    .eq('squad_id', squadCheck.data)
    .select('id')
    .maybeSingle();

  if (error) {
    return { ok: false, error: error.message };
  }

  if (!deleted) {
    return {
      ok: false,
      error: 'Only the creator or squad owner can delete this radar target.',
    };
  }

  if (existing) {
    try {
      await enqueueRadarOutbox(supabase, squadCheck.data, existing.id, 'UPDATE_ROW', {
        archived: true,
        outreachStatus: 'Archived',
        startup: existing.startup,
        careersUrl: existing.careers_url,
        normalizedUrl: existing.normalized_url,
        externalKey: existing.external_key,
        sourceTab: existing.source_tab,
      });
    } catch {
      // Never block deletion if workbook connection/outbox is unavailable
    }
  }

  revalidatePath(`/s/${squadCheck.data}/radar`);
  return { ok: true };
}

export async function claimRadarOwner(
  input: z.input<typeof claimRadarOwnerSchema>,
): Promise<ActionResult<CompanyRadar>> {
  const parsed = claimRadarOwnerSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid owner claim request.',
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: 'You must be signed in to claim outreach.' };
  }

  const { squadId, radarId, ownerUserId } = parsed.data;

  const { data: updated, error } = await supabase
    .from('company_radar')
    .update({ owner_user_id: ownerUserId })
    .eq('id', radarId)
    .eq('squad_id', squadId)
    .select('*')
    .maybeSingle();

  if (error || !updated) {
    return {
      ok: false,
      error: error?.message ?? 'Radar target not found or permission denied.',
    };
  }

  await recordActivityEvent(supabase, {
    squadId,
    actorId: user.id,
    eventType: 'RADAR_UPDATED',
    entityType: 'company_radar',
    entityId: updated.id,
    metadata: {
      company: updated.startup,
      startup: updated.startup,
      ownerUserId,
      targetPath: `/s/${squadId}/radar?radar=${updated.id}`,
    },
  });

  try {
    await enqueueRadarOutbox(supabase, squadId, updated.id, 'UPDATE_ROW', {
      startup: updated.startup,
      ownerUserId,
      outreachStatus: updated.outreach_status,
      externalKey: updated.external_key,
      sourceTab: updated.source_tab,
    });
  } catch {
    // Outbox enqueue must never fail primary mutation
  }

  revalidatePath(`/s/${squadId}/radar`);
  return { ok: true, data: updated };
}

export async function updateRadarStatus(
  input: z.input<typeof updateRadarStatusSchema>,
): Promise<ActionResult<CompanyRadar>> {
  const parsed = updateRadarStatusSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid outreach status update.',
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: 'You must be signed in to update outreach status.' };
  }

  const { squadId, radarId, outreachStatus } = parsed.data;

  const { data: updated, error } = await supabase
    .from('company_radar')
    .update({ outreach_status: outreachStatus })
    .eq('id', radarId)
    .eq('squad_id', squadId)
    .select('*')
    .maybeSingle();

  if (error || !updated) {
    return {
      ok: false,
      error: error?.message ?? 'Radar target not found or permission denied.',
    };
  }

  await recordActivityEvent(supabase, {
    squadId,
    actorId: user.id,
    eventType: 'RADAR_UPDATED',
    entityType: 'company_radar',
    entityId: updated.id,
    metadata: {
      company: updated.startup,
      startup: updated.startup,
      status: outreachStatus,
      targetPath: `/s/${squadId}/radar?radar=${updated.id}`,
    },
  });

  try {
    await enqueueRadarOutbox(supabase, squadId, updated.id, 'UPDATE_ROW', {
      startup: updated.startup,
      outreachStatus,
      externalKey: updated.external_key,
      sourceTab: updated.source_tab,
    });
  } catch {
    // Outbox enqueue must never fail primary mutation
  }

  revalidatePath(`/s/${squadId}/radar`);
  return { ok: true, data: updated };
}

export async function promoteRadarToJob(
  input: z.input<typeof promoteRadarToJobSchema>,
): Promise<ActionResult<{ job: Job; radar: CompanyRadar }>> {
  const parsed = promoteRadarToJobSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid promotion input.',
      fieldErrors: toFieldErrors(parsed.error.flatten().fieldErrors),
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { ok: false, error: 'You must be signed in to promote a company.' };
  }

  const { squadId, radarId, title, url, location, workMode } = parsed.data;

  const { data: radar, error: radarErr } = await supabase
    .from('company_radar')
    .select('*')
    .eq('id', radarId)
    .eq('squad_id', squadId)
    .maybeSingle();

  if (radarErr || !radar) {
    return {
      ok: false,
      error: radarErr?.message ?? 'Radar target not found in this squad.',
    };
  }

  const jobUrl = url ?? radar.careers_url;
  const normalizedUrl = jobUrl ? normalizeJobUrl(jobUrl) : null;
  const combinedNotes = [radar.why_watch, radar.notes].filter(Boolean).join('\n\n');

  const { data: createdJob, error: jobErr } = await supabase
    .from('jobs')
    .insert({
      squad_id: squadId,
      created_by: user.id,
      company: radar.startup,
      title,
      url: jobUrl,
      normalized_url: normalizedUrl,
      location,
      work_mode: workMode,
      bucket: radar.bucket,
      stage: radar.stage,
      sheet_tag: 'Radar',
      notes: combinedNotes,
      tags: ['Radar'],
    })
    .select('*')
    .single();

  if (jobErr || !createdJob) {
    return {
      ok: false,
      error: jobErr?.message ?? 'Failed to promote radar company to job board.',
    };
  }

  await recordActivityEvent(supabase, {
    squadId,
    actorId: user.id,
    eventType: 'JOB_POSTED',
    entityType: 'job',
    entityId: createdJob.id,
    metadata: {
      company: createdJob.company,
      title: createdJob.title,
      workMode: createdJob.work_mode,
      promotedFromRadarId: radar.id,
      targetPath: `/s/${squadId}/jobs?job=${createdJob.id}`,
    },
  });

  await recordActivityEvent(supabase, {
    squadId,
    actorId: user.id,
    eventType: 'RADAR_UPDATED',
    entityType: 'company_radar',
    entityId: radar.id,
    metadata: {
      company: radar.startup,
      startup: radar.startup,
      status: radar.outreach_status,
      promotedJobId: createdJob.id,
      targetPath: `/s/${squadId}/radar?radar=${radar.id}`,
    },
  });

  try {
    await enqueueJobOutbox(supabase, squadId, createdJob.id, 'INSERT_ROW', {
      company: createdJob.company,
      title: createdJob.title,
      url: createdJob.url,
      location: createdJob.location,
      workMode: createdJob.work_mode,
      bucket: createdJob.bucket,
      stage: createdJob.stage,
      sheetTag: createdJob.sheet_tag,
      notes: createdJob.notes,
      promotedFromRadarId: radar.id,
    });
  } catch {
    // Safe fallback when workbook sync is unavailable
  }

  try {
    await enqueueRadarOutbox(supabase, squadId, radar.id, 'UPDATE_ROW', {
      startup: radar.startup,
      outreachStatus: radar.outreach_status,
      promotedJobId: createdJob.id,
      externalKey: radar.external_key,
      sourceTab: radar.source_tab,
    });
  } catch {
    // Outbox enqueue must never fail primary mutation
  }

  revalidatePath(`/s/${squadId}/radar`);
  revalidatePath(`/s/${squadId}/jobs`);
  return { ok: true, data: { job: createdJob, radar } };
}
