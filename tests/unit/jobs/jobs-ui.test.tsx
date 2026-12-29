import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const mockReplace = vi.fn();
const mockRefresh = vi.fn();
let mockSearchParams = new URLSearchParams();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, refresh: mockRefresh }),
  usePathname: () => '/s/22222222-2222-4222-8222-222222222201/jobs',
  useSearchParams: () => mockSearchParams,
}));

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => {
    throw new Error('No realtime env in unit test');
  },
}));

const mockUpdateJobMemberStatus = vi.fn();
const mockToggleJobUpvote = vi.fn();
const mockToggleJobPin = vi.fn();
const mockDeleteJob = vi.fn();
const mockCreateJob = vi.fn();
const mockUpdateJob = vi.fn();

vi.mock('@/lib/actions/jobs', () => ({
  createJob: (...args: unknown[]) => mockCreateJob(...args),
  updateJob: (...args: unknown[]) => mockUpdateJob(...args),
  deleteJob: (...args: unknown[]) => mockDeleteJob(...args),
  toggleJobUpvote: (...args: unknown[]) => mockToggleJobUpvote(...args),
  toggleJobPin: (...args: unknown[]) => mockToggleJobPin(...args),
  updateJobMemberStatus: (...args: unknown[]) => mockUpdateJobMemberStatus(...args),
}));

import { TooltipProvider } from '@/components/ui/tooltip';
import { JobsBoardClient } from '@/components/jobs/JobsBoardClient';
import { JobFormModal } from '@/components/jobs/JobFormModal';
import type { JobBoardItem, SquadJobMember } from '@/lib/deadline-radar';

const SQUAD = {
  id: '22222222-2222-4222-8222-222222222201',
  name: 'Seekrs Alpha',
  target_season: 'Summer 2026',
  role_focus: 'SWE',
};

const MEMBERS: SquadJobMember[] = [
  {
    userId: 'user-1',
    role: 'owner',
    displayName: 'Alex Chen',
    avatarUrl: null,
    timezone: 'America/Los_Angeles',
  },
  {
    userId: 'user-2',
    role: 'member',
    displayName: 'Maya Patel',
    avatarUrl: null,
    timezone: 'America/New_York',
  },
];

const SAMPLE_JOBS: JobBoardItem[] = [
  {
    id: 'job-1',
    squadId: SQUAD.id,
    createdBy: 'user-1',
    url: 'https://stripe.com/jobs/1',
    normalizedUrl: 'https://stripe.com/jobs/1',
    company: 'Stripe',
    title: 'Software Engineer Intern',
    location: 'San Francisco, CA',
    workMode: 'Hybrid',
    compensation: '$62/hr',
    deadlineAt: new Date(Date.now() + 18 * 3600 * 1000).toISOString(),
    notes: 'Referral available',
    tags: ['Backend', 'Go'],
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
    isPinned: true,
    pinOrder: 1,
    pinnedBy: 'user-1',
    upvotesCount: 4,
    hasUserUpvoted: true,
    myStatus: 'Interview',
    memberStatuses: { 'user-1': 'Interview', 'user-2': 'Applied' },
  },
  {
    id: 'job-2',
    squadId: SQUAD.id,
    createdBy: 'user-2',
    url: 'https://vercel.com/careers/intern',
    normalizedUrl: 'https://vercel.com/careers/intern',
    company: 'Vercel',
    title: 'Product Engineer Intern',
    location: 'Remote',
    workMode: 'Remote',
    compensation: '$58/hr',
    deadlineAt: new Date(Date.now() + 5 * 24 * 3600 * 1000).toISOString(),
    notes: '',
    tags: ['Next.js'],
    createdAt: '2026-12-21T00:00:00.000Z',
    updatedAt: '2026-12-21T00:00:00.000Z',
    isPinned: false,
    pinOrder: null,
    pinnedBy: null,
    upvotesCount: 2,
    hasUserUpvoted: false,
    myStatus: 'Applied',
    memberStatuses: { 'user-1': 'Applied', 'user-2': 'OA' },
  },
];

function renderWithTooltip(ui: React.ReactElement) {
  return render(<TooltipProvider>{ui}</TooltipProvider>);
}

function activateTab(element: HTMLElement) {
  fireEvent.mouseDown(element, { button: 0, ctrlKey: false });
  fireEvent.click(element);
}

