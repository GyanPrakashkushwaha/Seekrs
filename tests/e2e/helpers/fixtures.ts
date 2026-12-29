import path from 'node:path';

export const SEEDED_SQUAD_ID = '22222222-2222-4222-8222-222222222201';
export const SEEDED_INVITE_CODE = 'SEEKRS26';

export const SAMPLE_RESUME_PDF_PATH = path.resolve(
  process.cwd(),
  'tests/fixtures/sample-resume.pdf',
);

export const INVALID_MAGIC_PDF_PATH = path.resolve(
  process.cwd(),
  'tests/fixtures/invalid-magic.pdf',
);

export function futureIsoFromNow(hoursFromNow: number): string {
  return new Date(Date.now() + hoursFromNow * 60 * 60 * 1000).toISOString();
}

export function futureDateTimeLocalValue(hoursFromNow: number): string {
  const d = new Date(Date.now() + hoursFromNow * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function uniqueLabel(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
}
