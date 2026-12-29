import { formatIcsUtcTimestamp } from './ics';

export interface GoogleCalendarUrlInput {
  title: string;
  startsAt: string | Date;
  endsAt: string | Date;
  details?: string | null;
  location?: string | null;
}

export function buildGoogleCalendarUrl(input: GoogleCalendarUrlInput): string {
  const startUtc = formatIcsUtcTimestamp(input.startsAt);
  const endUtc = formatIcsUtcTimestamp(input.endsAt);

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: input.title,
    dates: `${startUtc}/${endUtc}`,
  });

  if (input.details && input.details.trim().length > 0) {
    params.set('details', input.details.trim());
  }

  if (input.location && input.location.trim().length > 0) {
    params.set('location', input.location.trim());
  }

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
