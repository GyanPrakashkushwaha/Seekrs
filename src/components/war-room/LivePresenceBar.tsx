'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';
import { cn, getInitials } from '@/lib/utils';
import type { WorkspaceSection } from '@/types/domain';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';

export interface PresenceRecord {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  activeSection: WorkspaceSection;
  updatedAt: string;
  onlineAt?: string;
}

export interface LivePresenceBarProps {
  squadId: string;
  currentUser: {
    id: string;
    displayName: string;
    avatarUrl: string | null;
  };
  className?: string;
}

const SECTION_LABELS: Record<WorkspaceSection, string> = {
  jobs: 'Jobs',
  radar: 'Radar',
  mocks: 'Mocks',
  questions: 'Questions',
  roster: 'Roster',
  settings: 'Settings',
};

export function deriveActiveSection(pathname: string | null): WorkspaceSection {
  if (!pathname) return 'jobs';
  if (pathname.includes('/radar')) return 'radar';
  if (pathname.includes('/mocks')) return 'mocks';
  if (pathname.includes('/questions')) return 'questions';
  if (pathname.includes('/roster')) return 'roster';
  if (pathname.includes('/settings')) return 'settings';
  return 'jobs';
}

function isWorkspaceSection(value: unknown): value is WorkspaceSection {
  return (
    value === 'jobs' ||
    value === 'radar' ||
    value === 'mocks' ||
    value === 'questions' ||
    value === 'roster' ||
    value === 'settings'
  );
}

export function LivePresenceBar({
  squadId,
  currentUser,
  className,
}: LivePresenceBarProps) {
  const pathname = usePathname();
  const activeSection = useMemo(() => deriveActiveSection(pathname), [pathname]);

  const [remotePeers, setRemotePeers] = useState<PresenceRecord[]>([]);

  const channelRef = useRef<RealtimeChannel | null>(null);
  const subscribedRef = useRef(false);
  const latestSectionRef = useRef<WorkspaceSection>(activeSection);

  useEffect(() => {
    latestSectionRef.current = activeSection;
  }, [activeSection]);

  useEffect(() => {
    let supabase: ReturnType<typeof createClient>;
    try {
      supabase = createClient();
    } catch {
      return;
    }

    const channel = supabase.channel(`squad:${squadId}:presence`, {
      config: {
        presence: {
          key: currentUser.id,
        },
      },
    });
    channelRef.current = channel;

    channel.on('presence', { event: 'sync' }, () => {
      const state = channel.presenceState<Record<string, unknown>>();
      const byUser = new Map<string, PresenceRecord>();

      for (const [key, presences] of Object.entries(state)) {
        for (const item of presences) {
          const userId =
            typeof item.userId === 'string' && item.userId.length > 0
              ? item.userId
              : key;
          const displayName =
            typeof item.displayName === 'string' && item.displayName.trim().length > 0
              ? item.displayName
              : 'Squad Member';
          const avatarUrl =
            typeof item.avatarUrl === 'string' ? item.avatarUrl : null;
          const section = isWorkspaceSection(item.activeSection)
            ? item.activeSection
            : 'jobs';
          const updatedAt =
            typeof item.updatedAt === 'string'
              ? item.updatedAt
              : typeof item.onlineAt === 'string'
                ? item.onlineAt
                : new Date().toISOString();

          const existing = byUser.get(userId);
          if (!existing || updatedAt >= existing.updatedAt) {
            byUser.set(userId, {
              userId,
              displayName,
              avatarUrl,
              activeSection: section,
              updatedAt,
            });
          }
        }
      }

      setRemotePeers(Array.from(byUser.values()));
    });

    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        subscribedRef.current = true;
        const now = new Date().toISOString();
        void channel.track({
          userId: currentUser.id,
          displayName: currentUser.displayName,
          avatarUrl: currentUser.avatarUrl,
          activeSection: latestSectionRef.current,
          updatedAt: now,
          onlineAt: now,
        });
      } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR') {
        subscribedRef.current = false;
      }
    });

    return () => {
      subscribedRef.current = false;
      channelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [squadId, currentUser.id, currentUser.displayName, currentUser.avatarUrl]);

  useEffect(() => {
    if (channelRef.current && subscribedRef.current) {
      const now = new Date().toISOString();
      void channelRef.current.track({
        userId: currentUser.id,
        displayName: currentUser.displayName,
        avatarUrl: currentUser.avatarUrl,
        activeSection,
        updatedAt: now,
        onlineAt: now,
      });
    }
  }, [activeSection, currentUser.id, currentUser.displayName, currentUser.avatarUrl]);

  const peers = useMemo(() => {
    const byUser = new Map<string, PresenceRecord>();
    for (const peer of remotePeers) {
      if (peer.userId !== currentUser.id) {
        byUser.set(peer.userId, peer);
      }
    }
    byUser.set(currentUser.id, {
      userId: currentUser.id,
      displayName: currentUser.displayName,
      avatarUrl: currentUser.avatarUrl,
      activeSection,
      updatedAt: '',
    });

    return Array.from(byUser.values()).sort((a, b) => {
      if (a.userId === currentUser.id) return -1;
      if (b.userId === currentUser.id) return 1;
      return a.displayName.localeCompare(b.displayName);
    });
  }, [remotePeers, currentUser.id, currentUser.displayName, currentUser.avatarUrl, activeSection]);

  const visiblePeers = peers.slice(0, 4);
  const overflowCount = Math.max(0, peers.length - visiblePeers.length);

  return (
    <div
      aria-label="Online squad members"
      className={cn('flex items-center gap-2', className)}
    >
      <div className="flex items-center gap-1.5">
        {visiblePeers.map((peer) => {
          const isSelf = peer.userId === currentUser.id;
          const sectionLabel = SECTION_LABELS[peer.activeSection];

          return (
            <Tooltip key={peer.userId}>
              <TooltipTrigger asChild>
                <div className="flex items-center gap-1.5 rounded-full border border-border bg-elevated/80 py-0.5 pr-2 pl-0.5">
                  <div className="relative">
                    <Avatar size="sm">
                      {peer.avatarUrl ? (
                        <AvatarImage src={peer.avatarUrl} alt={peer.displayName} />
                      ) : null}
                      <AvatarFallback className="text-[10px]">
                        {getInitials(peer.displayName)}
                      </AvatarFallback>
                    </Avatar>
                    <span
                      aria-hidden="true"
                      className="absolute right-0 bottom-0 h-2 w-2 rounded-full bg-signal-emerald ring-2 ring-surface"
                    />
                  </div>
                  <Badge
                    variant="secondary"
                    className="hidden h-4 px-1.5 text-[10px] font-medium sm:inline-flex"
                  >
                    {sectionLabel}
                  </Badge>
                </div>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                <p className="font-medium">
                  {peer.displayName} {isSelf ? '(You)' : ''}
                </p>
                <p className="text-[11px] opacity-80">Viewing {sectionLabel}</p>
              </TooltipContent>
            </Tooltip>
          );
        })}
        {overflowCount > 0 ? (
          <Badge variant="outline" className="h-6 px-2 font-telemetry text-xs">
            +{overflowCount}
          </Badge>
        ) : null}
      </div>
    </div>
  );
}
