import { describe, expect, it } from 'vitest';
import {
  buildDeadlineRadarData,
  classifyDeadline,
  detectDuplicateJobs,
  filterAndSortJobs,
  sortPinnedPriorities,
  type JobBoardItem,
} from '@/lib/deadline-radar';

function makeBoardJob(overrides: Partial<JobBoardItem> = {}): JobBoardItem {
  return {
    id: 'job-1',
    squadId: 'squad-1',
    createdBy: 'user-1',
    url: 'https://stripe.com/jobs/1',
    normalizedUrl: 'https://stripe.com/jobs/1',
    company: 'Stripe',
    title: 'Software Engineer Intern',
    location: 'San Francisco, CA',
    workMode: 'Hybrid',
    compensation: '$62/hr',
    deadlineAt: null,
    notes: 'Referral available',
    tags: ['Backend', 'Go'],
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
    isPinned: false,
    pinOrder: null,
    pinnedBy: null,
    upvotesCount: 0,
    hasUserUpvoted: false,
    myStatus: 'Not Applied',
    memberStatuses: { 'user-1': 'Not Applied' },
    ...overrides,
  };
}

describe('classifyDeadline & buildDeadlineRadarData', () => {
  const now = new Date('2026-12-27T12:00:00.000Z');

  it('classifies Expired, <48h urgent, <7d warning, 7-14d upcoming, >14d later, and null deadlines', () => {
    expect(classifyDeadline(null, now)).toMatchObject({
      urgency: 'none',
      label: 'Rolling',
      isExpired: false,
    });

    expect(classifyDeadline('2026-12-27T10:00:00.000Z', now)).toMatchObject({
      urgency: 'expired',
      label: 'Expired',
      isExpired: true,
    });

    expect(classifyDeadline('2026-12-28T06:00:00.000Z', now)).toMatchObject({
      urgency: 'urgent',
      label: 'Due < 48h',
      isExpired: false,
    });

    expect(classifyDeadline('2026-12-31T12:00:00.000Z', now)).toMatchObject({
      urgency: 'warning',
      label: 'Due < 7d',
      isExpired: false,
    });

    expect(classifyDeadline('2027-01-06T12:00:00.000Z', now)).toMatchObject({
      urgency: 'upcoming',
      label: 'Due 10d',
      isExpired: false,
    });

    expect(classifyDeadline('2027-01-20T12:00:00.000Z', now)).toMatchObject({
      urgency: 'later',
      isExpired: false,
    });
  });

  it('buckets jobs into Today..D+14 and Expired correctly', () => {
    const jobs = [
      makeBoardJob({ id: 'exp', company: 'Scale', deadlineAt: '2026-12-25T12:00:00.000Z' }),
      makeBoardJob({ id: 'today', company: 'Stripe', deadlineAt: '2026-12-27T20:00:00.000Z' }),
      makeBoardJob({ id: 'd4', company: 'Anthropic', deadlineAt: '2026-12-31T12:00:00.000Z' }),
      makeBoardJob({ id: 'd14', company: 'Figma', deadlineAt: '2027-01-10T12:00:00.000Z' }),
      makeBoardJob({ id: 'far', company: 'Cloudflare', deadlineAt: '2027-02-01T12:00:00.000Z' }),
    ];

    const radar = buildDeadlineRadarData(jobs, now);
    expect(radar.days).toHaveLength(15);
    expect(radar.days[0]?.label).toBe('Today');
    expect(radar.days[14]?.label).toBe('D+14');
    expect(radar.expiredCount).toBe(1);
    expect(radar.urgentCount).toBe(1);
    expect(radar.warningCount).toBe(1);
    expect(radar.upcomingCount).toBe(1);
    expect(radar.days[0]?.items.map((i) => i.jobId)).toEqual(['today']);
    expect(radar.days[4]?.items.map((i) => i.jobId)).toEqual(['d4']);
    expect(radar.days[14]?.items.map((i) => i.jobId)).toEqual(['d14']);
  });
});

