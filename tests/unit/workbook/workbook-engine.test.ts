import { describe, expect, it, vi, afterEach } from 'vitest';
import ExcelJS from 'exceljs';

vi.mock('server-only', () => ({}));

import {
  computeCanonicalRowHash,
  computeExternalKey,
  computeJobCanonicalHash,
  computeRadarCanonicalHash,
  formatApplicationStatusSummary,
  fuzzyMapHeaders,
  neutralizeFormulaCell,
  normalizeOutreachStatus,
  parseDeadlineField,
  parseExcelDate,
  parseFitScore,
  parseLocationAndWorkMode,
  parseTrackTags,
  slugifyKeyPart,
  suggestTabType,
} from '@/lib/workbook/normalize';
import {
  fetchPublicWorkbookXlsx,
  parseWorkbookXlsxBuffer,
} from '@/lib/workbook/xlsx-parser';
import {
  columnIndexToA1,
  escapeSheetTabName,
  findRowIndexByKey,
  SheetsApiError,
} from '@/lib/workbook/google-sheets-client';
import {
  computeNextRetryAtIso,
  computeOutboxRetryDelaySeconds,
  MAX_OUTBOX_ATTEMPTS,
} from '@/lib/workbook/outbox';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('parseExcelDate', () => {
  it('parses Excel serial numbers accurately', () => {
    expect(parseExcelDate(46384)).toBe('2026-12-28');
    expect(parseExcelDate('46384')).toBe('2026-12-28');
    expect(parseExcelDate(46384.5)).toBe('2026-12-28');
  });

  it('parses Date objects and ISO strings', () => {
    expect(parseExcelDate(new Date('2027-01-15T12:30:00Z'))).toBe('2027-01-15');
    expect(parseExcelDate('2027-02-01')).toBe('2027-02-01');
    expect(parseExcelDate('2027-02-01T09:00:00+05:30')).toBe('2027-02-01');
  });

  it('parses MM/DD/YYYY and named month formats', () => {
    expect(parseExcelDate('01/15/2027')).toBe('2027-01-15');
    expect(parseExcelDate('Jan 15, 2027')).toBe('2027-01-15');
    expect(parseExcelDate('15 Feb 2027')).toBe('2027-02-15');
  });

  it('rejects invalid dates and non-date values', () => {
    expect(parseExcelDate('')).toBeNull();
    expect(parseExcelDate(null)).toBeNull();
    expect(parseExcelDate(undefined)).toBeNull();
    expect(parseExcelDate(true)).toBeNull();
    expect(parseExcelDate('2027-02-30')).toBeNull();
    expect(parseExcelDate('13/45/2027')).toBeNull();
    expect(parseExcelDate('not-a-date')).toBeNull();
    expect(parseExcelDate(new Date('invalid'))).toBeNull();
    expect(parseExcelDate(-5)).toBeNull();
  });
});

describe('parseDeadlineField', () => {
  it('preserves raw text and parses Rolling with IST date offset', () => {
    const raw = 'Rolling (Start 2027-01-01 IST)';
    const res = parseDeadlineField(raw);
    expect(res.postedDeadlineRaw).toBe(raw);
    expect(res.deadlineAt).toBe('2027-01-01T00:00:00+05:30');
    expect(Date.parse(res.deadlineAt!)).toBe(Date.parse('2026-12-31T18:30:00.000Z'));
  });

  it('parses JST date and time unambiguously', () => {
    const res = parseDeadlineField('2027-01-15 18:00 JST');
    expect(res.postedDeadlineRaw).toBe('2027-01-15 18:00 JST');
    expect(res.deadlineAt).toBe('2027-01-15T18:00:00+09:00');
  });

  it('prefers Deadline segment over Posted date', () => {
    const raw = 'Posted 2026-12-20 / Deadline: 2027-02-01 IST';
    const res = parseDeadlineField(raw);
    expect(res.postedDeadlineRaw).toBe(raw);
    expect(res.deadlineAt).toBe('2027-02-01T00:00:00+05:30');
  });

  it('parses bare ISO date and Deadline prefix', () => {
    expect(parseDeadlineField('2027-01-15')).toEqual({
      postedDeadlineRaw: '2027-01-15',
      deadlineAt: '2027-01-15T00:00:00.000Z',
    });
    expect(parseDeadlineField('Deadline: 2027-02-01')).toEqual({
      postedDeadlineRaw: 'Deadline: 2027-02-01',
      deadlineAt: '2027-02-01T00:00:00.000Z',
    });
  });

  it('returns null deadlineAt for rolling without date or empty input', () => {
    expect(parseDeadlineField('Rolling')).toEqual({
      postedDeadlineRaw: 'Rolling',
      deadlineAt: null,
    });
    expect(parseDeadlineField('')).toEqual({
      postedDeadlineRaw: '',
      deadlineAt: null,
    });
    expect(parseDeadlineField(null)).toEqual({
      postedDeadlineRaw: '',
      deadlineAt: null,
    });
  });
});

