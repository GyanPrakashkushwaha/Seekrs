import { z } from 'zod';
import { optionalSafeHttpUrlSchema, uuidSchema } from './common';

export const MOCK_TOPICS = [
  'DSA',
  'System Design',
  'Behavioral',
  'Resume Grill',
  'Custom',
] as const;

export const MOCK_DURATIONS = [30, 45, 60] as const;
export const MOCK_DECISIONS = ['APPROVE', 'DECLINE'] as const;
export const MOCK_AVAILABILITY = ['AVAILABLE', 'UNAVAILABLE'] as const;
export const MOCK_RECOMMENDATIONS = [
  'Strong Hire',
  'Hire',
  'Lean Hire',
  'No Hire',
] as const;

export const mockSlotInputSchema = z
  .object({
    startsAt: z.string().refine((val) => !Number.isNaN(Date.parse(val)), {
      message: 'Invalid slot start timestamp',
    }),
    endsAt: z.string().refine((val) => !Number.isNaN(Date.parse(val)), {
      message: 'Invalid slot end timestamp',
    }),
  })
  .refine((slot) => Date.parse(slot.endsAt) > Date.parse(slot.startsAt), {
    message: 'Slot end time must be after start time',
    path: ['endsAt'],
  });

export const createMockProposalSchema = z
  .object({
    squadId: uuidSchema,
    title: z
      .string()
      .trim()
      .min(1, 'Mock title is required')
      .max(160, 'Title must be at most 160 characters'),
    focusTopic: z.enum(MOCK_TOPICS),
    customTopic: z
      .union([z.string(), z.null(), z.undefined()])
      .transform((v) => {
        if (typeof v !== 'string') return null;
        const t = v.trim();
        return t.length === 0 ? null : t;
      })
      .refine((v) => v === null || v.length <= 80, {
        message: 'Custom topic must be at most 80 characters',
      }),
    linkedJobId: uuidSchema.nullable().optional().default(null),
    interviewerId: uuidSchema,
    intervieweeId: uuidSchema,
    observerIds: z.array(uuidSchema).max(10).optional().default([]),
    durationMinutes: z.union([z.literal(30), z.literal(45), z.literal(60)]),
    meetingLink: optionalSafeHttpUrlSchema,
    slots: z
      .array(mockSlotInputSchema)
      .min(2, 'Provide between 2 and 4 proposed time slots')
      .max(4, 'Provide between 2 and 4 proposed time slots'),
  })
  .refine((val) => val.interviewerId !== val.intervieweeId, {
    message: 'Interviewer and Interviewee must be different members',
    path: ['intervieweeId'],
  })
  .refine(
    (val) =>
      !val.observerIds.includes(val.interviewerId) &&
      !val.observerIds.includes(val.intervieweeId),
    {
      message: 'Observers cannot also be assigned as Interviewer or Interviewee',
      path: ['observerIds'],
    },
  )
  .refine(
    (val) => val.focusTopic !== 'Custom' || Boolean(val.customTopic),
    {
      message: 'Custom topic label is required when Focus Topic is Custom',
      path: ['customTopic'],
    },
  );

export const updateMockSlotsSchema = z.object({
  proposalId: uuidSchema,
  slots: z
    .array(mockSlotInputSchema)
    .min(2, 'Provide between 2 and 4 proposed time slots')
    .max(4, 'Provide between 2 and 4 proposed time slots'),
});

export const toggleMockAvailabilitySchema = z.object({
  slotId: uuidSchema,
  status: z.enum(MOCK_AVAILABILITY),
});

export const castMockDecisionSchema = z.object({
  proposalId: uuidSchema,
  decision: z.enum(MOCK_DECISIONS),
  comment: z
    .union([z.string(), z.null(), z.undefined()])
    .transform((v) => {
      if (typeof v !== 'string') return null;
      const t = v.trim();
      return t.length === 0 ? null : t;
    })
    .refine((v) => v === null || v.length <= 1000, {
      message: 'Comment must be at most 1000 characters',
    }),
});

export const createMockRubricSchema = z.object({
  squadId: uuidSchema,
  proposalId: uuidSchema,
  problemSolvingScore: z.number().int().min(1).max(5),
  communicationScore: z.number().int().min(1).max(5),
  codeQualityScore: z.number().int().min(1).max(5),
  technicalDepthScore: z.number().int().min(1).max(5),
  overallRecommendation: z.enum(MOCK_RECOMMENDATIONS),
  strengths: z.string().trim().max(4000).optional().default(''),
  areasToImprove: z.string().trim().max(4000).optional().default(''),
  notes: z.string().trim().max(4000).optional().default(''),
});
