'use client';

import { useEffect, useMemo, useState, useTransition } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Bookmark,
  BookOpen,
  Briefcase,
  CheckCircle2,
  Eye,
  EyeOff,
  Filter,
  MessageSquare,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import { CoverageMeter } from '@/components/questions/CoverageMeter';
import { MarkdownViewer } from '@/components/questions/MarkdownViewer';
import { QuestionDetailSheet } from '@/components/questions/QuestionDetailSheet';
import { QuestionFormDialog } from '@/components/questions/QuestionFormDialog';
import {
  calculateSquadCoverage,
  filterQuestions,
  type QuestionAuthorProfile,
  type QuestionFilterState,
  type QuestionLinkedJob,
  type QuestionWithDetails,
} from '@/components/questions/question-utils';
import { EmptyState } from '@/components/shared/EmptyState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { upsertQuestionProgressAction } from '@/lib/actions/questions';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import { DIFFICULTIES, ROUND_TYPES } from '@/lib/validators/question';
import type { QuestionDifficulty, QuestionProgressStatus, QuestionRoundType } from '@/types/domain';

export interface QuestionVaultClientProps {
  squadId: string;
  viewerUserId: string;
  isSquadOwner: boolean;
  questions: QuestionWithDetails[];
  jobs: QuestionLinkedJob[];
  members: QuestionAuthorProfile[];
}

const DEFAULT_FILTERS: QuestionFilterState = {
  search: '',
  company: 'ALL',
  roundType: 'ALL',
  difficulty: 'ALL',
  tag: 'ALL',
  linkedJobId: 'ALL',
  progressFilter: 'ALL',
};

