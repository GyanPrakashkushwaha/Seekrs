'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { recordActivityEvent } from '@/lib/activity';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validators/common';
import {
  castMockDecisionSchema,
  createMockProposalSchema,
  createMockRubricSchema,
  toggleMockAvailabilitySchema,
  updateMockSlotsSchema,
} from '@/lib/validators/mock';
import type {
  ActionResult,
  MockAvailabilityStatus,
  MockProposal,
  MockProposalStatus,
} from '@/types/domain';

const submitMockRubricWithCompletionSchema = createMockRubricSchema.extend({
  markCompleted: z.boolean().optional().default(false),
});

function hasDuplicateSlotStarts(slots: ReadonlyArray<{ startsAt: string }>): boolean {
  const seen = new Set<number>();
  for (const slot of slots) {
    const ms = Date.parse(slot.startsAt);
    if (seen.has(ms)) return true;
    seen.add(ms);
  }
  return false;
}

function toFieldErrors(error: z.ZodError): Record<string, string[]> {
  const flattened = error.flatten().fieldErrors;
  const result: Record<string, string[]> = {};
  for (const [key, messages] of Object.entries(flattened)) {
    if (Array.isArray(messages) && messages.length > 0) {
      result[key] = messages;
    }
  }
  return result;
}

export async function createMockProposal(
  input: unknown,
): Promise<ActionResult<{ proposalId: string }>> {
  const parsed = createMockProposalSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid mock proposal input',
      fieldErrors: toFieldErrors(parsed.error),
    };
  }

  const data = parsed.data;
  if (hasDuplicateSlotStarts(data.slots)) {
    return {
      ok: false,
      error: 'Each proposed slot must have a distinct start time',
      fieldErrors: { slots: ['Each proposed slot must have a distinct start time'] },
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'Authentication required' };
  }

  const { data: squadMembers, error: memberError } = await supabase
    .from('squad_members')
    .select('user_id')
    .eq('squad_id', data.squadId);

  if (memberError || !squadMembers) {
    return { ok: false, error: 'Unable to verify squad membership' };
  }

  const memberIds = new Set(squadMembers.map((m) => m.user_id));
  if (!memberIds.has(user.id)) {
    return { ok: false, error: 'You are not a member of this squad' };
  }

  if (
    !memberIds.has(data.interviewerId) ||
    !memberIds.has(data.intervieweeId) ||
    data.observerIds.some((obsId) => !memberIds.has(obsId))
  ) {
    return { ok: false, error: 'All assigned participants must belong to this squad' };
  }

  if (data.linkedJobId) {
    const { data: linkedJob } = await supabase
      .from('jobs')
      .select('id')
      .eq('id', data.linkedJobId)
      .eq('squad_id', data.squadId)
      .maybeSingle();

    if (!linkedJob) {
      return { ok: false, error: 'Linked job was not found in this squad' };
    }
  }

  const uniqueObservers = Array.from(new Set(data.observerIds));

  const { data: createdProposal, error: insertError } = await supabase
    .from('mock_proposals')
    .insert({
      squad_id: data.squadId,
      created_by: user.id,
      title: data.title,
      focus_topic: data.focusTopic,
      custom_topic: data.focusTopic === 'Custom' ? data.customTopic : null,
      linked_job_id: data.linkedJobId ?? null,
      interviewer_id: data.interviewerId,
      interviewee_id: data.intervieweeId,
      observer_ids: uniqueObservers,
      duration_minutes: data.durationMinutes,
      meeting_link: data.meetingLink ?? null,
      status: 'PROPOSED',
    })
    .select('id, title, focus_topic')
    .single();

  if (insertError || !createdProposal) {
    return { ok: false, error: insertError?.message ?? 'Failed to create mock proposal' };
  }

  const slotRows = data.slots.map((slot, index) => ({
    squad_id: data.squadId,
    proposal_id: createdProposal.id,
    slot_order: index + 1,
    starts_at: new Date(slot.startsAt).toISOString(),
    ends_at: new Date(slot.endsAt).toISOString(),
  }));

  const { error: slotsError } = await supabase.from('mock_slots').insert(slotRows);
  if (slotsError) {
    await supabase.from('mock_proposals').delete().eq('id', createdProposal.id);
    return { ok: false, error: slotsError.message };
  }

  await recordActivityEvent(supabase, {
    squadId: data.squadId,
    actorId: user.id,
    eventType: 'MOCK_PROPOSED',
    entityType: 'mock_proposal',
    entityId: createdProposal.id,
    metadata: {
      title: createdProposal.title,
      focusTopic: createdProposal.focus_topic,
      targetPath: `/s/${data.squadId}/mocks?mock=${createdProposal.id}`,
    },
  });

  revalidatePath(`/s/${data.squadId}/mocks`);
  return { ok: true, data: { proposalId: createdProposal.id } };
}

