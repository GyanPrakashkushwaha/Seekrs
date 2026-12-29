'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useTheme } from '@/components/shared/ThemeProvider';
import {
  Activity,
  BookOpenCheck,
  Briefcase,
  CalendarClock,
  Compass,
  FileUp,
  PlusCircle,
  Settings,
  SunMoon,
  Users,
} from 'lucide-react';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '@/components/ui/command';

export interface CommandPaletteProps {
  squadId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onTogglePulse: () => void;
}

const CHORD_TIMEOUT_MS = 1000;

export function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof HTMLElement === 'undefined') return false;
  if (!(target instanceof HTMLElement)) return false;

  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    return true;
  }

  if (target.isContentEditable) {
    return true;
  }

  if (target.getAttribute('contenteditable') === 'true') {
    return true;
  }

  return target.closest('[contenteditable="true"]') !== null;
}

export function CommandPalette({
  squadId,
  open,
  onOpenChange,
  onTogglePulse,
}: CommandPaletteProps) {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const lastGTimeRef = useRef<number>(0);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const key = event.key.toLowerCase();

      if ((event.metaKey || event.ctrlKey) && key === 'k') {
        event.preventDefault();
        lastGTimeRef.current = 0;
        onOpenChange(!open);
        return;
      }

      if (open || event.metaKey || event.ctrlKey || event.altKey) {
        lastGTimeRef.current = 0;
        return;
      }

      if (isEditableElement(event.target) || isEditableElement(document.activeElement)) {
        lastGTimeRef.current = 0;
        return;
      }

      const now = Date.now();
      if (key === 'g') {
        lastGTimeRef.current = now;
        return;
      }

      if (lastGTimeRef.current > 0 && now - lastGTimeRef.current <= CHORD_TIMEOUT_MS) {
        let targetRoute: string | null = null;
        if (key === 'j') targetRoute = `/s/${squadId}/jobs`;
        else if (key === 'w') targetRoute = `/s/${squadId}/radar`;
        else if (key === 'm') targetRoute = `/s/${squadId}/mocks`;
        else if (key === 'q') targetRoute = `/s/${squadId}/questions`;
        else if (key === 'r') targetRoute = `/s/${squadId}/roster`;

        lastGTimeRef.current = 0;
        if (targetRoute) {
          event.preventDefault();
          router.push(targetRoute);
        }
        return;
      }

      lastGTimeRef.current = 0;
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onOpenChange, router, squadId]);

  function runRoute(path: string) {
    onOpenChange(false);
    router.push(path);
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Mission Control Command Palette"
      description="Quick actions and keyboard navigation across your squad war room."
    >
      <CommandInput placeholder="Type a command or jump to a section..." />
      <CommandList>
        <CommandEmpty>No matching commands found.</CommandEmpty>

        <CommandGroup heading="Quick Actions">
          <CommandItem onSelect={() => runRoute(`/s/${squadId}/jobs?action=new`)}>
            <PlusCircle aria-hidden="true" />
            <span>Post Job Opportunity</span>
          </CommandItem>
          <CommandItem onSelect={() => runRoute(`/s/${squadId}/radar?action=new`)}>
            <Compass aria-hidden="true" />
            <span>+ Add Radar Company</span>
          </CommandItem>
          <CommandItem onSelect={() => runRoute(`/s/${squadId}/mocks?action=new`)}>
            <CalendarClock aria-hidden="true" />
            <span>Propose Mock Interview</span>
          </CommandItem>
          <CommandItem onSelect={() => runRoute(`/s/${squadId}/questions?action=new`)}>
            <BookOpenCheck aria-hidden="true" />
            <span>Add Interview Question</span>
          </CommandItem>
          <CommandItem onSelect={() => runRoute(`/s/${squadId}/roster?action=upload-resume`)}>
            <FileUp aria-hidden="true" />
            <span>Upload Resume</span>
          </CommandItem>
          <CommandItem
            onSelect={() => {
              onOpenChange(false);
              setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
            }}
          >
            <SunMoon aria-hidden="true" />
            <span>Toggle Theme</span>
          </CommandItem>
          <CommandItem
            onSelect={() => {
              onOpenChange(false);
              onTogglePulse();
            }}
          >
            <Activity aria-hidden="true" />
            <span>Toggle Squad Pulse</span>
          </CommandItem>
        </CommandGroup>

        <CommandSeparator />

        <CommandGroup heading="Navigation">
          <CommandItem onSelect={() => runRoute(`/s/${squadId}/jobs`)}>
            <Briefcase aria-hidden="true" />
            <span>Jobs Board</span>
            <CommandShortcut className="font-telemetry">G J</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => runRoute(`/s/${squadId}/radar`)}>
            <Compass aria-hidden="true" />
            <span>Company Radar</span>
            <CommandShortcut className="font-telemetry">G W</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => runRoute(`/s/${squadId}/mocks`)}>
            <CalendarClock aria-hidden="true" />
            <span>Mock Scheduler</span>
            <CommandShortcut className="font-telemetry">G M</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => runRoute(`/s/${squadId}/questions`)}>
            <BookOpenCheck aria-hidden="true" />
            <span>Question Vault</span>
            <CommandShortcut className="font-telemetry">G Q</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => runRoute(`/s/${squadId}/roster`)}>
            <Users aria-hidden="true" />
            <span>Squad Roster</span>
            <CommandShortcut className="font-telemetry">G R</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={() => runRoute(`/s/${squadId}/settings`)}>
            <Settings aria-hidden="true" />
            <span>Squad Settings</span>
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
