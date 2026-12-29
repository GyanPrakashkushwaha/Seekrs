import { describe, expect, it } from 'vitest';
import { buildGoogleCalendarUrl } from '@/lib/gcal';

describe('Google Calendar deep link generator', () => {
  it('builds a properly encoded calendar.google.com TEMPLATE URL with UTC dates', () => {
    const urlStr = buildGoogleCalendarUrl({
      title: 'Seekrs Mock: Stripe System Design & Ledger',
      startsAt: '2026-05-02T16:00:00Z',
      endsAt: '2026-05-02T17:00:00Z',
      details: 'Interviewer: Maya Patel\nInterviewee: Alex Chen',
      location: 'https://meet.google.com/seekrs-sys-design',
    });

    const parsed = new URL(urlStr);
    expect(parsed.origin).toBe('https://calendar.google.com');
    expect(parsed.pathname).toBe('/calendar/render');
    expect(parsed.searchParams.get('action')).toBe('TEMPLATE');
    expect(parsed.searchParams.get('text')).toBe('Seekrs Mock: Stripe System Design & Ledger');
    expect(parsed.searchParams.get('dates')).toBe('20260502T160000Z/20260502T170000Z');
    expect(parsed.searchParams.get('details')).toBe(
      'Interviewer: Maya Patel\nInterviewee: Alex Chen',
    );
    expect(parsed.searchParams.get('location')).toBe('https://meet.google.com/seekrs-sys-design');
  });

  it('omits empty details and location query parameters', () => {
    const urlStr = buildGoogleCalendarUrl({
      title: 'Quick Mock',
      startsAt: '2026-05-02T16:00:00Z',
      endsAt: '2026-05-02T16:30:00Z',
      details: '   ',
      location: null,
    });

    const parsed = new URL(urlStr);
    expect(parsed.searchParams.has('details')).toBe(false);
    expect(parsed.searchParams.has('location')).toBe(false);
  });
});
