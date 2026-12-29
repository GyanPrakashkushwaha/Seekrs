import { describe, expect, it } from 'vitest';
import { escapeIcsText, foldIcsLine, formatIcsUtcTimestamp, generateMockIcs } from '@/lib/ics';

describe('RFC-5545 .ics calendar generator', () => {
  it('formats timestamps strictly as UTC YYYYMMDDTHHMMSSZ', () => {
    expect(formatIcsUtcTimestamp('2026-05-01T16:05:09.123Z')).toBe('20260501T160509Z');
    expect(formatIcsUtcTimestamp(new Date('2026-12-31T23:59:59Z'))).toBe('20261231T235959Z');
    expect(() => formatIcsUtcTimestamp('not-a-date')).toThrow();
  });

  it('escapes backslashes, semicolons, commas, and newlines per RFC-5545', () => {
    const escaped = escapeIcsText('Line 1; with, comma\\slash\r\nLine 2\nLine 3');
    expect(escaped).toBe('Line 1\\; with\\, comma\\\\slash\\nLine 2\\nLine 3');
  });

  it('folds lines longer than 75 UTF-8 octets with CRLF + single space without splitting multi-byte chars', () => {
    const encoder = new TextEncoder();
    const longAscii = `SUMMARY:${'A'.repeat(160)}`;
    const foldedAscii = foldIcsLine(longAscii);
    const asciiLines = foldedAscii.split('\r\n');

    expect(asciiLines.length).toBeGreaterThan(2);
    expect(asciiLines[0]!.length).toBe(75);
    expect(asciiLines[1]!.startsWith(' ')).toBe(true);
    for (const line of asciiLines) {
      expect(encoder.encode(line).byteLength).toBeLessThanOrEqual(75);
    }
    expect(foldedAscii.replace(/\r\n /g, '')).toBe(longAscii);

    // Multi-byte UTF-8 characters (4-byte emoji + 3-byte Japanese)
    const multiByte = `DESCRIPTION:${'🚀'.repeat(25)}${'東京'.repeat(20)}`;
    const foldedMulti = foldIcsLine(multiByte);
    const multiLines = foldedMulti.split('\r\n');
    for (const line of multiLines) {
      expect(encoder.encode(line).byteLength).toBeLessThanOrEqual(75);
    }
    // Round-trip unfolding restores exact UTF-8 string
    expect(foldedMulti.replace(/\r\n /g, '')).toBe(multiByte);
  });

  it('produces complete RFC-5545 VCALENDAR/VEVENT with strict CRLF endings and required fields', () => {
    const ics = generateMockIcs({
      proposalId: '44444444-4444-4444-8444-444444444402',
      version: 2,
      title: 'Seekrs Mock: Graphs, DP & Trees; Round 1',
      startsAt: '2026-05-02T16:00:00Z',
      endsAt: '2026-05-02T16:45:00Z',
      description: 'Topic: DSA (45 min)\nInterviewer: Sam Rivera, Alex Chen',
      location: 'https://meet.google.com/seekrs-dsa-graphs',
      url: 'https://meet.google.com/seekrs-dsa-graphs',
      dtStamp: '2026-05-01T12:00:00Z',
    });

    // Every line break must be CRLF (\r\n), never bare LF
    expect(ics.endsWith('\r\n')).toBe(true);
    const withoutCrlf = ics.replace(/\r\n/g, '');
    expect(withoutCrlf).not.toContain('\n');
    expect(withoutCrlf).not.toContain('\r');

    // Every physical line <= 75 UTF-8 octets
    const encoder = new TextEncoder();
    for (const line of ics.split('\r\n')) {
      expect(encoder.encode(line).byteLength).toBeLessThanOrEqual(75);
    }

    // Unfold to verify logical properties
    const unfolded = ics.replace(/\r\n /g, '');
    expect(unfolded).toContain('BEGIN:VCALENDAR\r\n');
    expect(unfolded).toContain('VERSION:2.0\r\n');
    expect(unfolded).toContain('BEGIN:VEVENT\r\n');
    expect(unfolded).toContain('UID:44444444-4444-4444-8444-444444444402-v2@seekrs.app\r\n');
    expect(unfolded).toContain('DTSTAMP:20260501T120000Z\r\n');
    expect(unfolded).toContain('DTSTART:20260502T160000Z\r\n');
    expect(unfolded).toContain('DTEND:20260502T164500Z\r\n');
    expect(unfolded).toContain('SUMMARY:Seekrs Mock: Graphs\\, DP & Trees\\; Round 1\r\n');
    expect(unfolded).toContain('STATUS:CONFIRMED\r\n');
    expect(unfolded).toContain('URL:https://meet.google.com/seekrs-dsa-graphs\r\n');
    expect(unfolded).toContain('END:VEVENT\r\nEND:VCALENDAR\r\n');
  });

  it('blocks CRLF / iCalendar injection inside the URL field', () => {
    const ics = generateMockIcs({
      proposalId: '44444444-4444-4444-8444-444444444499',
      version: 1,
      title: 'Safe Mock',
      startsAt: '2026-05-02T16:00:00Z',
      endsAt: '2026-05-02T16:45:00Z',
      dtStamp: '2026-05-01T12:00:00Z',
      url: 'https://meet.google.com/room\r\nEND:VEVENT\r\nBEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:Phish\r\nEND:VALARM',
    });

    const unfolded = ics.replace(/\r\n /g, '');
    expect(unfolded).not.toContain('BEGIN:VALARM');
    expect(unfolded).not.toContain('DESCRIPTION:Phish');
    expect(unfolded.match(/END:VEVENT/g)?.length).toBe(1);
  });
});
