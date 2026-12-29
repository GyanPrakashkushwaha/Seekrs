'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Rocket } from 'lucide-react';
import { toast } from 'sonner';
import { createSquadAction } from '@/lib/actions/squads';
import { createSquadSchema } from '@/lib/validators/squad';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ErrorBanner } from '@/components/shared/ErrorBanner';

export function CreateSquadForm() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [targetSeason, setTargetSeason] = useState('');
  const [roleFocus, setRoleFocus] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setFieldErrors({});

    const parsed = createSquadSchema.safeParse({
      name,
      targetSeason,
      roleFocus,
    });

    if (!parsed.success) {
      setFieldErrors(parsed.error.flatten().fieldErrors);
      setErrorMessage(parsed.error.issues[0]?.message ?? 'Please check the form fields.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await createSquadAction(parsed.data);
      if (!result.ok || !result.data) {
        if (result.fieldErrors) {
          setFieldErrors(result.fieldErrors);
        }
        setErrorMessage(result.error ?? 'Failed to create squad.');
        setSubmitting(false);
        return;
      }

      toast.success(`Launched "${result.data.name}"`);
      router.push(`/s/${result.data.id}/jobs`);
      router.refresh();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unexpected error creating squad.');
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      {errorMessage ? <ErrorBanner title="Could not create squad" message={errorMessage} /> : null}

      <div className="space-y-1.5">
        <Label htmlFor="squad-name">
          Squad Name <span className="text-destructive">*</span>
        </Label>
        <Input
          id="squad-name"
          name="name"
          placeholder="e.g. Seekrs Alpha — Summer 2026"
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={submitting}
          maxLength={80}
          required
        />
        {fieldErrors.name?.[0] ? (
          <p className="text-xs text-destructive">{fieldErrors.name[0]}</p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="squad-season">Target Season</Label>
        <Input
          id="squad-season"
          name="targetSeason"
          placeholder="e.g. Summer 2026 Internships & New Grad"
          value={targetSeason}
          onChange={(e) => setTargetSeason(e.target.value)}
          disabled={submitting}
          maxLength={80}
        />
        {fieldErrors.targetSeason?.[0] ? (
          <p className="text-xs text-destructive">{fieldErrors.targetSeason[0]}</p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="squad-focus">Role Focus</Label>
        <Input
          id="squad-focus"
          name="roleFocus"
          placeholder="e.g. SWE / Distributed Systems / ML"
          value={roleFocus}
          onChange={(e) => setRoleFocus(e.target.value)}
          disabled={submitting}
          maxLength={120}
        />
        {fieldErrors.roleFocus?.[0] ? (
          <p className="text-xs text-destructive">{fieldErrors.roleFocus[0]}</p>
        ) : null}
      </div>

      <Button type="submit" disabled={submitting} className="h-10 w-full">
        {submitting ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <Rocket className="h-4 w-4" aria-hidden="true" />
        )}
        <span>Create Squad War Room</span>
      </Button>
    </form>
  );
}