describe('detectDuplicateJobs', () => {
  const existing = [
    {
      id: 'job-stripe',
      company: 'Stripe',
      title: 'Software Engineer Intern',
      url: 'https://boards.greenhouse.io/stripe/jobs/123?gh_jid=99',
      normalized_url: 'https://boards.greenhouse.io/stripe/jobs/123?gh_jid=99',
    },
  ];

  it('matches duplicate URLs even with tracking query params or trailing slashes', () => {
    const matches = detectDuplicateJobs(existing, {
      url: 'HTTPS://Boards.Greenhouse.io/stripe/jobs/123/?gh_jid=99&utm_source=linkedin#apply',
      company: 'Different',
      title: 'Different',
    });
    expect(matches).toHaveLength(1);
    expect(matches[0]?.matchReason).toBe('url');
  });

  it('matches case-insensitive company + title duplicates and respects excludeJobId', () => {
    const matches = detectDuplicateJobs(existing, {
      url: null,
      company: '  stripe ',
      title: 'SOFTWARE ENGINEER INTERN',
    });
    expect(matches).toHaveLength(1);
    expect(matches[0]?.matchReason).toBe('company_title');

    const excluded = detectDuplicateJobs(existing, {
      url: 'https://boards.greenhouse.io/stripe/jobs/123?gh_jid=99',
      company: 'Stripe',
      title: 'Software Engineer Intern',
      excludeJobId: 'job-stripe',
    });
    expect(excluded).toHaveLength(0);
  });
});

describe('sortPinnedPriorities & filterAndSortJobs', () => {
  const now = new Date('2026-12-27T12:00:00.000Z');

  it('orders pinned jobs by pinOrder, then upvotes, then deadline urgency', () => {
    const jobs = [
      makeBoardJob({ id: 'a', isPinned: true, pinOrder: 2, upvotesCount: 10 }),
      makeBoardJob({ id: 'b', isPinned: true, pinOrder: 1, upvotesCount: 2 }),
      makeBoardJob({ id: 'c', isPinned: false, pinOrder: null, upvotesCount: 99 }),
    ];

    expect(sortPinnedPriorities(jobs, now).map((j) => j.id)).toEqual(['b', 'a']);
  });

  it('filters by search/workMode/tag/status and sorts across all 5 sort modes', () => {
    const jobs = [
      makeBoardJob({
        id: 'vercel',
        company: 'Vercel',
        title: 'Frontend Intern',
        workMode: 'Remote',
        tags: ['Next.js'],
        upvotesCount: 3,
        myStatus: 'Offer',
        deadlineAt: '2026-12-29T00:00:00.000Z',
      }),
      makeBoardJob({
        id: 'anthropic',
        company: 'Anthropic',
        title: 'Systems Intern',
        workMode: 'Onsite',
        tags: ['C++'],
        upvotesCount: 8,
        myStatus: 'Applied',
        isPinned: true,
        pinOrder: 1,
        deadlineAt: '2026-12-28T00:00:00.000Z',
      }),
    ];

    expect(
      filterAndSortJobs(jobs, { workMode: 'Remote', now }).map((j) => j.id),
    ).toEqual(['vercel']);
    expect(
      filterAndSortJobs(jobs, { tag: 'c++', now }).map((j) => j.id),
    ).toEqual(['anthropic']);
    expect(
      filterAndSortJobs(jobs, { sortBy: 'upvotes', now }).map((j) => j.id),
    ).toEqual(['anthropic', 'vercel']);
    expect(
      filterAndSortJobs(jobs, { sortBy: 'company', now }).map((j) => j.id),
    ).toEqual(['anthropic', 'vercel']);
    expect(
      filterAndSortJobs(jobs, { sortBy: 'my_status', now }).map((j) => j.id),
    ).toEqual(['vercel', 'anthropic']);
  });
});
