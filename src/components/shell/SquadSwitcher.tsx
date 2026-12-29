'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, ChevronsUpDown, Plus, Radar } from 'lucide-react';
import type { UserSquadSummary } from '@/lib/queries/war-room';
import type { Squad } from '@/types/domain';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

export interface SquadSwitcherProps {
  currentSquad: Squad;
  userSquads: UserSquadSummary[];
}

export function SquadSwitcher({ currentSquad, userSquads }: SquadSwitcherProps) {
  const router = useRouter();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label="Switch squad workspace"
          className="h-9 max-w-[220px] justify-between gap-2 border-border bg-elevated/70 px-2.5 hover:bg-elevated"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary/15 text-primary ring-1 ring-primary/30">
              <Radar className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <span className="truncate text-sm font-semibold text-foreground">
              {currentSquad.name}
            </span>
          </span>
          <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          Your Squads
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {userSquads.map(({ squad, role }) => {
          const isActive = squad.id === currentSquad.id;
          return (
            <DropdownMenuItem
              key={squad.id}
              onSelect={() => {
                if (!isActive) {
                  router.push(`/s/${squad.id}/jobs`);
                }
              }}
              className="flex items-center justify-between gap-2"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{squad.name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {squad.target_season || role}
                </p>
              </div>
              {isActive ? (
                <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              ) : null}
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/squads/new" className="flex items-center gap-2 font-medium text-primary">
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Create Squad</span>
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