describe('JobsBoardClient UI (Triple View Switcher, Radar, EmptyState, Offer Celebration)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParams = new URLSearchParams();
  });

  it('renders rich EmptyState when squad has no jobs', () => {
    renderWithTooltip(
      <JobsBoardClient
        squad={SQUAD}
        currentUserId="user-1"
        currentUserRole="owner"
        members={MEMBERS}
        initialJobs={[]}
        initialOffers={[]}
      />,
    );

    expect(screen.getByText('No job opportunities yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /post first job/i })).toBeInTheDocument();
  });

  it('switches cleanly between Board, Matrix, and Agenda views', async () => {
    renderWithTooltip(
      <JobsBoardClient
        squad={SQUAD}
        currentUserId="user-1"
        currentUserRole="owner"
        members={MEMBERS}
        initialJobs={SAMPLE_JOBS}
        initialOffers={[]}
      />,
    );

    expect(screen.getByTestId('job-board-grid')).toBeInTheDocument();

    activateTab(screen.getByRole('tab', { name: /matrix/i }));
    await waitFor(() => {
      expect(screen.getByTestId('job-status-matrix')).toBeInTheDocument();
    });
    expect(screen.getByText('Alex Chen')).toBeInTheDocument();
    expect(screen.getByText('Maya Patel')).toBeInTheDocument();

    activateTab(screen.getByRole('tab', { name: /agenda/i }));
    await waitFor(() => {
      expect(screen.getByTestId('job-agenda-view')).toBeInTheDocument();
    });
    expect(screen.getByText(/Due < 48 Hours/i)).toBeInTheDocument();
  });

  it('renders Offer Celebration banner & confetti burst for recent offers', () => {
    renderWithTooltip(
      <JobsBoardClient
        squad={SQUAD}
        currentUserId="user-1"
        currentUserRole="owner"
        members={MEMBERS}
        initialJobs={SAMPLE_JOBS}
        initialOffers={[
          {
            id: 'ev-1',
            jobId: 'job-1',
            actorId: 'user-1',
            memberName: 'Alex Chen',
            company: 'Stripe',
            title: 'Software Engineer Intern',
            createdAt: new Date().toISOString(),
          },
        ]}
      />,
    );

    const banner = screen.getByTestId('offer-celebration-banner');
    expect(banner).toHaveTextContent('🎉 Alex Chen landed an Offer at Stripe!');
  });

  it('clicks a Deadline Radar urgency dot to scroll to and highlight the matching job card', async () => {
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    renderWithTooltip(
      <JobsBoardClient
        squad={SQUAD}
        currentUserId="user-1"
        currentUserRole="owner"
        members={MEMBERS}
        initialJobs={SAMPLE_JOBS}
        initialOffers={[]}
      />,
    );

    const radarDot = screen.getByRole('button', {
      name: /Stripe — Software Engineer Intern/i,
    });
    fireEvent.click(radarDot);

    await waitFor(() => {
      expect(scrollIntoViewMock).toHaveBeenCalledWith({
        behavior: 'smooth',
        block: 'center',
      });
    });

    const card = document.getElementById('job-card-job-1');
    expect(card?.className).toContain('ring-2');
  });

  it('handles ?action=new and ?job=[id] deep-link query params', async () => {
    mockSearchParams = new URLSearchParams('action=new');

    const { rerender } = renderWithTooltip(
      <JobsBoardClient
        squad={SQUAD}
        currentUserId="user-1"
        currentUserRole="owner"
        members={MEMBERS}
        initialJobs={SAMPLE_JOBS}
        initialOffers={[]}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Post Job Opportunity')).toBeInTheDocument();
    });
    expect(mockReplace).toHaveBeenCalledWith(
      '/s/22222222-2222-4222-8222-222222222201/jobs',
      { scroll: false },
    );

    mockSearchParams = new URLSearchParams('job=job-2');
    rerender(
      <TooltipProvider>
        <JobsBoardClient
          squad={SQUAD}
          currentUserId="user-1"
          currentUserRole="owner"
          members={MEMBERS}
          initialJobs={SAMPLE_JOBS}
          initialOffers={[]}
        />
      </TooltipProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Squad Pipeline Status')).toBeInTheDocument();
    });
  });
});

describe('JobFormModal (Duplicate Warning & Smart URL Manual Fallback)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('displays inline Duplicate Opportunity Warning and graceful manual fallback banner', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: false,
        code: 'TIMEOUT',
        fallbackRequired: true,
        message: 'Fetching the job posting timed out after 5 seconds.',
        data: { url: 'https://stripe.com/jobs/1', normalizedUrl: 'https://stripe.com/jobs/1' },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithTooltip(
      <JobFormModal
        open={true}
        onOpenChange={() => {}}
        squadId={SQUAD.id}
        existingJobs={SAMPLE_JOBS}
        onSuccess={() => {}}
        onInspectExisting={() => {}}
      />,
    );

    const urlInput = screen.getByLabelText(/job posting url/i);
    fireEvent.change(urlInput, {
      target: { value: 'https://stripe.com/jobs/1?utm_source=li' },
    });

    // Duplicate warning renders inline immediately
    expect(screen.getByTestId('duplicate-job-warning')).toBeInTheDocument();
    expect(screen.getByText(/Stripe — Software Engineer Intern/)).toBeInTheDocument();

    // Auto-Fill triggers graceful manual fallback banner
    fireEvent.click(screen.getByRole('button', { name: /auto-fill from url/i }));
    await waitFor(() => {
      expect(screen.getByTestId('manual-fallback-banner')).toBeInTheDocument();
    });

    vi.unstubAllGlobals();
  });
});
