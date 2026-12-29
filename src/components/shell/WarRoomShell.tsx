'use client';

import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';

function subscribeDesktopLg(callback: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mql = window.matchMedia('(min-width: 1024px)');
  mql.addEventListener('change', callback);
  return () => mql.removeEventListener('change', callback);
}

function useIsDesktopLg(): boolean {
  return useSyncExternalStore(
    subscribeDesktopLg,
    () =>
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(min-width: 1024px)').matches
        : true,
    () => true,
  );
}
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Activity,
  BookOpenCheck,
  Briefcase,
  CalendarClock,
  Command as CommandIcon,
  Compass,
  LogOut,
  Settings,
  Users,
} from 'lucide-react';
import { signOutAction } from '@/lib/actions/squads';
import type {
  ActivityEventWithActor,
  SquadMemberLookup,
  UserSquadSummary,
  WeeklyMomentum,
} from '@/lib/queries/war-room';
import type { Squad, WorkspaceSection } from '@/types/domain';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { ThemeToggle } from '@/components/shared/ThemeToggle';
import { SquadSwitcher } from '@/components/shell/SquadSwitcher';
import {
  LivePresenceBar,
  deriveActiveSection,
} from '@/components/war-room/LivePresenceBar';
import { WeeklyMomentumStrip } from '@/components/war-room/WeeklyMomentumStrip';
import { SquadPulseDrawer } from '@/components/war-room/SquadPulseDrawer';
import { CommandPalette } from '@/components/war-room/CommandPalette';

export interface WarRoomShellProps {
  squad: Squad;
  currentUser: {
    id: string;
    displayName: string;
    avatarUrl: string | null;
  };
  userSquads: UserSquadSummary[];
  membersById: Record<string, SquadMemberLookup>;
  weeklyMomentum: WeeklyMomentum;
  initialActivities: ActivityEventWithActor[];
  children: ReactNode;
}

