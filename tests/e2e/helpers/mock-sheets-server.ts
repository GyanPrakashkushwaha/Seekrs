import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import ExcelJS from 'exceljs';

export interface MockCellValue {
  value: string | number | boolean | null;
  hyperlink?: string;
}

export interface MockSheetTab {
  sheetId: number;
  title: string;
  rows: MockCellValue[][];
}

export interface RecordedSheetWrite {
  method: string;
  url: string;
  body: unknown;
  timestamp: string;
}

export interface MockSheetsServer {
  port: number;
  baseUrl: string;
  spreadsheetId: string;
  getTabRows: (tabName: string) => MockCellValue[][];
  setTabRows: (tabName: string, rows: MockCellValue[][]) => void;
  reorderTabDataRows: (tabName: string, newDataOrderIndices: number[]) => void;
  getRecordedWrites: () => RecordedSheetWrite[];
  clearRecordedWrites: () => void;
  close: () => Promise<void>;
}

function cellText(cell: MockCellValue | undefined): string {
  if (!cell || cell.value === null || cell.value === undefined) return '';
  return String(cell.value);
}

function normalizeCell(input: unknown): MockCellValue {
  if (input && typeof input === 'object' && 'value' in input) {
    const obj = input as MockCellValue;
    return {
      value: obj.value ?? '',
      ...(obj.hyperlink ? { hyperlink: obj.hyperlink } : {}),
    };
  }
  if (typeof input === 'number' || typeof input === 'boolean' || input === null) {
    return { value: input };
  }
  return { value: input === undefined ? '' : String(input) };
}

