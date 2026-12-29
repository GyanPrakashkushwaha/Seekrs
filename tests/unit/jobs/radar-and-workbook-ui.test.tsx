import { useState } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  filterAndSortJobs,
  type JobBoardItem,
  type SquadJobMember,
} from '@/lib/deadline-radar';
import type { CompanyRadar } from '@/types/domain';

const mockPush = vi.fn();
const mockReplace = vi.fn();
const mockRefresh = vi.fn();
const mockSetTheme = vi.fn();
let mockSearchParams = new URLSearchParams();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    refresh: mockRefresh,
  }),
  usePathname: () => '/s/22222222-2222-4222-8222-222222222201/radar',
  useSearchParams: () => mockSearchParams,
}));

vi.mock('@/components/shared/ThemeProvider', () => ({
  useTheme: () => ({
    theme: 'dark',
    resolvedTheme: 'dark',
    setTheme: mockSetTheme,
  }),
}));

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => {
    throw new Error('No realtime env in unit test');
  },
}));

const mockCreateRadarItem = vi.fn();
const mockUpdateRadarItem = vi.fn();
const mockDeleteRadarItem = vi.fn();
const mockClaimRadarOwner = vi.fn();
const mockUpdateRadarStatus = vi.fn();
const mockPromoteRadarToJob = vi.fn();

vi.mock('@/lib/actions/radar', () => ({
  createRadarItem: (...args: unknown[]) => mockCreateRadarItem(...args),
  updateRadarItem: (...args: unknown[]) => mockUpdateRadarItem(...args),
  deleteRadarItem: (...args: unknown[]) => mockDeleteRadarItem(...args),
  claimRadarOwner: (...args: unknown[]) => mockClaimRadarOwner(...args),
  updateRadarStatus: (...args: unknown[]) => mockUpdateRadarStatus(...args),
  promoteRadarToJob: (...args: unknown[]) => mockPromoteRadarToJob(...args),
}));

import { TooltipProvider } from '@/components/ui/tooltip';
import { JobCard } from '@/components/jobs/JobCard';
import { RadarBoardClient } from '@/components/radar/RadarBoardClient';
import { CommandPalette } from '@/components/war-room/CommandPalette';
import { deriveActiveSection } from '@/components/war-room/LivePresenceBar';
import {
  formatActivitySummary,
  resolveActivityTargetPath,
} from '@/components/war-room/SquadPulseDrawer';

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
];

const WORKBOOK_JOBS: JobBoardItem[] = [
  {
    id: 'job-wb-1',
    squadId: SQUAD.id,
    createdBy: 'user-1',
    url: 'https://modal.com/careers/swe',
    normalizedUrl: 'https://modal.com/careers/swe',
    company: 'Modal',
    title: 'Systems Engineer Intern',
    location: 'New York, NY',
    workMode: 'Hybrid',
    compensation: '$65/hr',
    deadlineAt: null,
    notes: 'Strong infra team',
    tags: ['Python', 'Infra'],
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
    isPinned: false,
    pinOrder: null,
    pinnedBy: null,
    upvotesCount: 3,
    hasUserUpvoted: false,
    myStatus: 'Not Applied',
    memberStatuses: { 'user-1': 'Not Applied' },
    bucket: 'AI Infra',
    stage: 'Series B',
    eligibility: '2026/2027 grads',
    fitScore: 9,
    sheetTag: 'Systems Track',
    postedDeadlineRaw: 'Posted 2d ago · Rolling',
    actionNote: 'DM staff infra engineer about GPU scheduler project',
    sheetStatus: 'Shortlisted',
    addedOn: '2026-12-20',
    externalKey: 'tab1:row2',
    sourceTab: 'Tier 1 Startups',
    isArchivedInSheet: false,
  },
  {
    id: 'job-wb-2',
    squadId: SQUAD.id,
    createdBy: 'user-1',
    url: 'https://acme.example/jobs/2',
    normalizedUrl: 'https://acme.example/jobs/2',
    company: 'Acme Analytics',
    title: 'Fullstack Intern',
    location: 'Remote',
    workMode: 'Remote',
    compensation: '$45/hr',
    deadlineAt: null,
    notes: '',
    tags: ['React'],
    createdAt: '2026-12-21T00:00:00.000Z',
    updatedAt: '2026-12-21T00:00:00.000Z',
    isPinned: false,
    pinOrder: null,
    pinnedBy: null,
    upvotesCount: 1,
    hasUserUpvoted: false,
    myStatus: 'Applied',
    memberStatuses: { 'user-1': 'Applied' },
    bucket: 'B2B SaaS',
    stage: 'Series A',
    eligibility: 'US Citizen/GC',
    fitScore: 6.5,
    sheetTag: 'Product Track',
    postedDeadlineRaw: 'Closes Jan 15',
    actionNote: 'Mention Next.js migration case study',
    sheetStatus: 'Archived',
    addedOn: '2026-12-21',
    externalKey: 'tab2:row5',
    sourceTab: 'General Board',
    isArchivedInSheet: true,
  },
];

