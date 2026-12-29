'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CalendarClock, CalendarPlus, Globe } from 'lucide-react';
import { EmptyState } from '@/components/shared/EmptyState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { createClient } from '@/lib/supabase/client';
import { getViewerTimeZone } from '@/lib/timezone';
import { MockProposalCard } from './MockProposalCard';
import { ProposeMockModal } from './ProposeMockModal';
import type { MocksWorkspaceData } from './types';

type MockFilterTab = 'ALL' | 'PENDING' | 'LOCKED' | 'COMPLETED';

export interface MocksWorkspaceClientProps {
  initialData: MocksWorkspaceData;
  initialAction?: string;
  initialMockId?: string;
  initialViewerTimeZone?: string;
}

const emptySubscribe = () => () => {};

export function MocksWorkspaceClient({
  initialData,
  initialAction,
  initialMockId,
  initialViewerTimeZone,
}: MocksWorkspaceClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const detectedTimeZone = useSyncExternalStore(
    emptySubscribe,
    getViewerTimeZone,
    () => 'UTC',
  );
  const viewerTimeZone = initialViewerTimeZone ?? detectedTimeZone;

  const [proposeOpen, setProposeOpen] = useState<boolean>(initialAction === 'new');
  const [activeTab, setActiveTab] = useState<MockFilterTab>('ALL');
  const [createdMockId, setCreatedMockId] = useState<string | null>(null);

  const actionParam = searchParams.get('action');
  const mockParam = searchParams.get('mock');
  const highlightedMockId = mockParam ?? createdMockId ?? initialMockId ?? null;
  const isProposeOpen = proposeOpen || actionParam === 'new';

  useEffect(() => {
    if (mockParam) {
      const element = document.getElementById(`mock-${mockParam}`);
      element?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [mockParam]);

  useEffect(() => {
    if (actionParam === 'new') {
      const timer = setTimeout(() => {
        setProposeOpen(true);
        const nextParams = new URLSearchParams(searchParams.toString());
        nextParams.delete('action');
        const query = nextParams.toString();
        router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
      }, 0);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [actionParam, searchParams, pathname, router]);

  useEffect(() => {
    let supabase: ReturnType<typeof createClient> | null = null;
    try {
      supabase = createClient();
    } catch {
      return;
    }
    const filter = `squad_id=eq.${initialData.squadId}`;
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleRefresh = () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        router.refresh();
      }, 150);
    };

    const channel = supabase
      .channel(`mocks-realtime-${initialData.squadId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mock_proposals', filter },
        scheduleRefresh,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mock_slots', filter },
        scheduleRefresh,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mock_slot_availability', filter },
        scheduleRefresh,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mock_approvals', filter },
        scheduleRefresh,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mock_rubrics', filter },
        scheduleRefresh,
      )
      .subscribe();

    return () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      if (supabase) {
        void supabase.removeChannel(channel);
      }
    };
  }, [initialData.squadId, router]);

  const counts = useMemo(() => {
    let pending = 0;
    let locked = 0;
    let completed = 0;

    for (const item of initialData.proposals) {
      if (item.proposal.status === 'PROPOSED' || item.proposal.status === 'CHANGES_REQUESTED') {
        pending += 1;
      } else if (item.proposal.status === 'LOCKED') {
        locked += 1;
      } else if (item.proposal.status === 'COMPLETED') {
        completed += 1;
      }
    }

    return {
      all: initialData.proposals.length,
      pending,
      locked,
      completed,
    };
  }, [initialData.proposals]);

  const filteredProposals = useMemo(() => {
    switch (activeTab) {
      case 'PENDING':
        return initialData.proposals.filter(
          (item) =>
            item.proposal.status === 'PROPOSED' || item.proposal.status === 'CHANGES_REQUESTED',
        );
      case 'LOCKED':
        return initialData.proposals.filter((item) => item.proposal.status === 'LOCKED');
      case 'COMPLETED':
        return initialData.proposals.filter((item) => item.proposal.status === 'COMPLETED');
      default:
        return initialData.proposals;
    }
  }, [initialData.proposals, activeTab]);

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              Mock Interview Scheduler
            </h1>
            <Badge variant="outline" className="font-mono text-xs">
              <Globe className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              {viewerTimeZone}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Align across distributed timezones, auto-lock winning overlap slots, export calendar
            invites, and log structured rubrics.
          </p>
        </div>

        <Button type="button" onClick={() => setProposeOpen(true)}>
          <CalendarPlus className="h-4 w-4" aria-hidden="true" />
          Propose Mock
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as MockFilterTab)}>
          <TabsList>
            <TabsTrigger value="ALL">All ({counts.all})</TabsTrigger>
            <TabsTrigger value="PENDING">Pending ({counts.pending})</TabsTrigger>
            <TabsTrigger value="LOCKED">Locked ({counts.locked})</TabsTrigger>
            <TabsTrigger value="COMPLETED">Completed ({counts.completed})</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {filteredProposals.length === 0 ? (
        <EmptyState
          icon={CalendarClock}
          title={
            initialData.proposals.length === 0
              ? 'No mock interviews proposed yet'
              : 'No mocks match this filter'
          }
          description={
            initialData.proposals.length === 0
              ? 'Propose 2–4 candidate UTC slots with your squadmates. Once both participants confirm overlap and approve, Seekrs locks the earliest winning slot automatically.'
              : 'Switch tabs or propose a new mock interview session for your squad.'
          }
          action={
            <Button type="button" onClick={() => setProposeOpen(true)}>
              <CalendarPlus className="h-4 w-4" aria-hidden="true" />
              Propose Mock
            </Button>
          }
        />
      ) : (
        <div className="space-y-4">
          {filteredProposals.map((bundle) => (
            <MockProposalCard
              key={bundle.proposal.id}
              bundle={bundle}
              members={initialData.members}
              currentUserId={initialData.currentUserId}
              viewerTimeZone={viewerTimeZone}
              highlighted={highlightedMockId === bundle.proposal.id}
            />
          ))}
        </div>
      )}

      <ProposeMockModal
        open={isProposeOpen}
        onOpenChange={setProposeOpen}
        squadId={initialData.squadId}
        currentUserId={initialData.currentUserId}
        members={initialData.members}
        jobs={initialData.jobs}
        viewerTimeZone={viewerTimeZone}
        onCreated={(proposalId) => {
          setCreatedMockId(proposalId);
          setActiveTab('ALL');
          router.refresh();
        }}
      />
    </div>
  );
}
