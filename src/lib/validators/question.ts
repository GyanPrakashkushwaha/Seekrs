import { z } from 'zod';
import { tagsSchema, uuidSchema } from './common';

export const ROUND_TYPES = ['OA', 'Technical', 'System Design', 'Behavioral'] as const;
export const DIFFICULTIES = ['Easy', 'Medium', 'Hard'] as const;
export const QUESTION_PROGRESS_STATUSES = ['UNSEEN', 'SOLVED', 'NEED_REVIEW'] as const;

export const createQuestionSchema = z.object({
  squadId: uuidSchema,
  title: z
    .string()
    .trim()
    .min(1, 'Question title is required')
    .max(200, 'Title must be at most 200 characters'),
  promptMarkdown: z
    .string()
    .trim()
    .min(1, 'Question prompt is required')
    .max(20000, 'Prompt must be at most 20,000 characters'),
  company: z
    .string()
    .trim()
    .min(1, 'Company name is required')
    .max(120, 'Company must be at most 120 characters'),
  linkedJobId: uuidSchema.nullable().optional().default(null),
  roundType: z.enum(ROUND_TYPES),
  difficulty: z.enum(DIFFICULTIES),
  tags: tagsSchema.optional().default([]),
  solutionMarkdown: z
    .string()
    .trim()
    .max(20000, 'Solution notes must be at most 20,000 characters')
    .optional()
    .default(''),
  askedAt: z
    .union([z.string(), z.null(), z.undefined()])
    .transform((v) => {
      if (typeof v !== 'string') return null;
      const t = v.trim();
      return t.length === 0 ? null : t;
    })
    .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), {
      message: 'Asked date must be YYYY-MM-DD',
    }),
});

export const updateQuestionSchema = createQuestionSchema.extend({
  questionId: uuidSchema,
});

export const upsertQuestionProgressSchema = z.object({
  squadId: uuidSchema,
  questionId: uuidSchema,
  status: z.enum(QUESTION_PROGRESS_STATUSES),
  isBookmarked: z.boolean(),
});

export const createQuestionCommentSchema = z.object({
  squadId: uuidSchema,
  questionId: uuidSchema,
  parentCommentId: uuidSchema.nullable().optional().default(null),
  body: z
    .string()
    .trim()
    .min(1, 'Comment cannot be empty')
    .max(5000, 'Comment must be at most 5000 characters'),
});
