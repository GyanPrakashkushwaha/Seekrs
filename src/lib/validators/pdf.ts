export const MAX_RESUME_BYTES = 10 * 1024 * 1024; // 10 MB (10,485,760 bytes)
export const PDF_MAGIC_BYTES = [0x25, 0x50, 0x44, 0x46, 0x2d] as const; // %PDF-

export type PdfValidationResult =
  | { ok: true; sanitizedName: string }
  | { ok: false; error: string };

export interface PdfFileMeta {
  name: string;
  type: string;
  size: number;
}

export function sanitizePdfFileName(fileName: string): string | null {
  if (!fileName || fileName.includes('\0') || fileName.includes('/') || fileName.includes('\\')) {
    return null;
  }
  const trimmed = fileName.trim();
  if (!trimmed || trimmed.includes('..') || !trimmed.toLowerCase().endsWith('.pdf')) {
    return null;
  }
  const cleaned = trimmed.replace(/[^a-zA-Z0-9._-]/g, '-');
  if (!cleaned.toLowerCase().endsWith('.pdf') || cleaned.length > 255) {
    return null;
  }
  return cleaned;
}

export function hasPdfMagicBytes(input: Uint8Array | ArrayBuffer): boolean {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.byteLength < PDF_MAGIC_BYTES.length) {
    return false;
  }
  return PDF_MAGIC_BYTES.every((expected, idx) => bytes[idx] === expected);
}

export function validatePdfFileMeta(meta: PdfFileMeta): PdfValidationResult {
  const sanitizedName = sanitizePdfFileName(meta.name);
  if (!sanitizedName) {
    return { ok: false, error: 'Only safe .pdf filenames are allowed.' };
  }
  if (meta.type !== 'application/pdf') {
    return { ok: false, error: 'Invalid MIME type; file must be application/pdf.' };
  }
  if (meta.size <= 0) {
    return { ok: false, error: 'PDF file cannot be empty.' };
  }
  if (meta.size > MAX_RESUME_BYTES) {
    return { ok: false, error: 'PDF exceeds the 10 MB maximum file size.' };
  }
  return { ok: true, sanitizedName };
}

export function validatePdfUpload(
  meta: PdfFileMeta,
  bytes: Uint8Array | ArrayBuffer,
): PdfValidationResult {
  const metaCheck = validatePdfFileMeta(meta);
  if (!metaCheck.ok) {
    return metaCheck;
  }
  if (!hasPdfMagicBytes(bytes)) {
    return { ok: false, error: 'File does not start with valid %PDF- magic bytes.' };
  }
  return metaCheck;
}
