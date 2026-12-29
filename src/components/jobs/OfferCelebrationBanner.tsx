'use client';

import type { CSSProperties } from 'react';
import { PartyPopper, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { OfferCelebrationNotice } from '@/lib/deadline-radar';

const CONFETTI_PIECES = [
  { left: '8%', dx: '-28px', delay: '0ms', color: 'bg-signal-emerald' },
  { left: '16%', dx: '24px', delay: '80ms', color: 'bg-primary' },
  { left: '25%', dx: '-18px', delay: '140ms', color: 'bg-signal-amber' },
  { left: '34%', dx: '32px', delay: '40ms', color: 'bg-signal-sky' },
  { left: '45%', dx: '-24px', delay: '110ms', color: 'bg-signal-emerald' },
  { left: '56%', dx: '20px', delay: '60ms', color: 'bg-signal-rose' },
  { left: '66%', dx: '-30px', delay: '160ms', color: 'bg-primary' },
  { left: '75%', dx: '26px', delay: '30ms', color: 'bg-signal-amber' },
  { left: '84%', dx: '-20px', delay: '120ms', color: 'bg-signal-emerald' },
  { left: '92%', dx: '18px', delay: '90ms', color: 'bg-signal-sky' },
] as const;

export function OfferCelebrationBanner({
  notice,
  showConfetti,
  onInspectJob,
  onDismiss,
}: {
  notice: OfferCelebrationNotice;
  showConfetti: boolean;
  onInspectJob: (jobId: string) => void;
  onDismiss: () => void;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="offer-celebration-banner"
      className="seekrs-offer-glow relative overflow-hidden rounded-xl border border-signal-emerald/45 bg-signal-emerald/10 px-4 py-3"
    >
      {showConfetti ? (
        <div
          className="offer-confetti-burst pointer-events-none absolute inset-0 overflow-hidden"
          aria-hidden="true"
        >
          {CONFETTI_PIECES.map((piece, idx) => {
            const style = {
              left: piece.left,
              top: '6px',
              animationDelay: piece.delay,
              '--confetti-dx': piece.dx,
            } as CSSProperties;
            return (
              <span
                key={idx}
                style={style}
                className={`seekrs-confetti-particle absolute h-2 w-2 rounded-xs ${piece.color}`}
              />
            );
          })}
        </div>
      ) : null}

      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-signal-emerald/40 bg-signal-emerald/20 text-signal-emerald">
            <PartyPopper className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <span>
                🎉 {notice.memberName} landed an Offer at {notice.company}!
              </span>
              <Sparkles className="h-3.5 w-3.5 text-signal-emerald" aria-hidden="true" />
            </p>
            <p className="text-xs text-muted-foreground">{notice.title}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onInspectJob(notice.jobId)}
            className="h-7 border-signal-emerald/40 bg-background/60 text-xs hover:bg-signal-emerald/15"
          >
            View Role
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Dismiss offer celebration"
            onClick={onDismiss}
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}
