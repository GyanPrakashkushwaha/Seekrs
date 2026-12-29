import 'server-only';
import ExcelJS from 'exceljs';
import { GOOGLE_SPREADSHEET_ID_REGEX } from '@/lib/validators/workbook';
import { parseExcelDate } from './normalize';

export interface ParsedWorkbookRow {
  /** 1-based row number in the spreadsheet (headers are typically row 1) */
  rowNumber: number;
  /** Map of header label -> formatted string value */
  cells: Record<string, string>;
  /** Map of header label -> extracted hyperlink URL (when embedded in cell) */
  links: Record<string, string>;
}

export interface ParsedWorkbookTab {
  tabName: string;
  headers: string[];
  rows: ParsedWorkbookRow[];
}

export const MAX_XLSX_BYTES = 10 * 1024 * 1024; // 10 MB
const FETCH_TIMEOUT_MS = 12_000;
const MAX_REDIRECTS = 5;

const ALLOWED_GOOGLE_HOSTS = new Set([
  'docs.google.com',
  'doc-0s-90-sheets.googleusercontent.com',
  'lh3.googleusercontent.com',
]);

function isAllowedGoogleRedirectHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (ALLOWED_GOOGLE_HOSTS.has(lower)) return true;
  return lower.endsWith('.googleusercontent.com') || lower.endsWith('.google.com');
}