export function WarRoomShell({
  squad,
  currentUser,
  userSquads,
  membersById,
  weeklyMomentum,
  initialActivities,
  children,
}: WarRoomShellProps) {
  const pathname = usePathname();
  const activeSection = deriveActiveSection(pathname);
  const isDesktopLg = useIsDesktopLg();
  const [desktopPulseOpen, setDesktopPulseOpen] = useState(true);
  const [mobilePulseOpen, setMobilePulseOpen] = useState(false);
  const pulseOpen = isDesktopLg ? desktopPulseOpen : mobilePulseOpen;
  const setPulseOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    if (isDesktopLg) {
      setDesktopPulseOpen(next);
    } else {
      setMobilePulseOpen(next);
    }
  };
  const [commandOpen, setCommandOpen] = useState(false);

  useEffect(() => {
    document.cookie = `seekrs_last_squad=${encodeURIComponent(squad.id)}; path=/; max-age=2592000; SameSite=Lax`;
  }, [squad.id]);

  const navItems: Array<{
    key: WorkspaceSection;
    label: string;
    href: string;
    icon: typeof Briefcase;
  }> = [
    {
      key: 'jobs',
      label: 'Jobs',
      href: `/s/${squad.id}/jobs`,
      icon: Briefcase,
    },
    {
      key: 'radar',
      label: 'Radar',
      href: `/s/${squad.id}/radar`,
      icon: Compass,
    },
    {
      key: 'mocks',
      label: 'Mocks',
      href: `/s/${squad.id}/mocks`,
      icon: CalendarClock,
    },
    {
      key: 'questions',
      label: 'Questions',
      href: `/s/${squad.id}/questions`,
      icon: BookOpenCheck,
    },
    {
      key: 'roster',
      label: 'Roster',
      href: `/s/${squad.id}/roster`,
      icon: Users,
    },
    {
      key: 'settings',
      label: 'Settings',
      href: `/s/${squad.id}/settings`,
      icon: Settings,
    },
  ];

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-canvas text-foreground">
      {/* Top Telemetry Bar (56px) */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-surface px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-3">
          <SquadSwitcher currentSquad={squad} userSquads={userSquads} />
          <WeeklyMomentumStrip
            momentum={weeklyMomentum}
            className="hidden lg:flex"
          />
        </div>

        <div className="flex items-center gap-2">
          <LivePresenceBar
            squadId={squad.id}
            currentUser={currentUser}
            className="hidden sm:flex"
          />

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setCommandOpen(true)}
            aria-label="Open Command Palette"
            className="h-8 gap-2 border-border bg-card px-2.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <CommandIcon className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden md:inline">Command</span>
            <kbd className="rounded border border-border bg-elevated px-1.5 py-0.5 font-telemetry text-[10px] font-medium text-foreground">
              ⌘K
            </kbd>
          </Button>

          <ThemeToggle />

          <Button
            type="button"
            variant={pulseOpen ? 'secondary' : 'outline'}
            size="sm"
            onClick={() => setPulseOpen((prev) => !prev)}
            aria-label="Toggle Squad Pulse"
            aria-expanded={pulseOpen}
            className="h-8 gap-1.5 border-border px-2.5 text-xs"
          >
            <Activity
              className={cn(
                'h-3.5 w-3.5',
                pulseOpen ? 'text-signal-emerald' : 'text-muted-foreground',
              )}
              aria-hidden="true"
            />
            <span className="hidden xl:inline">Pulse</span>
          </Button>
        </div>
      </header>

      {/* Main Cockpit Row */}
      <div className="flex min-h-0 flex-1">
        {/* Slim Left Navigation Rail (64px desktop) */}
        <nav
          aria-label="Squad workspace navigation"
          className="hidden w-16 shrink-0 flex-col items-center justify-between border-r border-border bg-surface py-3 md:flex"
        >
          <div className="flex flex-col items-center gap-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.key;
              return (
                <Tooltip key={item.key}>
                  <TooltipTrigger asChild>
                    <Link
                      href={item.href}
                      aria-label={item.label}
                      aria-current={isActive ? 'page' : undefined}
                      className={cn(
                        'flex h-11 w-11 flex-col items-center justify-center gap-0.5 rounded-xl border border-transparent text-[10px] font-medium transition-colors',
                        isActive
                          ? 'border-primary/30 bg-primary/15 text-primary'
                          : 'text-muted-foreground hover:bg-elevated hover:text-foreground',
                      )}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      <span className="leading-none">{item.label}</span>
                    </Link>
                  </TooltipTrigger>
                  <TooltipContent side="right">{item.label}</TooltipContent>
                </Tooltip>
              );
            })}
          </div>

          <form action={signOutAction}>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="submit"
                  variant="ghost"
                  size="icon"
                  aria-label="Sign out"
                  className="h-10 w-10 text-muted-foreground hover:text-destructive"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">Sign out</TooltipContent>
            </Tooltip>
          </form>
        </nav>

        {/* Center Workspace Content */}
        <main className="min-w-0 flex-1 overflow-y-auto pb-16 md:pb-0">
          {children}
        </main>

        {/* Collapsible Right Squad Pulse Drawer */}
        <SquadPulseDrawer
          squadId={squad.id}
          initialEvents={initialActivities}
          membersById={membersById}
          open={pulseOpen}
          onOpenChange={setPulseOpen}
        />
      </div>

      {/* Fixed Mobile Bottom Tab Bar (56px, <768px) */}
      <nav
        aria-label="Mobile workspace navigation"
        className="fixed inset-x-0 bottom-0 z-40 flex h-14 items-center justify-around border-t border-border bg-surface/95 px-1 backdrop-blur-sm md:hidden"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.key;
          return (
            <Link
              key={item.key}
              href={item.href}
              aria-label={item.label}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'flex flex-1 flex-col items-center justify-center gap-0.5 py-1 text-[10px] font-medium transition-colors',
                isActive ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{item.label}</span>
            </Link>
          );
        })}
        <form action={signOutAction} className="flex flex-1 justify-center">
          <button
            type="submit"
            aria-label="Sign out"
            className="flex flex-col items-center justify-center gap-0.5 py-1 text-[10px] font-medium text-muted-foreground hover:text-destructive"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>Out</span>
          </button>
        </form>
      </nav>

      {/* Global Cmd+K Command Palette */}
      <CommandPalette
        squadId={squad.id}
        open={commandOpen}
        onOpenChange={setCommandOpen}
        onTogglePulse={() => setPulseOpen((prev) => !prev)}
      />
    </div>
  );
}
