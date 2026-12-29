import { z } from 'zod';
import { optionalSafeHttpUrlSchema, uuidSchema } from './common';
import { MAX_RESUME_BYTES } from './pdf';

export const updateProfileSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, 'Display name is required')
    .max(80, 'Display name must be at most 80 characters'),
  bio: z
    .string()
    .trim()
    .max(1000, 'Bio must be at most 1000 characters')
    .optional()
    .default(''),
  targetRoles: z
    .array(z.string().trim().min(1).max(60))
    .max(10, 'Maximum 10 target roles allowed')
    .optional()
    .default([]),
  graduationWindow: z
    .string()
    .trim()
    .max(80, 'Graduation window must be at most 80 characters')
    .optional()
    .default(''),
  timezone: z
    .string()
    .trim()
    .min(1)
    .max(64, 'Timezone must be at most 64 characters')
    .optional()
    .default('UTC'),
  githubUrl: optionalSafeHttpUrlSchema,
  linkedinUrl: optionalSafeHttpUrlSchema,
  leetcodeUrl: optionalSafeHttpUrlSchema,
  portfolioUrl: optionalSafeHttpUrlSchema,
  otherUrl: optionalSafeHttpUrlSchema,
});

export const resumeFileMetaSchema = z.object({
  name: z
    .string()
    .trim()
    .min(5)
    .max(255)
    .refine((v) => v.toLowerCase().endsWith('.pdf'), {
      message: 'Resume must have a .pdf extension',
    }),
  type: z.literal('application/pdf', {
    errorMap: () => ({ message: 'Resume MIME type must be application/pdf' }),
  }),
  size: z
    .number()
    .int()
    .positive('Resume file cannot be empty')
    .max(MAX_RESUME_BYTES, 'Resume file must be 10MB or smaller'),
});

export const createResumeCommentSchema = z.object({
  squadId: uuidSchema,
  targetUserId: uuidSchema,
  anchorSection: z
    .string()
    .trim()
    .min(1, 'Section anchor is required')
    .max(60, 'Section anchor must be at most 60 characters')
    .default('General'),
  pageNumber: z
    .number()
    .int()
    .min(1)
    .max(20)
    .nullable()
    .optional()
    .default(null),
  body: z
    .string()
    .trim()
    .min(1, 'Feedback comment cannot be empty')
    .max(4000, 'Feedback comment must be at most 4000 characters'),
});

export const updateResumeCommentSchema = z.object({
  commentId: uuidSchema,
  squadId: uuidSchema,
  status: z.enum(['OPEN', 'RESOLVED']),
});

export const refreshStatsSchema = z.object({
  squadId: uuidSchema,
  userId: uuidSchema,
  force: z.boolean().optional().default(false),
});
