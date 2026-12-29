'use client';

import { useState, useTransition } from 'react';
import {
  Bookmark,
  Briefcase,
  Calendar,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  MessageSquare,
  Pencil,
  Reply,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { MarkdownViewer } from '@/components/questions/MarkdownViewer';
import type {
  QuestionAuthorProfile,
  QuestionCommentItem,
  QuestionWithDetails,
} from '@/components/questions/question-utils';
import {
  createQuestionCommentAction,
  deleteQuestionAction,
  deleteQuestionCommentAction,
  upsertQuestionProgressAction,
} from '@/lib/actions/questions';
import { cn } from '@/lib/utils';
import type { QuestionProgressStatus } from '@/types/domain';

export interface QuestionDetailSheetProps {
  question: QuestionWithDetails | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  squadId: string;
  viewerUserId: string;
  isSquadOwner: boolean;
  membersById: Map<string, QuestionAuthorProfile>;
  practiceMode: boolean;
  isSolutionRevealed: boolean;
  onToggleReveal: (questionId: string) => void;
  onEdit: (question: QuestionWithDetails) => void;
  onMutated: () => void;
}

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

function CommentNode({
  comment,
  depth,
  squadId,
  questionId,
  viewerUserId,
  isSquadOwner,
  onMutated,
}: {
  comment: QuestionCommentItem;
  depth: number;
  squadId: string;
  questionId: string;
  viewerUserId: string;
  isSquadOwner: boolean;
  onMutated: () => void;
}) {
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyBody, setReplyBody] = useState('');
  const [isPending, startTransition] = useTransition();

  const canDelete = comment.author_id === viewerUserId || isSquadOwner;

  function handleReplySubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!replyBody.trim()) return;
    startTransition(async () => {
      const res = await createQuestionCommentAction({
        squadId,
        questionId,
        parentCommentId: comment.id,
        body: replyBody,
      });
      if (!res.ok) {
        toast.error(res.error ?? 'Failed to post reply');
        return;
      }
      setReplyBody('');
      setReplyOpen(false);
      toast.success('Reply posted');
      onMutated();
    });
  }

  function handleDelete() {
    startTransition(async () => {
      const res = await deleteQuestionCommentAction({
        squadId,
        commentId: comment.id,
      });
      if (!res.ok) {
        toast.error(res.error ?? 'Failed to delete comment');
        return;
      }
      toast.success('Comment removed');
      onMutated();
    });
  }

  return (
    <div className={cn('space-y-2', depth > 0 && 'ml-5 border-l border-border pl-3')}>
      <div className="rounded-lg border border-border bg-secondary/40 p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Avatar className="h-6 w-6">
              <AvatarImage src={comment.author.avatar_url ?? undefined} alt={comment.author.display_name} />
              <AvatarFallback className="text-[10px]">
                {getInitials(comment.author.display_name)}
              </AvatarFallback>
            </Avatar>
            <span className="text-xs font-medium text-foreground">
              {comment.author.display_name}
            </span>
            <span className="font-telemetry text-[11px] text-muted-foreground">
              {new Date(comment.created_at).toLocaleDateString()}
            </span>
          </div>

          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-muted-foreground"
              onClick={() => setReplyOpen((prev) => !prev)}
            >
              <Reply className="mr-1 h-3 w-3" />
              Reply
            </Button>
            {canDelete ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
                disabled={isPending}
                onClick={handleDelete}
                aria-label="Delete comment"
              >
                <Trash2 className="h-3 w-3" />
              </Button>
            ) : null}
          </div>
        </div>

        <div className="mt-2">
          <MarkdownViewer content={comment.body} className="text-xs" />
        </div>

        {replyOpen ? (
          <form onSubmit={handleReplySubmit} className="mt-3 space-y-2">
            <Textarea
              rows={2}
              placeholder={`Reply to ${comment.author.display_name}...`}
              value={replyBody}
              onChange={(e) => setReplyBody(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setReplyOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isPending || !replyBody.trim()}>
                {isPending ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
                Post Reply
              </Button>
            </div>
          </form>
        ) : null}
      </div>

      {comment.replies.length > 0 ? (
        <div className="space-y-2">
          {comment.replies.map((reply) => (
            <CommentNode
              key={reply.id}
              comment={reply}
              depth={depth + 1}
              squadId={squadId}
              questionId={questionId}
              viewerUserId={viewerUserId}
              isSquadOwner={isSquadOwner}
              onMutated={onMutated}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function QuestionDetailSheet({
  question,
  open,
  onOpenChange,
  squadId,
  viewerUserId,
  isSquadOwner,
  membersById,
  practiceMode,
  isSolutionRevealed,
  onToggleReveal,
  onEdit,
  onMutated,
}: QuestionDetailSheetProps) {
  const [newComment, setNewComment] = useState('');
  const [prevQuestionId, setPrevQuestionId] = useState<string | null>(question?.id ?? null);
  const [isPending, startTransition] = useTransition();

  const currentQuestionId = question?.id ?? null;
  if (currentQuestionId !== prevQuestionId) {
    setPrevQuestionId(currentQuestionId);
    setNewComment('');
  }

  if (!question) return null;

  const currentStatus: QuestionProgressStatus = question.viewerProgress?.status ?? 'UNSEEN';
  const isBookmarked = question.viewerProgress?.is_bookmarked ?? false;
  const canEditOrDelete = question.created_by === viewerUserId || isSquadOwner;
  const blurred = practiceMode && !isSolutionRevealed;

  function handleProgressUpdate(nextStatus: QuestionProgressStatus, nextBookmarked: boolean) {
    if (!question) return;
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
      toast.success('Progress saved');
      onMutated();
    });
  }

  function handleDeleteQuestion() {
    if (!question) return;
    startTransition(async () => {
      const res = await deleteQuestionAction({ squadId, questionId: question.id });
      if (!res.ok) {
        toast.error(res.error ?? 'Failed to delete question');
        return;
      }
      toast.success('Question deleted');
      onOpenChange(false);
      onMutated();
    });
  }

  function handleAddComment(e: React.FormEvent) {
    e.preventDefault();
    if (!question || !newComment.trim()) return;
    startTransition(async () => {
      const res = await createQuestionCommentAction({
        squadId,
        questionId: question.id,
        parentCommentId: null,
        body: newComment,
      });
      if (!res.ok) {
        toast.error(res.error ?? 'Failed to add comment');
        return;
      }
      setNewComment('');
      toast.success('Comment posted');
      onMutated();
    });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader className="border-b border-border pb-4">
          <div className="flex flex-wrap items-center gap-2 pr-8">
            <Badge variant="outline">{question.company}</Badge>
            <Badge variant="secondary">{question.round_type}</Badge>
            <Badge
              variant="outline"
              className={cn(
                question.difficulty === 'Easy' && 'border-signal-emerald/50 text-signal-emerald',
                question.difficulty === 'Medium' && 'border-signal-amber/50 text-signal-amber',
                question.difficulty === 'Hard' && 'border-signal-rose/50 text-signal-rose',
              )}
            >
              {question.difficulty}
            </Badge>
            {question.asked_at ? (
              <span className="font-telemetry inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Calendar className="h-3 w-3" />
                {question.asked_at}
              </span>
            ) : null}
          </div>

          <SheetTitle className="mt-1 text-xl">{question.title}</SheetTitle>
          <SheetDescription className="flex flex-wrap items-center gap-3">
            <span>Posted by {question.author.display_name}</span>
            {question.linkedJob ? (
              <span className="inline-flex items-center gap-1 text-primary">
                <Briefcase className="h-3.5 w-3.5" />
                {question.linkedJob.company} — {question.linkedJob.title}
              </span>
            ) : null}
          </SheetDescription>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant={currentStatus === 'SOLVED' ? 'default' : 'outline'}
              disabled={isPending}
              onClick={() =>
                handleProgressUpdate(
                  currentStatus === 'SOLVED' ? 'UNSEEN' : 'SOLVED',
                  isBookmarked,
                )
              }
            >
              <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
              {currentStatus === 'SOLVED' ? 'Solved' : 'Mark Solved'}
            </Button>

            <Button
              type="button"
              size="sm"
              variant={currentStatus === 'NEED_REVIEW' ? 'secondary' : 'outline'}
              disabled={isPending}
              onClick={() =>
                handleProgressUpdate(
                  currentStatus === 'NEED_REVIEW' ? 'UNSEEN' : 'NEED_REVIEW',
                  isBookmarked,
                )
              }
            >
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
              Need Review
            </Button>

            <Button
              type="button"
              size="sm"
              variant={isBookmarked ? 'secondary' : 'outline'}
              disabled={isPending}
              onClick={() => handleProgressUpdate(currentStatus, !isBookmarked)}
            >
              <Bookmark
                className={cn('mr-1.5 h-3.5 w-3.5', isBookmarked && 'fill-current text-primary')}
              />
              {isBookmarked ? 'Bookmarked' : 'Bookmark'}
            </Button>

            {canEditOrDelete ? (
              <div className="ml-auto flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => onEdit(question)}
                >
                  <Pencil className="mr-1 h-3.5 w-3.5" />
                  Edit
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="text-destructive hover:text-destructive"
                  disabled={isPending}
                  onClick={handleDeleteQuestion}
                >
                  <Trash2 className="mr-1 h-3.5 w-3.5" />
                  Delete
                </Button>
              </div>
            ) : null}
          </div>
        </SheetHeader>

        <div className="space-y-6 p-4">
          {question.tags.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {question.tags.map((tag) => (
                <Badge key={tag} variant="outline" className="text-xs font-normal">
                  #{tag}
                </Badge>
              ))}
            </div>
          ) : null}

          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Prompt
            </h3>
            <div className="rounded-xl border border-border bg-card p-4">
              <MarkdownViewer content={question.prompt_markdown} />
            </div>
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Solution & Approach Notes
              </h3>
              {question.solution_markdown.trim() ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onToggleReveal(question.id)}
                >
                  {blurred ? (
                    <>
                      <Eye className="mr-1.5 h-3.5 w-3.5" />
                      Reveal Approach
                    </>
                  ) : (
                    <>
                      <EyeOff className="mr-1.5 h-3.5 w-3.5" />
                      Hide Approach
                    </>
                  )}
                </Button>
              ) : null}
            </div>

            {question.solution_markdown.trim() ? (
              <div className="relative overflow-hidden rounded-xl border border-border bg-card p-4">
                <div
                  className={cn(
                    'transition-all duration-200',
                    blurred && 'blur-md select-none pointer-events-none',
                  )}
                  aria-hidden={blurred}
                >
                  <MarkdownViewer content={question.solution_markdown} />
                </div>

                {blurred ? (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-background/40 p-4 text-center backdrop-blur-[2px]">
                    <p className="text-sm font-medium text-foreground">
                      Interview Practice Mode Active
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Try sketching your approach before revealing the squad solution.
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      className="mt-3"
                      onClick={() => onToggleReveal(question.id)}
                    >
                      <Eye className="mr-1.5 h-3.5 w-3.5" />
                      Reveal Approach
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-border p-4 text-xs text-muted-foreground">
                No solution notes added yet. Edit this question or discuss approaches below.
              </div>
            )}
          </section>

          {question.progressByUser.length > 0 ? (
            <section className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Squad Progress
              </h3>
              <div className="flex flex-wrap gap-2">
                {question.progressByUser.map((p) => {
                  const member = membersById.get(p.user_id);
                  return (
                    <div
                      key={p.id}
                      className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/50 px-2.5 py-1 text-xs"
                    >
                      <span className="font-medium">
                        {member?.display_name ?? 'Squad Member'}
                      </span>
                      <span
                        className={cn(
                          'font-telemetry text-[11px]',
                          p.status === 'SOLVED' && 'text-signal-emerald',
                          p.status === 'NEED_REVIEW' && 'text-signal-amber',
                          p.status === 'UNSEEN' && 'text-muted-foreground',
                        )}
                      >
                        {p.status}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          <Separator />

          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-muted-foreground" />
              <h3 className="text-sm font-semibold text-foreground">
                Threaded Discussion ({question.commentCount})
              </h3>
            </div>

            <form onSubmit={handleAddComment} className="space-y-2">
              <Textarea
                rows={3}
                placeholder="Share edge cases, time/space trade-offs, or alternative approaches (Markdown supported)..."
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
              />
              <div className="flex justify-end">
                <Button type="submit" size="sm" disabled={isPending || !newComment.trim()}>
                  {isPending ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                  Post Comment
                </Button>
              </div>
            </form>

            {question.comments.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No discussion comments yet. Start a thread!
              </p>
            ) : (
              <div className="space-y-3">
                {question.comments.map((comment) => (
                  <CommentNode
                    key={comment.id}
                    comment={comment}
                    depth={0}
                    squadId={squadId}
                    questionId={question.id}
                    viewerUserId={viewerUserId}
                    isSquadOwner={isSquadOwner}
                    onMutated={onMutated}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