function columnLettersToIndex(letters: string): number {
  let idx = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i += 1) {
    idx = idx * 26 + (upper.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function indexToColumnLetters(index: number): string {
  let n = index + 1;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result || 'A';
}

function parseA1Range(rawRange: string): {
  tabName: string;
  startRow: number;
  startCol: number;
  endRow: number | null;
  endCol: number | null;
} {
  const decoded = decodeURIComponent(rawRange);
  const bangIdx = decoded.indexOf('!');
  const rawTab = bangIdx >= 0 ? decoded.slice(0, bangIdx) : decoded;
  const tabName = rawTab.replace(/^'+|'+$/g, '').replaceAll("''", "'");
  const ref = bangIdx >= 0 ? decoded.slice(bangIdx + 1) : '';

  if (!ref) {
    return { tabName, startRow: 0, startCol: 0, endRow: null, endCol: null };
  }

  const parts = ref.split(':');
  const parseRef = (part: string) => {
    const match = /^([A-Za-z]+)?(\d+)?$/.exec(part.trim());
    if (!match) return { col: null, row: null };
    return {
      col: match[1] ? columnLettersToIndex(match[1]) : null,
      row: match[2] ? Math.max(0, Number(match[2]) - 1) : null,
    };
  };

  const start = parseRef(parts[0] ?? '');
  const end = parts[1] ? parseRef(parts[1]) : start;

  return {
    tabName,
    startRow: start.row ?? 0,
    startCol: start.col ?? 0,
    endRow: parts[1] ? end.row : start.row,
    endCol: parts[1] ? end.col : start.col,
  };
}

function ensureCell(rows: MockCellValue[][], rowIdx: number, colIdx: number): void {
  while (rows.length <= rowIdx) {
    rows.push([]);
  }
  const row = rows[rowIdx]!;
  while (row.length <= colIdx) {
    row.push({ value: '' });
  }
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw.trim()) return {};
  return JSON.parse(raw);
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

export function createDefaultMockTabs(): MockSheetTab[] {
  return [
    {
      sheetId: 1,
      title: 'Internships',
      rows: [
        [
          { value: 'Added On' },
          { value: 'Bucket' },
          { value: 'Company' },
          { value: 'Role' },
          { value: 'Location' },
          { value: 'Stage' },
          { value: 'Eligibility' },
          { value: 'Fit' },
          { value: 'Tag' },
          { value: 'Posted / Deadline' },
          { value: 'Action Note' },
          { value: 'Status' },
          { value: 'Link' },
        ],
        [
          { value: '2026-12-20' },
          { value: 'Systems' },
          { value: 'Stripe' },
          { value: 'SWE Intern' },
          { value: 'Seattle, WA (Hybrid)' },
          { value: 'Public' },
          { value: 'Summer 2027 Grad' },
          { value: 9.2 },
          { value: 'High Priority' },
          { value: 'Rolling' },
          { value: 'Ask Maya for referral before Friday' },
          { value: 'Not Applied' },
          { value: 'Apply', hyperlink: 'https://stripe.com/jobs/swe-intern-e2e' },
        ],
        [
          { value: '2026-12-21' },
          { value: 'AI Infra' },
          { value: 'Modal' },
          { value: 'ML Systems Intern' },
          { value: 'New York, NY (Onsite)' },
          { value: 'Series B' },
          { value: 'US/Canada' },
          { value: 8.6 },
          { value: 'New' },
          { value: 'Jan 15' },
          { value: 'Highlight GPU scheduler project' },
          { value: 'Applied' },
          { value: 'Apply', hyperlink: 'https://modal.com/careers/ml-intern-e2e' },
        ],
      ],
    },
    {
      sheetId: 2,
      title: 'Radar',
      rows: [
        [
          { value: 'Added On' },
          { value: 'Bucket' },
          { value: 'Startup' },
          { value: 'Stage' },
          { value: 'Why Watch' },
          { value: 'Careers Link' },
          { value: 'Outreach Status' },
          { value: 'Notes' },
        ],
        [
          { value: '2026-12-19' },
          { value: 'Developer Tools' },
          { value: 'Neon' },
          { value: 'Series B' },
          { value: 'Fast-growing serverless Postgres team hiring systems interns' },
          { value: 'Careers', hyperlink: 'https://neon.tech/careers' },
          { value: 'To Reach Out' },
          { value: 'Check eng blog for founding team emails' },
        ],
      ],
    },
  ];
}

export async function startMockSheetsServer(options: {
  spreadsheetId?: string;
  initialTabs?: MockSheetTab[];
  port?: number;
} = {}): Promise<MockSheetsServer> {
  const spreadsheetId = options.spreadsheetId ?? 'MockSeekrsWorkbook1234567890';
  const tabs = new Map<string, MockSheetTab>();
  for (const tab of options.initialTabs ?? createDefaultMockTabs()) {
    tabs.set(tab.title, {
      sheetId: tab.sheetId,
      title: tab.title,
      rows: tab.rows.map((r) => r.map((c) => ({ ...c }))),
    });
  }

  const recordedWrites: RecordedSheetWrite[] = [];

  const applyRangeValues = (rangeStr: string, rawValues: unknown[][]) => {
    const parsed = parseA1Range(rangeStr);
    let tab = tabs.get(parsed.tabName);
    if (!tab) {
      tab = {
        sheetId: tabs.size + 1,
        title: parsed.tabName,
        rows: [],
      };
      tabs.set(parsed.tabName, tab);
    }

    for (let r = 0; r < rawValues.length; r += 1) {
      const rowValues = rawValues[r] ?? [];
      for (let c = 0; c < rowValues.length; c += 1) {
        const targetRow = parsed.startRow + r;
        const targetCol = parsed.startCol + c;
        ensureCell(tab.rows, targetRow, targetCol);
        tab.rows[targetRow]![targetCol] = normalizeCell(rowValues[c]);
      }
    }

    const endRow = parsed.startRow + Math.max(rawValues.length, 1);
    const maxCols = rawValues.reduce((m, row) => Math.max(m, row.length), 1);
    const endColLetter = indexToColumnLetters(parsed.startCol + maxCols - 1);
    return {
      updatedRange: `'${tab.title}'!${indexToColumnLetters(parsed.startCol)}${parsed.startRow + 1}:${endColLetter}${endRow}`,
      updatedRows: rawValues.length,
      updatedColumns: maxCols,
      updatedCells: rawValues.reduce((sum, row) => sum + row.length, 0),
    };
  };

  const readRangeValues = (rangeStr: string): string[][] => {
    const parsed = parseA1Range(rangeStr);
    const tab = tabs.get(parsed.tabName);
    if (!tab) return [];

    const maxRow = parsed.endRow === null ? tab.rows.length - 1 : Math.min(parsed.endRow, tab.rows.length - 1);
    const out: string[][] = [];
    for (let r = parsed.startRow; r <= maxRow; r += 1) {
      const row = tab.rows[r] ?? [];
      const maxCol = parsed.endCol === null ? row.length - 1 : parsed.endCol;
      const sliced: string[] = [];
      for (let c = parsed.startCol; c <= maxCol; c += 1) {
        sliced.push(cellText(row[c]));
      }
      out.push(sliced);
    }
    return out;
  };

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const method = req.method ?? 'GET';
      const pathname = url.pathname;

      // Health check
      if (pathname === '/health') {
        sendJson(res, 200, { ok: true });
        return;
      }

      // XLSX export fallback route
      const xlsxMatch = /^\/spreadsheets\/d\/([^/]+)\/export$/.exec(pathname);
      if (xlsxMatch && method === 'GET' && url.searchParams.get('format') === 'xlsx') {
        const workbook = new ExcelJS.Workbook();
        for (const tab of tabs.values()) {
          const sheet = workbook.addWorksheet(tab.title);
          tab.rows.forEach((rowCells, rIdx) => {
            const excelRow = sheet.getRow(rIdx + 1);
            rowCells.forEach((cell, cIdx) => {
              const target = excelRow.getCell(cIdx + 1);
              if (cell.hyperlink) {
                target.value = {
                  text: cellText(cell) || cell.hyperlink,
                  hyperlink: cell.hyperlink,
                };
              } else {
                target.value = cell.value ?? '';
              }
            });
            excelRow.commit();
          });
        }
        const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
        res.writeHead(200, {
          'Content-Type':
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Length': buffer.byteLength,
        });
        res.end(buffer);
        return;
      }

      // Google Sheets API v4: GET /v4/spreadsheets/{id}
      const metaMatch = /^\/v4\/spreadsheets\/([^/:]+)$/.exec(pathname);
      if (metaMatch && method === 'GET') {
        const includeGrid =
          url.searchParams.get('includeGridData') === 'true' ||
          (url.searchParams.get('fields') ?? '').includes('gridData') ||
          (url.searchParams.get('fields') ?? '').includes('rowData');

        const requestedRanges = url.searchParams.getAll('ranges');
        const requestedTabNames = new Set(
          requestedRanges.map((r) => parseA1Range(r).tabName),
        );
        const matchingTabs = Array.from(tabs.values()).filter((tab) =>
          requestedTabNames.size > 0 ? requestedTabNames.has(tab.title) : true,
        );

        const sheetsPayload = matchingTabs.map((tab) => ({
          properties: {
            sheetId: tab.sheetId,
            title: tab.title,
            gridProperties: {
              rowCount: Math.max(tab.rows.length + 20, 100),
              columnCount: Math.max(
                tab.rows.reduce((m, r) => Math.max(m, r.length), 10),
                26,
              ),
            },
          },
          ...(includeGrid
            ? {
                data: [
                  {
                    rowData: tab.rows.map((row) => ({
                      values: row.map((cell) => {
                        const text = cellText(cell);
                        return {
                          formattedValue: text,
                          userEnteredValue:
                            typeof cell.value === 'number'
                              ? { numberValue: cell.value }
                              : typeof cell.value === 'boolean'
                                ? { boolValue: cell.value }
                                : { stringValue: text },
                          ...(cell.hyperlink ? { hyperlink: cell.hyperlink } : {}),
                        };
                      }),
                    })),
                  },
                ],
              }
            : {}),
        }));

        sendJson(res, 200, {
          spreadsheetId: metaMatch[1],
          properties: { title: 'Mock Seekrs Workbook' },
          sheets: sheetsPayload,
        });
        return;
      }

      // POST /v4/spreadsheets/{id}/values:batchUpdate
      const batchValuesMatch = /^\/v4\/spreadsheets\/([^/]+)\/values:batchUpdate$/.exec(pathname);
      if (batchValuesMatch && method === 'POST') {
        const body = (await readJsonBody(req)) as {
          data?: Array<{ range?: string; values?: unknown[][] }>;
        };
        recordedWrites.push({
          method,
          url: req.url ?? pathname,
          body,
          timestamp: new Date().toISOString(),
        });

        const responses = (body.data ?? []).map((entry) =>
          applyRangeValues(entry.range ?? 'Sheet1!A1', entry.values ?? []),
        );
        sendJson(res, 200, {
          spreadsheetId: batchValuesMatch[1],
          totalUpdatedRows: responses.reduce((s, r) => s + r.updatedRows, 0),
          totalUpdatedColumns: responses.reduce((s, r) => Math.max(s, r.updatedColumns), 0),
          totalUpdatedCells: responses.reduce((s, r) => s + r.updatedCells, 0),
          responses,
        });
        return;
      }

      // POST /v4/spreadsheets/{id}/values/{range}:append
      const appendMatch = /^\/v4\/spreadsheets\/([^/]+)\/values\/(.+):append$/.exec(pathname);
      if (appendMatch && method === 'POST') {
        const body = (await readJsonBody(req)) as { values?: unknown[][] };
        recordedWrites.push({
          method,
          url: req.url ?? pathname,
          body,
          timestamp: new Date().toISOString(),
        });

        const rangeStr = appendMatch[2] ?? 'Sheet1!A1';
        const parsed = parseA1Range(rangeStr);
        let tab = tabs.get(parsed.tabName);
        if (!tab) {
          tab = {
            sheetId: tabs.size + 1,
            title: parsed.tabName,
            rows: [],
          };
          tabs.set(parsed.tabName, tab);
        }

        const startRow = tab.rows.length;
        const result = applyRangeValues(
          `'${tab.title}'!A${startRow + 1}`,
          body.values ?? [],
        );
        sendJson(res, 200, {
          spreadsheetId: appendMatch[1],
          tableRange: `'${tab.title}'!A1:${indexToColumnLetters(Math.max(result.updatedColumns - 1, 0))}${Math.max(startRow, 1)}`,
          updates: result,
        });
        return;
      }

      // GET / PUT /v4/spreadsheets/{id}/values/{range}
      const valuesMatch = /^\/v4\/spreadsheets\/([^/]+)\/values\/(.+)$/.exec(pathname);
      if (valuesMatch && method === 'GET') {
        const rangeStr = valuesMatch[2] ?? 'Sheet1';
        const parsed = parseA1Range(rangeStr);
        sendJson(res, 200, {
          range: decodeURIComponent(rangeStr),
          majorDimension: 'ROWS',
          values: readRangeValues(rangeStr),
          tabExists: tabs.has(parsed.tabName),
        });
        return;
      }

      if (valuesMatch && method === 'PUT') {
        const body = (await readJsonBody(req)) as { values?: unknown[][] };
        recordedWrites.push({
          method,
          url: req.url ?? pathname,
          body,
          timestamp: new Date().toISOString(),
        });
        const result = applyRangeValues(valuesMatch[2] ?? 'Sheet1!A1', body.values ?? []);
        sendJson(res, 200, {
          spreadsheetId: valuesMatch[1],
          ...result,
        });
        return;
      }

      // POST /v4/spreadsheets/{id}:batchUpdate (structural requests like addSheet)
      const structuralMatch = /^\/v4\/spreadsheets\/([^/]+):batchUpdate$/.exec(pathname);
      if (structuralMatch && method === 'POST') {
        const body = (await readJsonBody(req)) as {
          requests?: Array<{ addSheet?: { properties?: { title?: string } } }>;
        };
        recordedWrites.push({
          method,
          url: req.url ?? pathname,
          body,
          timestamp: new Date().toISOString(),
        });
        const replies = (body.requests ?? []).map((r) => {
          if (r.addSheet?.properties?.title) {
            const title = r.addSheet.properties.title;
            if (!tabs.has(title)) {
              tabs.set(title, { sheetId: tabs.size + 1, title, rows: [] });
            }
            const tab = tabs.get(title)!;
            return { addSheet: { properties: { sheetId: tab.sheetId, title: tab.title } } };
          }
          return {};
        });
        sendJson(res, 200, { spreadsheetId: structuralMatch[1], replies });
        return;
      }

      sendJson(res, 404, { error: { code: 404, message: `Mock route not found: ${method} ${pathname}` } });
    } catch (err) {
      sendJson(res, 500, {
        error: {
          code: 500,
          message: err instanceof Error ? err.message : 'Mock Sheets server error',
        },
      });
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 0, '127.0.0.1', () => resolve());
  });

  const addr = server.address() as AddressInfo;
  const port = addr.port;
  const baseUrl = `http://127.0.0.1:${port}`;

  return {
    port,
    baseUrl,
    spreadsheetId,
    getTabRows(tabName: string) {
      const tab = tabs.get(tabName);
      if (!tab) return [];
      return tab.rows.map((r) => r.map((c) => ({ ...c })));
    },
    setTabRows(tabName: string, rows: MockCellValue[][]) {
      const existing = tabs.get(tabName);
      tabs.set(tabName, {
        sheetId: existing?.sheetId ?? tabs.size + 1,
        title: tabName,
        rows: rows.map((r) => r.map((c) => ({ ...c }))),
      });
    },
    reorderTabDataRows(tabName: string, newDataOrderIndices: number[]) {
      const tab = tabs.get(tabName);
      if (!tab || tab.rows.length <= 1) return;
      const header = tab.rows[0]!;
      const dataRows = tab.rows.slice(1);
      const reordered: MockCellValue[][] = [];
      for (const idx of newDataOrderIndices) {
        const row = dataRows[idx];
        if (row) {
          reordered.push(row.map((c) => ({ ...c })));
        }
      }
      tab.rows = [header, ...reordered];
    },
    getRecordedWrites() {
      return [...recordedWrites];
    },
    clearRecordedWrites() {
      recordedWrites.length = 0;
    },
    async close() {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}
