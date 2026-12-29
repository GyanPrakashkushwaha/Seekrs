import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ExternalStatsPanel } from '@/components/roster/ExternalStatsPanel';
import { ResumeLabPane } from '@/components/roster/ResumeLabPane';
import { RosterClient } from '@/components/roster/RosterClient';
import {
  createResumeCommentAction,
  updateResumeCommentStatusAction,
} from '@/lib/actions/resumes';
import type { RosterMemberData } from '@/lib/queries/roster';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => '/s/22222222-2222-4222-8222-222222222201/roster',
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => {
    const channelObj = {
      on: () => channelObj,
      subscribe: () => channelObj,
    };
    return {
      channel: () => channelObj,
      removeChannel: vi.fn().mockResolvedValue('ok'),
    };
  },
}));

vi.mock('@/lib/actions/resumes', () => ({
  createResumeCommentAction: vi.fn().mockResolvedValue({ ok: true }),
  updateResumeCommentStatusAction: vi.fn().mockResolvedValue({ ok: true }),
  deleteResumeCommentAction: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock('@/lib/actions/profiles', () => ({
  updateProfileAction: vi.fn().mockResolvedValue({ ok: true }),
}));

const SQUAD_ID = '22222222-2222-4222-8222-222222222201';
const OWNER_ID = '11111111-1111-4111-8111-111111111101';
const PEER_ID = '11111111-1111-4111-8111-111111111102';

function makeMember(overrides?: Partial<RosterMemberData>): RosterMemberData {
  return {
    id: 'mem-1',
    squad_id: SQUAD_ID,
    user_id: OWNER_ID,
    role: 'owner',
    resume_path: `${SQUAD_ID}/${OWNER_ID}/alex-chen-resume.pdf`,
    resume_file_name: 'alex-chen-resume.pdf',
    resume_size_bytes: 20480,
    resume_updated_at: '2026-05-01T10:00:00Z',
    joined_at: '2026-04-20T10:00:00Z',
    profile: {
      id: OWNER_ID,
      display_name: 'Alex Chen',
      avatar_url: null,
      bio: 'Systems SWE',
      target_roles: ['Backend SWE'],
      graduation_window: 'May 2026',
      timezone: 'America/Los_Angeles',
      github_url: 'https://github.com/alexchen-dev',
      linkedin_url: null,
      leetcode_url: 'https://leetcode.com/u/alexchen',
      portfolio_url: null,
      other_url: null,
    },
    stats: {},
    comments: [
      {
        id: '77777777-7777-4777-8777-777777777701',
        squad_id: SQUAD_ID,
        target_user_id: OWNER_ID,
        author_id: PEER_ID,
        anchor_section: 'Experience',
        page_number: 1,
        body: 'Quantify p99 latency improvement on the Raft bullet.',
        status: 'OPEN',
        resolved_by: null,
        resolved_at: null,
        created_at: '2026-05-01T11:00:00Z',
        updated_at: '2026-05-01T11:00:00Z',
        author: { id: PEER_ID, display_name: 'Maya Patel', avatar_url: null },
        resolver: null,
      },
      {
        id: '77777777-7777-4777-8777-777777777702',
        squad_id: SQUAD_ID,
        target_user_id: OWNER_ID,
        author_id: PEER_ID,
        anchor_section: 'Skills',
        page_number: 1,
        body: 'Move PostgreSQL higher in backend stack.',
        status: 'RESOLVED',
        resolved_by: OWNER_ID,
        resolved_at: '2026-05-01T12:00:00Z',
        created_at: '2026-05-01T10:30:00Z',
        updated_at: '2026-05-01T12:00:00Z',
        author: { id: PEER_ID, display_name: 'Maya Patel', avatar_url: null },
        resolver: { id: OWNER_ID, display_name: 'Alex Chen' },
      },
    ],
    openCommentsCount: 1,
    resolvedCommentsCount: 1,
    ...overrides,
  };
}

describe('ResumeLabPane UI: iframe preview, fallback links, and Resolve/Reopen comments', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            ok: true,
            signedUrl: 'https://storage.example.local/signed/alex-chen-resume.pdf?token=abc',
            fileName: 'alex-chen-resume.pdf',
            sizeBytes: 20480,
            updatedAt: '2026-05-01T10:00:00Z',
            expiresInSeconds: 120,
          }),
          { status: 200 },
        ),
      ),
    );
  });

  it('loads signed URL into native iframe and renders fallback Open/Download links', async () => {
    render(
      <ResumeLabPane
        squadId={SQUAD_ID}
        viewerUserId={OWNER_ID}
        isSquadOwner={true}
        member={makeMember()}
        onMutated={vi.fn()}
      />,
    );

    const iframe = await screen.findByTitle('Resume PDF Preview');
    expect(iframe).toHaveAttribute(
      'src',
      'https://storage.example.local/signed/alex-chen-resume.pdf?token=abc',
    );
    expect(screen.getByRole('link', { name: /Open in New Tab/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Download PDF/i })).toBeInTheDocument();
  });

  it('supports Resolve, Reopen, status filtering, and adding anchored comments', async () => {
    const onMutated = vi.fn();
    render(
      <ResumeLabPane
        squadId={SQUAD_ID}
        viewerUserId={OWNER_ID}
        isSquadOwner={true}
        member={makeMember()}
        onMutated={onMutated}
      />,
    );

    expect(
      screen.getByText('Quantify p99 latency improvement on the Raft bullet.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Move PostgreSQL higher in backend stack.')).toBeInTheDocument();

    // Filter to Open only
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(
      screen.getByText('Quantify p99 latency improvement on the Raft bullet.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Move PostgreSQL higher in backend stack.'),
    ).not.toBeInTheDocument();

    // Click Resolve on open comment
    fireEvent.click(screen.getByRole('button', { name: /^Resolve$/i }));
    await waitFor(() => {
      expect(updateResumeCommentStatusAction).toHaveBeenCalledWith({
        squadId: SQUAD_ID,
        commentId: '77777777-7777-4777-8777-777777777701',
        status: 'RESOLVED',
      });
    });

    // Switch to Resolved tab and click Reopen
    fireEvent.click(screen.getByRole('button', { name: 'Resolved' }));
    fireEvent.click(screen.getByRole('button', { name: /Reopen/i }));
    await waitFor(() => {
      expect(updateResumeCommentStatusAction).toHaveBeenCalledWith({
        squadId: SQUAD_ID,
        commentId: '77777777-7777-4777-8777-777777777702',
        status: 'OPEN',
      });
    });

    // Submit new anchored comment
    const textarea = screen.getByLabelText('Resume feedback comment');
    fireEvent.change(textarea, { target: { value: 'Add benchmark throughput numbers.' } });
    fireEvent.click(screen.getByRole('button', { name: /Add Anchored Comment/i }));

    await waitFor(() => {
      expect(createResumeCommentAction).toHaveBeenCalledWith({
        squadId: SQUAD_ID,
        targetUserId: OWNER_ID,
        anchorSection: 'Experience',
        pageNumber: 1,
        body: 'Add benchmark throughput numbers.',
      });
    });
  });

  it('shows EmptyState when member has no resume uploaded yet', () => {
    render(
      <ResumeLabPane
        squadId={SQUAD_ID}
        viewerUserId={PEER_ID}
        isSquadOwner={false}
        member={makeMember({
          resume_path: null,
          resume_file_name: null,
          resume_size_bytes: null,
          resume_updated_at: null,
        })}
        onMutated={vi.fn()}
      />,
    );

    expect(
      screen.getByText(/Alex Chen hasn't uploaded a resume yet/i),
    ).toBeInTheDocument();
  });
});