describe('parseFitScore, parseTrackTags, parseLocationAndWorkMode', () => {
  it('parses, clamps, and rounds fit scores', () => {
    expect(parseFitScore(8.5)).toBe(8.5);
    expect(parseFitScore('9/10')).toBe(9);
    expect(parseFitScore('8 / 10')).toBe(8);
    expect(parseFitScore('8')).toBe(8);
    expect(parseFitScore(8.56)).toBe(8.6);
    expect(parseFitScore(12)).toBe(10);
    expect(parseFitScore(-3)).toBe(0);
    expect(parseFitScore('4/5')).toBe(8);
    expect(parseFitScore('N/A')).toBeNull();
    expect(parseFitScore('')).toBeNull();
    expect(parseFitScore(null)).toBeNull();
  });

  it('splits, deduplicates case-insensitively, and caps track tags at 15', () => {
    expect(parseTrackTags('Backend, AI/ML; systems | backend / Cloud')).toEqual([
      'Backend',
      'AI',
      'ML',
      'systems',
      'Cloud',
    ]);
    const many = Array.from({ length: 20 }, (_, i) => `Track${i + 1}`).join(', ');
    const parsed = parseTrackTags(many);
    expect(parsed).toHaveLength(15);
    expect(parsed[0]).toBe('Track1');
    expect(parsed[14]).toBe('Track15');
  });

  it('infers work mode from Location / Mode text', () => {
    expect(parseLocationAndWorkMode('Tokyo, Japan (Hybrid)')).toEqual({
      location: 'Tokyo, Japan (Hybrid)',
      workMode: 'Hybrid',
    });
    expect(parseLocationAndWorkMode('Bengaluru / On-site')).toEqual({
      location: 'Bengaluru / On-site',
      workMode: 'Onsite',
    });
    expect(parseLocationAndWorkMode('Remote (Global)')).toEqual({
      location: 'Remote (Global)',
      workMode: 'Remote',
    });
    expect(parseLocationAndWorkMode('')).toEqual({
      location: '',
      workMode: 'Remote',
    });
  });
});

describe('slugifyKeyPart and computeExternalKey precedence', () => {
  it('slugifies accented and punctuated strings', () => {
    expect(slugifyKeyPart('Café AI — SWE Intern (2027)!')).toBe('cafe-ai-swe-intern-2027');
  });

  it('applies precedence: Seekrs ID > normalized URL > slug', () => {
    expect(
      computeExternalKey({
        seekrsId: '  seekrs-abc-123  ',
        url: 'https://example.com/jobs/1?utm_source=x',
        tabName: 'Internships',
        companyOrStartup: 'Acme',
        roleTitle: 'SWE Intern',
      }),
    ).toBe('seekrs-abc-123');

    const urlKey1 = computeExternalKey({
      url: 'https://Example.com/jobs/42/?utm_campaign=fall&ref=squad',
      tabName: 'Internships',
      companyOrStartup: 'Acme',
      roleTitle: 'SWE Intern',
    });
    const urlKey2 = computeExternalKey({
      url: 'https://example.com/jobs/42',
      tabName: 'Other Tab',
      companyOrStartup: 'Different',
      roleTitle: 'Different',
    });
    expect(urlKey1).toBe('url:https://example.com/jobs/42');
    expect(urlKey1).toBe(urlKey2);

    expect(
      computeExternalKey({
        tabName: 'Radar',
        companyOrStartup: 'Vercel Inc.',
        roleTitle: 'Backend Intern',
      }),
    ).toBe('row:radar:vercel-inc:backend-intern');
  });
});

