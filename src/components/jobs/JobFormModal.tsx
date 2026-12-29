'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Loader2,
  Plus,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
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
import { Textarea } from '@/components/ui/textarea';
import { WORK_MODES } from '@/lib/validators/job';
import {
  detectDuplicateJobs,
  type JobBoardItem,
} from '@/lib/deadline-radar';
import { createJob, updateJob } from '@/lib/actions/jobs';
import type {
  Job,
  ParseJobUrlResponse,
  ParsedJobResult,
  WorkMode,
} from '@/types/domain';

function isoToLocalDateTimeInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function localDateTimeInputToIso(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

export function JobFormModal({
  open,
  onOpenChange,
  squadId,
  existingJobs,
  initialJob,
  onSuccess,
  onInspectExisting,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  squadId: string;
  existingJobs: ReadonlyArray<JobBoardItem>;
  initialJob?: JobBoardItem | null;
  onSuccess: (job: Job, mode: 'create' | 'edit') => void;
  onInspectExisting: (jobId: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <JobFormModalBody
          key={initialJob?.id ?? 'new'}
          onOpenChange={onOpenChange}
          squadId={squadId}
          existingJobs={existingJobs}
          initialJob={initialJob}
          onSuccess={onSuccess}
          onInspectExisting={onInspectExisting}
        />
      ) : null}
    </Dialog>
  );
}

