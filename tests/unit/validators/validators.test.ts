import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  normalizeJobUrl,
  optionalSafeHttpUrlSchema,
  safeHttpUrlSchema,
  tagsSchema,
  uuidSchema,
} from '@/lib/validators/common';
import { createSquadSchema, inviteCodeSchema, joinSquadSchema } from '@/lib/validators/squad';
import {
  createJobSchema,
  parseJobUrlRequestSchema,
  toggleJobPinSchema,
  updateJobStatusSchema,
} from '@/lib/validators/job';
import {
  castMockDecisionSchema,
  createMockProposalSchema,
  createMockRubricSchema,
  updateMockSlotsSchema,
} from '@/lib/validators/mock';
import {
  createQuestionCommentSchema,
  createQuestionSchema,
  upsertQuestionProgressSchema,
} from '@/lib/validators/question';
import {
  createResumeCommentSchema,
  refreshStatsSchema,
  updateProfileSchema,
  updateResumeCommentSchema,
} from '@/lib/validators/profile';
import {
  MAX_RESUME_BYTES,
  hasPdfMagicBytes,
  sanitizePdfFileName,
  validatePdfUpload,
} from '@/lib/validators/pdf';

const UID_1 = '11111111-1111-4111-8111-111111111101';
const UID_2 = '11111111-1111-4111-8111-111111111102';
const UID_3 = '11111111-1111-4111-8111-111111111103';
const SQUAD_ID = '22222222-2222-4222-8222-222222222201';

describe('common validators & URL normalization', () => {
  it('validates UUIDs and rejects malformed strings', () => {
    expect(uuidSchema.safeParse(UID_1).success).toBe(true);
    expect(uuidSchema.safeParse('not-a-uuid').success).toBe(false);
  });

  it('rejects non-HTTP schemes and embedded credentials in safeHttpUrlSchema', () => {
    expect(safeHttpUrlSchema.safeParse('https://stripe.com/jobs').success).toBe(true);
    expect(safeHttpUrlSchema.safeParse('javascript:alert(1)').success).toBe(false);
    expect(safeHttpUrlSchema.safeParse('data:text/html,<script>').success).toBe(false);
    expect(safeHttpUrlSchema.safeParse('https://user:pass@stripe.com').success).toBe(false);
    expect(safeHttpUrlSchema.safeParse('https://meet.google.com/abc\r\nEND:VEVENT').success).toBe(false);
    expect(safeHttpUrlSchema.safeParse('https://example.com/\nfoo').success).toBe(false);
    expect(optionalSafeHttpUrlSchema.parse('   ')).toBeNull();
  });

  it('normalizes job URLs by stripping tracking params, hash, and trailing slashes while preserving job IDs', () => {
    const a = normalizeJobUrl('HTTPS://Boards.Greenhouse.io/acme/jobs/123/?utm_source=linkedin&gh_jid=999#apply');
    const b = normalizeJobUrl('https://boards.greenhouse.io/acme/jobs/123?gh_jid=999&fbclid=xyz');
    expect(a).toBe('https://boards.greenhouse.io/acme/jobs/123?gh_jid=999');
    expect(a).toBe(b);
  });

  it('deduplicates tags case-insensitively and enforces max 15 tags', () => {
    expect(tagsSchema.parse(['Go', 'go', ' Rust ', 'SQL'])).toEqual(['Go', 'Rust', 'SQL']);
    const tooMany = Array.from({ length: 16 }, (_, i) => `tag-${i}`);
    expect(tagsSchema.safeParse(tooMany).success).toBe(false);
  });
});

describe('squad validators', () => {
  it('normalizes invite codes to uppercase and enforces alphanumeric 6-32 length', () => {
    expect(inviteCodeSchema.parse(' seekrs26 ')).toBe('SEEKRS26');
    expect(inviteCodeSchema.safeParse('abc').success).toBe(false);
    expect(inviteCodeSchema.safeParse('SEEK-26!').success).toBe(false);
  });

  it('validates createSquadSchema and joinSquadSchema', () => {
    expect(
      createSquadSchema.parse({ name: 'Alpha Squad', targetSeason: 'Summer 2026' }),
    ).toEqual({ name: 'Alpha Squad', targetSeason: 'Summer 2026', roleFocus: '' });
    expect(createSquadSchema.safeParse({ name: 'A' }).success).toBe(false);
    expect(joinSquadSchema.parse({ inviteCode: 'seekrs26' })).toEqual({ inviteCode: 'SEEKRS26' });
  });
});