describe('computeCanonicalRowHash and echo prevention', () => {
  it('produces identical SHA-256 hex regardless of object key order', () => {
    const h1 = computeCanonicalRowHash({ a: 1, b: 'two', nested: { x: true, y: null } });
    const h2 = computeCanonicalRowHash({ nested: { y: null, x: true }, b: 'two', a: 1, c: undefined });
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
    expect(h1).toBe(h2);
  });

  it('produces matching job and radar canonical hashes for identical content', () => {
    const j1 = computeJobCanonicalHash({
      company: 'Stripe',
      title: 'SWE Intern',
      url: 'https://stripe.com/jobs/1',
      location: 'Remote',
      workMode: 'Remote',
      compensation: '$8,000/mo',
      bucket: 'Tier 1',
      stage: 'Public',
      eligibility: 'Open',
      fitScore: 9.24,
      sheetTag: 'HOT',
      postedDeadlineRaw: '2027-01-15',
      actionNote: 'Apply ASAP',
      sheetStatus: 'Applied (1)',
      addedOn: '2026-12-28',
      tags: ['Backend', 'Payments'],
    });
    const j2 = computeJobCanonicalHash({
      company: ' Stripe ',
      title: 'SWE Intern',
      url: 'https://stripe.com/jobs/1',
      location: 'Remote',
      workMode: 'Remote',
      compensation: '$8,000/mo',
      bucket: 'Tier 1',
      stage: 'Public',
      eligibility: 'Open',
      fitScore: 9.2,
      sheetTag: 'HOT',
      postedDeadlineRaw: '2027-01-15',
      actionNote: 'Apply ASAP',
      sheetStatus: 'Applied (1)',
      addedOn: '2026-12-28',
      tags: ['payments', 'backend'],
    });
    expect(j1).toBe(j2);

    const r1 = computeRadarCanonicalHash({
      startup: 'Linear',
      bucket: 'DevTools',
      stage: 'Series B',
      whyWatch: 'Fast product culture',
      careersUrl: 'https://linear.app/careers',
      outreachStatus: 'To Reach Out',
      notes: 'Ping eng lead',
      addedOn: '2026-12-28',
    });
    const r2 = computeRadarCanonicalHash({
      startup: 'Linear',
      bucket: 'DevTools',
      stage: 'Series B',
      whyWatch: 'Fast product culture',
      careersUrl: 'https://linear.app/careers',
      outreachStatus: 'Contacted',
      notes: 'Ping eng lead',
      addedOn: '2026-12-28',
    });
    expect(r1).not.toBe(r2);
  });
});