function isSafeHttpHref(href: string): boolean {
  try {
    const parsed = new URL(href);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

interface ExtractedCell {
  text: string;
  link: string | null;
}

function extractRichText(richText: ExcelJS.RichText[]): string {
  return richText.map((part) => part.text ?? '').join('');
}

function extractExcelCellValue(cell: ExcelJS.Cell): ExtractedCell {
  const directHyperlink =
    typeof cell.hyperlink === 'string' && isSafeHttpHref(cell.hyperlink)
      ? cell.hyperlink.trim()
      : null;

  const value = cell.value;
  if (value === null || value === undefined) {
    return { text: '', link: directHyperlink };
  }

  if (value instanceof Date) {
    const formatted = parseExcelDate(value) ?? value.toISOString();
    return { text: formatted, link: directHyperlink };
  }

  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    const str = String(value).trim();
    return { text: str, link: directHyperlink };
  }

  if (typeof value === 'object') {
    // Hyperlink object: { text, hyperlink }
    if ('hyperlink' in value && typeof value.hyperlink === 'string') {
      const href = isSafeHttpHref(value.hyperlink) ? value.hyperlink.trim() : null;
      const rawText = 'text' in value ? value.text : '';
      let text = '';
      if (typeof rawText === 'string') {
        text = rawText.trim();
      } else if (
        rawText &&
        typeof rawText === 'object' &&
        'richText' in rawText &&
        Array.isArray((rawText as ExcelJS.CellRichTextValue).richText)
      ) {
        text = extractRichText((rawText as ExcelJS.CellRichTextValue).richText).trim();
      }
      return { text: text || href || '', link: href ?? directHyperlink };
    }

    // Formula object: { formula, result } or { sharedFormula, result }
    if ('result' in value) {
      const result = value.result;
      if (result instanceof Date) {
        return { text: parseExcelDate(result) ?? result.toISOString(), link: directHyperlink };
      }
      if (typeof result === 'string' || typeof result === 'number' || typeof result === 'boolean') {
        return { text: String(result).trim(), link: directHyperlink };
      }
      if (result && typeof result === 'object' && 'richText' in result && Array.isArray(result.richText)) {
        return { text: extractRichText(result.richText).trim(), link: directHyperlink };
      }
      if (result && typeof result === 'object' && 'error' in result) {
        return { text: '', link: directHyperlink };
      }
      return { text: '', link: directHyperlink };
    }

    // Rich text object: { richText: [...] }
    if ('richText' in value && Array.isArray(value.richText)) {
      return { text: extractRichText(value.richText).trim(), link: directHyperlink };
    }

    // Error cell: { error: '#N/A' }
    if ('error' in value) {
      return { text: '', link: directHyperlink };
    }
  }

  return { text: String(cell.text ?? '').trim(), link: directHyperlink };
}

/**
 * Parses an in-memory .xlsx Buffer or ArrayBuffer into structured multi-tab data,
 * preserving embedded hyperlinks, formula results, rich text, and dates.
 */
export async function parseWorkbookXlsxBuffer(
  input: Buffer | ArrayBuffer | Uint8Array,
): Promise<ParsedWorkbookTab[]> {
  const workbook = new ExcelJS.Workbook();
  const nodeBuffer = Buffer.isBuffer(input)
    ? input
    : input instanceof ArrayBuffer
      ? Buffer.from(input)
      : Buffer.from(input.buffer, input.byteOffset, input.byteLength);

  // ExcelJS expects its Buffer type signature compatible with Node Buffer
  await workbook.xlsx.load(nodeBuffer as unknown as ExcelJS.Buffer);

  const tabs: ParsedWorkbookTab[] = [];

  for (const worksheet of workbook.worksheets) {
    const tabName = worksheet.name.trim();
    if (!tabName) continue;

    // Identify header row: first non-empty row within rows 1..5
    let headerRowNumber: number | null = null;
    const maxProbe = Math.min(5, worksheet.rowCount);
    for (let r = 1; r <= maxProbe; r += 1) {
      const row = worksheet.getRow(r);
      let nonEmptyCount = 0;
      row.eachCell({ includeEmpty: false }, (cell) => {
        const { text } = extractExcelCellValue(cell);
        if (text.length > 0) nonEmptyCount += 1;
      });
      if (nonEmptyCount > 0) {
        headerRowNumber = r;
        break;
      }
    }

    if (headerRowNumber === null) {
      tabs.push({ tabName, headers: [], rows: [] });
      continue;
    }

    const headerRow = worksheet.getRow(headerRowNumber);
    const colCount = Math.max(headerRow.cellCount, worksheet.columnCount);
    const headers: string[] = [];
    const headerByCol = new Map<number, string>();
    const seenHeaders = new Map<string, number>();

    for (let c = 1; c <= colCount; c += 1) {
      const { text } = extractExcelCellValue(headerRow.getCell(c));
      if (!text) continue;
      const count = (seenHeaders.get(text) ?? 0) + 1;
      seenHeaders.set(text, count);
      const uniqueHeader = count === 1 ? text : `${text} (${count})`;
      headers.push(uniqueHeader);
      headerByCol.set(c, uniqueHeader);
    }

    const rows: ParsedWorkbookRow[] = [];
    for (let r = headerRowNumber + 1; r <= worksheet.rowCount; r += 1) {
      const row = worksheet.getRow(r);
      const cells: Record<string, string> = {};
      const links: Record<string, string> = {};
      let hasData = false;

      for (const [colIdx, header] of headerByCol.entries()) {
        const extracted = extractExcelCellValue(row.getCell(colIdx));
        cells[header] = extracted.text;
        if (extracted.link) {
          links[header] = extracted.link;
          hasData = true;
        }
        if (extracted.text.length > 0) {
          hasData = true;
        }
      }

      if (hasData) {
        rows.push({ rowNumber: r, cells, links });
      }
    }

    tabs.push({ tabName, headers, rows });
  }

  return tabs;
}

/**
 * Fetches a publicly readable Google Sheet workbook strictly from
 * https://docs.google.com/spreadsheets/d/<id>/export?format=xlsx
 * with strict host validation on redirects, timeout, and 10MB byte cap.
 */
export async function fetchPublicWorkbookXlsx(workbookId: string): Promise<Buffer> {
  const cleanId = workbookId.trim();
  if (!GOOGLE_SPREADSHEET_ID_REGEX.test(cleanId)) {
    throw new Error('Invalid Google Spreadsheet ID');
  }

  let currentUrl = `https://docs.google.com/spreadsheets/d/${cleanId}/export?format=xlsx`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const parsedUrl = new URL(currentUrl);
      if (parsedUrl.protocol !== 'https:' || !isAllowedGoogleRedirectHost(parsedUrl.hostname)) {
        throw new Error('Blocked redirect to non-Google host while fetching workbook');
      }

      const response = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          Accept: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, application/octet-stream',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          throw new Error(`Workbook export redirect missing Location header (${response.status})`);
        }
        const nextUrl = new URL(location, currentUrl);
        if (nextUrl.protocol !== 'https:' || !isAllowedGoogleRedirectHost(nextUrl.hostname)) {
          throw new Error('Blocked redirect to non-Google host while fetching workbook');
        }
        currentUrl = nextUrl.toString();
        continue;
      }

      if (!response.ok) {
        throw new Error(`Failed to export workbook (HTTP ${response.status}). Ensure link sharing is enabled.`);
      }

      const contentLengthHeader = response.headers.get('content-length');
      if (contentLengthHeader) {
        const expectedBytes = Number(contentLengthHeader);
        if (Number.isFinite(expectedBytes) && expectedBytes > MAX_XLSX_BYTES) {
          throw new Error('Workbook export exceeds 10 MB limit');
        }
      }

      if (!response.body) {
        const arrayBuf = await response.arrayBuffer();
        if (arrayBuf.byteLength > MAX_XLSX_BYTES) {
          throw new Error('Workbook export exceeds 10 MB limit');
        }
        return Buffer.from(arrayBuf);
      }

      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        totalBytes += value.byteLength;
        if (totalBytes > MAX_XLSX_BYTES) {
          await reader.cancel();
          throw new Error('Workbook export exceeds 10 MB limit');
        }
        chunks.push(value);
      }

      return Buffer.concat(chunks.map((c) => Buffer.from(c)));
    }

    throw new Error('Too many redirects while exporting workbook');
  } finally {
    clearTimeout(timeout);
  }
}
