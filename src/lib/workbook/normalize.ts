import { createHash } from 'node:crypto';
import { normalizeJobUrl } from '@/lib/validators/common';
import type {
  RadarOutreachStatus,
  WorkbookStatusSyncMode,
  WorkbookTabType,
  WorkMode,
} from '@/types/domain';

export type MappableTabType = Exclude<WorkbookTabType, 'ignore'>;

export interface ParsedDeadlineResult {
  postedDeadlineRaw: string;
  deadlineAt: string | null;
}

export interface ParsedLocationModeResult {
  location: string;
  workMode: WorkMode;
}

export interface ExternalKeyInput {
  seekrsId?: string | null;
  url?: string | null;
  tabName: string;
  companyOrStartup: string;
  roleTitle?: string | null;
}

export interface MemberStatusSummaryEntry {
  displayName: string;
  status: string;
  isOwner: boolean;
}

const MS_PER_DAY = 86_400_000;
const EXCEL_EPOCH_UTC = Date.UTC(1899, 11, 30);

const MONTH_NAME_MAP: Readonly<Record<string, number>> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const TZ_OFFSET_MAP: Readonly<Record<string, string>> = {
  IST: '+05:30',
  JST: '+09:00',
  UTC: '+00:00',
  GMT: '+00:00',
  Z: '+00:00',
  PST: '-08:00',
  PDT: '-07:00',
  EST: '-05:00',
  EDT: '-04:00',
  CET: '+01:00',
  CEST: '+02:00',
  SGT: '+08:00',
};

const STATUS_PRIORITY: Readonly<Record<string, number>> = {
  Offer: 0,
  Interview: 1,
  OA: 2,
  Applied: 3,
  Rejected: 4,
  'Not Applied': 5,
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

function formatUtcDate(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

function serialToUtcDate(serial: number): Date | null {
  if (!Number.isFinite(serial) || serial <= 0 || serial > 2_958_465) {
    return null;
  }
  const wholeDays = Math.floor(serial);
  const d = new Date(EXCEL_EPOCH_UTC + wholeDays * MS_PER_DAY);
  if (Number.isNaN(d.getTime())) {
    return null;
  }
  const year = d.getUTCFullYear();
  if (year < 1900 || year > 2200) {
    return null;
  }
  return d;
}

/**
 * Parses Excel serial numbers (e.g. 46384), Date instances, ISO YYYY-MM-DD,
 * MM/DD/YYYY, and simple named-month dates into strict YYYY-MM-DD or null.
 */
export function parseExcelDate(value: unknown): string | null {
  if (value === null || value === undefined || typeof value === 'boolean') {
    return null;
  }

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const year = value.getUTCFullYear();
    if (year < 1900 || year > 2200) return null;
    return formatUtcDate(value);
  }

  if (typeof value === 'number') {
    const d = serialToUtcDate(value);
    return d ? formatUtcDate(d) : null;
  }

  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed) return null;

  // Numeric string representing an Excel serial date
  if (/^\d{4,6}(?:\.\d+)?$/.test(trimmed)) {
    const serial = Number(trimmed);
    const d = serialToUtcDate(serial);
    return d ? formatUtcDate(d) : null;
  }

  // ISO YYYY-MM-DD or YYYY-MM-DDTHH:...
  const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (!isValidCalendarDate(year, month, day)) return null;
    return `${year}-${pad2(month)}-${pad2(day)}`;
  }

  // YYYY/MM/DD
  const ymdSlashMatch = trimmed.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (ymdSlashMatch) {
    const year = Number(ymdSlashMatch[1]);
    const month = Number(ymdSlashMatch[2]);
    const day = Number(ymdSlashMatch[3]);
    if (!isValidCalendarDate(year, month, day)) return null;
    return `${year}-${pad2(month)}-${pad2(day)}`;
  }

  // MM/DD/YYYY (fallback to DD/MM/YYYY only when first part > 12 and second <= 12)
  const slashMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slashMatch) {
    const p1 = Number(slashMatch[1]);
    const p2 = Number(slashMatch[2]);
    const year = Number(slashMatch[3]);
    if (isValidCalendarDate(year, p1, p2)) {
      return `${year}-${pad2(p1)}-${pad2(p2)}`;
    }
    if (p1 > 12 && p2 >= 1 && p2 <= 12 && isValidCalendarDate(year, p2, p1)) {
      return `${year}-${pad2(p2)}-${pad2(p1)}`;
    }
    return null;
  }

  // Named month: "Jan 15, 2027" or "15 Jan 2027"
  const mdyNamed = trimmed.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/);
  if (mdyNamed) {
    const monthKey = (mdyNamed[1] ?? '').toLowerCase();
    const month = MONTH_NAME_MAP[monthKey];
    const day = Number(mdyNamed[2]);
    const year = Number(mdyNamed[3]);
    if (month && isValidCalendarDate(year, month, day)) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  const dmyNamed = trimmed.match(/^(\d{1,2})\s+([A-Za-z]{3,9}),?\s+(\d{4})$/);
  if (dmyNamed) {
    const day = Number(dmyNamed[1]);
    const monthKey = (dmyNamed[2] ?? '').toLowerCase();
    const month = MONTH_NAME_MAP[monthKey];
    const year = Number(dmyNamed[3]);
    if (month && isValidCalendarDate(year, month, day)) {
      return `${year}-${pad2(month)}-${pad2(day)}`;
    }
  }

  return null;
}