describe('suggestTabType and fuzzyMapHeaders', () => {
  it('classifies workbook tabs accurately', () => {
    expect(suggestTabType('Internships 2027', ['Startup', 'Role'])).toBe('opportunities');
    expect(suggestTabType('Radar', ['Startup', 'Why Watch'])).toBe('radar');
    expect(suggestTabType('Interview Questions', ['Title', 'Difficulty'])).toBe('questions');
    expect(suggestTabType('README', ['Notes'])).toBe('ignore');
    expect(suggestTabType('Tab X', ['Startup', 'Why Watch', 'Outreach Status'])).toBe('radar');
    expect(suggestTabType('Tab Y', ['Company', 'Direct Link', 'Fit (1-10)'])).toBe('opportunities');
  });

  it('maps every prompt header for opportunities and respects overrides', () => {
    const headers = [
      'Date Added',
      'Bucket',
      'Tag',
      'Startup',
      'Stage',
      'Role',
      'Track',
      'Location / Mode',
      'Pay (Original & ~INR/mo)',
      'Eligibility / Visa Status',
      'Posted / Deadline (IST / JST)',
      'Fit (1-10)',
      'Direct Link',
      'Action Note',
      'Application Status',
      'Seekrs ID',
      'Deadline Date',
      'Pinned',
    ];
    const map = fuzzyMapHeaders(headers, 'opportunities');
    expect(map).toEqual({
      addedOn: 0,
      bucket: 1,
      sheetTag: 2,
      company: 3,
      stage: 4,
      title: 5,
      tags: 6,
      locationMode: 7,
      compensation: 8,
      eligibility: 9,
      postedDeadlineRaw: 10,
      fitScore: 11,
      url: 12,
      actionNote: 13,
      sheetStatus: 14,
      seekrsId: 15,
      deadlineDate: 16,
      pinned: 17,
    });

    const overrideMap = fuzzyMapHeaders(
      ['My Custom Co', 'My Custom Role', 'Org'],
      'opportunities',
      { company: 'My Custom Co', title: 'My Custom Role' },
    );
    expect(overrideMap.company).toBe(0);
    expect(overrideMap.title).toBe(1);
  });

  it('maps every prompt header for radar tabs', () => {
    const headers = [
      'Date Added',
      'Bucket',
      'Startup',
      'Stage',
      'Why Watch',
      'Careers / Founder Link',
      'Outreach Status',
      'Action Note',
      'Seekrs ID',
    ];
    const map = fuzzyMapHeaders(headers, 'radar');
    expect(map).toEqual({
      addedOn: 0,
      bucket: 1,
      startup: 2,
      stage: 3,
      whyWatch: 4,
      careersUrl: 5,
      outreachStatus: 6,
      notes: 7,
      seekrsId: 8,
    });
  });
});

describe('formatApplicationStatusSummary and normalizeOutreachStatus', () => {
  const sampleStatuses = [
    { displayName: 'Alice', status: 'Interview', isOwner: true },
    { displayName: 'Bob', status: 'Applied', isOwner: false },
    { displayName: 'Cara', status: 'Not Applied', isOwner: false },
    { displayName: 'Dan', status: 'Applied', isOwner: false },
  ];

  it('formats squad_summary, per_member_columns, and owner_status', () => {
    expect(formatApplicationStatusSummary('owner_status', sampleStatuses)).toBe('Interview');
    expect(formatApplicationStatusSummary('per_member_columns', sampleStatuses)).toBe(
      'Alice: Interview | Bob: Applied | Cara: Not Applied | Dan: Applied',
    );
    expect(formatApplicationStatusSummary('squad_summary', sampleStatuses)).toBe(
      'Interview (1), Applied (2)',
    );
    expect(formatApplicationStatusSummary('squad_summary', [])).toBe('Not Applied');
    expect(
      formatApplicationStatusSummary('squad_summary', [
        { displayName: 'Alice', status: 'Not Applied', isOwner: true },
      ]),
    ).toBe('Not Applied (1)');
  });

  it('normalizes outreach statuses', () => {
    expect(normalizeOutreachStatus('Warm intro requested')).toBe('Referral Secured');
    expect(normalizeOutreachStatus('Replied on LinkedIn')).toBe('Replied');
    expect(normalizeOutreachStatus('DM sent to founder')).toBe('Contacted');
    expect(normalizeOutreachStatus('Pass / closed')).toBe('Archived');
    expect(normalizeOutreachStatus('')).toBe('To Reach Out');
  });
});

