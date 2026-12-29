import 'server-only';
import { google, type sheets_v4 } from 'googleapis';
import { GOOGLE_SPREADSHEET_ID_REGEX } from '@/lib/validators/workbook';
import { decryptCredentials, parseServiceAccountJson } from './crypto';
import { neutralizeFormulaCell, normalizeHeaderText } from './normalize';
import type { ParsedWorkbookRow, ParsedWorkbookTab } from './xlsx-parser';

export const SHEETS_SCOPES = ['https://www.googleapis.com/auth/spreadsheets'] as const;

export interface SheetTabMetadata {
  title: string;
  sheetId: number;
  rowCount: number;
}

export interface SheetBatchUpdateEntry {
  range: string;
  values: unknown[][];
}

export type SheetsClientHandle =
  | { kind: 'googleapis'; sheets: sheets_v4.Sheets; hasWriteAccess: true }
  | { kind: 'http_override'; baseUrl: string; bearerToken: string | null; hasWriteAccess: true };

export class SheetsApiError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = 'SheetsApiError';
    this.statusCode = statusCode;
  }

  get isRetryable(): boolean {
    return this.statusCode === 429 || this.statusCode >= 500;
  }
}

function assertValidWorkbookId(workbookId: string): string {
  const clean = workbookId.trim();
  if (!GOOGLE_SPREADSHEET_ID_REGEX.test(clean)) {
    throw new SheetsApiError('Invalid Google Spreadsheet ID', 400);
  }
  return clean;
}

function extractHttpStatus(err: unknown): number {
  if (err instanceof SheetsApiError) return err.statusCode;
  if (typeof err === 'object' && err !== null) {
    const rec = err as { code?: unknown; status?: unknown; response?: { status?: unknown } };
    if (typeof rec.status === 'number') return rec.status;
    if (typeof rec.code === 'number') return rec.code;
    if (rec.response && typeof rec.response.status === 'number') return rec.response.status;
  }
  return 500;
}

function wrapSheetsError(err: unknown, fallbackMessage: string): SheetsApiError {
  if (err instanceof SheetsApiError) return err;
  const status = extractHttpStatus(err);
  const raw = err instanceof Error ? err.message : fallbackMessage;
  const safeMessage = raw
    .replace(/-----BEGIN [^-]+-----[\s\S]*?(?:-----END [^-]+-----|$)/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._\-+/=]+/gi, 'Bearer [REDACTED]')
    .replace(/"private_key"\s*:\s*"[^"]*"/gi, '"private_key":"[REDACTED]"')
    .slice(0, 300);
  return new SheetsApiError(safeMessage || fallbackMessage, status);
}

/**
 * Converts a 0-based column index into an A1 column label (0 -> A, 25 -> Z, 26 -> AA).
 */
export function columnIndexToA1(index: number): string {
  let n = Math.max(0, Math.floor(index));
  let label = '';
  while (n >= 0) {
    label = String.fromCharCode((n % 26) + 65) + label;
    n = Math.floor(n / 26) - 1;
  }
  return label;
}

/**
 * Properly quotes and escapes a tab name for Google Sheets A1 range notation.
 */
export function escapeSheetTabName(tabName: string): string {
  const escaped = tabName.replaceAll("'", "''");
  return `'${escaped}'`;
}

/**
 * Resolves an authenticated Google Sheets v4 client using either:
 *  - optional GOOGLE_SHEETS_API_BASE_URL (for local mocked Sheets HTTP server in E2E)
 *  - decrypted per-squad service account credentials
 *  - GOOGLE_SERVICE_ACCOUNT_JSON environment variable
 * Returns null if no write credentials are configured.
 */
export function resolveSheetsClient(encryptedCreds?: string | null): SheetsClientHandle | null {
  const overrideBase = process.env.GOOGLE_SHEETS_API_BASE_URL?.trim();
  if (overrideBase) {
    try {
      const parsed = new URL(overrideBase);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        const cleanBase = overrideBase.replace(/\/+$/, '');
        return {
          kind: 'http_override',
          baseUrl: cleanBase,
          bearerToken: null,
          hasWriteAccess: true,
        };
      }
    } catch {
      // Ignore malformed override URL and fall through to standard auth resolution.
    }
  }

  let rawServiceAccountJson: string | null = null;
  if (encryptedCreds && encryptedCreds.trim().length > 0) {
    const decrypted = decryptCredentials(encryptedCreds.trim());
    rawServiceAccountJson = decrypted;
  } else if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim()) {
    rawServiceAccountJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON.trim();
  }

  if (!rawServiceAccountJson) {
    return null;
  }

  const creds = parseServiceAccountJson(rawServiceAccountJson);
  const auth = new google.auth.JWT({
    email: creds.client_email,
    key: creds.private_key,
    scopes: [...SHEETS_SCOPES],
  });

  const sheets = google.sheets({ version: 'v4', auth });
  return {
    kind: 'googleapis',
    sheets,
    hasWriteAccess: true,
  };
}

