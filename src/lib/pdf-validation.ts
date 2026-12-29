import {
  MAX_RESUME_BYTES,
  PDF_MAGIC_BYTES,
  hasPdfMagicBytes,
  sanitizePdfFileName,
  validatePdfFileMeta,
  validatePdfUpload,
  type PdfFileMeta,
  type PdfValidationResult,
} from '@/lib/validators/pdf';

export {
  MAX_RESUME_BYTES,
  PDF_MAGIC_BYTES,
  hasPdfMagicBytes,
  sanitizePdfFileName,
  validatePdfFileMeta,
  validatePdfUpload,
  type PdfFileMeta,
  type PdfValidationResult,
};

export interface ValidatedPdfBuffer {
  ok: true;
  sanitizedName: string;
  bytes: Uint8Array;
  sizeBytes: number;
}

export type PdfBufferValidationResult =
  | ValidatedPdfBuffer
  | { ok: false; error: string };

/**
 * Validates a File/Blob-like upload object end-to-end:
 * 1. Extension (.pdf) without path traversal or null bytes
 * 2. MIME type === 'application/pdf'
 * 3. Size bounds (0 < size <= 10MB)
 * 4. %PDF- magic bytes header (0x25 0x50 0x44 0x46 0x2D)
 */
export async function validatePdfFile(file: {
  name: string;
  type: string;
  size: number;
  arrayBuffer: () => Promise<ArrayBuffer>;
}): Promise<PdfBufferValidationResult> {
  const metaCheck = validatePdfFileMeta({
    name: file.name,
    type: file.type,
    size: file.size,
  });

  if (!metaCheck.ok) {
    return metaCheck;
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  const fullCheck = validatePdfUpload(
    {
      name: file.name,
      type: file.type,
      size: bytes.byteLength,
    },
    bytes,
  );

  if (!fullCheck.ok) {
    return fullCheck;
  }

  return {
    ok: true,
    sanitizedName: fullCheck.sanitizedName,
    bytes,
    sizeBytes: bytes.byteLength,
  };
}