const RADAR_ITEMS: CompanyRadar[] = [
  {
    id: 'radar-1',
    squad_id: SQUAD.id,
    created_by: 'user-1',
    added_on: '2026-12-18',
    bucket: 'AI Infra',
    startup: 'Modal',
    stage: 'Series B',
    why_watch: 'Best-in-class serverless GPU developer experience',
    careers_url: 'https://modal.com/careers',
    normalized_url: 'https://modal.com/careers',
    outreach_status: 'To Reach Out',
    owner_user_id: null,
    notes: 'Found two alumni on LinkedIn',
    external_key: null,
    source_tab: 'Radar',
    source_row_number: null,
    last_synced_hash: null,
    last_pushed_at: null,
    is_archived_in_sheet: false,
    created_at: '2026-12-18T00:00:00.000Z',
    updated_at: '2026-12-18T00:00:00.000Z',
  },
  {
    id: 'radar-2',
    squad_id: SQUAD.id,
    created_by: 'user-1',
    added_on: '2026-12-19',
    bucket: 'DevTools',
    startup: 'Linear',
    stage: 'Series C',
    why_watch: 'Obsessive craft and fast product velocity',
    careers_url: 'https://linear.app/careers',
    normalized_url: 'https://linear.app/careers',
    outreach_status: 'Contacted',
    owner_user_id: 'user-1',
    notes: '',
    external_key: null,
    source_tab: 'Radar',
    source_row_number: null,
    last_synced_hash: null,
    last_pushed_at: null,
    is_archived_in_sheet: false,
    created_at: '2026-12-19T00:00:00.000Z',
    updated_at: '2026-12-19T00:00:00.000Z',
  },
];

function activateTab(element: HTMLElement) {
  fireEvent.mouseDown(element, { button: 0, ctrlKey: false });
  fireEvent.click(element);
}

function CommandPaletteHarness({ initialOpen = false }: { initialOpen?: boolean }) {
  const [open, setOpen] = useState(initialOpen);
  return (
    <CommandPalette
      squadId={SQUAD.id}
      open={open}
      onOpenChange={setOpen}
      onTogglePulse={() => {}}
    />
  );
}

