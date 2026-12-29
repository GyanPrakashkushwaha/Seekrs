'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { Activity, ArrowUpRight, X } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { cn, formatRelativeTime, getInitials } from '@/lib/utils';
import type {
  ActivityEventWithActor,
  SquadMemberLookup,
} from '@/lib/queries/war-room';
import type { Json } from '@/types/database';
import type { ActivityEvent } from '@/types/domain';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { EmptyState } from '@/components/shared/EmptyState';

export interface SquadPulseDrawerProps {
  squadId: string;
  initialEvents: ActivityEventWithActor[];
  membersById: Record<string, SquadMemberLookup>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function getMetadataRecord(metadata: Json): Record<string, unknown> {
  if (metadata && typeof metadata === 'object' && !Array.isArray(metadata)) {
    return metadata as Record<string, unknown>;
  }
  return {};
}

function strProp(obj: Record<string, unknown>, key: string, fallback = ''): string {
  const value = obj[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : fallback;
}

export function formatActivitySummary(event: Pick<ActivityEvent, 'event_type' | 'metadata'>): string {
  const meta = getMetadataRecord(event.metadata);
  const company = strProp(meta, 'company', 'a company');
  const title = strProp(meta, 'title', 'an item');
  const status = strProp(meta, 'status', 'updated');
  const fileName = strProp(meta, 'fileName', 'a resume');
  const anchorSection = strProp(meta, 'anchorSection', 'resume');

  switch (event.event_type) {
    case 'SQUAD_CREATED':
      return 'created the squad war room';
    case 'MEMBER_JOINED':
      return 'joined the squad';
    case 'JOB_POSTED':
      return `posted ${company} — ${title}`;
    case 'JOB_PINNED':
      return `pinned ${company} — ${title}`;
    case 'JOB_STATUS_UPDATED':
      return `updated ${company} status to ${status}`;
    case 'JOB_OFFER_CELEBRATION':
      return `landed an Offer at ${company}!`;
    case 'MOCK_PROPOSED':
      return `proposed mock "${title}"`;
    case 'MOCK_APPROVED':
      return `approved mock "${title}"`;
    case 'MOCK_DECLINED':
      return `requested changes on "${title}"`;
    case 'MOCK_SLOTS_RESET':
      return `updated slots for "${title}"`;
    case 'MOCK_LOCKED':
      return `locked mock "${title}"`;
    case 'MOCK_RUBRIC_SUBMITTED':
      return `submitted rubric for "${title}"`;
    case 'QUESTION_POSTED':
      return `added question "${title}"`;
    case 'QUESTION_SOLVED':
      return `solved "${title}"`;
    case 'RESUME_UPLOADED':
      return `uploaded ${fileName}`;
    case 'RESUME_COMMENT_ADDED':
      return `commented on ${anchorSection}`;
    case 'RESUME_COMMENT_RESOLVED':
      return `resolved comment on ${anchorSection}`;
    case 'RADAR_ADDED': {
      const startup = strProp(meta, 'startup', company);
      return `added ${startup} to Company Radar`;
    }
    case 'RADAR_UPDATED': {
      const startup = strProp(meta, 'startup', company);
      const hasStatus = strProp(meta, 'status');
      return hasStatus
        ? `updated ${startup} radar status to ${hasStatus}`
        : `updated ${startup} on Company Radar`;
    }
    case 'WORKBOOK_SYNCED': {
      const inserted = typeof meta.insertedCount === 'number' ? meta.insertedCount : null;
      const updated = typeof meta.updatedCount === 'number' ? meta.updatedCount : null;
      if (inserted !== null || updated !== null) {
        return `synced workbook (${inserted ?? 0} added, ${updated ?? 0} updated)`;
      }
      return 'synced Google Workbook';
    }
    default:
      return 'updated the war room';
  }
}

export function resolveActivityTargetPath(
  squadId: string,
  event: Pick<ActivityEvent, 'entity_type' | 'entity_id' | 'metadata'>,
): string {
  const meta = getMetadataRecord(event.metadata);
  const targetPath = strProp(meta, 'targetPath');
  if (
    targetPath.startsWith(`/s/${squadId}/`) &&
    !targetPath.includes('..') &&
    !targetPath.includes('\\')
  ) {
    return targetPath;
  }

  switch (event.entity_type) {
    case 'job':
      return `/s/${squadId}/jobs?job=${encodeURIComponent(event.entity_id)}`;
    case 'mock_proposal':
      return `/s/${squadId}/mocks?mock=${encodeURIComponent(event.entity_id)}`;
    case 'interview_question':
      return `/s/${squadId}/questions?q=${encodeURIComponent(event.entity_id)}`;
    case 'resume':
      return `/s/${squadId}/roster?member=${encodeURIComponent(event.entity_id)}`;
    case 'company_radar':
      return `/s/${squadId}/radar?radar=${encodeURIComponent(event.entity_id)}`;
    case 'workbook':
      return `/s/${squadId}/settings`;
    case 'squad':
    default:
      return `/s/${squadId}/jobs`;
  }
}

function subscribeMediaQuery(query: string) {
  return (callback: () => void) => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return () => {};
    }
    const mql = window.matchMedia(query);
    mql.addEventListener('change', callback);
    return () => mql.removeEventListener('change', callback);
  };
}

