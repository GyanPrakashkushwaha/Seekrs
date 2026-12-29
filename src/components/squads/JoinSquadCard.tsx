'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Calendar, Compass, Loader2, LogIn, Users } from 'lucide-react';
import { toast } from 'sonner';
import { joinSquadAction } from '@/lib/actions/squads';
import type { InvitePreview } from '@/types/domain';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ErrorBanner } from '@/components/shared/ErrorBanner';

export interface JoinSquadCardProps {
  preview: InvitePreview;
  inviteCode: string;
  isAuthenticated: boolean;
  isAlreadyMember: boolean;
}

export function JoinSquadCard({
  preview,
  inviteCode,
  isAuthenticated,
  isAlreadyMember,
}: JoinSquadCardProps) {
  const router = useRouter();
  const [joining, setJoining] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleJoin() {
    setErrorMessage(null);
    setJoining(true);
    try {
      const result = await joinSquadAction({ inviteCode });
      if (!result.ok || !result.data) {
        setErrorMessage(result.error ?? 'Failed to join squad.');
        setJoining(false);
        return;
      }

      toast.success(`Welcome to ${result.data.name}`);
      router.push(`/s/${result.data.id}/jobs`);
      router.refresh();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to join squad.');
      setJoining(false);
    }
  }

  return (
    <div className="space-y-5">
      {errorMessage ? <ErrorBanner title="Could not join squad" message={errorMessage} /> : null}

      <div className="rounded-xl border border-border bg-elevated/60 p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Squad Invite
            </p>
            <h2 className="mt-1 text-lg font-semibold tracking-tight text-foreground">
              {preview.name}
            </h2>
          </div>
          <Badge variant="secondary" className="font-telemetry shrink-0">
            <Users className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            {preview.member_count} {preview.member_count === 1 ? 'member' : 'members'}
          </Badge>
        </div>

        <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
          {preview.target_season ? (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1">
              <Calendar className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              {preview.target_season}
            </span>
          ) : null}
          {preview.role_focus ? (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1">
              <Compass className="h-3.5 w-3.5 text-signal-sky" aria-hidden="true" />
              {preview.role_focus}
            </span>
          ) : null}
        </div>
      </div>

      {isAlreadyMember ? (
        <Button asChild className="h-10 w-full">
          <Link href={`/s/${preview.squad_id}/jobs`}>
            <span>Open Squad War Room</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Button>
      ) : isAuthenticated ? (
        <Button
          type="button"
          onClick={handleJoin}
          disabled={joining}
          className="h-10 w-full"
        >
          {joining ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          )}
          <span>Join Squad</span>
        </Button>
      ) : (
        <Button asChild className="h-10 w-full">
          <Link href={`/login?next=${encodeURIComponent(`/join/${inviteCode}`)}`}>
            <LogIn className="h-4 w-4" aria-hidden="true" />
            <span>Sign in to Join</span>
          </Link>
        </Button>
      )}
    </div>
  );
}