function detectTimezoneOffset(text: string): string | null {
  const numericOffset = text.match(/([+-]\d{2}):?(\d{2})(?!\d)/);
  if (numericOffset) {
    return `${numericOffset[1]}:${numericOffset[2]}`;
  }
  const abbrMatch = text.match(/\b(IST|JST|UTC|GMT|PST|PDT|EST|EDT|CET|CEST|SGT)\b/i);
  if (abbrMatch && abbrMatch[1]) {
    return TZ_OFFSET_MAP[abbrMatch[1].toUpperCase()] ?? null;
  }
  if (/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z\b/i.test(text)) {
    return '+00:00';
  }
  return null;
}

function buildIsoTimestamp(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  offset: string | null,
): string | null {
  if (!isValidCalendarDate(year, month, day)) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) {
    return null;
  }
  const datePart = `${year}-${pad2(month)}-${pad2(day)}`;
  const timePart = `${pad2(hour)}:${pad2(minute)}:${pad2(second)}`;
  const candidate = offset ? `${datePart}T${timePart}${offset}` : `${datePart}T${timePart}.000Z`;
  if (Number.isNaN(Date.parse(candidate))) {
    return null;
  }
  return candidate;
}

/**
 * Parses rich spreadsheet deadline strings like:
 * - "Rolling (Start 2027-01-01 IST)"
 * - "2027-01-15"
 * - "Deadline: 2027-02-01"
 * - "Posted 2026-12-20 / Deadline: 2027-01-15 18:00 JST"
 * Always preserves the original string in `postedDeadlineRaw`.
 */