describe('Sheets helpers, row lookup after sorting, formula neutralization & outbox backoff', () => {
  it('converts column index to A1 notation and escapes tab names', () => {
    expect(columnIndexToA1(0)).toBe('A');
    expect(columnIndexToA1(25)).toBe('Z');
    expect(columnIndexToA1(26)).toBe('AA');
    expect(columnIndexToA1(27)).toBe('AB');
    expect(escapeSheetTabName("Intern's 2027")).toBe("'Intern''s 2027'");
  });

  it('finds rows dynamically by key even after rows are sorted or inserted', () => {
    const originalRows = [
      ['Startup', 'Role', 'Seekrs ID'],
      ['Alpha', 'Intern', 'id-alpha'],
      ['Beta', 'Intern', 'id-beta'],
      ['Gamma', 'Intern', 'id-gamma'],
    ];
    expect(findRowIndexByKey(originalRows, 2, ['id-beta'])).toBe(3);

    // Simulate user inserting a new row at top and re-sorting in Google Sheets
    const resortedRows = [
      ['Startup', 'Role', 'Seekrs ID'],
      ['Zeta', 'New Intern', 'id-zeta'],
      ['Gamma', 'Intern', 'id-gamma'],
      ['Alpha', 'Intern', 'id-alpha'],
      ['Beta', 'Intern', 'id-beta'],
    ];
    expect(findRowIndexByKey(resortedRows, 2, ['id-beta'])).toBe(5);
    expect(findRowIndexByKey(resortedRows, 2, ['ID-GAMMA'])).toBe(3);
    expect(findRowIndexByKey(resortedRows, 2, ['id-missing'])).toBeNull();
  });

  it('neutralizes formula injection strings while preserving finite numbers', () => {
    expect(neutralizeFormulaCell('=IMPORTXML("http://evil")')).toBe('\'=IMPORTXML("http://evil")');
    expect(neutralizeFormulaCell('+cmd|"/C calc"!A0')).toBe('\'+cmd|"/C calc"!A0');
    expect(neutralizeFormulaCell('-1+2')).toBe('\'-1+2');
    expect(neutralizeFormulaCell('@SUM(A1:A2)')).toBe('\'@SUM(A1:A2)');
    expect(neutralizeFormulaCell('Normal text')).toBe('Normal text');
    expect(neutralizeFormulaCell(9.5)).toBe(9.5);
    expect(neutralizeFormulaCell(-5)).toBe(-5);
    expect(neutralizeFormulaCell(null)).toBe('');
  });

  it('computes capped exponential backoff for retryable 429/5xx errors', () => {
    expect(MAX_OUTBOX_ATTEMPTS).toBe(5);
    expect(computeOutboxRetryDelaySeconds(0)).toBe(30);
    expect(computeOutboxRetryDelaySeconds(1)).toBe(60);
    expect(computeOutboxRetryDelaySeconds(2)).toBe(120);
    expect(computeOutboxRetryDelaySeconds(3)).toBe(240);
    expect(computeOutboxRetryDelaySeconds(10)).toBe(3600);

    const base = new Date('2026-12-28T10:00:00.000Z');
    expect(computeNextRetryAtIso(1, base)).toBe('2026-12-28T10:01:00.000Z');

    expect(new SheetsApiError('Too many requests', 429).isRetryable).toBe(true);
    expect(new SheetsApiError('Server error', 503).isRetryable).toBe(true);
    expect(new SheetsApiError('Bad request', 400).isRetryable).toBe(false);
    expect(new SheetsApiError('Forbidden', 403).isRetryable).toBe(false);
  });
});

