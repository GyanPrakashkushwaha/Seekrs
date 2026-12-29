'use client';

import { useMemo, useState } from 'react';
import { Award, ChevronDown, ChevronUp, ClipboardCheck, MessageSquarePlus } from 'lucide-react';
import { toast } from 'sonner';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { submitMockRubric } from '@/lib/actions/mocks';
import { MOCK_RECOMMENDATIONS } from '@/lib/validators/mock';
import { cn, getInitials } from '@/lib/utils';
import type {
  ActionResult,
  MockProposal,
  MockProposalStatus,
  MockRecommendation,
  MockRubric,
  SquadMemberWithProfile,
} from '@/types/domain';

export interface MockRubricPadProps {
  squadId: string;
  proposal: MockProposal;
  rubrics: MockRubric[];
  members: SquadMemberWithProfile[];
  currentUserId: string;
  onSubmitRubric?: (
    input: unknown,
  ) => Promise<ActionResult<{ rubricId: string; status: MockProposalStatus }>>;
}

const SCORE_METRICS = [
  { key: 'problemSolving', label: 'Problem Solving' },
  { key: 'communication', label: 'Communication' },
  { key: 'codeQuality', label: 'Code Quality' },
  { key: 'technicalDepth', label: 'Technical Depth' },
] as const;

function recommendationBadgeClass(rec: MockRecommendation): string {
  switch (rec) {
    case 'Strong Hire':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
    case 'Hire':
      return 'border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300';
    case 'Lean Hire':
      return 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300';
    case 'No Hire':
      return 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300';
  }
}

