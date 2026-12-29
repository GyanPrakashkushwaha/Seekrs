'use client';

import { useMemo, useState } from 'react';
import { CalendarPlus, Clock, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
import { createMockProposal } from '@/lib/actions/mocks';
import {
  formatUtcDateTimeCompact,
  localDateTimeInputToUtcIso,
  utcIsoToLocalDateTimeInput,
} from '@/lib/timezone';
import { MOCK_DURATIONS, MOCK_TOPICS, createMockProposalSchema } from '@/lib/validators/mock';
import type { MockFocusTopic, SquadMemberWithProfile } from '@/types/domain';
import type { LinkedJobOption } from './types';

export interface ProposeMockModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  squadId: string;
  currentUserId: string;
  members: SquadMemberWithProfile[];
  jobs: LinkedJobOption[];
  viewerTimeZone: string;
  onCreated?: (proposalId: string) => void;
  onSubmitProposal?: typeof createMockProposal;
}

function buildDefaultSlotInputs(): [string, string] {
  const now = new Date();
  const slot1 = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  slot1.setHours(10, 0, 0, 0);
  const slot2 = new Date(now.getTime() + 48 * 60 * 60 * 1000);
  slot2.setHours(14, 0, 0, 0);
  return [utcIsoToLocalDateTimeInput(slot1), utcIsoToLocalDateTimeInput(slot2)];
}