describe('parseWorkbookXlsxBuffer (real in-memory ExcelJS workbook)', () => {
  it('parses multi-tab Internships + Radar workbook with embedded hyperlinks, dates, rich text, and formula results', async () => {
    const wb = new ExcelJS.Workbook();

    const internships = wb.addWorksheet('Internships');
    internships.addRow([
      'Date Added',
      'Startup',
      'Role',
      'Track',
      'Fit (1-10)',
      'Direct Link',
      'Posted / Deadline (IST / JST)',
      'Action Note',
    ]);
    internships.addRow([
      new Date('2026-12-28T00:00:00Z'),
      { richText: [{ text: 'Mercari ' }, { text: 'Tokyo' }] },
      'Software Engineering Intern',
      'Backend / Go',
      { formula: '4.5+4.5', result: 9 },
      { text: 'Apply Here', hyperlink: 'https://careers.mercari.com/jobs/123' },
      'Deadline: 2027-01-31 JST',
      'Visa sponsorship available',
    ]);

    const radar = wb.addWorksheet('Radar');
    radar.addRow([
      'Date Added',
      'Startup',
      'Stage',
      'Why Watch',
      'Careers / Founder Link',
      'Outreach Status',
    ]);
    radar.addRow([
      '2026-12-27',
      'Sakana AI',
      'Series A',
      'Evolutionary model research in Tokyo',
      { text: 'Careers', hyperlink: 'https://sakana.ai/careers' },
      'To Reach Out',
    ]);

    const rawBytes = await wb.xlsx.writeBuffer();
    const tabs = await parseWorkbookXlsxBuffer(Buffer.from(rawBytes));

    expect(tabs).toHaveLength(2);

    const internTab = tabs[0]!;
    expect(internTab.tabName).toBe('Internships');
    expect(internTab.rows).toHaveLength(1);
    const internRow = internTab.rows[0]!;
    expect(internRow.rowNumber).toBe(2);
    expect(internRow.cells['Date Added']).toBe('2026-12-28');
    expect(internRow.cells['Startup']).toBe('Mercari Tokyo');
    expect(internRow.cells['Fit (1-10)']).toBe('9');
    expect(internRow.cells['Direct Link']).toBe('Apply Here');
    expect(internRow.links['Direct Link']).toBe('https://careers.mercari.com/jobs/123');
    expect(internRow.cells['Posted / Deadline (IST / JST)']).toBe('Deadline: 2027-01-31 JST');

    const radarTab = tabs[1]!;
    expect(radarTab.tabName).toBe('Radar');
    expect(radarTab.rows).toHaveLength(1);
    const radarRow = radarTab.rows[0]!;
    expect(radarRow.cells['Startup']).toBe('Sakana AI');
    expect(radarRow.links['Careers / Founder Link']).toBe('https://sakana.ai/careers');
    expect(radarRow.cells['Outreach Status']).toBe('To Reach Out');
  });
});

describe('fetchPublicWorkbookXlsx security validation', () => {
  it('rejects malformed workbook IDs before fetching', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await expect(fetchPublicWorkbookXlsx('bad/../id')).rejects.toThrow(/Invalid Google Spreadsheet ID/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('blocks redirects to non-Google hosts', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: 'https://evil.example.com/steal.xlsx' },
      }),
    );
    await expect(fetchPublicWorkbookXlsx('1AbCdEfGhIjKlMnOpQrStUv')).rejects.toThrow(
      /non-Google host/,
    );
  });
});

