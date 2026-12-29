import { describe, expect, it } from 'vitest';
import { escapeIcsText, foldIcsLine, generateMockIcs } from '@/lib/ics';

describe('Tier 5 Adversarial RFC-5545 .ics Edge Cases', () => {
  it('escapes backslash, semicolon, comma, CRLF, and LF in correct order without double-escaping newlines', () => {
    const raw = 'Path C:\\new\\dir; Role, Lead\r\nLine 2\nLine 3';
    const escaped = escapeIcsText(raw);
    expect(escaped).toBe('Path C:\\\\new\\\\dir\\; Role\\, Lead\\nLine 2\\nLine 3');
  });

  it('never splits multi-byte UTF-8 emojis or CJK characters across 75-octet fold boundaries', () => {
    const encoder = new TextEncoder();

    // "SUMMARY:" is 8 bytes; 65 ASCII 'A's = 73 bytes total; next 4-byte emoji '🚀' would hit 77 bytes > 75
    const straddlingEmoji = `SUMMARY:${'A'.repeat(65)}🚀${'B'.repeat(20)}`;
    const folded = foldIcsLine(straddlingEmoji);
    const lines = folded.split('\r\n');

    expect(lines.length).toBe(2);
    expect(encoder.encode(lines[0]!).byteLength).toBe(73);
    expect(lines[1]!.startsWith(' 🚀')).toBe(true);
    for (const line of lines) {
      expect(encoder.encode(line).byteLength).toBeLessThanOrEqual(75);
      // Verify no replacement characters from broken UTF-8 sequences
      expect(line).not.toContain('\uFFFD');
    }
    expect(folded.replace(/\r\n /g, '')).toBe(straddlingEmoji);

    // 3-byte CJK straddling boundary at octet 74
    const straddlingCjk = `LOCATION:${'X'.repeat(65)}東京タワー${'Y'.repeat(30)}`;
    const foldedCjk = foldIcsLine(straddlingCjk);
    for (const line of foldedCjk.split('\r\n')) {
      expect(encoder.encode(line).byteLength).toBeLessThanOrEqual(75);
    }
    expect(foldedCjk.replace(/\r\n /g, '')).toBe(straddlingCjk);
  });

  it('produces valid strict CRLF output even with hostile emojis, semicolons, commas, backslashes, and credential URLs', () => {
    const ics = generateMockIcs({
      proposalId: '44444444-4444-4444-8444-444444444401',
      version: 5,
      title: '🚀 System Design; Stripe, Inc. \\ Core',
      startsAt: '2026-06-01T15:30:00.000Z',
      endsAt: '2026-06-01T16:30:00.000Z',
      description: 'Notes: Check idempotency;\nBring diagram, C:\\tmp\r\n🔥 Ready!',
      location: 'Room A; Floor 2, HQ',
      url: 'https://user:secret@meet.google.com/abc', // embedded creds must be omitted
      dtStamp: '2026-05-30T10:00:00.000Z',
    });

    // Strict CRLF check
    expect(ics.endsWith('\r\n')).toBe(true);
    const strippedCrlf = ics.replace(/\r\n/g, '');
    expect(strippedCrlf).not.toContain('\n');
    expect(strippedCrlf).not.toContain('\r');

    // Physical line octet cap check
    const encoder = new TextEncoder();
    for (const line of ics.split('\r\n')) {
      expect(encoder.encode(line).byteLength).toBeLessThanOrEqual(75);
    }

    const unfolded = ics.replace(/\r\n /g, '');
    expect(unfolded).toContain('SUMMARY:🚀 System Design\\; Stripe\\, Inc. \\\\ Core\r\n');
    expect(unfolded).toContain('LOCATION:Room A\\; Floor 2\\, HQ\r\n');
    expect(unfolded).toContain('DESCRIPTION:Notes: Check idempotency\\;\\nBring diagram\\, C:\\\\tmp\\n🔥 Ready!\r\n');
    // Credential-bearing URL must be omitted
    expect(unfolded).not.toContain('user:secret');
  });
});
