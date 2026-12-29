import type {
  InterviewQuestion,
  QuestionComment,
  QuestionDifficulty,
  QuestionProgress,
  QuestionProgressStatus,
  QuestionRoundType,
  WorkMode,
} from '@/types/domain';

export interface QuestionLinkedJob {
  id: string;
  company: string;
  title: string;
  work_mode: WorkMode;
}

export interface QuestionAuthorProfile {
  id: string;
  display_name: string;
  avatar_url: string | null;
}

export interface QuestionCommentItem extends QuestionComment {
  author: QuestionAuthorProfile;
  replies: QuestionCommentItem[];
}

export interface QuestionWithDetails extends InterviewQuestion {
  author: QuestionAuthorProfile;
  linkedJob: QuestionLinkedJob | null;
  progressByUser: QuestionProgress[];
  viewerProgress: QuestionProgress | null;
  solvedCount: number;
  commentCount: number;
  comments: QuestionCommentItem[];
}

export interface SquadCoverageStats {
  totalQuestions: number;
  squadSolvedCount: number;
  viewerSolvedCount: number;
  squadCoveragePct: number;
  viewerCoveragePct: number;
}

export interface QuestionFilterState {
  search: string;
  company: string;
  roundType: QuestionRoundType | 'ALL';
  difficulty: QuestionDifficulty | 'ALL';
  tag: string;
  linkedJobId: string;
  progressFilter: 'ALL' | 'BOOKMARKED' | QuestionProgressStatus;
}

export function calculateSquadCoverage(
  questions: Array<{
    progressByUser: Array<Pick<QuestionProgress, 'user_id' | 'status'>>;
  }>,
  viewerUserId: string,
): SquadCoverageStats {
  const totalQuestions = questions.length;
  if (totalQuestions === 0) {
    return {
      totalQuestions: 0,
      squadSolvedCount: 0,
      viewerSolvedCount: 0,
      squadCoveragePct: 0,
      viewerCoveragePct: 0,
    };
  }

  let squadSolvedCount = 0;
  let viewerSolvedCount = 0;

  for (const question of questions) {
    const hasAnySolved = question.progressByUser.some((p) => p.status === 'SOLVED');
    if (hasAnySolved) {
      squadSolvedCount += 1;
    }
    const viewerSolved = question.progressByUser.some(
      (p) => p.user_id === viewerUserId && p.status === 'SOLVED',
    );
    if (viewerSolved) {
      viewerSolvedCount += 1;
    }
  }

  return {
    totalQuestions,
    squadSolvedCount,
    viewerSolvedCount,
    squadCoveragePct: Math.round((squadSolvedCount / totalQuestions) * 100),
    viewerCoveragePct: Math.round((viewerSolvedCount / totalQuestions) * 100),
  };
}

export function buildCommentTree(
  comments: QuestionComment[],
  profilesById: Map<string, QuestionAuthorProfile>,
): QuestionCommentItem[] {
  const nodesById = new Map<string, QuestionCommentItem>();

  for (const comment of comments) {
    const author = profilesById.get(comment.author_id) ?? {
      id: comment.author_id,
      display_name: 'Squad Member',
      avatar_url: null,
    };
    nodesById.set(comment.id, {
      ...comment,
      author,
      replies: [],
    });
  }

  const roots: QuestionCommentItem[] = [];
  for (const comment of comments) {
    const node = nodesById.get(comment.id);
    if (!node) continue;

    if (comment.parent_comment_id) {
      const parent = nodesById.get(comment.parent_comment_id);
      if (parent) {
        parent.replies.push(node);
        continue;
      }
    }
    roots.push(node);
  }

  return roots;
}

export function filterQuestions(
  questions: QuestionWithDetails[],
  filters: QuestionFilterState,
): QuestionWithDetails[] {
  const needle = filters.search.trim().toLowerCase();

  return questions.filter((q) => {
    if (filters.company !== 'ALL' && q.company.toLowerCase() !== filters.company.toLowerCase()) {
      return false;
    }
    if (filters.roundType !== 'ALL' && q.round_type !== filters.roundType) {
      return false;
    }
    if (filters.difficulty !== 'ALL' && q.difficulty !== filters.difficulty) {
      return false;
    }
    if (
      filters.tag !== 'ALL' &&
      !q.tags.some((t) => t.toLowerCase() === filters.tag.toLowerCase())
    ) {
      return false;
    }
    if (filters.linkedJobId !== 'ALL') {
      if (filters.linkedJobId === 'NONE') {
        if (q.linked_job_id !== null) return false;
      } else if (q.linked_job_id !== filters.linkedJobId) {
        return false;
      }
    }
    if (filters.progressFilter !== 'ALL') {
      if (filters.progressFilter === 'BOOKMARKED') {
        if (!q.viewerProgress?.is_bookmarked) return false;
      } else {
        const viewerStatus: QuestionProgressStatus = q.viewerProgress?.status ?? 'UNSEEN';
        if (viewerStatus !== filters.progressFilter) return false;
      }
    }
    if (needle) {
      const haystack = [
        q.title,
        q.company,
        q.prompt_markdown,
        q.round_type,
        q.difficulty,
        ...q.tags,
        q.linkedJob?.title ?? '',
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(needle)) {
        return false;
      }
    }
    return true;
  });
}