function JobFormModalBody({
  onOpenChange,
  squadId,
  existingJobs,
  initialJob,
  onSuccess,
  onInspectExisting,
}: {
  onOpenChange: (open: boolean) => void;
  squadId: string;
  existingJobs: ReadonlyArray<JobBoardItem>;
  initialJob?: JobBoardItem | null;
  onSuccess: (job: Job, mode: 'create' | 'edit') => void;
  onInspectExisting: (jobId: string) => void;
}) {
  const isEditing = Boolean(initialJob);

  const [url, setUrl] = useState(initialJob?.url ?? '');
  const [company, setCompany] = useState(initialJob?.company ?? '');
  const [title, setTitle] = useState(initialJob?.title ?? '');
  const [location, setLocation] = useState(initialJob?.location ?? '');
  const [workMode, setWorkMode] = useState<WorkMode>(initialJob?.workMode ?? 'Remote');
  const [compensation, setCompensation] = useState(initialJob?.compensation ?? '');
  const [deadlineInput, setDeadlineInput] = useState(
    isoToLocalDateTimeInput(initialJob?.deadlineAt),
  );
  const [notes, setNotes] = useState(initialJob?.notes ?? '');
  const [tags, setTags] = useState<string[]>(initialJob?.tags ?? []);
  const [tagDraft, setTagDraft] = useState('');

  const hasInitialWorkbookMeta = Boolean(
    initialJob?.bucket ||
      initialJob?.stage ||
      initialJob?.eligibility ||
      (typeof initialJob?.fitScore === 'number' && Number.isFinite(initialJob.fitScore)) ||
      initialJob?.sheetTag ||
      initialJob?.postedDeadlineRaw ||
      initialJob?.actionNote ||
      initialJob?.addedOn,
  );
  const [workbookSectionOpen, setWorkbookSectionOpen] = useState(hasInitialWorkbookMeta);
  const [bucket, setBucket] = useState(initialJob?.bucket ?? '');
  const [stage, setStage] = useState(initialJob?.stage ?? '');
  const [fitScoreInput, setFitScoreInput] = useState(
    typeof initialJob?.fitScore === 'number' && Number.isFinite(initialJob.fitScore)
      ? String(initialJob.fitScore)
      : '',
  );
  const [eligibility, setEligibility] = useState(initialJob?.eligibility ?? '');
  const [sheetTag, setSheetTag] = useState(initialJob?.sheetTag ?? '');
  const [postedDeadlineRaw, setPostedDeadlineRaw] = useState(initialJob?.postedDeadlineRaw ?? '');
  const [actionNote, setActionNote] = useState(initialJob?.actionNote ?? '');
  const [addedOn, setAddedOn] = useState(initialJob?.addedOn ?? '');

  const [isParsingUrl, setIsParsingUrl] = useState(false);
  const [parseFeedback, setParseFeedback] = useState<{
    type: 'success' | 'fallback';
    message: string;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const duplicateMatches = useMemo(() => {
    return detectDuplicateJobs(
      existingJobs.map((j) => ({
        id: j.id,
        company: j.company,
        title: j.title,
        normalized_url: j.normalizedUrl,
        url: j.url,
      })),
      {
        url: url.trim() || null,
        company,
        title,
        excludeJobId: initialJob?.id,
      },
    );
  }, [existingJobs, url, company, title, initialJob?.id]);

  async function handleAutoFill() {
    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      setParseFeedback({
        type: 'fallback',
        message: 'Paste a job URL first, or enter the role details manually below.',
      });
      return;
    }

    setIsParsingUrl(true);
    setParseFeedback(null);
    setFormError(null);

    try {
      const response = await fetch('/api/jobs/parse-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmedUrl }),
      });

      const payload = (await response.json()) as ParseJobUrlResponse;
      if (!response.ok || !payload.ok || payload.fallbackRequired) {
        setParseFeedback({
          type: 'fallback',
          message:
            payload.message ??
            'Auto-fill could not extract posting metadata. Enter the details manually below.',
        });
        return;
      }

      const parsed = payload.data as ParsedJobResult;
      let filledCount = 0;
      if (parsed.company) {
        setCompany(parsed.company);
        filledCount += 1;
      }
      if (parsed.title) {
        setTitle(parsed.title);
        filledCount += 1;
      }
      if (parsed.location) {
        setLocation(parsed.location);
        filledCount += 1;
      }
      if (parsed.workMode) {
        setWorkMode(parsed.workMode);
        filledCount += 1;
      }
      if (parsed.compensation) {
        setCompensation(parsed.compensation);
        filledCount += 1;
      }
      if (parsed.deadlineAt) {
        setDeadlineInput(isoToLocalDateTimeInput(parsed.deadlineAt));
        filledCount += 1;
      }
      if (parsed.notes && !notes.trim()) {
        setNotes(parsed.notes);
        filledCount += 1;
      }

      if (filledCount === 0) {
        setParseFeedback({
          type: 'fallback',
          message:
            'Page fetched, but no structured job fields were detected. Complete the fields manually below.',
        });
      } else {
        setParseFeedback({
          type: 'success',
          message: `Auto-filled ${filledCount} field${filledCount === 1 ? '' : 's'} from URL. Review and adjust before saving.`,
        });
      }
    } catch {
      setParseFeedback({
        type: 'fallback',
        message:
          'Network error while parsing URL. Continue entering the opportunity manually below.',
      });
    } finally {
      setIsParsingUrl(false);
    }
  }

  function addTagFromDraft() {
    const cleaned = tagDraft.trim();
    if (!cleaned) return;
    if (tags.length >= 15) return;
    if (tags.some((t) => t.toLowerCase() === cleaned.toLowerCase())) {
      setTagDraft('');
      return;
    }
    setTags((prev) => [...prev, cleaned.slice(0, 32)]);
    setTagDraft('');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setIsSubmitting(true);

    const payload = {
      squadId,
      url: url.trim() || null,
      company: company.trim(),
      title: title.trim(),
      location: location.trim(),
      workMode,
      compensation: compensation.trim() || null,
      deadlineAt: localDateTimeInputToIso(deadlineInput),
      notes: notes.trim(),
      tags,
      bucket: bucket.trim(),
      stage: stage.trim(),
      fitScore: fitScoreInput.trim() === '' ? null : Number(fitScoreInput.trim()),
      eligibility: eligibility.trim(),
      sheetTag: sheetTag.trim(),
      postedDeadlineRaw: postedDeadlineRaw.trim(),
      actionNote: actionNote.trim(),
      sheetStatus: initialJob?.sheetStatus ?? '',
      addedOn: addedOn.trim() || null,
    };

    try {
      const res = isEditing && initialJob
        ? await updateJob({ ...payload, jobId: initialJob.id })
        : await createJob(payload);

      if (!res.ok || !res.data) {
        setFormError(res.error ?? 'Failed to save job opportunity.');
        return;
      }

      onSuccess(res.data, isEditing ? 'edit' : 'create');
      onOpenChange(false);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {isEditing ? 'Edit Job Opportunity' : 'Post Job Opportunity'}
          </DialogTitle>
          <DialogDescription>
            Paste a posting URL to auto-fill details safely, or fill out fields manually for your squad.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Smart URL Auto-Parser */}
          <div className="space-y-1.5">
            <Label htmlFor="job-url">Job Posting URL</Label>
            <div className="flex gap-2">
              <Input
                id="job-url"
                type="url"
                placeholder="https://boards.greenhouse.io/company/jobs/123"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
              <Button
                type="button"
                variant="secondary"
                onClick={handleAutoFill}
                disabled={isParsingUrl}
                className="shrink-0 gap-1.5"
              >
                {isParsingUrl ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Wand2 className="h-3.5 w-3.5" />
                )}
                <span>Auto-Fill from URL</span>
              </Button>
            </div>
          </div>

          {parseFeedback ? (
            <div
              role={parseFeedback.type === 'fallback' ? 'alert' : 'status'}
              data-testid={
                parseFeedback.type === 'fallback'
                  ? 'manual-fallback-banner'
                  : 'parse-success-banner'
              }
              className={
                parseFeedback.type === 'fallback'
                  ? 'flex items-start gap-2.5 rounded-lg border border-signal-amber/40 bg-signal-amber/10 px-3 py-2.5 text-xs text-foreground'
                  : 'flex items-start gap-2.5 rounded-lg border border-signal-emerald/40 bg-signal-emerald/10 px-3 py-2.5 text-xs text-foreground'
              }
            >
              {parseFeedback.type === 'fallback' ? (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-signal-amber" />
              ) : (
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-signal-emerald" />
              )}
              <div>
                <p className="font-medium">
                  {parseFeedback.type === 'fallback'
                    ? 'Manual Fallback Active'
                    : 'Metadata Extracted'}
                </p>
                <p className="mt-0.5 text-muted-foreground">{parseFeedback.message}</p>
              </div>
            </div>
          ) : null}

          {/* Inline Duplicate Opportunity Warning */}
          {duplicateMatches.length > 0 ? (
            <div
              role="status"
              data-testid="duplicate-job-warning"
              className="rounded-lg border border-signal-amber/45 bg-signal-amber/10 px-3 py-2.5 text-xs"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-signal-amber"
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-semibold text-foreground">
                    Duplicate Opportunity Warning
                  </p>
                  <p className="text-muted-foreground">
                    A matching role already exists in this squad. You can inspect it or still save this entry.
                  </p>
                  <div className="space-y-1 pt-1">
                    {duplicateMatches.map(({ job: dup, matchReason }) => (
                      <div
                        key={dup.id}
                        className="flex items-center justify-between gap-2 rounded border border-border/60 bg-background/60 px-2 py-1"
                      >
                        <span className="truncate font-medium text-foreground">
                          {dup.company} — {dup.title}{' '}
                          <span className="text-[10px] font-normal text-muted-foreground">
                            (matched by {matchReason === 'both' ? 'URL & role' : matchReason === 'url' ? 'URL' : 'company & title'})
                          </span>
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() => {
                            onOpenChange(false);
                            onInspectExisting(dup.id);
                          }}
                          className="h-6 shrink-0 text-[11px] text-primary"
                        >
                          Inspect
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="job-company">Company *</Label>
              <Input
                id="job-company"
                required
                placeholder="Stripe"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="job-title">Role Title *</Label>
              <Input
                id="job-title"
                required
                placeholder="Software Engineer Intern"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="job-location">Location</Label>
              <Input
                id="job-location"
                placeholder="San Francisco, CA"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="job-work-mode">Work Mode</Label>
              <Select
                value={workMode}
                onValueChange={(v) => setWorkMode(v as WorkMode)}
              >
                <SelectTrigger id="job-work-mode" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {WORK_MODES.map((mode) => (
                    <SelectItem key={mode} value={mode}>
                      {mode}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="job-compensation">Compensation / Stipend</Label>
              <Input
                id="job-compensation"
                placeholder="$60/hr + housing"
                value={compensation}
                onChange={(e) => setCompensation(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="job-deadline">Application Deadline</Label>
              <Input
                id="job-deadline"
                type="datetime-local"
                value={deadlineInput}
                onChange={(e) => setDeadlineInput(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="job-tag-input">Tags (up to 15)</Label>
              <div className="flex gap-1.5">
                <Input
                  id="job-tag-input"
                  placeholder="Backend, Go, Referral"
                  value={tagDraft}
                  onChange={(e) => setTagDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ',') {
                      e.preventDefault();
                      addTagFromDraft();
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={addTagFromDraft}
                  aria-label="Add tag"
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>

          {tags.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {tags.map((tag) => (
                <Badge key={tag} variant="secondary" className="gap-1 pr-1 text-xs">
                  <span>{tag}</span>
                  <button
                    type="button"
                    onClick={() => setTags((prev) => prev.filter((t) => t !== tag))}
                    aria-label={`Remove tag ${tag}`}
                    className="rounded-full p-0.5 hover:bg-background"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              ))}
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="job-notes">Squad Notes &amp; Referral Context</Label>
            <Textarea
              id="job-notes"
              rows={3}
              placeholder="Interview loop details, referral notes, or prep focus..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          {/* Collapsible Workbook & Fit Metadata */}
          <div className="rounded-lg border border-border bg-secondary/20">
            <button
              type="button"
              onClick={() => setWorkbookSectionOpen((prev) => !prev)}
              aria-expanded={workbookSectionOpen}
              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-semibold text-foreground"
            >
              <span>Workbook &amp; Fit Metadata</span>
              {workbookSectionOpen ? (
                <ChevronUp className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              )}
            </button>
            {workbookSectionOpen ? (
              <div className="space-y-3 border-t border-border/70 p-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="job-bucket">Bucket</Label>
                    <Input
                      id="job-bucket"
                      placeholder="AI Startup"
                      value={bucket}
                      onChange={(e) => setBucket(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="job-stage">Stage</Label>
                    <Input
                      id="job-stage"
                      placeholder="Series B"
                      value={stage}
                      onChange={(e) => setStage(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="job-fit-score">Fit (1-10)</Label>
                    <Input
                      id="job-fit-score"
                      type="number"
                      min={0}
                      max={10}
                      step={0.5}
                      placeholder="8.5"
                      value={fitScoreInput}
                      onChange={(e) => setFitScoreInput(e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="job-sheet-tag">Sheet Tag</Label>
                    <Input
                      id="job-sheet-tag"
                      placeholder="SWE Track"
                      value={sheetTag}
                      onChange={(e) => setSheetTag(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="job-added-on">Added Date</Label>
                    <Input
                      id="job-added-on"
                      type="date"
                      value={addedOn}
                      onChange={(e) => setAddedOn(e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="job-eligibility">Eligibility</Label>
                    <Input
                      id="job-eligibility"
                      placeholder="2026 grads, US work auth"
                      value={eligibility}
                      onChange={(e) => setEligibility(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="job-posted-deadline-raw">Posted / Deadline Raw</Label>
                    <Input
                      id="job-posted-deadline-raw"
                      placeholder="Posted 2d ago · Rolling"
                      value={postedDeadlineRaw}
                      onChange={(e) => setPostedDeadlineRaw(e.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="job-action-note">Action Note</Label>
                  <Textarea
                    id="job-action-note"
                    rows={2}
                    placeholder="Cold DM pitch, hiring manager note, or tailored resume angle..."
                    value={actionNote}
                    onChange={(e) => setActionNote(e.target.value)}
                  />
                </div>
              </div>
            ) : null}
          </div>

          {formError ? (
            <p role="alert" className="text-xs font-medium text-destructive">
              {formError}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  Saving...
                </>
              ) : isEditing ? (
                'Save Changes'
              ) : (
                'Post Opportunity'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
  );
}