export function parseDeadlineField(raw: unknown): ParsedDeadlineResult {
  if (raw === null || raw === undefined) {
    return { postedDeadlineRaw: '', deadlineAt: null };
  }

  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) {
      return { postedDeadlineRaw: '', deadlineAt: null };
    }
    const dateStr = formatUtcDate(raw);
    return {
      postedDeadlineRaw: dateStr,
      deadlineAt: raw.toISOString(),
    };
  }

  if (typeof raw === 'number') {
    const dateStr = parseExcelDate(raw);
    if (!dateStr) {
      return { postedDeadlineRaw: String(raw), deadlineAt: null };
    }
    return {
      postedDeadlineRaw: dateStr,
      deadlineAt: `${dateStr}T00:00:00.000Z`,
    };
  }

  const rawText = String(raw).trim();
  if (!rawText) {
    return { postedDeadlineRaw: '', deadlineAt: null };
  }

  // If the cell explicitly has both "Posted ..." and "Deadline:/Due:/Closes: ...", focus on the deadline segment.
  const deadlineSegmentMatch = rawText.match(
    /(?:deadline|due|closes|apply\s+by|closing)\s*[:\-]?\s*([^|;\n]+)/i,
  );
  const focusText = deadlineSegmentMatch?.[1]?.trim() || rawText;

  // Prefer explicit ISO date (+ optional time) inside the focus segment, then whole text
  const candidates = focusText === rawText ? [rawText] : [focusText, rawText];
  for (const text of candidates) {
    const isoDateTimeMatch = text.match(
      /(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/,
    );
    if (isoDateTimeMatch) {
      const year = Number(isoDateTimeMatch[1]);
      const month = Number(isoDateTimeMatch[2]);
      const day = Number(isoDateTimeMatch[3]);
      const hour = isoDateTimeMatch[4] ? Number(isoDateTimeMatch[4]) : 0;
      const minute = isoDateTimeMatch[5] ? Number(isoDateTimeMatch[5]) : 0;
      const second = isoDateTimeMatch[6] ? Number(isoDateTimeMatch[6]) : 0;
      const offset = detectTimezoneOffset(text) ?? detectTimezoneOffset(rawText);
      const iso = buildIsoTimestamp(year, month, day, hour, minute, second, offset);
      if (iso) {
        return { postedDeadlineRaw: rawText, deadlineAt: iso };
      }
    }

    const slashMatch = text.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (slashMatch) {
      const parsedDate = parseExcelDate(slashMatch[0]);
      if (parsedDate) {
        const [yStr, mStr, dStr] = parsedDate.split('-');
        const offset = detectTimezoneOffset(text) ?? detectTimezoneOffset(rawText);
        const iso = buildIsoTimestamp(
          Number(yStr),
          Number(mStr),
          Number(dStr),
          0,
          0,
          0,
          offset,
        );
        if (iso) {
          return { postedDeadlineRaw: rawText, deadlineAt: iso };
        }
      }
    }

    const namedMatch = text.match(
      /\b([A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[A-Za-z]{3,9},?\s+\d{4})\b/,
    );
    if (namedMatch?.[1]) {
      const parsedDate = parseExcelDate(namedMatch[1]);
      if (parsedDate) {
        const [yStr, mStr, dStr] = parsedDate.split('-');
        const offset = detectTimezoneOffset(text) ?? detectTimezoneOffset(rawText);
        const iso = buildIsoTimestamp(
          Number(yStr),
          Number(mStr),
          Number(dStr),
          0,
          0,
          0,
          offset,
        );
        if (iso) {
          return { postedDeadlineRaw: rawText, deadlineAt: iso };
        }
      }
    }
  }

  return { postedDeadlineRaw: rawText, deadlineAt: null };
}

/**
 * Parses fit scores like 8.5, "9/10", "8 / 10", "8", clamps to [0, 10],
 * and rounds to 1 decimal place. Returns null for empty/non-numeric input.
 */
export function parseFitScore(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') {
    return null;
  }

  let numeric: number;
  if (typeof raw === 'number') {
    numeric = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;

    const fractionMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
    if (fractionMatch) {
      const num = Number(fractionMatch[1]);
      const den = Number(fractionMatch[2]);
      if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) {
        return null;
      }
      numeric = den === 10 ? num : (num / den) * 10;
    } else {
      const leadingMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)(?:\s*(?:pts?|points?))?$/i);
      if (!leadingMatch) {
        return null;
      }
      numeric = Number(leadingMatch[1]);
    }
  } else {
    return null;
  }

  if (!Number.isFinite(numeric)) {
    return null;
  }

  const clamped = Math.min(10, Math.max(0, numeric));
  return Math.round(clamped * 10) / 10;
}

/**
 * Splits Track/Tags cells on commas, semicolons, slashes, or pipes,
 * dedupes case-insensitively, trims/caps each tag at 32 chars, and caps count at 15.
 */
export function parseTrackTags(raw: unknown): string[] {
  if (raw === null || raw === undefined) return [];
  const text = String(raw).trim();
  if (!text) return [];

  const parts = text.split(/[,;/|]+/);
  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of parts) {
    const cleaned = part.trim().slice(0, 32).trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= 15) break;
  }

  return result;
}

/**
 * Extracts a clean location string and inferred workMode ('Remote' | 'Hybrid' | 'Onsite')
 * from a combined "Location / Mode" cell.
 */
