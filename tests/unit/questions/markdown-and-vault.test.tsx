import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CoverageMeter } from '@/components/questions/CoverageMeter';
import { MarkdownViewer } from '@/components/questions/MarkdownViewer';
import { QuestionVaultClient } from '@/components/questions/QuestionVaultClient';
import {
  buildCommentTree,
  calculateSquadCoverage,
  filterQuestions,
  type QuestionAuthorProfile,
  type QuestionWithDetails,
} from '@/components/questions/question-utils';
import type { QuestionComment } from '@/types/domain';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => '/s/22222222-2222-4222-8222-222222222201/questions',
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/lib/actions/questions', () => ({
  createQuestionAction: vi.fn().mockResolvedValue({ ok: true }),
  updateQuestionAction: vi.fn().mockResolvedValue({ ok: true }),
  deleteQuestionAction: vi.fn().mockResolvedValue({ ok: true }),
  upsertQuestionProgressAction: vi.fn().mockResolvedValue({ ok: true }),
  createQuestionCommentAction: vi.fn().mockResolvedValue({ ok: true }),
  deleteQuestionCommentAction: vi.fn().mockResolvedValue({ ok: true }),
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

const SQUAD_ID = '22222222-2222-4222-8222-222222222201';
const USER_1 = '11111111-1111-4111-8111-111111111101';
const USER_2 = '11111111-1111-4111-8111-111111111102';

describe('MarkdownViewer XSS sanitization and syntax highlighting', () => {
  it('strips <script>, onerror handlers, and javascript: links while highlighting code blocks', () => {
    const maliciousMarkdown = [
      '# Safe Heading',
      '',
      '<script>window.__xss = true;</script>',
      '',
      '<img src="x" onerror="alert(1)" alt="bad" />',
      '',
      '[Evil Link](javascript:alert(1))',
      '',
      '```ts',
      'const dedupe = (id: string): boolean => true;',
      '```',
    ].join('\n');

    const { container } = render(<MarkdownViewer content={maliciousMarkdown} />);

    expect(screen.getByRole('heading', { name: 'Safe Heading' })).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();

    const img = container.querySelector('img');
    if (img) {
      expect(img.getAttribute('onerror')).toBeNull();
    }

    const link = screen.getByText('Evil Link').closest('a');
    expect(link).not.toBeNull();
    const href = link?.getAttribute('href') ?? '';
    expect(href.toLowerCase()).not.toContain('javascript:');

    const codeEl = container.querySelector('pre code');
    expect(codeEl).not.toBeNull();
    expect(codeEl?.className).toContain('hljs');
    expect(codeEl?.querySelector('.hljs-keyword')).not.toBeNull();
  });
});

