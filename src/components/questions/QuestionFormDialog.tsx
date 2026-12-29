'use client';

import { useState, useTransition } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { MarkdownViewer } from '@/components/questions/MarkdownViewer';
import type {
  QuestionLinkedJob,
  QuestionWithDetails,
} from '@/components/questions/question-utils';
import { createQuestionAction, updateQuestionAction } from '@/lib/actions/questions';
import { DIFFICULTIES, ROUND_TYPES } from '@/lib/validators/question';
import type { QuestionDifficulty, QuestionRoundType } from '@/types/domain';

export interface QuestionFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  squadId: string;
  jobs: QuestionLinkedJob[];
  initialQuestion?: QuestionWithDetails | null;
  onSaved?: () => void;
}

function QuestionFormBody({
  squadId,
  jobs,
  initialQuestion = null,
  onOpenChange,
  onSaved,
}: Omit<QuestionFormDialogProps, 'open'>) {
  const isEditing = Boolean(initialQuestion);
  const [isPending, startTransition] = useTransition();

  const [title, setTitle] = useState(initialQuestion?.title ?? '');
  const [company, setCompany] = useState(initialQuestion?.company ?? '');
  const [roundType, setRoundType] = useState<QuestionRoundType>(
    initialQuestion?.round_type ?? 'Technical',
  );
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>(
    initialQuestion?.difficulty ?? 'Medium',
  );
  const [linkedJobId, setLinkedJobId] = useState<string>(
    initialQuestion?.linked_job_id ?? 'NONE',
  );
  const [tagsText, setTagsText] = useState(initialQuestion?.tags.join(', ') ?? '');
  const [askedAt, setAskedAt] = useState(initialQuestion?.asked_at ?? '');
  const [promptMarkdown, setPromptMarkdown] = useState(
    initialQuestion?.prompt_markdown ?? '',
  );
  const [solutionMarkdown, setSolutionMarkdown] = useState(
    initialQuestion?.solution_markdown ?? '',
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMessage(null);

    const parsedTags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    startTransition(async () => {
      const payload = {
        squadId,
        title,
        company,
        roundType,
        difficulty,
        linkedJobId: linkedJobId === 'NONE' ? null : linkedJobId,
        tags: parsedTags,
        askedAt: askedAt.trim() ? askedAt.trim() : null,
        promptMarkdown,
        solutionMarkdown,
      };

      const res =
        isEditing && initialQuestion
          ? await updateQuestionAction({ ...payload, questionId: initialQuestion.id })
          : await createQuestionAction(payload);

      if (!res.ok) {
        setErrorMessage(res.error ?? 'Unable to save question.');
        return;
      }

      toast.success(isEditing ? 'Question updated' : 'Question added to vault');
      onOpenChange(false);
      onSaved?.();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {errorMessage ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {errorMessage}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="question-title">Question Title *</Label>
          <Input
            id="question-title"
            required
            placeholder="e.g., Idempotent Payment Webhook Deduplicator"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="question-company">Company *</Label>
          <Input
            id="question-company"
            required
            placeholder="e.g., Stripe"
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            maxLength={120}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="question-asked-at">Date Encountered</Label>
          <Input
            id="question-asked-at"
            type="date"
            value={askedAt}
            onChange={(e) => setAskedAt(e.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label>Round Type *</Label>
          <Select
            value={roundType}
            onValueChange={(v) => setRoundType(v as QuestionRoundType)}
          >
            <SelectTrigger className="w-full" aria-label="Round Type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ROUND_TYPES.map((rt) => (
                <SelectItem key={rt} value={rt}>
                  {rt}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label>Difficulty *</Label>
          <Select
            value={difficulty}
            onValueChange={(v) => setDifficulty(v as QuestionDifficulty)}
          >
            <SelectTrigger className="w-full" aria-label="Difficulty">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DIFFICULTIES.map((diff) => (
                <SelectItem key={diff} value={diff}>
                  {diff}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label>Linked Job Opportunity</Label>
          <Select value={linkedJobId} onValueChange={setLinkedJobId}>
            <SelectTrigger className="w-full" aria-label="Linked Job">
              <SelectValue placeholder="None" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="NONE">None</SelectItem>
              {jobs.map((job) => (
                <SelectItem key={job.id} value={job.id}>
                  {job.company} — {job.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="question-tags">Tags (comma-separated)</Label>
          <Input
            id="question-tags"
            placeholder="Graphs, DP, Concurrency, SQL"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="question-prompt">Prompt (Markdown) *</Label>
        <Tabs defaultValue="write" className="w-full">
          <TabsList className="h-8">
            <TabsTrigger value="write" className="text-xs">
              Write
            </TabsTrigger>
            <TabsTrigger value="preview" className="text-xs">
              Preview
            </TabsTrigger>
          </TabsList>
          <TabsContent value="write">
            <Textarea
              id="question-prompt"
              required
              rows={5}
              placeholder="Describe the problem statement, constraints, and follow-up questions in Markdown..."
              value={promptMarkdown}
              onChange={(e) => setPromptMarkdown(e.target.value)}
            />
          </TabsContent>
          <TabsContent value="preview">
            <div className="min-h-[120px] rounded-md border border-border bg-secondary/40 p-3">
              {promptMarkdown.trim() ? (
                <MarkdownViewer content={promptMarkdown} />
              ) : (
                <p className="text-xs text-muted-foreground">Nothing to preview yet.</p>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="question-solution">Solution / Approach Notes (Markdown)</Label>
        <Tabs defaultValue="write" className="w-full">
          <TabsList className="h-8">
            <TabsTrigger value="write" className="text-xs">
              Write
            </TabsTrigger>
            <TabsTrigger value="preview" className="text-xs">
              Preview
            </TabsTrigger>
          </TabsList>
          <TabsContent value="write">
            <Textarea
              id="question-solution"
              rows={6}
              placeholder="Share complexity analysis, code snippet (```python ... ```), or STAR outline..."
              value={solutionMarkdown}
              onChange={(e) => setSolutionMarkdown(e.target.value)}
            />
          </TabsContent>
          <TabsContent value="preview">
            <div className="min-h-[130px] rounded-md border border-border bg-secondary/40 p-3">
              {solutionMarkdown.trim() ? (
                <MarkdownViewer content={solutionMarkdown} />
              ) : (
                <p className="text-xs text-muted-foreground">No approach notes added yet.</p>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </div>

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={() => onOpenChange(false)}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          {isEditing ? 'Save Changes' : 'Post Question'}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function QuestionFormDialog({
  open,
  onOpenChange,
  squadId,
  jobs,
  initialQuestion = null,
  onSaved,
}: QuestionFormDialogProps) {
  const isEditing = Boolean(initialQuestion);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {isEditing ? 'Edit Interview Question' : 'Post Interview Question'}
          </DialogTitle>
          <DialogDescription>
            Capture prompts, company context, tags, and approach notes for your squad vault.
          </DialogDescription>
        </DialogHeader>

        {open ? (
          <QuestionFormBody
            key={initialQuestion?.id ?? 'new'}
            squadId={squadId}
            jobs={jobs}
            initialQuestion={initialQuestion}
            onOpenChange={onOpenChange}
            onSaved={onSaved}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