describe('job validators', () => {
  it('validates createJobSchema, status updates, pins, and parse-url requests', () => {
    expect(parseJobUrlRequestSchema.safeParse({ url: 'https://vercel.com/careers' }).success).toBe(true);
    expect(parseJobUrlRequestSchema.safeParse({ url: 'ftp://vercel.com' }).success).toBe(false);

    const job = createJobSchema.parse({
      squadId: SQUAD_ID,
      company: 'Stripe',
      title: 'SWE Intern',
      url: '',
      compensation: ' ',
      deadlineAt: new Date(Date.now() + 86400000).toISOString(),
      tags: ['Backend', 'Go'],
    });
    expect(job.url).toBeNull();
    expect(job.compensation).toBeNull();
    expect(job.workMode).toBe('Remote');

    expect(
      updateJobStatusSchema.safeParse({ squadId: SQUAD_ID, jobId: UID_1, status: 'Offer' }).success,
    ).toBe(true);
    expect(
      updateJobStatusSchema.safeParse({ squadId: SQUAD_ID, jobId: UID_1, status: 'Unknown' }).success,
    ).toBe(false);
    expect(toggleJobPinSchema.parse({ squadId: SQUAD_ID, jobId: UID_1 }).pinOrder).toBe(0);
  });
});

describe('mock scheduler validators', () => {
  const s1 = { startsAt: '2026-05-01T16:00:00Z', endsAt: '2026-05-01T16:45:00Z' };
  const s2 = { startsAt: '2026-05-02T16:00:00Z', endsAt: '2026-05-02T16:45:00Z' };

  it('enforces 2-4 slots, disjoint roles, and Custom topic label', () => {
    expect(
      createMockProposalSchema.safeParse({
        squadId: SQUAD_ID,
        title: 'Sys Design',
        focusTopic: 'System Design',
        interviewerId: UID_1,
        intervieweeId: UID_2,
        observerIds: [UID_3],
        durationMinutes: 45,
        slots: [s1, s2],
      }).success,
    ).toBe(true);

    // Only 1 slot -> rejected
    expect(
      createMockProposalSchema.safeParse({
        squadId: SQUAD_ID,
        title: 'Sys Design',
        focusTopic: 'DSA',
        interviewerId: UID_1,
        intervieweeId: UID_2,
        durationMinutes: 45,
        slots: [s1],
      }).success,
    ).toBe(false);

    // Same interviewer & interviewee -> rejected
    expect(
      createMockProposalSchema.safeParse({
        squadId: SQUAD_ID,
        title: 'Sys Design',
        focusTopic: 'DSA',
        interviewerId: UID_1,
        intervieweeId: UID_1,
        durationMinutes: 45,
        slots: [s1, s2],
      }).success,
    ).toBe(false);

    // Observer overlaps interviewee -> rejected
    expect(
      createMockProposalSchema.safeParse({
        squadId: SQUAD_ID,
        title: 'Sys Design',
        focusTopic: 'DSA',
        interviewerId: UID_1,
        intervieweeId: UID_2,
        observerIds: [UID_2],
        durationMinutes: 45,
        slots: [s1, s2],
      }).success,
    ).toBe(false);

    // Custom focusTopic without customTopic string -> rejected
    expect(
      createMockProposalSchema.safeParse({
        squadId: SQUAD_ID,
        title: 'Custom Mock',
        focusTopic: 'Custom',
        interviewerId: UID_1,
        intervieweeId: UID_2,
        durationMinutes: 30,
        slots: [s1, s2],
      }).success,
    ).toBe(false);
  });

  it('validates slot end > start, decisions, and rubric score ranges', () => {
    expect(
      updateMockSlotsSchema.safeParse({
        proposalId: UID_1,
        slots: [{ startsAt: '2026-05-01T16:00:00Z', endsAt: '2026-05-01T15:00:00Z' }, s2],
      }).success,
    ).toBe(false);

    expect(castMockDecisionSchema.parse({ proposalId: UID_1, decision: 'APPROVE', comment: ' ' }).comment).toBeNull();
    expect(
      createMockRubricSchema.safeParse({
        squadId: SQUAD_ID,
        proposalId: UID_1,
        problemSolvingScore: 5,
        communicationScore: 4,
        codeQualityScore: 4,
        technicalDepthScore: 5,
        overallRecommendation: 'Strong Hire',
      }).success,
    ).toBe(true);
    expect(
      createMockRubricSchema.safeParse({
        squadId: SQUAD_ID,
        proposalId: UID_1,
        problemSolvingScore: 6,
        communicationScore: 4,
        codeQualityScore: 4,
        technicalDepthScore: 5,
        overallRecommendation: 'Hire',
      }).success,
    ).toBe(false);
  });
});

