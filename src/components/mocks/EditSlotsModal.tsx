'use client';

import { useState } from 'react';
import { AlertTriangle, CalendarCog, Plus, Trash2 } from 'lucide-react';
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
import { updateMockSlots } from '@/lib/actions/mocks';
import {
  formatUtcDateTimeCompact,
  localDateTimeInputToUtcIso,
  utcIsoToLocalDateTimeInput,
} from '@/lib/timezone';
import type { MockSlot } from '@/types/domain';

export interface EditSlotsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  proposalId: string;
  proposalTitle: string;
  durationMinutes: 30 | 45 | 60;
  existingSlots: MockSlot[];
  viewerTimeZone: string;
  onUpdated?: () => void;
  onUpdateSlotsAction?: typeof updateMockSlots;
}

function getInitialSlotInputs(existingSlots: MockSlot[]): string[] {
  const sorted = [...existingSlots].sort((a, b) => a.slot_order - b.slot_order);
  if (sorted.length >= 2) {
    return sorted.map((s) => utcIsoToLocalDateTimeInput(s.starts_at));
  }
  const now = Date.now();
  return [
    utcIsoToLocalDateTimeInput(new Date(now + 24 * 60 * 60 * 1000)),
    utcIsoToLocalDateTimeInput(new Date(now + 48 * 60 * 60 * 1000)),
  ];
}

function EditSlotsForm({
  onOpenChange,
  proposalId,
  durationMinutes,
  existingSlots,
  onUpdated,
  onUpdateSlotsAction = updateMockSlots,
}: Omit<EditSlotsModalProps, 'open' | 'proposalTitle' | 'viewerTimeZone'>) {
  const [slotInputs, setSlotInputs] = useState<string[]>(() =>
    getInitialSlotInputs(existingSlots),
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const addSlot = () => {
    if (slotInputs.length >= 4) return;
    const last = slotInputs[slotInputs.length - 1];
    const baseMs = last ? Date.parse(last) : Date.now() + 24 * 60 * 60 * 1000;
    const nextDate = new Date((Number.isNaN(baseMs) ? Date.now() : baseMs) + 24 * 60 * 60 * 1000);
    setSlotInputs((prev) => [...prev, utcIsoToLocalDateTimeInput(nextDate)]);
  };

  const removeSlot = (index: number) => {
    if (slotInputs.length <= 2) return;
    setSlotInputs((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    const parsedSlots: Array<{ startsAt: string; endsAt: string }> = [];
    for (const raw of slotInputs) {
      const startsAt = localDateTimeInputToUtcIso(raw);
      if (!startsAt) {
        setError('Every slot must have a valid date and time.');
        return;
      }
      const endsAt = new Date(Date.parse(startsAt) + durationMinutes * 60 * 1000).toISOString();
      parsedSlots.push({ startsAt, endsAt });
    }

    const uniqueStarts = new Set(parsedSlots.map((s) => Date.parse(s.startsAt)));
    if (uniqueStarts.size !== parsedSlots.length) {
      setError('Each proposed slot must have a distinct start time.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await onUpdateSlotsAction({
        proposalId,
        slots: parsedSlots,
      });

      if (!result.ok) {
        setError(result.error ?? 'Failed to update slots.');
        return;
      }

      toast.success('Slots updated. Approvals and availability have been reset cleanly.');
      onOpenChange(false);
      onUpdated?.();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </div>
      ) : null}

      <div className="flex items-center justify-between">
        <Label>Candidate Slots (2–4)</Label>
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
        {slotInputs.map((slotVal, index) => {
          const startIso = localDateTimeInputToUtcIso(slotVal);
          return (
            <div
              key={index}
              className="flex items-center gap-2 rounded-lg border border-border bg-secondary/30 p-2.5"
            >
              <span className="font-telemetry w-14 shrink-0 text-xs text-muted-foreground">
                Slot #{index + 1}
              </span>
              <div className="flex-1 space-y-1">
                <Input
                  aria-label={`Edit slot ${index + 1}`}
                  type="datetime-local"
                  value={slotVal}
                  onChange={(e) =>
                    setSlotInputs((prev) =>
                      prev.map((item, idx) => (idx === index ? e.target.value : item)),
                    )
                  }
                  required
                />
                {startIso ? (
                  <p className="font-telemetry text-[11px] text-muted-foreground">
                    UTC: {formatUtcDateTimeCompact(startIso)}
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

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={() => onOpenChange(false)}
          disabled={submitting}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={submitting}>
          {submitting ? 'Updating...' : 'Save & Reset Approvals'}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function EditSlotsModal({
  open,
  onOpenChange,
  proposalId,
  proposalTitle,
  durationMinutes,
  existingSlots,
  viewerTimeZone,
  onUpdated,
  onUpdateSlotsAction,
}: EditSlotsModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarCog className="h-5 w-5 text-primary" aria-hidden="true" />
            Edit Proposed Slots
          </DialogTitle>
          <DialogDescription>
            Update candidate windows for{' '}
            <span className="font-medium text-foreground">{proposalTitle}</span> ({durationMinutes}
            m, {viewerTimeZone}).
          </DialogDescription>
        </DialogHeader>

        <div
          role="note"
          className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200 dark:text-amber-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
          <p className="text-foreground">
            <strong>Reset Warning:</strong> Editing proposed time slots clears all prior{' '}
            <code className="font-mono">Approve</code> / <code className="font-mono">Decline</code>{' '}
            decisions and slot availability, returning this proposal to <strong>Proposed</strong>.
          </p>
        </div>

        {open ? (
          <EditSlotsForm
            key={existingSlots.map((s) => `${s.id}:${s.starts_at}`).join('|')}
            onOpenChange={onOpenChange}
            proposalId={proposalId}
            durationMinutes={durationMinutes}
            existingSlots={existingSlots}
            onUpdated={onUpdated}
            onUpdateSlotsAction={onUpdateSlotsAction}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
