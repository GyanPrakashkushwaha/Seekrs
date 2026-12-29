import { z } from 'zod';
import { optionalSafeHttpUrlSchema, safeHttpUrlSchema, tagsSchema, uuidSchema } from './common';

export const WORK_MODES = ['Remote', 'Hybrid', 'Onsite'] as const;
export const JOB_STATUSES = [
  'Not Applied',
  'Applied',
  'OA',
  'Interview',
  'Offer',
  'Rejected',
] as const;

export const workModeSchema = z.enum(WORK_MODES);
export const jobStatusSchema = z.enum(JOB_STATUSES);

export const parseJobUrlRequestSchema = z.object({
  url: safeHttpUrlSchema,
});

const optionalDeadlineSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((val) => {
    if (typeof val !== 'string') return null;
    const trimmed = val.trim();
    return trimmed.length === 0 ? null : trimmed;
  })
  .refine(
    (val) => {
      if (val === null) return true;
      return !Number.isNaN(Date.parse(val));
    },
    { message: 'Deadline must be a valid ISO timestamp' },
  );

export const createJobSchema = z.object({
  squadId: uuidSchema,
  url: optionalSafeHttpUrlSchema,
  company: z
    .string()
    .trim()
    .min(1, 'Company is required')
    .max(120, 'Company must be at most 120 characters'),
  title: z
    .string()
    .trim()
    .min(1, 'Role title is required')
    .max(160, 'Role title must be at most 160 characters'),
  location: z
    .string()
    .trim()
    .max(120, 'Location must be at most 120 characters')
    .optional()
    .default(''),
  workMode: workModeSchema.default('Remote'),
  compensation: z
    .union([z.string(), z.null(), z.undefined()])
    .transform((v) => {
      if (typeof v !== 'string') return null;
      const t = v.trim();
      return t.length === 0 ? null : t;
    })
    .refine((v) => v === null || v.length <= 120, {
      message: 'Compensation must be at most 120 characters',
    }),
  deadlineAt: optionalDeadlineSchema,
  notes: z
    .string()
    .trim()
    .max(5000, 'Notes must be at most 5000 characters')
    .optional()
    .default(''),
  tags: tagsSchema.optional().default([]),
  bucket: z.string().trim().max(80).optional().default(''),
  stage: z.string().trim().max(80).optional().default(''),
  eligibility: z.string().trim().max(240).optional().default(''),
  fitScore: z
    .union([z.number(), z.string(), z.null(), z.undefined()])
    .optional()
    .transform((v) => {
      if (v === null || v === undefined || v === '') return null;
      const n = typeof v === 'number' ? v : Number(v);
      return Number.isFinite(n) ? Math.round(n * 10) / 10 : Number.NaN;
    })
    .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v <= 10), {
      message: 'Fit score must be between 0 and 10',
    }),
  sheetTag: z.string().trim().max(80).optional().default(''),
  postedDeadlineRaw: z.string().trim().max(240).optional().default(''),
  actionNote: z.string().trim().max(2000).optional().default(''),
  sheetStatus: z.string().trim().max(240).optional().default(''),
  addedOn: z
    .union([z.string(), z.null(), z.undefined()])
    .optional()
    .transform((val) => {
      if (typeof val !== 'string') return null;
      const t = val.trim();
      return t.length === 0 ? null : t;
    })
    .refine((val) => val === null || /^\d{4}-\d{2}-\d{2}$/.test(val), {
      message: 'Added date must be YYYY-MM-DD',
    }),
});

export const updateJobSchema = createJobSchema.extend({
  jobId: uuidSchema,
});

export const updateJobStatusSchema = z.object({
  squadId: uuidSchema,
  jobId: uuidSchema,
  status: jobStatusSchema,
});

export const toggleJobPinSchema = z.object({
  squadId: uuidSchema,
  jobId: uuidSchema,
  pinOrder: z.number().int().min(0).max(1000).optional().default(0),
});