export function MockRubricPad({
  squadId,
  proposal,
  rubrics,
  members,
  currentUserId,
  onSubmitRubric = submitMockRubric,
}: MockRubricPadProps) {
  const existingOwnRubric = useMemo(
    () => rubrics.find((r) => r.author_id === currentUserId) ?? null,
    [rubrics, currentUserId],
  );

  const memberById = useMemo(() => {
    const map = new Map<string, SquadMemberWithProfile>();
    for (const m of members) {
      map.set(m.user_id, m);
    }
    return map;
  }, [members]);

  const [formOpen, setFormOpen] = useState<boolean>(
    () => rubrics.length === 0 || existingOwnRubric === null,
  );
  const [problemSolvingScore, setProblemSolvingScore] = useState<number>(
    existingOwnRubric?.problem_solving_score ?? 4,
  );
  const [communicationScore, setCommunicationScore] = useState<number>(
    existingOwnRubric?.communication_score ?? 4,
  );
  const [codeQualityScore, setCodeQualityScore] = useState<number>(
    existingOwnRubric?.code_quality_score ?? 4,
  );
  const [technicalDepthScore, setTechnicalDepthScore] = useState<number>(
    existingOwnRubric?.technical_depth_score ?? 4,
  );
  const [overallRecommendation, setOverallRecommendation] = useState<MockRecommendation>(
    existingOwnRubric?.overall_recommendation ?? 'Hire',
  );
  const [strengths, setStrengths] = useState<string>(existingOwnRubric?.strengths ?? '');
  const [areasToImprove, setAreasToImprove] = useState<string>(
    existingOwnRubric?.areas_to_improve ?? '',
  );
  const [notes, setNotes] = useState<string>(existingOwnRubric?.notes ?? '');
  const [markCompleted, setMarkCompleted] = useState<boolean>(proposal.status === 'LOCKED');
  const [submitting, setSubmitting] = useState(false);

  const scoreValueMap = {
    problemSolving: problemSolvingScore,
    communication: communicationScore,
    codeQuality: codeQualityScore,
    technicalDepth: technicalDepthScore,
  };

  const setScoreByKey = (key: (typeof SCORE_METRICS)[number]['key'], value: number) => {
    switch (key) {
      case 'problemSolving':
        setProblemSolvingScore(value);
        break;
      case 'communication':
        setCommunicationScore(value);
        break;
      case 'codeQuality':
        setCodeQualityScore(value);
        break;
      case 'technicalDepth':
        setTechnicalDepthScore(value);
        break;
    }
  };

  const canMarkCompleted =
    proposal.status === 'LOCKED' &&
    (currentUserId === proposal.created_by ||
      currentUserId === proposal.interviewer_id ||
      currentUserId === proposal.interviewee_id);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      const result = await onSubmitRubric({
        squadId,
        proposalId: proposal.id,
        problemSolvingScore,
        communicationScore,
        codeQualityScore,
        technicalDepthScore,
        overallRecommendation,
        strengths,
        areasToImprove,
        notes,
        markCompleted: canMarkCompleted && markCompleted,
      });

      if (!result.ok) {
        toast.error(result.error ?? 'Failed to save rubric feedback');
        return;
      }

      toast.success('Feedback rubric saved!');
      setFormOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-3" data-testid="mock-rubric-pad">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="h-4 w-4 text-primary" aria-hidden="true" />
          <h4 className="text-sm font-semibold text-foreground">
            Post-Mock Feedback &amp; Rubric Pad
          </h4>
          <Badge variant="secondary" className="font-telemetry">
            {rubrics.length} {rubrics.length === 1 ? 'scorecard' : 'scorecards'}
          </Badge>
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setFormOpen((prev) => !prev)}
        >
          <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
          {existingOwnRubric ? 'Edit My Rubric' : 'Add Rubric Feedback'}
          {formOpen ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </Button>
      </div>

      {rubrics.length > 0 ? (
        <div className="space-y-2.5">
          {rubrics.map((rubric) => {
            const author = memberById.get(rubric.author_id);
            const authorName = author?.profile.display_name || 'Squad Member';
            const avg = (
              (rubric.problem_solving_score +
                rubric.communication_score +
                rubric.code_quality_score +
                rubric.technical_depth_score) /
              4
            ).toFixed(1);

            return (
              <div
                key={rubric.id}
                data-testid={`rubric-card-${rubric.id}`}
                className="rounded-xl border border-border bg-secondary/25 p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Avatar size="sm">
                      {author?.profile.avatar_url ? (
                        <AvatarImage src={author.profile.avatar_url} alt={authorName} />
                      ) : null}
                      <AvatarFallback>{getInitials(authorName)}</AvatarFallback>
                    </Avatar>
                    <span className="text-sm font-medium text-foreground">{authorName}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="font-telemetry text-xs text-muted-foreground">
                      Avg {avg}/5.0
                    </span>
                    <Badge
                      variant="outline"
                      className={cn(
                        'font-medium',
                        recommendationBadgeClass(rubric.overall_recommendation),
                      )}
                    >
                      <Award className="h-3 w-3" aria-hidden="true" />
                      {rubric.overall_recommendation}
                    </Badge>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="rounded-lg border border-border bg-background/60 px-2.5 py-1.5">
                    <p className="text-[11px] text-muted-foreground">Problem Solving</p>
                    <p className="font-telemetry text-sm font-semibold text-foreground">
                      {rubric.problem_solving_score}/5
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-background/60 px-2.5 py-1.5">
                    <p className="text-[11px] text-muted-foreground">Communication</p>
                    <p className="font-telemetry text-sm font-semibold text-foreground">
                      {rubric.communication_score}/5
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-background/60 px-2.5 py-1.5">
                    <p className="text-[11px] text-muted-foreground">Code Quality</p>
                    <p className="font-telemetry text-sm font-semibold text-foreground">
                      {rubric.code_quality_score}/5
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-background/60 px-2.5 py-1.5">
                    <p className="text-[11px] text-muted-foreground">Technical Depth</p>
                    <p className="font-telemetry text-sm font-semibold text-foreground">
                      {rubric.technical_depth_score}/5
                    </p>
                  </div>
                </div>

                {rubric.strengths || rubric.areas_to_improve || rubric.notes ? (
                  <div className="mt-3 space-y-2 text-xs">
                    {rubric.strengths ? (
                      <div>
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                          Strengths:{' '}
                        </span>
                        <span className="text-foreground">{rubric.strengths}</span>
                      </div>
                    ) : null}
                    {rubric.areas_to_improve ? (
                      <div>
                        <span className="font-semibold text-amber-600 dark:text-amber-400">
                          Areas to Improve:{' '}
                        </span>
                        <span className="text-foreground">{rubric.areas_to_improve}</span>
                      </div>
                    ) : null}
                    {rubric.notes ? (
                      <div>
                        <span className="font-semibold text-muted-foreground">Notes: </span>
                        <span className="text-muted-foreground">{rubric.notes}</span>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {formOpen ? (
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-xl border border-border bg-secondary/20 p-4"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {SCORE_METRICS.map((metric) => {
              const currentScore = scoreValueMap[metric.key];
              return (
                <div key={metric.key} className="space-y-1.5">
                  <Label>{metric.label} (1–5)</Label>
                  <div
                    className="flex gap-1.5"
                    role="group"
                    aria-label={`${metric.label} score`}
                  >
                    {[1, 2, 3, 4, 5].map((score) => (
                      <Button
                        key={score}
                        type="button"
                        size="sm"
                        variant={currentScore === score ? 'default' : 'outline'}
                        aria-pressed={currentScore === score}
                        className="font-telemetry flex-1"
                        onClick={() => setScoreByKey(metric.key, score)}
                      >
                        {score}
                      </Button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={`rubric-rec-${proposal.id}`}>Overall Recommendation</Label>
            <Select
              value={overallRecommendation}
              onValueChange={(val) => setOverallRecommendation(val as MockRecommendation)}
            >
              <SelectTrigger id={`rubric-rec-${proposal.id}`} className="w-full sm:w-64">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MOCK_RECOMMENDATIONS.map((rec) => (
                  <SelectItem key={rec} value={rec}>
                    {rec}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`rubric-strengths-${proposal.id}`}>Strengths</Label>
              <Textarea
                id={`rubric-strengths-${proposal.id}`}
                rows={3}
                value={strengths}
                onChange={(e) => setStrengths(e.target.value)}
                placeholder="What went well? Trade-off articulation, edge-case handling, pacing..."
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={`rubric-improve-${proposal.id}`}>Areas to Improve</Label>
              <Textarea
                id={`rubric-improve-${proposal.id}`}
                rows={3}
                value={areasToImprove}
                onChange={(e) => setAreasToImprove(e.target.value)}
                placeholder="Actionable follow-ups for next round..."
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={`rubric-notes-${proposal.id}`}>Additional Notes</Label>
            <Textarea
              id={`rubric-notes-${proposal.id}`}
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional session notes or links..."
            />
          </div>

          {canMarkCompleted ? (
            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <Checkbox
                checked={markCompleted}
                onCheckedChange={(checked) => setMarkCompleted(Boolean(checked))}
              />
              <span>Mark mock session as Completed when saving rubric</span>
            </label>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={submitting}>
              {submitting
                ? 'Saving...'
                : existingOwnRubric
                  ? 'Update Rubric'
                  : 'Submit Rubric'}
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