describe('question & profile validators', () => {
  it('validates question vault schemas and profile updates', () => {
    expect(
      createQuestionSchema.safeParse({
        squadId: SQUAD_ID,
        title: 'Two Sum',
        promptMarkdown: 'Find pair',
        company: 'Acme',
        roundType: 'OA',
        difficulty: 'Easy',
        askedAt: '2026-02-15',
      }).success,
    ).toBe(true);

    expect(
      upsertQuestionProgressSchema.safeParse({
        squadId: SQUAD_ID,
        questionId: UID_1,
        status: 'SOLVED',
        isBookmarked: true,
      }).success,
    ).toBe(true);

    expect(
      createQuestionCommentSchema.safeParse({
        squadId: SQUAD_ID,
        questionId: UID_1,
        body: 'Great edge case note',
      }).success,
    ).toBe(true);

    expect(
      updateProfileSchema.safeParse({
        displayName: 'Alex Chen',
        githubUrl: 'https://github.com/alexchen',
        linkedinUrl: '',
      }).success,
    ).toBe(true);

    expect(
      createResumeCommentSchema.safeParse({
        squadId: SQUAD_ID,
        targetUserId: UID_1,
        anchorSection: 'Experience',
        pageNumber: 1,
        body: 'Add latency numbers',
      }).success,
    ).toBe(true);

    expect(
      updateResumeCommentSchema.safeParse({
        commentId: UID_1,
        squadId: SQUAD_ID,
        status: 'RESOLVED',
      }).success,
    ).toBe(true);

    expect(refreshStatsSchema.parse({ squadId: SQUAD_ID, userId: UID_1 }).force).toBe(false);
  });
});

describe('triple PDF validation (extension + MIME + 10MB cap + %PDF- magic bytes)', () => {
  it('accepts valid sample-resume.pdf fixture', () => {
    const samplePath = path.resolve(process.cwd(), 'tests/fixtures/sample-resume.pdf');
    const bytes = fs.readFileSync(samplePath);
    const result = validatePdfUpload(
      { name: 'sample-resume.pdf', type: 'application/pdf', size: bytes.byteLength },
      bytes,
    );
    expect(result).toEqual({ ok: true, sanitizedName: 'sample-resume.pdf' });
    expect(hasPdfMagicBytes(bytes)).toBe(true);
  });

  it('rejects invalid-magic.pdf (text file disguised with .pdf extension and application/pdf MIME)', () => {
    const badPath = path.resolve(process.cwd(), 'tests/fixtures/invalid-magic.pdf');
    const bytes = fs.readFileSync(badPath);
    const result = validatePdfUpload(
      { name: 'invalid-magic.pdf', type: 'application/pdf', size: bytes.byteLength },
      bytes,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/%PDF-/);
    }
  });

  it('rejects path traversal, wrong extension, wrong MIME, empty files, and >10MB files', () => {
    const validBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);

    expect(sanitizePdfFileName('../secret.pdf')).toBeNull();
    expect(sanitizePdfFileName('notes.txt')).toBeNull();

    expect(
      validatePdfUpload({ name: 'resume.txt', type: 'application/pdf', size: validBytes.byteLength }, validBytes).ok,
    ).toBe(false);

    expect(
      validatePdfUpload({ name: 'resume.pdf', type: 'text/plain', size: validBytes.byteLength }, validBytes).ok,
    ).toBe(false);

    expect(
      validatePdfUpload({ name: 'resume.pdf', type: 'application/pdf', size: 0 }, new Uint8Array()).ok,
    ).toBe(false);

    expect(
      validatePdfUpload(
        { name: 'huge.pdf', type: 'application/pdf', size: MAX_RESUME_BYTES + 1 },
        validBytes,
      ).ok,
    ).toBe(false);
  });
});