export function parseLocationAndWorkMode(raw: unknown): ParsedLocationModeResult {
  if (raw === null || raw === undefined) {
    return { location: '', workMode: 'Remote' };
  }

  const cleaned = String(raw).trim().slice(0, 120);
  if (!cleaned) {
    return { location: '', workMode: 'Remote' };
  }

  const lower = cleaned.toLowerCase();
  let workMode: WorkMode = 'Remote';
  if (/\bhybrid\b/.test(lower)) {
    workMode = 'Hybrid';
  } else if (/\b(?:on-?site|in-?person|in\s+office|office-based)\b/.test(lower)) {
    workMode = 'Onsite';
  } else if (/\b(?:remote|wfh|anywhere|distributed|telecommute)\b/.test(lower)) {
    workMode = 'Remote';
  }

  return { location: cleaned, workMode };
}

/**
 * Converts free text into a URL/key-safe lowercase ASCII slug.
 */
export function slugifyKeyPart(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

/**
 * Computes deterministic deduplication key with strict precedence:
 *   1. Seekrs ID
 *   2. Normalized URL
 *   3. slug(tab + company/startup + role)
 */
export function computeExternalKey(input: ExternalKeyInput): string {
  const seekrsId = input.seekrsId?.trim();
  if (seekrsId) {
    return seekrsId.slice(0, 320);
  }

  const rawUrl = input.url?.trim();
  if (rawUrl) {
    const normalized = normalizeJobUrl(rawUrl);
    if (normalized) {
      const candidate = `url:${normalized}`;
      if (candidate.length <= 320) {
        return candidate;
      }
      const digest = createHash('sha256').update(normalized).digest('hex').slice(0, 24);
      return `url:${normalized.slice(0, 290)}#${digest}`;
    }
  }

  const tabSlug = slugifyKeyPart(input.tabName) || 'sheet';
  const companySlug = slugifyKeyPart(input.companyOrStartup) || 'unknown';
  const roleSlug = input.roleTitle ? slugifyKeyPart(input.roleTitle) : '';
  const combined = roleSlug
    ? `row:${tabSlug}:${companySlug}:${roleSlug}`
    : `row:${tabSlug}:${companySlug}`;
  return combined.slice(0, 320);
}

function canonicalizeValue(value: unknown): unknown {
  if (value === undefined) return undefined;
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => {
      const c = canonicalizeValue(item);
      return c === undefined ? null : c;
    });
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sortedKeys = Object.keys(record).sort();
    const out: Record<string, unknown> = {};
    for (const key of sortedKeys) {
      const c = canonicalizeValue(record[key]);
      if (c !== undefined) {
        out[key] = c;
      }
    }
    return out;
  }
  return String(value);
}

/**
 * SHA-256 hex digest of deterministically sorted canonical JSON so echo
 * prevention is completely immune to JS object key ordering.
 */
export function computeCanonicalRowHash(fields: Record<string, unknown>): string {
  const canonical = canonicalizeValue(fields);
  const serialized = JSON.stringify(canonical);
  return createHash('sha256').update(serialized).digest('hex');
}