export async function toggleMockSlotAvailability(
  input: unknown,
): Promise<ActionResult<{ slotId: string; status: MockAvailabilityStatus }>> {
  const parsed = toggleMockAvailabilitySchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid availability payload',
      fieldErrors: toFieldErrors(parsed.error),
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'Authentication required' };
  }

  const { data, error } = await supabase.rpc('toggle_mock_slot_availability', {
    p_slot_id: parsed.data.slotId,
    p_status: parsed.data.status,
  });

  if (error || !data) {
    return { ok: false, error: error?.message ?? 'Failed to update slot availability' };
  }

  revalidatePath(`/s/${data.squad_id}/mocks`);
  return {
    ok: true,
    data: {
      slotId: data.slot_id,
      status: data.status,
    },
  };
}

export async function castMockDecision(input: unknown): Promise<ActionResult<MockProposal>> {
  const parsed = castMockDecisionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid decision payload',
      fieldErrors: toFieldErrors(parsed.error),
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'Authentication required' };
  }

  const { data, error } = await supabase.rpc('cast_mock_decision', {
    p_proposal_id: parsed.data.proposalId,
    p_decision: parsed.data.decision,
    p_comment: parsed.data.comment,
  });

  if (error || !data) {
    return { ok: false, error: error?.message ?? 'Failed to cast mock decision' };
  }

  revalidatePath(`/s/${data.squad_id}/mocks`);
  return { ok: true, data };
}

export async function updateMockSlots(input: unknown): Promise<ActionResult<MockProposal>> {
  const parsed = updateMockSlotsSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid slots payload',
      fieldErrors: toFieldErrors(parsed.error),
    };
  }

  if (hasDuplicateSlotStarts(parsed.data.slots)) {
    return {
      ok: false,
      error: 'Each proposed slot must have a distinct start time',
      fieldErrors: { slots: ['Each proposed slot must have a distinct start time'] },
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'Authentication required' };
  }

  const rpcSlots = parsed.data.slots.map((slot) => ({
    starts_at: new Date(slot.startsAt).toISOString(),
    ends_at: new Date(slot.endsAt).toISOString(),
  }));

  const { data, error } = await supabase.rpc('update_mock_slots_and_reset', {
    p_proposal_id: parsed.data.proposalId,
    p_slots: rpcSlots,
  });

  if (error || !data) {
    return { ok: false, error: error?.message ?? 'Failed to update proposed slots' };
  }

  revalidatePath(`/s/${data.squad_id}/mocks`);
  return { ok: true, data };
}

export async function submitMockRubric(
  input: unknown,
): Promise<ActionResult<{ rubricId: string; status: MockProposalStatus }>> {
  const parsed = submitMockRubricWithCompletionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid rubric input',
      fieldErrors: toFieldErrors(parsed.error),
    };
  }

  const data = parsed.data;
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'Authentication required' };
  }

  const { data: proposal, error: proposalError } = await supabase
    .from('mock_proposals')
    .select('id, squad_id, title, status, created_by, interviewer_id, interviewee_id')
    .eq('id', data.proposalId)
    .eq('squad_id', data.squadId)
    .maybeSingle();

  if (proposalError || !proposal) {
    return { ok: false, error: 'Mock proposal not found in this squad' };
  }

  if (proposal.status !== 'LOCKED' && proposal.status !== 'COMPLETED') {
    return { ok: false, error: 'Rubrics can only be submitted for locked or completed mocks' };
  }

  const { data: rubric, error: rubricError } = await supabase
    .from('mock_rubrics')
    .upsert(
      {
        squad_id: data.squadId,
        proposal_id: data.proposalId,
        author_id: user.id,
        problem_solving_score: data.problemSolvingScore,
        communication_score: data.communicationScore,
        code_quality_score: data.codeQualityScore,
        technical_depth_score: data.technicalDepthScore,
        overall_recommendation: data.overallRecommendation,
        strengths: data.strengths,
        areas_to_improve: data.areasToImprove,
        notes: data.notes,
      },
      { onConflict: 'proposal_id,author_id' },
    )
    .select('id')
    .single();

  if (rubricError || !rubric) {
    return { ok: false, error: rubricError?.message ?? 'Failed to save rubric scorecard' };
  }

  let finalStatus: MockProposalStatus = proposal.status;
  const canTransitionStatus =
    user.id === proposal.created_by ||
    user.id === proposal.interviewer_id ||
    user.id === proposal.interviewee_id;

  if (data.markCompleted && proposal.status === 'LOCKED' && canTransitionStatus) {
    const { data: updatedProposal } = await supabase
      .from('mock_proposals')
      .update({ status: 'COMPLETED' })
      .eq('id', proposal.id)
      .select('status')
      .single();

    if (updatedProposal) {
      finalStatus = updatedProposal.status;
    }
  }

  await recordActivityEvent(supabase, {
    squadId: data.squadId,
    actorId: user.id,
    eventType: 'MOCK_RUBRIC_SUBMITTED',
    entityType: 'mock_proposal',
    entityId: proposal.id,
    metadata: {
      title: proposal.title,
      recommendation: data.overallRecommendation,
      targetPath: `/s/${data.squadId}/mocks?mock=${proposal.id}`,
    },
  });

  revalidatePath(`/s/${data.squadId}/mocks`);
  return {
    ok: true,
    data: {
      rubricId: rubric.id,
      status: finalStatus,
    },
  };
}