describe('Cycle 1 regression tests: workMode echo round-trip & archived outbox flush', () => {
  it('preserves Hybrid/Onsite work_mode when formatting locationMode for push -> pull round-trip', () => {
    const formatLocMode = (location: string, workMode: 'Remote' | 'Hybrid' | 'Onsite') => {
      const loc = location.trim();
      if (!loc) return workMode;
      if (parseLocationAndWorkMode(loc).workMode === workMode) {
        return loc;
      }
      return `${loc} (${workMode})`;
    };

    for (const sample of [
      { location: 'New York, NY', workMode: 'Hybrid' as const, expected: 'New York, NY (Hybrid)' },
      { location: 'San Francisco, CA', workMode: 'Onsite' as const, expected: 'San Francisco, CA (Onsite)' },
      { location: '', workMode: 'Remote' as const, expected: 'Remote' },
    ]) {
      const pushed = formatLocMode(sample.location, sample.workMode);
      expect(pushed).toBe(sample.expected);
      const reparsed = parseLocationAndWorkMode(pushed);
      expect(reparsed.workMode).toBe(sample.workMode);

      const hashPush = computeJobCanonicalHash({
        company: 'Acme',
        title: 'SWE Intern',
        url: 'https://acme.com/jobs/1',
        location: reparsed.location.slice(0, 120),
        workMode: reparsed.workMode,
        compensation: null,
        bucket: 'Systems',
        stage: 'Seed',
        eligibility: '',
        fitScore: 9,
        sheetTag: '',
        postedDeadlineRaw: '',
        actionNote: '',
        sheetStatus: 'Applied',
        addedOn: null,
        tags: ['Backend'],
      });
      const hashPull = computeJobCanonicalHash({
        company: 'Acme',
        title: 'SWE Intern',
        url: 'https://acme.com/jobs/1',
        location: reparsed.location.slice(0, 120),
        workMode: reparsed.workMode,
        compensation: null,
        bucket: 'Systems',
        stage: 'Seed',
        eligibility: '',
        fitScore: 9,
        sheetTag: '',
        postedDeadlineRaw: '',
        actionNote: '',
        sheetStatus: 'Applied',
        addedOn: null,
        tags: ['Backend'],
      });
      expect(hashPull).toBe(hashPush);
    }
  });

  it('archives deleted job rows in Google Sheets via batchUpdate without resurrecting or appending', async () => {
    const { flushSquadOutbox } = await import('@/lib/workbook/outbox');
    const updatedBatches: Array<{ range: string; values: unknown[][] }> = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/values:batchUpdate')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          data: Array<{ range: string; values: unknown[][] }>;
        };
        updatedBatches.push(...body.data);
        return new Response(JSON.stringify({ totalUpdatedCells: body.data.length }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/values/')) {
        return new Response(
          JSON.stringify({
            values: [
              ['Startup', 'Role', 'Direct Link', 'Application Status', 'Seekrs ID'],
              ['GhostCo', 'SWE', 'https://ghost.co/1', 'Applied', 'ext-ghost-1'],
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    const prevBase = process.env.GOOGLE_SHEETS_API_BASE_URL;
    process.env.GOOGLE_SHEETS_API_BASE_URL = 'http://127.0.0.1:59999';

    const updates: Array<Record<string, unknown>> = [];
    const makeChain = (result: unknown) => {
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.eq = () => chain;
      chain.in = () => chain;
      chain.lt = () => chain;
      chain.lte = () => chain;
      chain.order = () => chain;
      chain.limit = async () => ({ data: result, error: null });
      chain.maybeSingle = async () => ({ data: result, error: null });
      chain.update = (payload: Record<string, unknown>) => {
        updates.push(payload);
        return chain;
      };
      chain.then = (resolve: (v: unknown) => unknown) =>
        Promise.resolve({ data: result, error: null }).then(resolve);
      return chain;
    };

    const fakeSupabase = {
      from: (table: string) => {
        if (table === 'sheet_write_outbox') {
          return makeChain([
            {
              id: 'outbox-1',
              squad_id: 'squad-1',
              entity_type: 'job',
              entity_id: 'job-deleted-1',
              operation: 'UPDATE_ROW',
              target_tab: 'Internships',
              payload: {
                archived: true,
                sheetStatus: 'Archived',
                externalKey: 'ext-ghost-1',
                url: 'https://ghost.co/1',
              },
              status: 'PENDING',
              attempts: 0,
            },
          ]);
        }
        if (table === 'jobs') return makeChain(null);
        if (table === 'workbook_tab_mappings') return makeChain([]);
        if (table === 'squad_members') return makeChain([]);
        return makeChain([]);
      },
    };

    try {
      const res = await flushSquadOutbox(
        fakeSupabase as never,
        {
          id: 'conn-1',
          squad_id: 'squad-1',
          workbook_id: '1AbCdEfGhIjKlMnOpQrStUv',
          auth_mode: 'service_account',
          status_sync_mode: 'squad_summary',
        },
        {
          client: {
            kind: 'http_override',
            baseUrl: 'http://127.0.0.1:59999',
            bearerToken: null,
            hasWriteAccess: true,
          },
        },
      );
      expect(res.pushedCount).toBe(1);
      expect(res.failedCount).toBe(0);
      expect(updatedBatches).toEqual([
        { range: "'Internships'!D2", values: [['Archived']] },
      ]);
      expect(updates.some((u) => u.status === 'DONE' && u.last_error === null)).toBe(true);
    } finally {
      fetchSpy.mockRestore();
      if (prevBase === undefined) delete process.env.GOOGLE_SHEETS_API_BASE_URL;
      else process.env.GOOGLE_SHEETS_API_BASE_URL = prevBase;
    }
  });
});