export function normalizeHeaderText(header: string): string {
  return header
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Heuristically classifies a workbook tab into opportunities | radar | questions | ignore.
 */
export function suggestTabType(tabName: string, headers: string[]): WorkbookTabType {
  const name = normalizeHeaderText(tabName);
  const normalizedHeaders = headers.map((h) => normalizeHeaderText(h));

  if (
    /\b(?:readme|read me|instructions|guide|summary|dashboard|overview|config|settings|meta|changelog|template|archive|scratch)\b/.test(
      name,
    )
  ) {
    return 'ignore';
  }

  if (
    /\b(?:radar|watchlist|watch list|companies to watch|target companies|startups|outreach)\b/.test(
      name,
    )
  ) {
    return 'radar';
  }

  if (/\b(?:questions|question bank|interview prep|prep bank|q a|dsa|system design)\b/.test(name)) {
    return 'questions';
  }

  if (
    /\b(?:internship|internships|job|jobs|role|roles|opportunities|opportunity|applications|openings|fellowship|full time|fulltime|new grad|pipeline)\b/.test(
      name,
    )
  ) {
    return 'opportunities';
  }

  // Fallback to header inspection
  const hasHeader = (patterns: string[]) =>
    normalizedHeaders.some((h) => patterns.some((p) => h === p || h.includes(p)));

  if (hasHeader(['why watch', 'outreach status', 'careers founder link', 'founder link'])) {
    return 'radar';
  }
  if (hasHeader(['prompt', 'round type', 'difficulty', 'solution'])) {
    return 'questions';
  }
  if (
    hasHeader([
      'role',
      'direct link',
      'fit 1 10',
      'fit score',
      'eligibility',
      'application status',
      'pay original',
    ])
  ) {
    return 'opportunities';
  }

  return 'ignore';
}

interface FieldAliasDef {
  key: string;
  aliases: string[];
}

const OPPORTUNITY_FIELD_ALIASES: readonly FieldAliasDef[] = [
  { key: 'seekrsId', aliases: ['seekrs id', 'seekrsid', 'external id', 'record id', 'id'] },
  { key: 'deadlineDate', aliases: ['deadline date', 'deadline iso', 'due date iso'] },
  {
    key: 'postedDeadlineRaw',
    aliases: [
      'posted deadline ist jst',
      'posted deadline',
      'posted / deadline',
      'deadline',
      'due date',
      'apply by',
      'posted',
    ],
  },
  { key: 'addedOn', aliases: ['date added', 'added on', 'added date', 'added', 'date'] },
  { key: 'bucket', aliases: ['bucket', 'category', 'tier', 'group'] },
  { key: 'sheetTag', aliases: ['tag', 'priority tag', 'badge', 'label'] },
  { key: 'company', aliases: ['startup', 'company', 'organization', 'org', 'employer'] },
  { key: 'stage', aliases: ['stage', 'funding stage', 'series'] },
  { key: 'title', aliases: ['role', 'role title', 'job title', 'title', 'position'] },
  { key: 'tags', aliases: ['track', 'tracks', 'tags', 'domain', 'focus', 'tech stack'] },
  {
    key: 'locationMode',
    aliases: ['location mode', 'location work mode', 'location', 'work mode', 'mode'],
  },
  {
    key: 'compensation',
    aliases: [
      'pay original inr mo',
      'pay original',
      'pay',
      'compensation',
      'stipend',
      'salary',
      'ctc',
      'comp',
    ],
  },
  {
    key: 'eligibility',
    aliases: [
      'eligibility visa status',
      'eligibility',
      'visa status',
      'visa',
      'sponsorship',
      'work auth',
    ],
  },
  { key: 'fitScore', aliases: ['fit 1 10', 'fit score', 'fit', 'match score', 'score'] },
  {
    key: 'url',
    aliases: ['direct link', 'apply link', 'job link', 'application link', 'link', 'url'],
  },
  { key: 'actionNote', aliases: ['action note', 'next step', 'notes', 'note', 'comments'] },
  {
    key: 'sheetStatus',
    aliases: ['application status', 'app status', 'pipeline status', 'my status', 'status'],
  },
  { key: 'pinned', aliases: ['pinned', 'pin', 'priority'] },
];

const RADAR_FIELD_ALIASES: readonly FieldAliasDef[] = [
  { key: 'seekrsId', aliases: ['seekrs id', 'seekrsid', 'external id', 'record id', 'id'] },
  { key: 'addedOn', aliases: ['date added', 'added on', 'added date', 'added', 'date'] },
  { key: 'bucket', aliases: ['bucket', 'category', 'sector', 'group'] },
  { key: 'startup', aliases: ['startup', 'company', 'organization', 'name'] },
  { key: 'stage', aliases: ['stage', 'funding stage', 'series'] },
  { key: 'whyWatch', aliases: ['why watch', 'rationale', 'reason', 'thesis', 'why'] },
  {
    key: 'careersUrl',
    aliases: [
      'careers founder link',
      'careers link',
      'founder link',
      'direct link',
      'website',
      'link',
      'url',
    ],
  },
  {
    key: 'outreachStatus',
    aliases: ['outreach status', 'contact status', 'application status', 'status'],
  },
  { key: 'notes', aliases: ['action note', 'notes', 'note', 'comments'] },
];

const QUESTION_FIELD_ALIASES: readonly FieldAliasDef[] = [
  { key: 'seekrsId', aliases: ['seekrs id', 'seekrsid', 'external id', 'record id', 'id'] },
  { key: 'title', aliases: ['title', 'question title', 'question', 'role'] },
  {
    key: 'promptMarkdown',
    aliases: ['prompt', 'question text', 'description', 'details', 'action note', 'notes'],
  },
  { key: 'company', aliases: ['company', 'startup', 'source'] },
  { key: 'roundType', aliases: ['round type', 'round', 'type', 'stage'] },
  { key: 'difficulty', aliases: ['difficulty', 'level'] },
  { key: 'tags', aliases: ['tags', 'track', 'topics', 'topic'] },
  { key: 'solutionMarkdown', aliases: ['solution', 'answer', 'approach'] },
  { key: 'askedAt', aliases: ['asked at', 'date asked', 'date added', 'date'] },
];

const FIELD_ALIAS_TABLE: Readonly<Record<MappableTabType, readonly FieldAliasDef[]>> = {
  opportunities: OPPORTUNITY_FIELD_ALIASES,
  radar: RADAR_FIELD_ALIASES,
  questions: QUESTION_FIELD_ALIASES,
};

/**
 * Maps canonical field keys to 0-based column indices using explicit overrides,
 * then exact normalized matches, then fuzzy substring/alias matches.
 */
export function fuzzyMapHeaders(
  headers: string[],
  tabType: MappableTabType,
  overrides?: Record<string, string>,
): Record<string, number> {
  const normalizedHeaders = headers.map((h) => normalizeHeaderText(h));
  const result: Record<string, number> = {};
  const usedColumns = new Set<number>();

  // 1. Apply explicit overrides first: { canonicalKey: headerName }
  if (overrides) {
    for (const [canonicalKey, targetHeader] of Object.entries(overrides)) {
      const targetNorm = normalizeHeaderText(targetHeader);
      if (!targetNorm) continue;
      const idx = normalizedHeaders.findIndex((h) => h === targetNorm);
      if (idx !== -1) {
        result[canonicalKey] = idx;
        usedColumns.add(idx);
      }
    }
  }

  const defs = FIELD_ALIAS_TABLE[tabType];

  // 2. Exact normalized alias match
  for (const def of defs) {
    if (result[def.key] !== undefined) continue;
    for (const alias of def.aliases) {
      const aliasNorm = normalizeHeaderText(alias);
      const idx = normalizedHeaders.findIndex((h, i) => !usedColumns.has(i) && h === aliasNorm);
      if (idx !== -1) {
        result[def.key] = idx;
        usedColumns.add(idx);
        break;
      }
    }
  }

  // 3. Fuzzy contains match (skip very short aliases like "id" to avoid false positives)
  for (const def of defs) {
    if (result[def.key] !== undefined) continue;
    for (const alias of def.aliases) {
      const aliasNorm = normalizeHeaderText(alias);
      if (aliasNorm.length < 3) continue;
      const idx = normalizedHeaders.findIndex(
        (h, i) => !usedColumns.has(i) && h.length > 0 && h.includes(aliasNorm),
      );
      if (idx !== -1) {
        result[def.key] = idx;
        usedColumns.add(idx);
        break;
      }
    }
  }

  return result;
}

/**
 * Formats squad job statuses for writing back into the workbook's Application Status column.
 */
export function formatApplicationStatusSummary(
  mode: WorkbookStatusSyncMode,
  statuses: MemberStatusSummaryEntry[],
): string {
  if (statuses.length === 0) {
    return 'Not Applied';
  }

  if (mode === 'owner_status') {
    const ownerEntry = statuses.find((s) => s.isOwner) ?? statuses[0];
    return ownerEntry?.status || 'Not Applied';
  }

  if (mode === 'per_member_columns') {
    return statuses
      .map((s) => `${s.displayName.trim() || 'Member'}: ${s.status || 'Not Applied'}`)
      .join(' | ');
  }

  // squad_summary
  const counts = new Map<string, number>();
  for (const entry of statuses) {
    const label = entry.status || 'Not Applied';
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }

  const ordered = Array.from(counts.entries()).sort(([a], [b]) => {
    const pa = STATUS_PRIORITY[a] ?? 99;
    const pb = STATUS_PRIORITY[b] ?? 99;
    return pa === pb ? a.localeCompare(b) : pa - pb;
  });

  // Hide "Not Applied" if at least one member has progressed beyond it
  const hasActive = ordered.some(([status]) => status !== 'Not Applied');
  const displayEntries = hasActive ? ordered.filter(([status]) => status !== 'Not Applied') : ordered;

  return displayEntries.map(([status, count]) => `${status} (${count})`).join(', ');
}

/**
 * Normalizes arbitrary spreadsheet outreach status strings to the DB enum.
 */
export function normalizeOutreachStatus(raw: unknown): RadarOutreachStatus {
  if (raw === null || raw === undefined) return 'To Reach Out';
  const normalized = normalizeHeaderText(String(raw));
  if (!normalized) return 'To Reach Out';

  if (/\b(?:referral|referred|intro|warm intro)\b/.test(normalized)) {
    return 'Referral Secured';
  }
  if (/\b(?:replied|responded|conversation|chat|call|interview)\b/.test(normalized)) {
    return 'Replied';
  }
  if (/\b(?:contacted|reached out|emailed|email sent|dm|messaged|applied|sent)\b/.test(normalized)) {
    return 'Contacted';
  }
  if (/\b(?:archived|closed|pass|skip|rejected|not relevant|inactive|done)\b/.test(normalized)) {
    return 'Archived';
  }
  return 'To Reach Out';
}

/**
 * Prevents spreadsheet formula injection (CSV/Excel/Sheets formula evaluation)
 * when writing untrusted strings into sheet cells.
 */
export function neutralizeFormulaCell(value: unknown): string | number | boolean {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : '';
  }
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export interface CanonicalJobHashInput {
  company: string;
  title: string;
  url: string | null;
  location: string;
  workMode: WorkMode;
  compensation: string | null;
  bucket: string;
  stage: string;
  eligibility: string;
  fitScore: number | null;
  sheetTag: string;
  postedDeadlineRaw: string;
  actionNote: string;
  sheetStatus: string;
  addedOn: string | null;
  tags: string[];
}

export function computeJobCanonicalHash(input: CanonicalJobHashInput): string {
  return computeCanonicalRowHash({
    addedOn: input.addedOn ?? '',
    actionNote: input.actionNote.trim(),
    bucket: input.bucket.trim(),
    company: input.company.trim(),
    compensation: input.compensation?.trim() ?? '',
    eligibility: input.eligibility.trim(),
    fitScore: input.fitScore === null ? null : Math.round(input.fitScore * 10) / 10,
    location: input.location.trim(),
    postedDeadlineRaw: input.postedDeadlineRaw.trim(),
    sheetStatus: input.sheetStatus.trim(),
    sheetTag: input.sheetTag.trim(),
    stage: input.stage.trim(),
    tags: [...input.tags].map((t) => t.trim().toLowerCase()).sort(),
    title: input.title.trim(),
    url: input.url?.trim() ?? '',
    workMode: input.workMode,
  });
}

export interface CanonicalRadarHashInput {
  startup: string;
  bucket: string;
  stage: string;
  whyWatch: string;
  careersUrl: string | null;
  outreachStatus: RadarOutreachStatus;
  notes: string;
  addedOn: string | null;
}

export function computeRadarCanonicalHash(input: CanonicalRadarHashInput): string {
  return computeCanonicalRowHash({
    addedOn: input.addedOn ?? '',
    bucket: input.bucket.trim(),
    careersUrl: input.careersUrl?.trim() ?? '',
    notes: input.notes.trim(),
    outreachStatus: input.outreachStatus,
    stage: input.stage.trim(),
    startup: input.startup.trim(),
    whyWatch: input.whyWatch.trim(),
  });
}