function ProposeMockForm({
  onOpenChange,
  squadId,
  currentUserId,
  members,
  jobs,
  viewerTimeZone,
  onCreated,
  onSubmitProposal = createMockProposal,
}: Omit<ProposeMockModalProps, 'open'>) {
  const otherMemberId = useMemo(
    () => members.find((m) => m.user_id !== currentUserId)?.user_id ?? members[0]?.user_id ?? '',
    [members, currentUserId],
  );

  const [title, setTitle] = useState('');
  const [focusTopic, setFocusTopic] = useState<MockFocusTopic>('System Design');
  const [customTopic, setCustomTopic] = useState('');
  const [linkedJobId, setLinkedJobId] = useState<string>('none');
  const [interviewerId, setInterviewerId] = useState<string>(otherMemberId);
  const [intervieweeId, setIntervieweeId] = useState<string>(currentUserId);
  const [observerIds, setObserverIds] = useState<string[]>([]);
  const [durationMinutes, setDurationMinutes] = useState<30 | 45 | 60>(45);
  const [meetingLink, setMeetingLink] = useState('');
  const [slotInputs, setSlotInputs] = useState<string[]>(() => buildDefaultSlotInputs());
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const toggleObserver = (userId: string) => {
    setObserverIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  };

  const handleInterviewerChange = (nextId: string) => {
    setInterviewerId(nextId);
    setObserverIds((prev) => prev.filter((id) => id !== nextId));
  };

  const handleIntervieweeChange = (nextId: string) => {
    setIntervieweeId(nextId);
    setObserverIds((prev) => prev.filter((id) => id !== nextId));
  };

  const addSlot = () => {
    if (slotInputs.length >= 4) return;
    const lastValue = slotInputs[slotInputs.length - 1];
    const baseMs = lastValue ? Date.parse(lastValue) : Date.now() + 24 * 60 * 60 * 1000;
    const nextDate = new Date((Number.isNaN(baseMs) ? Date.now() : baseMs) + 24 * 60 * 60 * 1000);
    setSlotInputs((prev) => [...prev, utcIsoToLocalDateTimeInput(nextDate)]);
  };

  const removeSlot = (index: number) => {
    if (slotInputs.length <= 2) return;
    setSlotInputs((prev) => prev.filter((_, idx) => idx !== index));
  };

  const updateSlotValue = (index: number, value: string) => {
    setSlotInputs((prev) => prev.map((item, idx) => (idx === index ? value : item)));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);

    const parsedSlots: Array<{ startsAt: string; endsAt: string }> = [];
    for (const rawInput of slotInputs) {
      const startsAtIso = localDateTimeInputToUtcIso(rawInput);
      if (!startsAtIso) {
        setFormError('Every proposed slot must have a valid date and time.');
        return;
      }
      const startMs = Date.parse(startsAtIso);
      const endsAtIso = new Date(startMs + durationMinutes * 60 * 1000).toISOString();
      parsedSlots.push({ startsAt: startsAtIso, endsAt: endsAtIso });
    }

    const startTimestamps = new Set(parsedSlots.map((s) => Date.parse(s.startsAt)));
    if (startTimestamps.size !== parsedSlots.length) {
      setFormError('Each proposed time slot must have a distinct start time.');
      return;
    }

    const payload = {
      squadId,
      title,
      focusTopic,
      customTopic: focusTopic === 'Custom' ? customTopic : null,
      linkedJobId: linkedJobId === 'none' ? null : linkedJobId,
      interviewerId,
      intervieweeId,
      observerIds,
      durationMinutes,
      meetingLink,
      slots: parsedSlots,
    };

    const clientCheck = createMockProposalSchema.safeParse(payload);
    if (!clientCheck.success) {
      setFormError(clientCheck.error.issues[0]?.message ?? 'Please check the form fields.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await onSubmitProposal(clientCheck.data);
      if (!result.ok || !result.data) {
        setFormError(result.error ?? 'Failed to propose mock interview.');
        return;
      }

      toast.success('Mock interview proposed! Squad members can now mark availability.');
      onOpenChange(false);
      onCreated?.(result.data.proposalId);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {members.length < 2 ? (
        <div
          role="status"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-foreground"
        >
          At least 2 squad members are required to assign an Interviewer and Interviewee. Invite a
          squadmate from Squad Settings first.
        </div>
      ) : null}

      {formError ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {formError}
        </div>
      ) : null}

      <div className="space-y-1.5">
        <Label htmlFor="mock-title">Session Title</Label>
        <Input
          id="mock-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g., Stripe Payment Ledger System Design"
          maxLength={160}
          required
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="mock-focus-topic">Focus Topic</Label>
          <Select
            value={focusTopic}
            onValueChange={(value) => setFocusTopic(value as MockFocusTopic)}
          >
            <SelectTrigger id="mock-focus-topic" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MOCK_TOPICS.map((topic) => (
                <SelectItem key={topic} value={topic}>
                  {topic}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="mock-linked-job">Linked Job Opportunity (Optional)</Label>
          <Select value={linkedJobId} onValueChange={setLinkedJobId}>
            <SelectTrigger id="mock-linked-job" className="w-full">
              <SelectValue placeholder="None (general practice)" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">None (general practice)</SelectItem>
              {jobs.map((job) => (
                <SelectItem key={job.id} value={job.id}>
                  {job.company} — {job.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {focusTopic === 'Custom' ? (
        <div className="space-y-1.5">
          <Label htmlFor="mock-custom-topic">Custom Topic Label</Label>
          <Input
            id="mock-custom-topic"
            value={customTopic}
            onChange={(e) => setCustomTopic(e.target.value)}
            placeholder="e.g., Low-Level Concurrency & Lock-Free Queues"
            maxLength={80}
            required
          />
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="mock-interviewer">Interviewer (Required)</Label>
          <Select value={interviewerId} onValueChange={handleInterviewerChange}>
            <SelectTrigger id="mock-interviewer" className="w-full">
              <SelectValue placeholder="Select interviewer" />
            </SelectTrigger>
            <SelectContent>
              {members.map((member) => (
                <SelectItem key={member.user_id} value={member.user_id}>
                  {member.profile.display_name || 'Squad Member'} ({member.profile.timezone})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="mock-interviewee">Interviewee (Required)</Label>
          <Select value={intervieweeId} onValueChange={handleIntervieweeChange}>
            <SelectTrigger id="mock-interviewee" className="w-full">
              <SelectValue placeholder="Select interviewee" />
            </SelectTrigger>
            <SelectContent>
              {members.map((member) => (
                <SelectItem key={member.user_id} value={member.user_id}>
                  {member.profile.display_name || 'Squad Member'} ({member.profile.timezone})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {members.length > 2 ? (
        <div className="space-y-2">
          <Label>Observers (Optional)</Label>
          <div className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-secondary/40 p-3 sm:grid-cols-2">
            {members.map((member) => {
              const isRequiredRole =
                member.user_id === interviewerId || member.user_id === intervieweeId;
              const checked = observerIds.includes(member.user_id);
              return (
                <label
                  key={member.user_id}
                  className={`flex items-center gap-2 text-sm ${
                    isRequiredRole ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
                  }`}
                >
                  <Checkbox
                    checked={checked}
                    disabled={isRequiredRole}
                    onCheckedChange={() => toggleObserver(member.user_id)}
                  />
                  <span className="truncate">
                    {member.profile.display_name || 'Squad Member'}
                  </span>
                  <span className="text-xs text-muted-foreground">({member.profile.timezone})</span>
                </label>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label>Duration</Label>
          <div className="flex gap-2" role="group" aria-label="Mock duration">
            {MOCK_DURATIONS.map((mins) => (
              <Button
                key={mins}
                type="button"
                size="sm"
                variant={durationMinutes === mins ? 'default' : 'outline'}
                className="font-telemetry flex-1"
                onClick={() => setDurationMinutes(mins)}
              >
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                {mins}m
              </Button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="mock-meeting-link">Meeting Link (Optional)</Label>
          <Input
            id="mock-meeting-link"
            type="url"
            value={meetingLink}
            onChange={(e) => setMeetingLink(e.target.value)}
            placeholder="https://meet.google.com/..."
          />
        </div>
      </div>

      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <Label>Proposed Time Slots (2–4 slots, {viewerTimeZone})</Label>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={addSlot}
            disabled={slotInputs.length >= 4}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add Slot ({slotInputs.length}/4)
          </Button>
        </div>

        <div className="space-y-2">
          {slotInputs.map((slotValue, index) => {
            const startIso = localDateTimeInputToUtcIso(slotValue);
            const endIso = startIso
              ? new Date(Date.parse(startIso) + durationMinutes * 60 * 1000).toISOString()
              : null;
            return (
              <div
                key={index}
                className="flex flex-col gap-2 rounded-lg border border-border bg-secondary/30 p-2.5 sm:flex-row sm:items-center"
              >
                <span className="font-telemetry w-16 shrink-0 text-xs font-medium text-muted-foreground">
                  Slot #{index + 1}
                </span>
                <div className="flex-1 space-y-1">
                  <Input
                    aria-label={`Slot ${index + 1} start time`}
                    type="datetime-local"
                    value={slotValue}
                    onChange={(e) => updateSlotValue(index, e.target.value)}
                    required
                  />
                  {startIso && endIso ? (
                    <p className="font-telemetry text-[11px] text-muted-foreground">
                      UTC: {formatUtcDateTimeCompact(startIso)} → {formatUtcDateTimeCompact(endIso)}
                    </p>
                  ) : null}
                </div>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`Remove slot ${index + 1}`}
                  disabled={slotInputs.length <= 2}
                  onClick={() => removeSlot(index)}
                >
                  <Trash2 className="h-4 w-4 text-muted-foreground" />
                </Button>
              </div>
            );
          })}
        </div>
      </div>

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={() => onOpenChange(false)}
          disabled={submitting}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={submitting || members.length < 2}>
          {submitting ? 'Proposing...' : 'Create Proposal'}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function ProposeMockModal({
  open,
  onOpenChange,
  squadId,
  currentUserId,
  members,
  jobs,
  viewerTimeZone,
  onCreated,
  onSubmitProposal,
}: ProposeMockModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarPlus className="h-5 w-5 text-primary" aria-hidden="true" />
            Propose Mock Interview
          </DialogTitle>
          <DialogDescription>
            Propose 2–4 candidate time slots in your local timezone ({viewerTimeZone}). Slots are
            stored in UTC and rendered across every squad member&apos;s timezone.
          </DialogDescription>
        </DialogHeader>

        {open ? (
          <ProposeMockForm
            onOpenChange={onOpenChange}
            squadId={squadId}
            currentUserId={currentUserId}
            members={members}
            jobs={jobs}
            viewerTimeZone={viewerTimeZone}
            onCreated={onCreated}
            onSubmitProposal={onSubmitProposal}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
