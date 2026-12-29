import { z } from 'zod';
import { uuidSchema } from './common';

export const WORKBOOK_AUTH_MODES = [
  'public_readonly',
  'service_account',
  'oauth',
] as const;

export const WORKBOOK_STATUS_SYNC_MODES = [
  'squad_summary',
  'per_member_columns',
  'owner_status',
] as const;

export const WORKBOOK_CONFLICT_POLICIES = [
  'sheet_wins',
  'app_wins',
  'newest_wins',
] as const;

export const WORKBOOK_TAB_TYPES = [
  'opportunities',
  'radar',
  'questions',
  'ignore',
] as const;

export const WORKBOOK_SYNC_MODES = ['dry_run', 'pull', 'push', 'two_way'] as const;

export const workbookAuthModeSchema = z.enum(WORKBOOK_AUTH_MODES);
export const workbookStatusSyncModeSchema = z.enum(WORKBOOK_STATUS_SYNC_MODES);
export const workbookConflictPolicySchema = z.enum(WORKBOOK_CONFLICT_POLICIES);
export const workbookTabTypeSchema = z.enum(WORKBOOK_TAB_TYPES);
export const workbookSyncModeSchema = z.enum(WORKBOOK_SYNC_MODES);

export const GOOGLE_SPREADSHEET_ID_REGEX = /^[A-Za-z0-9_-]{10,128}$/;

/**
 * Extracts and strictly validates a Google Spreadsheet ID from either a full
 * Google Sheets URL or a bare spreadsheet ID. Blocks SSRF / non-Google hosts.
 */
export function extractGoogleWorkbookId(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) {
    return null;
  }

  if (GOOGLE_SPREADSHEET_ID_REGEX.test(trimmed)) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'docs.google.com') {
      return null;
    }
    if (parsed.username || parsed.password || parsed.port) {
      return null;
    }
    const match = parsed.pathname.match(/^\/spreadsheets\/d\/([A-Za-z0-9_-]{10,128})(?:\/|$)/);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

export const workbookUrlOrIdSchema = z
  .string()
  .trim()
  .min(10, 'Enter a valid Google Sheets URL or workbook ID')
  .max(2048)
  .refine((val) => extractGoogleWorkbookId(val) !== null, {
    message: 'Must be a valid https://docs.google.com/spreadsheets/d/... URL or Spreadsheet ID',
  });

export const saveWorkbookConnectionSchema = z.object({
  squadId: uuidSchema,
  workbookUrl: workbookUrlOrIdSchema,
  authMode: workbookAuthModeSchema.default('public_readonly'),
  syncIntervalMinutes: z.number().int().min(5).max(1440).default(15),
  statusSyncMode: workbookStatusSyncModeSchema.default('squad_summary'),
  conflictPolicy: workbookConflictPolicySchema.default('sheet_wins'),
  autoPinFitThreshold: z
    .union([z.number(), z.string(), z.null(), z.undefined()])
    .optional()
    .transform((v) => {
      if (v === null || v === undefined || v === '') return null;
      const n = typeof v === 'number' ? v : Number(v);
      return Number.isFinite(n) ? Math.round(n * 10) / 10 : Number.NaN;
    })
    .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v <= 10), {
      message: 'Auto-pin fit threshold must be between 0 and 10',
    }),
  isEnabled: z.boolean().default(true),
  /** Optional raw Google Service Account JSON (encrypted server-side with AES-256-GCM; never returned to client) */
  serviceAccountJson: z.string().max(16384).optional(),
});

export const columnMapSchema = z.record(z.string().max(80), z.string().max(120));

export const saveTabMappingSchema = z.object({
  squadId: uuidSchema,
  connectionId: uuidSchema,
  tabName: z.string().trim().min(1).max(120),
  tabType: workbookTabTypeSchema,
  columnMap: columnMapSchema.optional().default({}),
  isEnabled: z.boolean().default(true),
});

export const syncWorkbookRequestSchema = z.object({
  squadId: uuidSchema,
  mode: workbookSyncModeSchema.default('two_way'),
  tabs: z.array(z.string().trim().min(1).max(120)).max(25).optional(),
});

export const resolveConflictSchema = z.object({
  squadId: uuidSchema,
  conflictId: uuidSchema,
  choice: z.enum(['SHEET', 'APP']),
});