describe('filterAndSortJobs workbook filters & search', () => {
  it('filters by sourceTab, bucket, track, and minFitScore', () => {
    expect(filterAndSortJobs(WORKBOOK_JOBS, { sourceTab: 'Tier 1 Startups' }).map((j) => j.id)).toEqual([
      'job-wb-1',
    ]);
    expect(filterAndSortJobs(WORKBOOK_JOBS, { bucket: 'B2B SaaS' }).map((j) => j.id)).toEqual([
      'job-wb-2',
    ]);
    expect(filterAndSortJobs(WORKBOOK_JOBS, { track: 'Systems Track' }).map((j) => j.id)).toEqual([
      'job-wb-1',
    ]);
    expect(filterAndSortJobs(WORKBOOK_JOBS, { minFitScore: 8 }).map((j) => j.id)).toEqual([
      'job-wb-1',
    ]);
  });

  it('includes bucket, stage, eligibility, actionNote, sheetTag, and sourceTab in text search', () => {
    expect(filterAndSortJobs(WORKBOOK_JOBS, { search: 'Series B' }).map((j) => j.id)).toEqual([
      'job-wb-1',
    ]);
    expect(filterAndSortJobs(WORKBOOK_JOBS, { search: 'GPU scheduler' }).map((j) => j.id)).toEqual([
      'job-wb-1',
    ]);
    expect(filterAndSortJobs(WORKBOOK_JOBS, { search: 'US Citizen' }).map((j) => j.id)).toEqual([
      'job-wb-2',
    ]);
    expect(filterAndSortJobs(WORKBOOK_JOBS, { search: 'General Board' }).map((j) => j.id)).toEqual([
      'job-wb-2',
    ]);
  });
});

describe('JobCard workbook metadata', () => {
  it('renders Fit score, Bucket, Stage, sheetTag, eligibility, archived pill, and collapsible Action Note', () => {
    const highFit = WORKBOOK_JOBS[0]!;
    const { rerender } = render(
      <TooltipProvider>
        <JobCard
          job={highFit}
          members={MEMBERS}
          isHighlighted={false}
          onOpenDetail={() => {}}
          onTogglePin={() => {}}
          onToggleUpvote={() => {}}
          onUpdateStatus={() => {}}
        />
      </TooltipProvider>,
    );

    const fitPill = screen.getByText('Fit 9/10');
    expect(fitPill).toBeInTheDocument();
    expect(fitPill.className).toContain('text-signal-emerald');
    expect(screen.getByText('AI Infra')).toBeInTheDocument();
    expect(screen.getByText('Series B')).toBeInTheDocument();
    expect(screen.getByText('Systems Track')).toBeInTheDocument();
    expect(screen.getByText(/2026\/2027 grads/i)).toBeInTheDocument();
    expect(screen.getByText('Posted 2d ago · Rolling')).toBeInTheDocument();

    // Action Note starts collapsed and expands on click
    expect(
      screen.queryByText(/DM staff infra engineer about GPU scheduler project/i),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Action Note/i }));
    expect(
      screen.getByText(/DM staff infra engineer about GPU scheduler project/i),
    ).toBeInTheDocument();

    // Archived & mid-fit amber styling
    const midFitArchived = WORKBOOK_JOBS[1]!;
    rerender(
      <TooltipProvider>
        <JobCard
          job={midFitArchived}
          members={MEMBERS}
          isHighlighted={false}
          onOpenDetail={() => {}}
          onTogglePin={() => {}}
          onToggleUpvote={() => {}}
          onUpdateStatus={() => {}}
        />
      </TooltipProvider>,
    );

    const amberPill = screen.getByText('Fit 6.5/10');
    expect(amberPill.className).toContain('text-signal-amber');
    expect(screen.getByText('Archived in sheet')).toBeInTheDocument();
  });
});

