import { z } from 'zod';
import { uuidSchema } from './common';

export const inviteCodeSchema = z
  .string()
  .trim()
  .transform((val) => val.toUpperCase())
  .refine((val) => /^[A-Z0-9]{6,32}$/.test(val), {
    message: 'Invite code must be 6–32 uppercase alphanumeric characters',
  });

export const createSquadSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Squad name must be at least 2 characters')
    .max(80, 'Squad name must be at most 80 characters'),
  targetSeason: z
    .string()
    .trim()
    .max(80, 'Target season must be at most 80 characters')
    .optional()
    .default(''),
  roleFocus: z
    .string()
    .trim()
    .max(120, 'Role focus must be at most 120 characters')
    .optional()
    .default(''),
});

export const joinSquadSchema = z.object({
  inviteCode: inviteCodeSchema,
});

export const updateSquadSchema = z.object({
  squadId: uuidSchema,
  name: z
    .string()
    .trim()
    .min(2, 'Squad name must be at least 2 characters')
    .max(80, 'Squad name must be at most 80 characters'),
  targetSeason: z
    .string()
    .trim()
    .max(80, 'Target season must be at most 80 characters')
    .default(''),
  roleFocus: z
    .string()
    .trim()
    .max(120, 'Role focus must be at most 120 characters')
    .default(''),
});