function useIsDesktopLg(): boolean {
  return useSyncExternalStore(
    subscribeMediaQuery('(min-width: 1024px)'),
    () =>
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(min-width: 1024px)').matches
        : true,
    () => true,
  );
}

function PulseFeedContent({
  squadId,
  events,
  onNavigate,
}: {
  squadId: string;
  events: ActivityEventWithActor[];
  onNavigate?: () => void;
}) {
  if (events.length === 0) {
    return (
      <div className="p-4">
        <EmptyState
          icon={Activity}
          title="No squad pulse yet"
          description="Real-time updates appear here whenever your squad posts jobs, locks mocks, solves questions, or reviews resumes."
          className="py-10"
        />
      </div>
    );
  }

  return (
    <ScrollArea className="flex-1">
      <div className="divide-y divide-border/70 px-3 py-2">
        {events.map((event) => {
          const summary = formatActivitySummary(event);
          const targetPath = resolveActivityTargetPath(squadId, event);
          const isOffer = event.event_type === 'JOB_OFFER_CELEBRATION';

          return (
            <Link
              key={event.id}
              href={targetPath}
              onClick={onNavigate}
              className={cn(
                'group flex items-start gap-2.5 rounded-lg px-2 py-2.5 transition-colors hover:bg-elevated',
                isOffer && 'bg-signal-emerald/5 hover:bg-signal-emerald/10',
              )}
            >
              <Avatar size="sm" className="mt-0.5">
                {event.actorAvatarUrl ? (
                  <AvatarImage src={event.actorAvatarUrl} alt={event.actorName} />
                ) : null}
                <AvatarFallback className="text-[10px]">
                  {getInitials(event.actorName)}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="text-xs leading-relaxed text-foreground">
                  <span className="font-semibold">{event.actorName}</span>{' '}
                  <span className={cn('text-muted-foreground', isOffer && 'text-signal-emerald font-medium')}>
                    {summary}
                  </span>
                </p>
                <div className="mt-1 flex items-center gap-2 font-telemetry text-[11px] text-muted-foreground">
                  <span>{formatRelativeTime(event.created_at)}</span>
                  <ArrowUpRight
                    className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-100"
                    aria-hidden="true"
                  />
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </ScrollArea>
  );
}

export function SquadPulseDrawer({
  squadId,
  initialEvents,
  membersById,
  open,
  onOpenChange,
}: SquadPulseDrawerProps) {
  const [liveState, setLiveState] = useState<{
    squadId: string;
    events: ActivityEventWithActor[];
  }>({ squadId, events: [] });
  const isDesktop = useIsDesktopLg();

  useEffect(() => {
    let supabase: ReturnType<typeof createClient>;
    try {
      supabase = createClient();
    } catch {
      return;
    }

    const channel = supabase
      .channel(`squad:${squadId}:pulse`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'activity_events',
          filter: `squad_id=eq.${squadId}`,
        },
        (payload) => {
          const row = payload.new as ActivityEvent | undefined;
          if (!row || !row.id) return;

          const actor = membersById[row.actor_id];
          const enriched: ActivityEventWithActor = {
            ...row,
            actorName: actor?.displayName ?? 'Squad Member',
            actorAvatarUrl: actor?.avatarUrl ?? null,
          };

          setLiveState((prev) => {
            const currentEvents = prev.squadId === squadId ? prev.events : [];
            if (currentEvents.some((existing) => existing.id === enriched.id)) {
              return prev;
            }
            return {
              squadId,
              events: [enriched, ...currentEvents].slice(0, 50),
            };
          });
        },
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [squadId, membersById]);

  const events = useMemo(() => {
    const live = liveState.squadId === squadId ? liveState.events : [];
    if (live.length === 0) return initialEvents;
    const seen = new Set<string>();
    const merged: ActivityEventWithActor[] = [];
    for (const item of [...live, ...initialEvents]) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        merged.push(item);
      }
      if (merged.length >= 50) break;
    }
    return merged;
  }, [liveState, squadId, initialEvents]);

  if (!isDesktop) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="right" className="flex w-80 flex-col p-0 sm:max-w-xs">
          <SheetHeader className="border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-signal-emerald" aria-hidden="true" />
              <SheetTitle className="text-sm font-semibold">Squad Pulse</SheetTitle>
            </div>
            <SheetDescription className="text-xs">
              Live stream of squad activity.
            </SheetDescription>
          </SheetHeader>
          <PulseFeedContent
            squadId={squadId}
            events={events}
            onNavigate={() => onOpenChange(false)}
          />
        </SheetContent>
      </Sheet>
    );
  }

  if (!open) {
    return null;
  }

  return (
    <aside
      aria-label="Squad Pulse"
      className="flex w-80 shrink-0 flex-col border-l border-border bg-card"
    >
      <div className="flex h-12 items-center justify-between border-b border-border px-4">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-signal-emerald" aria-hidden="true" />
          <h2 className="text-sm font-semibold tracking-tight text-foreground">
            Squad Pulse
          </h2>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={() => onOpenChange(false)}
          aria-label="Close Squad Pulse"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </div>
      <PulseFeedContent squadId={squadId} events={events} />
    </aside>
  );
}
