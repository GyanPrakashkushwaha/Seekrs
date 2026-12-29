'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, KeyRound, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { joinSquadAction } from '@/lib/actions/squads';
import { inviteCodeSchema } from '@/lib/validators/squad';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export interface JoinByCodeFormProps {
  isAuthenticated?: boolean;
  label?: string;
}

export function JoinByCodeForm({
  isAuthenticated = true,
  label = 'Invite Code',
}: JoinByCodeFormProps) {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const parsed = inviteCodeSchema.safeParse(code);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid invite code format');
      return;
    }

    if (!isAuthenticated) {
      router.push(`/join/${encodeURIComponent(parsed.data)}`);
      return;
    }

    setLoading(true);
    try {
      const result = await joinSquadAction({ inviteCode: parsed.data });
      if (!result.ok || !result.data) {
        setError(result.error ?? 'Could not join squad with that invite code.');
        setLoading(false);
        return;
      }

      toast.success(`Joined "${result.data.name}"`);
      router.push(`/s/${result.data.id}/jobs`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join squad.');
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3" noValidate>
      <div className="space-y-1.5">
        <Label htmlFor="invite-code-input">{label}</Label>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <KeyRound
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              id="invite-code-input"
              name="inviteCode"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="SEEKRS26"
              disabled={loading}
              className="pl-9 font-telemetry uppercase tracking-wider"
              maxLength={32}
              required
            />
          </div>
          <Button type="submit" variant="secondary" disabled={loading}>
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{isAuthenticated ? 'Join' : 'Preview'}</span>
          </Button>
        </div>
        {error ? <p className="text-xs text-destructive">{error}</p> : null}
      </div>
    </form>
  );
}
