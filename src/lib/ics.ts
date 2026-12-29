export interface GenerateMockIcsInput {
  proposalId: string;
  version: number;
  title: string;
  startsAt: string | Date;
  endsAt: string | Date;
  description?: string;
  location?: string | null;
  url?: string | null;
  dtStamp?: string | Date;
}

const utf8Encoder = new TextEncoder();

export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

export function formatIcsUtcTimestamp(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid timestamp for ICS: ${String(value)}`);
  }

  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  const hours = String(date.getUTCHours()).padStart(2, '0');
  const minutes = String(date.getUTCMinutes()).padStart(2, '0');
  const seconds = String(date.getUTCSeconds()).padStart(2, '0');

  return `${year}${month}${day}T${hours}${minutes}${seconds}Z`;
}

/**
 * RFC-5545 §3.1: Lines of text SHOULD NOT be longer than 75 octets,
 * excluding the line break. Continuation lines begin with a single linear
 * white-space character (SPACE 0x20). Never splits inside a UTF-8 code point.
 */
export function foldIcsLine(line: string): string {
  const totalBytes = utf8Encoder.encode(line).byteLength;
  if (totalBytes <= 75) {
    return line;
  }

  const chunks: string[] = [];
  let currentChunk = '';
  let currentBytes = 0;
  let maxBytesForChunk = 75;

  for (const char of line) {
    const charBytes = utf8Encoder.encode(char).byteLength;
    if (currentBytes + charBytes > maxBytesForChunk && currentChunk.length > 0) {
      chunks.push(currentChunk);
      currentChunk = ` ${char}`;
      currentBytes = 1 + charBytes;
      maxBytesForChunk = 75;
    } else {
      currentChunk += char;
      currentBytes += charBytes;
    }
  }

  if (currentChunk.length > 0) {
    chunks.push(currentChunk);
  }

  return chunks.join('\r\n');
}

export function generateMockIcs(input: GenerateMockIcsInput): string {
  const dtStamp = formatIcsUtcTimestamp(input.dtStamp ?? new Date());
  const dtStart = formatIcsUtcTimestamp(input.startsAt);
  const dtEnd = formatIcsUtcTimestamp(input.endsAt);

  const rawLines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Seekrs//Mock Interview Scheduler//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${input.proposalId}-v${input.version}@seekrs.app`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${escapeIcsText(input.title)}`,
  ];

  if (input.description && input.description.trim().length > 0) {
    rawLines.push(`DESCRIPTION:${escapeIcsText(input.description.trim())}`);
  }

  if (input.location && input.location.trim().length > 0) {
    rawLines.push(`LOCATION:${escapeIcsText(input.location.trim())}`);
  }

  rawLines.push('STATUS:CONFIRMED');

  if (input.url && input.url.trim().length > 0) {
    const trimmedUrl = input.url.trim();
    if (!/[\u0000-\u001F\u007F]/.test(trimmedUrl)) {
      try {
        const parsed = new URL(trimmedUrl);
        if (
          (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
          !parsed.username &&
          !parsed.password
        ) {
          rawLines.push(`URL:${parsed.toString()}`);
        }
      } catch {
        // Omit invalid URL rather than emitting unsafe/unfolded content into ICS
      }
    }
  }

  rawLines.push('END:VEVENT', 'END:VCALENDAR');

  return `${rawLines.map(foldIcsLine).join('\r\n')}\r\n`;
}