async function httpOverrideFetch<T>(
  client: Extract<SheetsClientHandle, { kind: 'http_override' }>,
  pathAndQuery: string,
  init?: RequestInit,
): Promise<T> {
  const url = `${client.baseUrl}${pathAndQuery}`;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
    ...(client.bearerToken ? { Authorization: `Bearer ${client.bearerToken}` } : {}),
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(url, {
      ...init,
      headers,
      signal: controller.signal,
    });

    if (!response.ok) {
      let message = `Sheets HTTP override error (${response.status})`;
      try {
        const text = await response.text();
        if (text) message = `${message}: ${text.slice(0, 200)}`;
      } catch {
        // Keep generic message
      }
      throw new SheetsApiError(message, response.status);
    }

    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function discoverSheetsTabs(
  client: SheetsClientHandle,
  workbookId: string,
): Promise<SheetTabMetadata[]> {
  const cleanId = assertValidWorkbookId(workbookId);

  try {
    let sheetList: sheets_v4.Schema$Sheet[] = [];

    if (client.kind === 'http_override') {
      const data = await httpOverrideFetch<sheets_v4.Schema$Spreadsheet>(
        client,
        `/v4/spreadsheets/${encodeURIComponent(cleanId)}?fields=sheets.properties`,
      );
      sheetList = data.sheets ?? [];
    } else {
      const res = await client.sheets.spreadsheets.get({
        spreadsheetId: cleanId,
        fields: 'sheets.properties',
      });
      sheetList = res.data.sheets ?? [];
    }

    return sheetList
      .map((sheet) => ({
        title: sheet.properties?.title?.trim() ?? '',
        sheetId: sheet.properties?.sheetId ?? 0,
        rowCount: sheet.properties?.gridProperties?.rowCount ?? 0,
      }))
      .filter((t) => t.title.length > 0);
  } catch (err) {
    throw wrapSheetsError(err, 'Failed to discover workbook tabs');
  }
}

function isSafeHttpLink(href: string | null | undefined): href is string {
  if (!href) return false;
  try {
    const parsed = new URL(href.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function extractGridCellHyperlink(cell: sheets_v4.Schema$CellData): string | null {
  if (isSafeHttpLink(cell.hyperlink)) {
    return cell.hyperlink.trim();
  }
  const formula = cell.userEnteredValue?.formulaValue;
  if (typeof formula === 'string') {
    const match = formula.match(/=\s*HYPERLINK\s*\(\s*"([^"]+)"/i);
    if (match?.[1] && isSafeHttpLink(match[1])) {
      return match[1].trim();
    }
  }
  return null;
}

function parseRowsMatrixToTab(
  tabName: string,
  valuesMatrix: string[][],
  linksMatrix?: Array<Array<string | null>>,
): ParsedWorkbookTab {
  if (valuesMatrix.length === 0) {
    return { tabName, headers: [], rows: [] };
  }

  let headerRowIdx = -1;
  const maxProbe = Math.min(5, valuesMatrix.length);
  for (let i = 0; i < maxProbe; i += 1) {
    const row = valuesMatrix[i] ?? [];
    if (row.some((cell) => cell.trim().length > 0)) {
      headerRowIdx = i;
      break;
    }
  }

  if (headerRowIdx === -1) {
    return { tabName, headers: [], rows: [] };
  }

  const rawHeaders = valuesMatrix[headerRowIdx] ?? [];
  const headers: string[] = [];
  const headerByCol = new Map<number, string>();
  const seen = new Map<string, number>();

  for (let c = 0; c < rawHeaders.length; c += 1) {
    const text = (rawHeaders[c] ?? '').trim();
    if (!text) continue;
    const count = (seen.get(text) ?? 0) + 1;
    seen.set(text, count);
    const uniqueHeader = count === 1 ? text : `${text} (${count})`;
    headers.push(uniqueHeader);
    headerByCol.set(c, uniqueHeader);
  }

  const rows: ParsedWorkbookRow[] = [];
  for (let r = headerRowIdx + 1; r < valuesMatrix.length; r += 1) {
    const valueRow = valuesMatrix[r] ?? [];
    const linkRow = linksMatrix?.[r] ?? [];
    const cells: Record<string, string> = {};
    const links: Record<string, string> = {};
    let hasData = false;

    for (const [colIdx, header] of headerByCol.entries()) {
      const val = (valueRow[colIdx] ?? '').trim();
      cells[header] = val;
      if (val.length > 0) hasData = true;
      const href = linkRow[colIdx];
      if (href && isSafeHttpLink(href)) {
        links[header] = href.trim();
        hasData = true;
      }
    }

    if (hasData) {
      rows.push({
        rowNumber: r + 1,
        cells,
        links,
      });
    }
  }

  return { tabName, headers, rows };
}

export async function readSheetValues(
  client: SheetsClientHandle,
  workbookId: string,
  tabName: string,
): Promise<string[][]> {
  const cleanId = assertValidWorkbookId(workbookId);
  const range = `${escapeSheetTabName(tabName)}!A1:ZZ5000`;

  try {
    let rawValues: unknown[][] = [];
    if (client.kind === 'http_override') {
      const data = await httpOverrideFetch<sheets_v4.Schema$ValueRange>(
        client,
        `/v4/spreadsheets/${encodeURIComponent(cleanId)}/values/${encodeURIComponent(range)}`,
      );
      rawValues = (data.values as unknown[][]) ?? [];
    } else {
      const res = await client.sheets.spreadsheets.values.get({
        spreadsheetId: cleanId,
        range,
        valueRenderOption: 'FORMATTED_VALUE',
      });
      rawValues = (res.data.values as unknown[][]) ?? [];
    }

    return rawValues.map((row) =>
      Array.isArray(row) ? row.map((cell) => (cell === null || cell === undefined ? '' : String(cell))) : [],
    );
  } catch (err) {
    throw wrapSheetsError(err, `Failed to read values for tab "${tabName}"`);
  }
}

export async function readSheetTab(
  client: SheetsClientHandle,
  workbookId: string,
  tabName: string,
): Promise<ParsedWorkbookTab> {
  const cleanId = assertValidWorkbookId(workbookId);
  const range = `${escapeSheetTabName(tabName)}!A1:ZZ5000`;

  // Attempt includeGridData first so embedded hyperlinks are preserved
  try {
    const fields =
      'sheets(properties.title,data.rowData.values(formattedValue,hyperlink,userEnteredValue.formulaValue))';
    let spreadsheet: sheets_v4.Schema$Spreadsheet | null = null;

    if (client.kind === 'http_override') {
      spreadsheet = await httpOverrideFetch<sheets_v4.Schema$Spreadsheet>(
        client,
        `/v4/spreadsheets/${encodeURIComponent(cleanId)}?ranges=${encodeURIComponent(range)}&includeGridData=true&fields=${encodeURIComponent(fields)}`,
      );
    } else {
      const res = await client.sheets.spreadsheets.get({
        spreadsheetId: cleanId,
        ranges: [range],
        includeGridData: true,
        fields,
      });
      spreadsheet = res.data;
    }

    const rowData = spreadsheet.sheets?.[0]?.data?.[0]?.rowData;
    if (rowData && rowData.length > 0) {
      const valuesMatrix: string[][] = [];
      const linksMatrix: Array<Array<string | null>> = [];

      for (const row of rowData) {
        const vals = row.values ?? [];
        valuesMatrix.push(vals.map((cell) => (cell.formattedValue ?? '').trim()));
        linksMatrix.push(vals.map((cell) => extractGridCellHyperlink(cell)));
      }

      return parseRowsMatrixToTab(tabName, valuesMatrix, linksMatrix);
    }
  } catch (err) {
    // Only fall back to values.get if grid data wasn't supported by an override endpoint
    if (client.kind !== 'http_override') {
      throw wrapSheetsError(err, `Failed to read tab "${tabName}"`);
    }
  }

  const valuesMatrix = await readSheetValues(client, cleanId, tabName);
  return parseRowsMatrixToTab(tabName, valuesMatrix);
}

/**
 * Ensures the tab has a `Seekrs ID` header column on row 1 and returns its 0-based column index.
 */
export async function ensureSeekrsIdColumn(
  client: SheetsClientHandle,
  workbookId: string,
  tabName: string,
  headers: string[],
): Promise<number> {
  const existingIdx = headers.findIndex((h) => normalizeHeaderText(h) === 'seekrs id');
  if (existingIdx !== -1) {
    return existingIdx;
  }

  const newColIdx = headers.length;
  const colLetter = columnIndexToA1(newColIdx);
  const range = `${escapeSheetTabName(tabName)}!${colLetter}1`;
  await batchUpdateRows(client, workbookId, [{ range, values: [['Seekrs ID']] }]);
  return newColIdx;
}

/**
 * Dynamically locates a row by matching any candidate key in `targetKeys` against
 * the given 0-based `keyColIndex`. Expects `rows[0]` to be row 1 (header row) and
 * returns a 1-based Google Sheets row number (or null if not found).
 */
export function findRowIndexByKey(
  rows: string[][],
  keyColIndex: number,
  targetKeys: string[],
): number | null {
  if (keyColIndex < 0 || rows.length <= 1) return null;

  const normalizedTargets = new Set(
    targetKeys.map((k) => k.trim()).filter((k) => k.length > 0),
  );
  if (normalizedTargets.size === 0) return null;

  const lowerTargets = new Set(Array.from(normalizedTargets, (k) => k.toLowerCase()));

  for (let i = 1; i < rows.length; i += 1) {
    const row = rows[i];
    if (!row) continue;
    const rawCell = (row[keyColIndex] ?? '').trim();
    if (!rawCell) continue;
    if (normalizedTargets.has(rawCell) || lowerTargets.has(rawCell.toLowerCase())) {
      return i + 1;
    }
  }

  return null;
}

/**
 * Safely writes cells via `values.batchUpdate` with RAW input and formula-injection
 * neutralization so untrusted values are never evaluated as spreadsheet formulas.
 */
export async function batchUpdateRows(
  client: SheetsClientHandle,
  workbookId: string,
  updates: SheetBatchUpdateEntry[],
): Promise<void> {
  if (updates.length === 0) return;
  const cleanId = assertValidWorkbookId(workbookId);

  const sanitizedData = updates.map((entry) => ({
    range: entry.range,
    values: entry.values.map((row) => row.map((cell) => neutralizeFormulaCell(cell))),
  }));

  try {
    if (client.kind === 'http_override') {
      await httpOverrideFetch<unknown>(
        client,
        `/v4/spreadsheets/${encodeURIComponent(cleanId)}/values:batchUpdate`,
        {
          method: 'POST',
          body: JSON.stringify({
            valueInputOption: 'RAW',
            data: sanitizedData,
          }),
        },
      );
      return;
    }

    await client.sheets.spreadsheets.values.batchUpdate({
      spreadsheetId: cleanId,
      requestBody: {
        valueInputOption: 'RAW',
        data: sanitizedData,
      },
    });
  } catch (err) {
    throw wrapSheetsError(err, 'Failed to batch update spreadsheet rows');
  }
}

/**
 * Safely appends a single row using RAW input and formula-injection neutralization.
 */
export async function appendRow(
  client: SheetsClientHandle,
  workbookId: string,
  tabName: string,
  values: unknown[],
): Promise<void> {
  const cleanId = assertValidWorkbookId(workbookId);
  const sanitizedValues = values.map((cell) => neutralizeFormulaCell(cell));
  const range = `${escapeSheetTabName(tabName)}!A1`;

  try {
    if (client.kind === 'http_override') {
      await httpOverrideFetch<unknown>(
        client,
        `/v4/spreadsheets/${encodeURIComponent(cleanId)}/values/${encodeURIComponent(range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
        {
          method: 'POST',
          body: JSON.stringify({
            values: [sanitizedValues],
          }),
        },
      );
      return;
    }

    await client.sheets.spreadsheets.values.append({
      spreadsheetId: cleanId,
      range,
      valueInputOption: 'RAW',
      insertDataOption: 'INSERT_ROWS',
      requestBody: {
        values: [sanitizedValues],
      },
    });
  } catch (err) {
    throw wrapSheetsError(err, `Failed to append row to tab "${tabName}"`);
  }
}
