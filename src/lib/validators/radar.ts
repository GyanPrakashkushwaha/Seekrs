import { z } from 'zod';
import { optionalSafeHttpUrlSchema, uuidSchema } from './common';

export const RADAR_OUTREACH_STATUSES = [
  'To Reach Out',
  'Contacted',
  'Replied',
  'Referral Secured',
  'Archived',
] as const;

export const radarOutreachStatusSchema = z.enum(RADAR_OUTREACH_STATUSES);

const optionalDateSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .optional()
  .transform((val) => {
    if (typeof val !== 'string') return null;
    const t = val.trim();
    return t.length === 0 ? null : t;
  })
  .refine((val) => val === null || /^\d{4}-\d{2}-\d{2}$/.test(val), {
    message: 'Date must be YYYY-MM-DD',
  });

export const createRadarItemSchema = z.object({
  squadId: uuidSchema,
  startup: z
    .string()
    .trim()
    .min(1, 'Startup name is required')
    .max(120, 'Startup name must be at most 120 characters'),
  bucket: z.string().trim().max(80).optional().default(''),
  stage: z.string().trim().max(80).optional().default(''),
  whyWatch: z.string().trim().max(2000).optional().default(''),
  careersUrl: optionalSafeHttpUrlSchema,
  outreachStatus: radarOutreachStatusSchema.optional().default('To Reach Out'),
  ownerUserId: z
    .union([uuidSchema, z.null(), z.undefined()])
    .optional()
    .transform((v) => v ?? null),
  notes: z.string().trim().max(5000).optional().default(''),
  addedOn: optionalDateSchema,
});

export const updateRadarItemSchema = createRadarItemSchema.extend({
  radarId: uuidSchema,
});

export const claimRadarOwnerSchema = z.object({
  squadId: uuidSchema,
  radarId: uuidSchema,
  ownerUserId: z.union([uuidSchema, z.null()]),
});

export const updateRadarStatusSchema = z.object({
  squadId: uuidSchema,
  radarId: uuidSchema,
  outreachStatus: radarOutreachStatusSchema,
});

export const promoteRadarToJobSchema = z.object({
  squadId: uuidSchema,
  radarId: uuidSchema,
  title: z
    .string()
    .trim()
    .min(1, 'Role title is required')
    .max(160, 'Role title must be at most 160 characters'),
  url: optionalSafeHttpUrlSchema,
  location: z.string().trim().max(120).optional().default(''),
  workMode: z.enum(['Remote', 'Hybrid', 'Onsite']).optional().default('Remote'),
});