describe('RosterClient & ExternalStatsPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('switches selected squad member and renders safe profile links only', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            ok: true,
            signedUrl: 'https://storage.example.local/signed/alex.pdf',
            fileName: 'alex-chen-resume.pdf',
            sizeBytes: 20480,
            updatedAt: '2026-05-01T10:00:00Z',
            expiresInSeconds: 120,
          }),
          { status: 200 },
        ),
      ),
    );

    const alex = makeMember();
    const maya = makeMember({
      id: 'mem-2',
      user_id: PEER_ID,
      role: 'member',
      resume_path: null,
      resume_file_name: null,
      resume_size_bytes: null,
      resume_updated_at: null,
      comments: [],
      openCommentsCount: 0,
      resolvedCommentsCount: 0,
      profile: {
        id: PEER_ID,
        display_name: 'Maya Patel',
        avatar_url: null,
        bio: 'Product SWE',
        target_roles: ['Frontend SWE'],
        graduation_window: 'May 2026',
        timezone: 'America/New_York',
        github_url: 'https://github.com/mayapatel-eng',
        linkedin_url: 'https://linkedin.com/in/mayapatel-eng',
        leetcode_url: null,
        portfolio_url: null,
        other_url: 'javascript:alert(1)',
      },
    });

    render(
      <RosterClient
        squadId={SQUAD_ID}
        viewerUserId={OWNER_ID}
        isSquadOwner={true}
        members={[alex, maya]}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Alex Chen' })).toBeInTheDocument();

    // Select Maya Patel card
    fireEvent.click(screen.getByRole('button', { name: /Maya Patel/i }));
    expect(screen.getByRole('heading', { name: 'Maya Patel' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /LinkedIn/i })).toHaveAttribute(
      'href',
      'https://linkedin.com/in/mayapatel-eng',
    );
    // Unsafe javascript: URL is filtered out by getSafeHttpHref
    expect(screen.queryByRole('link', { name: /Other/i })).not.toBeInTheDocument();
  });

  it('refreshes stats via /api/stats/refresh and displays rate-limit fallback badge', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            ok: true,
            cached: false,
            stale: true,
            providers: {
              github: {
                provider: 'github',
                username: 'alexchen-dev',
                stats: { publicRepos: 34, followers: 182, topLanguages: ['Go'], recentStars: 415 },
                fetchStatus: 'rate_limited',
                errorMessage: 'GitHub API rate limit exceeded',
                fetchedAt: '2026-05-01T12:00:00Z',
                expiresAt: '2026-05-01T12:15:00Z',
                stale: true,
              },
            },
          }),
          { status: 200 },
        ),
      ),
    );

    const onRefreshed = vi.fn();
    render(
      <ExternalStatsPanel
        squadId={SQUAD_ID}
        userId={OWNER_ID}
        githubUrl="https://github.com/alexchen-dev"
        leetcodeUrl={null}
        initialStats={{}}
        onRefreshed={onRefreshed}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Refresh Stats/i }));

    await waitFor(() => {
      expect(screen.getByText('Rate-limited (fallback)')).toBeInTheDocument();
      expect(screen.getByText('34')).toBeInTheDocument();
      expect(onRefreshed).toHaveBeenCalledTimes(1);
    });
  });
});