describe('Squad Coverage Meter math and component', () => {
  it('computes squad coverage (>=1 SOLVED) and viewer coverage accurately', () => {
    const empty = calculateSquadCoverage([], USER_1);
    expect(empty).toEqual({
      totalQuestions: 0,
      squadSolvedCount: 0,
      viewerSolvedCount: 0,
      squadCoveragePct: 0,
      viewerCoveragePct: 0,
    });

    const items = [
      {
        progressByUser: [
          { user_id: USER_1, status: 'SOLVED' as const },
          { user_id: USER_2, status: 'NEED_REVIEW' as const },
        ],
      },
      {
        progressByUser: [{ user_id: USER_2, status: 'SOLVED' as const }],
      },
      {
        progressByUser: [{ user_id: USER_1, status: 'NEED_REVIEW' as const }],
      },
      {
        progressByUser: [],
      },
    ];

    const stats = calculateSquadCoverage(items, USER_1);
    expect(stats).toEqual({
      totalQuestions: 4,
      squadSolvedCount: 2,
      viewerSolvedCount: 1,
      squadCoveragePct: 50,
      viewerCoveragePct: 25,
    });

    render(<CoverageMeter coverage={stats} />);
    expect(screen.getByText(/2\/4 solved/)).toBeInTheDocument();
    expect(screen.getByText(/1\/4 solved/)).toBeInTheDocument();
    const progressbars = screen.getAllByRole('progressbar');
    expect(progressbars[0]).toHaveAttribute('aria-valuenow', '50');
    expect(progressbars[1]).toHaveAttribute('aria-valuenow', '25');
  });

  it('builds nested comment trees via parent_comment_id', () => {
    const profiles = new Map<string, QuestionAuthorProfile>([
      [USER_1, { id: USER_1, display_name: 'Alex Chen', avatar_url: null }],
      [USER_2, { id: USER_2, display_name: 'Maya Patel', avatar_url: null }],
    ]);

    const comments: QuestionComment[] = [
      {
        id: 'c1',
        squad_id: SQUAD_ID,
        question_id: 'q1',
        parent_comment_id: null,
        author_id: USER_1,
        body: 'Top level comment',
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
      {
        id: 'c2',
        squad_id: SQUAD_ID,
        question_id: 'q1',
        parent_comment_id: 'c1',
        author_id: USER_2,
        body: 'Nested reply',
        created_at: '2026-01-01T01:00:00Z',
        updated_at: '2026-01-01T01:00:00Z',
      },
    ];

    const tree = buildCommentTree(comments, profiles);
    expect(tree).toHaveLength(1);
    expect(tree[0]?.replies).toHaveLength(1);
    expect(tree[0]?.replies[0]?.body).toBe('Nested reply');
    expect(tree[0]?.replies[0]?.author.display_name).toBe('Maya Patel');
  });
});

describe('QuestionVaultClient Blur-to-Reveal Practice Mode and filtering', () => {
  const sampleQuestions: QuestionWithDetails[] = [
    {
      id: '55555555-5555-4555-8555-555555555501',
      squad_id: SQUAD_ID,
      created_by: USER_1,
      title: 'Idempotent Payment Webhook Deduplicator',
      prompt_markdown: 'Design an at-most-once webhook processor.',
      company: 'Stripe',
      linked_job_id: null,
      round_type: 'System Design',
      difficulty: 'Medium',
      tags: ['PostgreSQL', 'Idempotency'],
      solution_markdown: 'Use a unique index on `(provider, event_id)` inside the transaction.',
      asked_at: '2026-02-01',
      external_key: null,
      source_tab: null,
      last_synced_hash: null,
      created_at: '2026-02-01T10:00:00Z',
      updated_at: '2026-02-01T10:00:00Z',
      author: { id: USER_1, display_name: 'Alex Chen', avatar_url: null },
      linkedJob: null,
      progressByUser: [
        {
          id: 'p1',
          squad_id: SQUAD_ID,
          question_id: '55555555-5555-4555-8555-555555555501',
          user_id: USER_1,
          status: 'SOLVED',
          is_bookmarked: true,
          updated_at: '2026-02-01T12:00:00Z',
        },
      ],
      viewerProgress: {
        id: 'p1',
        squad_id: SQUAD_ID,
        question_id: '55555555-5555-4555-8555-555555555501',
        user_id: USER_1,
        status: 'SOLVED',
        is_bookmarked: true,
        updated_at: '2026-02-01T12:00:00Z',
      },
      solvedCount: 1,
      commentCount: 0,
      comments: [],
    },
    {
      id: '55555555-5555-4555-8555-555555555502',
      squad_id: SQUAD_ID,
      created_by: USER_2,
      title: 'Parallel Courses with Cooldown',
      prompt_markdown: 'Compute minimum completion time.',
      company: 'Anthropic',
      linked_job_id: null,
      round_type: 'Technical',
      difficulty: 'Hard',
      tags: ['Graphs', 'DP'],
      solution_markdown: 'Run topological sort with longest-path DP.',
      asked_at: '2026-02-02',
      external_key: null,
      source_tab: null,
      last_synced_hash: null,
      created_at: '2026-02-02T10:00:00Z',
      updated_at: '2026-02-02T10:00:00Z',
      author: { id: USER_2, display_name: 'Maya Patel', avatar_url: null },
      linkedJob: null,
      progressByUser: [],
      viewerProgress: null,
      solvedCount: 0,
      commentCount: 0,
      comments: [],
    },
  ];

  it('blurs solutions in Practice Mode until Reveal Approach is clicked and filters by search', async () => {
    render(
      <QuestionVaultClient
        squadId={SQUAD_ID}
        viewerUserId={USER_1}
        isSquadOwner={true}
        questions={sampleQuestions}
        jobs={[]}
        members={[
          { id: USER_1, display_name: 'Alex Chen', avatar_url: null },
          { id: USER_2, display_name: 'Maya Patel', avatar_url: null },
        ]}
      />,
    );

    // Coverage meter displays 1/2 solved
    expect(screen.getAllByText(/1\/2 solved/).length).toBeGreaterThanOrEqual(1);

    const preview1 = screen.getByTestId(
      'solution-preview-55555555-5555-4555-8555-555555555501',
    );
    expect(preview1.className).toContain('blur-md');
    expect(preview1).toHaveAttribute('aria-hidden', 'true');

    const revealButtons = screen.getAllByRole('button', { name: /Reveal Approach/i });
    fireEvent.click(revealButtons[0]!);

    expect(preview1.className).not.toContain('blur-md');
    expect(preview1).toHaveAttribute('aria-hidden', 'false');

    // Second card remains blurred
    const preview2 = screen.getByTestId(
      'solution-preview-55555555-5555-4555-8555-555555555502',
    );
    expect(preview2.className).toContain('blur-md');

    // Turning Practice Mode OFF reveals all
    const practiceBtn = screen.getByRole('button', { name: /Practice Mode: ON/i });
    fireEvent.click(practiceBtn);
    expect(preview2.className).not.toContain('blur-md');

    // Search filter narrows results
    const searchInput = screen.getByLabelText('Search questions');
    fireEvent.change(searchInput, { target: { value: 'Anthropic' } });
    await waitFor(() => {
      expect(
        screen.queryByText('Idempotent Payment Webhook Deduplicator'),
      ).not.toBeInTheDocument();
      expect(screen.getByText('Parallel Courses with Cooldown')).toBeInTheDocument();
    });
  });

  it('filters questions by company, round, difficulty, tag, and progress status', () => {
    const baseFilters = {
      search: '',
      company: 'ALL',
      roundType: 'ALL' as const,
      difficulty: 'ALL' as const,
      tag: 'ALL',
      linkedJobId: 'ALL',
      progressFilter: 'ALL' as const,
    };

    expect(filterQuestions(sampleQuestions, { ...baseFilters, company: 'Stripe' })).toHaveLength(1);
    expect(
      filterQuestions(sampleQuestions, { ...baseFilters, roundType: 'Technical' }),
    ).toHaveLength(1);
    expect(filterQuestions(sampleQuestions, { ...baseFilters, difficulty: 'Hard' })).toHaveLength(
      1,
    );
    expect(filterQuestions(sampleQuestions, { ...baseFilters, tag: 'DP' })).toHaveLength(1);
    expect(
      filterQuestions(sampleQuestions, { ...baseFilters, progressFilter: 'BOOKMARKED' }),
    ).toHaveLength(1);
    expect(
      filterQuestions(sampleQuestions, { ...baseFilters, progressFilter: 'UNSEEN' }),
    ).toHaveLength(1);
  });

  it('renders EmptyState when vault has no questions', () => {
    render(
      <QuestionVaultClient
        squadId={SQUAD_ID}
        viewerUserId={USER_1}
        isSquadOwner={true}
        questions={[]}
        jobs={[]}
        members={[{ id: USER_1, display_name: 'Alex Chen', avatar_url: null }]}
      />,
    );

    expect(screen.getByText(/No interview questions in the vault yet/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Post First Question/i })).toBeInTheDocument();
  });
});