export async function markMockCompleted(
  proposalIdInput: unknown,
): Promise<ActionResult<{ status: MockProposalStatus }>> {
  const parsedId = uuidSchema.safeParse(proposalIdInput);
  if (!parsedId.success) {
    return { ok: false, error: 'Invalid proposal ID' };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'Authentication required' };
  }

  const { data: proposal, error: proposalError } = await supabase
    .from('mock_proposals')
    .select('id, squad_id, status, created_by, interviewer_id, interviewee_id')
    .eq('id', parsedId.data)
    .maybeSingle();

  if (proposalError || !proposal) {
    return { ok: false, error: 'Mock proposal not found' };
  }

  if (
    user.id !== proposal.created_by &&
    user.id !== proposal.interviewer_id &&
    user.id !== proposal.interviewee_id
  ) {
    return {
      ok: false,
      error: 'Only the creator, interviewer, or interviewee can complete this session',
    };
  }

  if (proposal.status !== 'LOCKED') {
    return { ok: false, error: 'Only locked sessions can be marked completed' };
  }

  const { data: updated, error: updateError } = await supabase
    .from('mock_proposals')
    .update({ status: 'COMPLETED' })
    .eq('id', proposal.id)
    .select('status')
    .single();

  if (updateError || !updated) {
    return { ok: false, error: updateError?.message ?? 'Failed to mark session completed' };
  }

  revalidatePath(`/s/${proposal.squad_id}/mocks`);
  return { ok: true, data: { status: updated.status } };
}

export async function cancelMockProposal(
  proposalIdInput: unknown,
): Promise<ActionResult<{ status: MockProposalStatus }>> {
  const parsedId = uuidSchema.safeParse(proposalIdInput);
  if (!parsedId.success) {
    return { ok: false, error: 'Invalid proposal ID' };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'Authentication required' };
  }

  const { data: proposal, error: proposalError } = await supabase
    .from('mock_proposals')
    .select('id, squad_id, status, created_by, interviewer_id, interviewee_id')
    .eq('id', parsedId.data)
    .maybeSingle();

  if (proposalError || !proposal) {
    return { ok: false, error: 'Mock proposal not found' };
  }

  if (
    user.id !== proposal.created_by &&
    user.id !== proposal.interviewer_id &&
    user.id !== proposal.interviewee_id
  ) {
    return {
      ok: false,
      error: 'Only the creator, interviewer, or interviewee can cancel this proposal',
    };
  }

  if (proposal.status !== 'PROPOSED' && proposal.status !== 'CHANGES_REQUESTED') {
    return { ok: false, error: 'Only pending proposals can be cancelled' };
  }

  const { data: updated, error: updateError } = await supabase
    .from('mock_proposals')
    .update({ status: 'CANCELLED' })
    .eq('id', proposal.id)
    .select('status')
    .single();

  if (updateError || !updated) {
    return { ok: false, error: updateError?.message ?? 'Failed to cancel proposal' };
  }

  revalidatePath(`/s/${proposal.squad_id}/mocks`);
  return { ok: true, data: { status: updated.status } };
}