export function QuestionVaultClient({
  squadId,
  viewerUserId,
  isSquadOwner,
  questions,
  jobs,
  members,
}: QuestionVaultClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [, startTransition] = useTransition();

  const actionParam = searchParams.get('action');
  const qParam = searchParams.get('q');

  const [filters, setFilters] = useState<QuestionFilterState>(DEFAULT_FILTERS);
  const [practiceMode, setPracticeMode] = useState<boolean>(true);
  const [revealedIds, setRevealedIds] = useState<Set<string>>(() => new Set());
  const [formOpen, setFormOpen] = useState<boolean>(() => actionParam === 'new');
  const [editingQuestion, setEditingQuestion] = useState<QuestionWithDetails | null>(null);
  const [selectedQuestionId, setSelectedQuestionId] = useState<string | null>(() => qParam);
  const [prevSearchKey, setPrevSearchKey] = useState(`${actionParam ?? ''}|${qParam ?? ''}`);

  const currentSearchKey = `${actionParam ?? ''}|${qParam ?? ''}`;
  if (currentSearchKey !== prevSearchKey) {
    setPrevSearchKey(currentSearchKey);
    if (actionParam === 'new') {
      setEditingQuestion(null);
      setFormOpen(true);
    }
    if (qParam) {
      setSelectedQuestionId(qParam);
    }
  }

  const membersById = useMemo(
    () => new Map(members.map((m) => [m.id, m])),
    [members],
  );

  // Clear ?action=new from URL without full reload
  useEffect(() => {
    if (actionParam === 'new') {
      const next = new URLSearchParams(searchParams.toString());
      next.delete('action');
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    }
  }, [actionParam, searchParams, pathname, router]);

  // Realtime updates for squad question vault
  useEffect(() => {
    let supabase: ReturnType<typeof createClient> | null = null;
    try {
      supabase = createClient();
    } catch {
      return;
    }

    const channel = supabase
      .channel(`questions:${squadId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'interview_questions',
          filter: `squad_id=eq.${squadId}`,
        },
        () => router.refresh(),
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'question_progress',
          filter: `squad_id=eq.${squadId}`,
        },
        () => router.refresh(),
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'question_comments',
          filter: `squad_id=eq.${squadId}`,
        },
        () => router.refresh(),
      )
      .subscribe();

    return () => {
      if (supabase) {
        void supabase.removeChannel(channel);
      }
    };
  }, [squadId, router]);

  const companies = useMemo(
    () => Array.from(new Set(questions.map((q) => q.company))).sort((a, b) => a.localeCompare(b)),
    [questions],
  );

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const q of questions) {
      for (const t of q.tags) set.add(t);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [questions]);

  const coverage = useMemo(
    () => calculateSquadCoverage(questions, viewerUserId),
    [questions, viewerUserId],
  );

  const filteredQuestions = useMemo(
    () => filterQuestions(questions, filters),
    [questions, filters],
  );

  const selectedQuestion = useMemo(
    () => questions.find((q) => q.id === selectedQuestionId) ?? null,
    [questions, selectedQuestionId],
  );

  function toggleReveal(questionId: string) {
    if (!practiceMode) {
      setPracticeMode(true);
      setRevealedIds(new Set());
      return;
    }
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(questionId)) next.delete(questionId);
      else next.add(questionId);
      return next;
    });
  }

  function handleQuickProgress(
    question: QuestionWithDetails,
    nextStatus: QuestionProgressStatus,
    nextBookmarked: boolean,
  ) {
    startTransition(async () => {
      const res = await upsertQuestionProgressAction({
        squadId,
        questionId: question.id,
        status: nextStatus,
        isBookmarked: nextBookmarked,
      });
      if (!res.ok) {
        toast.error(res.error ?? 'Failed to update progress');
        return;
      }
      router.refresh();
    });
  }

  function handleOpenDetail(questionId: string) {
    setSelectedQuestionId(questionId);
    const next = new URLSearchParams(searchParams.toString());
    next.set('q', questionId);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  }

  function handleCloseDetail(open: boolean) {
    if (!open) {
      setSelectedQuestionId(null);
      if (searchParams.has('q')) {
        const next = new URLSearchParams(searchParams.toString());
        next.delete('q');
        const qs = next.toString();
        router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
      }
    }
  }

  const hasActiveFilters =
    filters.search !== '' ||
    filters.company !== 'ALL' ||
    filters.roundType !== 'ALL' ||
    filters.difficulty !== 'ALL' ||
    filters.tag !== 'ALL' ||
    filters.linkedJobId !== 'ALL' ||
    filters.progressFilter !== 'ALL';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Interview Question Vault
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Shared squad problem bank with Markdown snippets, Blur-to-Reveal practice mode, and
            threaded discussions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={practiceMode ? 'secondary' : 'outline'}
            size="sm"
            aria-pressed={practiceMode}
            onClick={() => {
              setPracticeMode((prev) => !prev);
              setRevealedIds(new Set());
            }}
          >
            {practiceMode ? (
              <>
                <EyeOff className="mr-1.5 h-4 w-4 text-primary" />
                Practice Mode: ON
              </>
            ) : (
              <>
                <Eye className="mr-1.5 h-4 w-4" />
                Practice Mode: OFF
              </>
            )}
          </Button>

          <Button
            type="button"
            size="sm"
            onClick={() => {
              setEditingQuestion(null);
              setFormOpen(true);
            }}
          >
            <Plus className="mr-1.5 h-4 w-4" />
            Add Question
          </Button>
        </div>
      </div>

      {/* Squad Coverage Meter */}
      <CoverageMeter coverage={coverage} />

      {/* Filter & Search Bar */}
      <div className="rounded-xl border border-border bg-card p-3.5">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              aria-label="Search questions"
              placeholder="Search title, company, tags, prompt..."
              className="pl-9"
              value={filters.search}
              onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
            />
          </div>

          <Select
            value={filters.company}
            onValueChange={(v) => setFilters((f) => ({ ...f, company: v }))}
          >
            <SelectTrigger className="w-full" aria-label="Filter by company">
              <SelectValue placeholder="Company" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Companies</SelectItem>
              {companies.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={filters.roundType}
            onValueChange={(v) =>
              setFilters((f) => ({ ...f, roundType: v as QuestionRoundType | 'ALL' }))
            }
          >
            <SelectTrigger className="w-full" aria-label="Filter by round">
              <SelectValue placeholder="Round" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Rounds</SelectItem>
              {ROUND_TYPES.map((rt) => (
                <SelectItem key={rt} value={rt}>
                  {rt}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={filters.difficulty}
            onValueChange={(v) =>
              setFilters((f) => ({ ...f, difficulty: v as QuestionDifficulty | 'ALL' }))
            }
          >
            <SelectTrigger className="w-full" aria-label="Filter by difficulty">
              <SelectValue placeholder="Difficulty" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Difficulties</SelectItem>
              {DIFFICULTIES.map((d) => (
                <SelectItem key={d} value={d}>
                  {d}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={filters.progressFilter}
            onValueChange={(v) =>
              setFilters((f) => ({
                ...f,
                progressFilter: v as QuestionFilterState['progressFilter'],
              }))
            }
          >
            <SelectTrigger className="w-full" aria-label="Filter by progress">
              <SelectValue placeholder="Progress" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Progress</SelectItem>
              <SelectItem value="SOLVED">My Solved</SelectItem>
              <SelectItem value="NEED_REVIEW">Need Review</SelectItem>
              <SelectItem value="UNSEEN">Unseen</SelectItem>
              <SelectItem value="BOOKMARKED">Bookmarked</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {(allTags.length > 0 || jobs.length > 0 || hasActiveFilters) ? (
          <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-border/70 pt-2.5">
            <Filter className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />

            {allTags.length > 0 ? (
              <Select
                value={filters.tag}
                onValueChange={(v) => setFilters((f) => ({ ...f, tag: v }))}
              >
                <SelectTrigger size="sm" aria-label="Filter by tag">
                  <SelectValue placeholder="Tag" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Tags</SelectItem>
                  {allTags.map((t) => (
                    <SelectItem key={t} value={t}>
                      #{t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}

            {jobs.length > 0 ? (
              <Select
                value={filters.linkedJobId}
                onValueChange={(v) => setFilters((f) => ({ ...f, linkedJobId: v }))}
              >
                <SelectTrigger size="sm" aria-label="Filter by linked job">
                  <SelectValue placeholder="Linked Job" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Linked Jobs</SelectItem>
                  <SelectItem value="NONE">Unlinked Only</SelectItem>
                  {jobs.map((j) => (
                    <SelectItem key={j.id} value={j.id}>
                      {j.company} — {j.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}

            {hasActiveFilters ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="ml-auto h-7 text-xs"
                onClick={() => setFilters(DEFAULT_FILTERS)}
              >
                Clear Filters
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Question Cards or Empty States */}
      {questions.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title="No interview questions in the vault yet"
          description="Post your first OA, Technical, System Design, or Behavioral question with Markdown notes so the whole squad can practice together."
          action={
            <Button
              type="button"
              onClick={() => {
                setEditingQuestion(null);
                setFormOpen(true);
              }}
            >
              <Plus className="mr-1.5 h-4 w-4" />
              Post First Question
            </Button>
          }
        />
      ) : filteredQuestions.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No questions match your current filters"
          description="Try clearing your search query or adjusting the company, round, difficulty, or tag filters."
          action={
            <Button type="button" variant="outline" onClick={() => setFilters(DEFAULT_FILTERS)}>
              Reset Filters
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filteredQuestions.map((question) => {
            const viewerStatus: QuestionProgressStatus =
              question.viewerProgress?.status ?? 'UNSEEN';
            const isBookmarked = question.viewerProgress?.is_bookmarked ?? false;
            const isRevealed = !practiceMode || revealedIds.has(question.id);
            const hasSolution = question.solution_markdown.trim().length > 0;

            return (
              <Card
                key={question.id}
                className="flex flex-col justify-between border-border bg-card transition-colors hover:border-primary/40"
              >
                <CardHeader className="space-y-2 pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline">{question.company}</Badge>
                      <Badge variant="secondary">{question.round_type}</Badge>
                      <Badge
                        variant="outline"
                        className={cn(
                          question.difficulty === 'Easy' &&
                            'border-signal-emerald/50 text-signal-emerald',
                          question.difficulty === 'Medium' &&
                            'border-signal-amber/50 text-signal-amber',
                          question.difficulty === 'Hard' &&
                            'border-signal-rose/50 text-signal-rose',
                        )}
                      >
                        {question.difficulty}
                      </Badge>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        handleQuickProgress(question, viewerStatus, !isBookmarked)
                      }
                      aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark question'}
                      className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                    >
                      <Bookmark
                        className={cn(
                          'h-4 w-4',
                          isBookmarked && 'fill-current text-primary',
                        )}
                      />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleOpenDetail(question.id)}
                    className="text-left"
                  >
                    <h2 className="text-base font-semibold tracking-tight text-foreground hover:text-primary">
                      {question.title}
                    </h2>
                  </button>

                  {question.linkedJob ? (
                    <p className="inline-flex items-center gap-1.5 text-xs text-primary">
                      <Briefcase className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {question.linkedJob.company} — {question.linkedJob.title}
                      </span>
                    </p>
                  ) : null}
                </CardHeader>

                <CardContent className="space-y-3 pb-3">
                  <div className="line-clamp-4 rounded-lg border border-border/70 bg-secondary/30 p-3">
                    <MarkdownViewer content={question.prompt_markdown} className="text-xs" />
                  </div>

                  {hasSolution ? (
                    <div className="rounded-lg border border-border bg-secondary/20 p-3">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                          <Sparkles className="h-3 w-3 text-primary" aria-hidden="true" />
                          Approach Notes
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 px-2 text-xs"
                          onClick={() => toggleReveal(question.id)}
                        >
                          {isRevealed ? (
                            <>
                              <EyeOff className="mr-1 h-3 w-3" />
                              Hide Approach
                            </>
                          ) : (
                            <>
                              <Eye className="mr-1 h-3 w-3" />
                              Reveal Approach
                            </>
                          )}
                        </Button>
                      </div>

                      <div
                        data-testid={`solution-preview-${question.id}`}
                        className={cn(
                          'max-h-36 overflow-hidden transition-all duration-200',
                          !isRevealed && 'blur-md select-none pointer-events-none',
                        )}
                        aria-hidden={!isRevealed}
                      >
                        <MarkdownViewer
                          content={question.solution_markdown}
                          className="text-xs"
                        />
                      </div>
                    </div>
                  ) : null}

                  {question.tags.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {question.tags.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => setFilters((f) => ({ ...f, tag }))}
                          className="rounded-md border border-border bg-secondary/50 px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                        >
                          #{tag}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </CardContent>

                <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant={viewerStatus === 'SOLVED' ? 'default' : 'outline'}
                      className="h-7 px-2.5 text-xs"
                      onClick={() =>
                        handleQuickProgress(
                          question,
                          viewerStatus === 'SOLVED' ? 'UNSEEN' : 'SOLVED',
                          isBookmarked,
                        )
                      }
                    >
                      <CheckCircle2 className="mr-1 h-3 w-3" />
                      {viewerStatus === 'SOLVED' ? 'Solved' : 'Solve'}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={viewerStatus === 'NEED_REVIEW' ? 'secondary' : 'outline'}
                      className="h-7 px-2.5 text-xs"
                      onClick={() =>
                        handleQuickProgress(
                          question,
                          viewerStatus === 'NEED_REVIEW' ? 'UNSEEN' : 'NEED_REVIEW',
                          isBookmarked,
                        )
                      }
                    >
                      <RotateCcw className="mr-1 h-3 w-3" />
                      Review
                    </Button>
                  </div>

                  <div className="flex items-center gap-3 text-xs text-muted-foreground">
                    <span className="font-telemetry">
                      {question.solvedCount} solved
                    </span>
                    <button
                      type="button"
                      onClick={() => handleOpenDetail(question.id)}
                      className="inline-flex items-center gap-1 hover:text-foreground"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      <span className="font-telemetry">{question.commentCount}</span>
                    </button>
                  </div>
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Question Dialog */}
      <QuestionFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        squadId={squadId}
        jobs={jobs}
        initialQuestion={editingQuestion}
        onSaved={() => router.refresh()}
      />

      {/* Question Detail Sheet */}
      <QuestionDetailSheet
        question={selectedQuestion}
        open={Boolean(selectedQuestion)}
        onOpenChange={handleCloseDetail}
        squadId={squadId}
        viewerUserId={viewerUserId}
        isSquadOwner={isSquadOwner}
        membersById={membersById}
        practiceMode={practiceMode}
        isSolutionRevealed={
          selectedQuestion ? !practiceMode || revealedIds.has(selectedQuestion.id) : false
        }
        onToggleReveal={toggleReveal}
        onEdit={(q) => {
          setSelectedQuestionId(null);
          setEditingQuestion(q);
          setFormOpen(true);
        }}
        onMutated={() => router.refresh()}
      />
    </div>
  );
}