describe('RadarBoardClient', () => {
  beforeAll(() => {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    Element.prototype.scrollIntoView = vi.fn();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParams = new URLSearchParams();
  });

  it('renders EmptyState when squad has no radar companies', () => {
    render(
      <RadarBoardClient
        squad={SQUAD}
        currentUserId="user-1"
        currentUserRole="owner"
        members={[{ userId: 'user-1', role: 'owner', displayName: 'Alex Chen', avatarUrl: null }]}
        initialItems={[]}
      />,
    );

    expect(screen.getByText('No radar companies yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add First Company/i })).toBeInTheDocument();
  });

  it('filters by outreach status tabs and search', async () => {
    render(
      <RadarBoardClient
        squad={SQUAD}
        currentUserId="user-1"
        currentUserRole="owner"
        members={[{ userId: 'user-1', role: 'owner', displayName: 'Alex Chen', avatarUrl: null }]}
        initialItems={RADAR_ITEMS}
      />,
    );

    expect(screen.getByText('Modal')).toBeInTheDocument();
    expect(screen.getByText('Linear')).toBeInTheDocument();

    activateTab(screen.getByRole('tab', { name: 'Contacted' }));
    await waitFor(() => {
      expect(screen.queryByText('Modal')).not.toBeInTheDocument();
    });
    expect(screen.getByText('Linear')).toBeInTheDocument();

    activateTab(screen.getByRole('tab', { name: 'All' }));
    const searchInput = screen.getByLabelText('Search radar companies');
    fireEvent.change(searchInput, { target: { value: 'serverless GPU' } });
    expect(screen.getByText('Modal')).toBeInTheDocument();
    expect(screen.queryByText('Linear')).not.toBeInTheDocument();
  });

  it('opens Promote to Job Board dialog and submits promoteRadarToJob', async () => {
    mockPromoteRadarToJob.mockResolvedValue({
      ok: true,
      data: {
        job: { id: 'job-promoted-1', company: 'Modal', title: 'Backend Intern' },
        radar: RADAR_ITEMS[0],
      },
    });

    render(
      <RadarBoardClient
        squad={SQUAD}
        currentUserId="user-1"
        currentUserRole="owner"
        members={[{ userId: 'user-1', role: 'owner', displayName: 'Alex Chen', avatarUrl: null }]}
        initialItems={[RADAR_ITEMS[0]!]}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Promote to Job Board/i }));
    expect(screen.getByText('Promote Modal to Job Board')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Role Title/i), {
      target: { value: 'Backend Intern' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create Job Opportunity/i }));

    await waitFor(() => {
      expect(mockPromoteRadarToJob).toHaveBeenCalledWith({
        squadId: SQUAD.id,
        radarId: 'radar-1',
        title: 'Backend Intern',
        url: 'https://modal.com/careers',
        location: '',
        workMode: 'Remote',
      });
    });
  });
});

describe('CommandPalette G W chord & Radar Pulse formatting', () => {
  beforeAll(() => {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    Element.prototype.scrollIntoView = vi.fn();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('navigates to /radar on G W chord and renders + Add Radar Company action', () => {
    render(<CommandPaletteHarness initialOpen={false} />);

    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 'w' });
    expect(mockPush).toHaveBeenCalledWith(`/s/${SQUAD.id}/radar`);

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(screen.getByText('+ Add Radar Company')).toBeInTheDocument();
    expect(screen.getByText('Company Radar')).toBeInTheDocument();
  });

  it('derives radar activeSection and formats radar/workbook activity events', () => {
    expect(deriveActiveSection(`/s/${SQUAD.id}/radar`)).toBe('radar');

    expect(
      formatActivitySummary({
        event_type: 'RADAR_ADDED',
        metadata: { startup: 'Modal' },
      }),
    ).toBe('added Modal to Company Radar');

    expect(
      formatActivitySummary({
        event_type: 'RADAR_UPDATED',
        metadata: { startup: 'Modal', status: 'Contacted' },
      }),
    ).toBe('updated Modal radar status to Contacted');

    expect(
      formatActivitySummary({
        event_type: 'WORKBOOK_SYNCED',
        metadata: { insertedCount: 4, updatedCount: 2 },
      }),
    ).toBe('synced workbook (4 added, 2 updated)');

    expect(
      resolveActivityTargetPath(SQUAD.id, {
        entity_type: 'company_radar',
        entity_id: 'radar-1',
        metadata: {},
      }),
    ).toBe(`/s/${SQUAD.id}/radar?radar=radar-1`);

    expect(
      resolveActivityTargetPath(SQUAD.id, {
        entity_type: 'workbook',
        entity_id: 'wb-1',
        metadata: {},
      }),
    ).toBe(`/s/${SQUAD.id}/settings`);
  });
});
