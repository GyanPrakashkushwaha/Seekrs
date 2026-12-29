'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  Briefcase,
  CalendarRange,
  CheckCircle2,
  Eye,
  LayoutGrid,
  Plus,
  RefreshCw,
  Search,
  Table2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { EmptyState } from '@/components/shared/EmptyState';
import { createClient } from '@/lib/supabase/client';
import { JOB_STATUSES, WORK_MODES } from '@/lib/validators/job';
import {
  deleteJob,
  toggleJobPin,
  toggleJobUpvote,
  updateJobMemberStatus,
} from '@/lib/actions/jobs';
import {
  classifyDeadline,
  filterAndSortJobs,
  type JobBoardItem,
  type JobBoardView,
  type JobSortOption,
  type OfferCelebrationNotice,
  type SquadJobMember,
} from '@/lib/deadline-radar';
import type { Job, JobStatus, Squad, WorkMode } from '@/types/domain';
import type { WorkbookSyncSummary } from '@/lib/queries/jobs';
import { DeadlineRadarRibbon } from './DeadlineRadarRibbon';
import { JobAgendaView } from './JobAgendaView';
import { JobCard } from './JobCard';
import { JobDetailSheet } from './JobDetailSheet';
import { JobFormModal } from './JobFormModal';
import { JobStatusMatrix } from './JobStatusMatrix';
import { OfferCelebrationBanner } from './OfferCelebrationBanner';
import { PinnedPrioritiesSection } from './PinnedPrioritiesSection';

function mapDbJobToBoardItem(
  row: Job,
  currentUserId: string,
  members: ReadonlyArray<SquadJobMember>,
  existing?: JobBoardItem,
): JobBoardItem {
  const memberStatuses: Record<string, JobStatus> = existing
    ? { ...existing.memberStatuses }
    : {};
  for (const m of members) {
    if (!memberStatuses[m.userId]) {
      memberStatuses[m.userId] = 'Not Applied';
    }
  }

  return {
    id: row.id,
    squadId: row.squad_id,
    createdBy: row.created_by,
    url: row.url,
    normalizedUrl: row.normalized_url,
    company: row.company,
    title: row.title,
    location: row.location,
    workMode: row.work_mode,
    compensation: row.compensation,
    deadlineAt: row.deadline_at,
    notes: row.notes,
    tags: row.tags,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    isPinned: existing?.isPinned ?? false,
    pinOrder: existing?.pinOrder ?? null,
    pinnedBy: existing?.pinnedBy ?? null,
    upvotesCount: existing?.upvotesCount ?? 0,
    hasUserUpvoted: existing?.hasUserUpvoted ?? false,
    myStatus: memberStatuses[currentUserId] ?? 'Not Applied',
    memberStatuses,
    bucket: row.bucket ?? '',
    stage: row.stage ?? '',
    eligibility: row.eligibility ?? '',
    fitScore:
      row.fit_score === null || row.fit_score === undefined
        ? null
        : Number.isFinite(Number(row.fit_score))
          ? Number(row.fit_score)
          : null,
    sheetTag: row.sheet_tag ?? '',
    postedDeadlineRaw: row.posted_deadline_raw ?? '',
    actionNote: row.action_note ?? '',
    sheetStatus: row.sheet_status ?? '',
    addedOn: row.added_on ?? null,
    externalKey: row.external_key ?? null,
    sourceTab: row.source_tab ?? null,
    isArchivedInSheet: row.is_archived_in_sheet ?? false,
  };
}

export function JobsBoardClient({
  squad,
  currentUserId,
  currentUserRole,
  members,
  initialJobs,
  initialOffers,
  workbookSync,
}: {
  squad: Pick<Squad, 'id' | 'name' | 'target_season' | 'role_focus'>;
  currentUserId: string;
  currentUserRole: 'owner' | 'member';
  members: SquadJobMember[];
  initialJobs: JobBoardItem[];
  initialOffers: OfferCelebrationNotice[];
  workbookSync?: WorkbookSyncSummary;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [jobs, setJobs] = useState<JobBoardItem[]>(initialJobs);
  const [view, setView] = useState<JobBoardView>('board');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<JobSortOption>('pinned');
  const [workModeFilter, setWorkModeFilter] = useState<'ALL' | WorkMode>('ALL');
  const [tagFilter, setTagFilter] = useState<'ALL' | string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | JobStatus>('ALL');
  const [sourceTabFilter, setSourceTabFilter] = useState<'ALL' | string>('ALL');
  const [bucketFilter, setBucketFilter] = useState<'ALL' | string>('ALL');
  const [trackFilter, setTrackFilter] = useState<'ALL' | string>('ALL');
  const [minFitFilter, setMinFitFilter] = useState<'ALL' | string>('ALL');
  const [isSyncingWorkbook, setIsSyncingWorkbook] = useState(false);

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<JobBoardItem | null>(null);
  const [detailJobId, setDetailJobId] = useState<string | null>(null);
  const [highlightedJobId, setHighlightedJobId] = useState<string | null>(null);

  const [activeOffer, setActiveOffer] = useState<OfferCelebrationNotice | null>(
    initialOffers[0] ?? null,
  );
  const [showConfetti, setShowConfetti] = useState(false);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const confettiTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [prevInitialJobs, setPrevInitialJobs] = useState<JobBoardItem[]>(initialJobs);
  if (initialJobs !== prevInitialJobs) {
    setPrevInitialJobs(initialJobs);
    setJobs(initialJobs);
  }

  // Handle ?action=new and ?job=[id] URL contracts
  useEffect(() => {
    const actionParam = searchParams.get('action');
    const jobParam = searchParams.get('job');

    if (actionParam === 'new') {
      queueMicrotask(() => {
        setEditingJob(null);
        setFormModalOpen(true);
      });
      const next = new URLSearchParams(searchParams.toString());
      next.delete('action');
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    }

    if (jobParam) {
      queueMicrotask(() => {
        setDetailJobId(jobParam);
      });
    }
  }, [searchParams, pathname, router]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      if (confettiTimerRef.current) clearTimeout(confettiTimerRef.current);
    };
  }, []);

  const triggerOfferCelebration = useCallback((notice: OfferCelebrationNotice) => {
    setActiveOffer(notice);
    setShowConfetti(true);
    if (confettiTimerRef.current) clearTimeout(confettiTimerRef.current);
    confettiTimerRef.current = setTimeout(() => {
      setShowConfetti(false);
    }, 2200);
  }, []);

  // Supabase Realtime postgres_changes subscription for live squad sync
  useEffect(() => {
    let channel: ReturnType<ReturnType<typeof createClient>['channel']> | null = null;
    try {
      const supabase = createClient();
      channel = supabase
        .channel(`jobs-board-${squad.id}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'jobs',
            filter: `squad_id=eq.${squad.id}`,
          },
          () => {
            router.refresh();
          },
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'job_pins',
            filter: `squad_id=eq.${squad.id}`,
          },
          () => {
            router.refresh();
          },
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'job_upvotes',
            filter: `squad_id=eq.${squad.id}`,
          },
          () => {
            router.refresh();
          },
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'job_member_statuses',
            filter: `squad_id=eq.${squad.id}`,
          },
          () => {
            router.refresh();
          },
        )
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'activity_events',
            filter: `squad_id=eq.${squad.id}`,
          },
          (payload) => {
            const row = payload.new as {
              id?: string;
              actor_id?: string;
              event_type?: string;
              entity_id?: string;
              created_at?: string;
              metadata?: Record<string, unknown>;
            };
            if (row.event_type === 'JOB_OFFER_CELEBRATION' && row.entity_id) {
              const meta = row.metadata ?? {};
              const actorMember = members.find((m) => m.userId === row.actor_id);
              triggerOfferCelebration({
                id: row.id ?? String(Date.now()),
                jobId: row.entity_id,
                actorId: row.actor_id ?? '',
                memberName:
                  typeof meta.memberName === 'string' && meta.memberName
                    ? meta.memberName
                    : (actorMember?.displayName ?? 'A squad member'),
                company: typeof meta.company === 'string' ? meta.company : 'Company',
                title: typeof meta.title === 'string' ? meta.title : 'Role',
                createdAt: row.created_at ?? new Date().toISOString(),
              });
            }
          },
        )
        .subscribe();

      return () => {
        if (channel) {
          void supabase.removeChannel(channel);
        }
      };
    } catch {
      // Allow clean rendering in isolated unit test environments without env vars
      return undefined;
    }
  }, [squad.id, members, router, triggerOfferCelebration]);

  const allTags = useMemo(() => {
    const tagSet = new Set<string>();
    for (const job of jobs) {
      for (const tag of job.tags) {
        tagSet.add(tag);
      }
    }
    return Array.from(tagSet).sort((a, b) => a.localeCompare(b));
  }, [jobs]);

  const allSourceTabs = useMemo(() => {
    const set = new Set<string>();
    for (const job of jobs) {
      const tab = job.sourceTab?.trim();
      if (tab) set.add(tab);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [jobs]);

  const allBuckets = useMemo(() => {
    const set = new Set<string>();
    for (const job of jobs) {
      const b = job.bucket?.trim();
      if (b) set.add(b);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [jobs]);

  const allTracks = useMemo(() => {
    const set = new Set<string>();
    for (const job of jobs) {
      const t = job.sheetTag?.trim();
      if (t) set.add(t);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [jobs]);

  const parsedMinFit =
    minFitFilter === 'ALL' ? null : Number.isFinite(Number(minFitFilter)) ? Number(minFitFilter) : null;

  const filteredJobs = useMemo(
    () =>
      filterAndSortJobs(jobs, {
        search,
        workMode: workModeFilter,
        tag: tagFilter,
        myStatus: statusFilter,
        sourceTab: sourceTabFilter,
        bucket: bucketFilter,
        track: trackFilter,
        minFitScore: parsedMinFit,
        sortBy,
      }),
    [
      jobs,
      search,
      workModeFilter,
      tagFilter,
      statusFilter,
      sourceTabFilter,
      bucketFilter,
      trackFilter,
      parsedMinFit,
      sortBy,
    ],
  );

  const urgentTotal = useMemo(
    () => jobs.filter((j) => classifyDeadline(j.deadlineAt).urgency === 'urgent').length,
    [jobs],
  );

  const detailJob = useMemo(
    () => jobs.find((j) => j.id === detailJobId) ?? null,
    [jobs, detailJobId],
  );

  const handleFocusJob = useCallback((jobId: string) => {
    setHighlightedJobId(jobId);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedJobId(null);
    }, 2400);

    requestAnimationFrame(() => {
      const el = document.getElementById(`job-card-${jobId}`);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else if (!el) {
        setDetailJobId(jobId);
      }
    });
  }, []);

  const handleToggleUpvote = useCallback(
    async (jobId: string) => {
      const target = jobs.find((j) => j.id === jobId);
      if (!target) return;

      const optimisticUpvoted = !target.hasUserUpvoted;
      setJobs((prev) =>
        prev.map((j) =>
          j.id === jobId
            ? {
                ...j,
                hasUserUpvoted: optimisticUpvoted,
                upvotesCount: Math.max(0, j.upvotesCount + (optimisticUpvoted ? 1 : -1)),
              }
            : j,
        ),
      );

      const res = await toggleJobUpvote({ squadId: squad.id, jobId });
      if (!res.ok) {
        toast.error(res.error ?? 'Could not update upvote');
        setJobs((prev) => prev.map((j) => (j.id === jobId ? target : j)));
      }
    },
    [jobs, squad.id],
  );

  const handleTogglePin = useCallback(
    async (jobId: string) => {
      const target = jobs.find((j) => j.id === jobId);
      if (!target) return;

      const optimisticPinned = !target.isPinned;
      const maxOrder = jobs.reduce((acc, j) => Math.max(acc, j.pinOrder ?? 0), 0);

      setJobs((prev) =>
        prev.map((j) =>
          j.id === jobId
            ? {
                ...j,
                isPinned: optimisticPinned,
                pinOrder: optimisticPinned ? maxOrder + 1 : null,
                pinnedBy: optimisticPinned ? currentUserId : null,
              }
            : j,
        ),
      );

      const res = await toggleJobPin({ squadId: squad.id, jobId });
      if (!res.ok) {
        toast.error(res.error ?? 'Could not update pin');
        setJobs((prev) => prev.map((j) => (j.id === jobId ? target : j)));
      } else {
        toast.success(optimisticPinned ? 'Pinned to squad priorities' : 'Removed from priorities');
      }
    },
    [jobs, squad.id, currentUserId],
  );

  const handleUpdateStatus = useCallback(
    async (jobId: string, nextStatus: JobStatus) => {
      const target = jobs.find((j) => j.id === jobId);
      if (!target) return;

      const previousStatus = target.myStatus;
      if (previousStatus === nextStatus) return;

      setJobs((prev) =>
        prev.map((j) =>
          j.id === jobId
            ? {
                ...j,
                myStatus: nextStatus,
                memberStatuses: {
                  ...j.memberStatuses,
                  [currentUserId]: nextStatus,
                },
              }
            : j,
        ),
      );

      const res = await updateJobMemberStatus({
        squadId: squad.id,
        jobId,
        status: nextStatus,
      });

      if (!res.ok || !res.data) {
        toast.error(res.error ?? 'Could not update status');
        setJobs((prev) => prev.map((j) => (j.id === jobId ? target : j)));
        return;
      }

      if (res.data.isOfferCelebration) {
        triggerOfferCelebration({
          id: `local-${Date.now()}`,
          jobId,
          actorId: currentUserId,
          memberName: res.data.memberName,
          company: res.data.company,
          title: res.data.title,
          createdAt: new Date().toISOString(),
        });
        toast.success(`🎉 Offer celebrated for ${res.data.company}!`);
      }
    },
    [jobs, squad.id, currentUserId, triggerOfferCelebration],
  );

  const handleDeleteJob = useCallback(
    async (jobId: string) => {
      const res = await deleteJob({ squadId: squad.id, jobId });
      if (!res.ok) {
        toast.error(res.error ?? 'Failed to delete job');
        return;
      }
      setJobs((prev) => prev.filter((j) => j.id !== jobId));
      toast.success('Job opportunity removed');
    },
    [squad.id],
  );

  const handleSyncWorkbook = useCallback(async () => {
    if (isSyncingWorkbook) return;
    setIsSyncingWorkbook(true);
    const mode = workbookSync?.authMode === 'public_readonly' ? 'pull' : 'two_way';
    try {
      const response = await fetch('/api/sync/workbook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ squadId: squad.id, mode }),
      });
      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        message?: string;
      } | null;

      if (!response.ok || payload?.ok === false) {
        toast.error(payload?.error ?? payload?.message ?? 'Workbook sync failed.');
        return;
      }

      toast.success(
        mode === 'pull'
          ? 'Workbook pulled successfully (read-only)'
          : 'Workbook synced two-way',
      );
      router.refresh();
    } catch {
      toast.error('Network error while syncing workbook.');
    } finally {
      setIsSyncingWorkbook(false);
    }
  }, [isSyncingWorkbook, workbookSync?.authMode, squad.id, router]);

  const hasActiveFilters =
    search.trim() !== '' ||
    workModeFilter !== 'ALL' ||
    tagFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    sourceTabFilter !== 'ALL' ||
    bucketFilter !== 'ALL' ||
    trackFilter !== 'ALL' ||
    minFitFilter !== 'ALL';

  function resetFilters() {
    setSearch('');
    setWorkModeFilter('ALL');
    setTagFilter('ALL');
    setStatusFilter('ALL');
    setSourceTabFilter('ALL');
    setBucketFilter('ALL');
    setTrackFilter('ALL');
    setMinFitFilter('ALL');
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              Shared Jobs Board
            </h1>
            <span className="font-telemetry rounded-full border border-border bg-secondary/70 px-2.5 py-0.5 text-xs text-muted-foreground">
              {jobs.length} roles{urgentTotal > 0 ? ` · ${urgentTotal} urgent` : ''}
            </span>
          </div>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {squad.name}
            {squad.target_season ? ` · ${squad.target_season}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {workbookSync?.connected ? (
            <>
              {isSyncingWorkbook ? (
                <Badge
                  variant="secondary"
                  className="gap-1 border border-border bg-secondary/70 text-xs font-medium text-muted-foreground"
                >
                  <RefreshCw className="h-3 w-3 animate-spin" aria-hidden="true" />
                  Syncing
                </Badge>
              ) : workbookSync.pendingConflictsCount > 0 ? (
                <Badge
                  variant="outline"
                  className="gap-1 border-signal-amber/45 bg-signal-amber/15 text-xs font-medium text-signal-amber"
                >
                  <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                  {workbookSync.pendingConflictsCount}{' '}
                  {workbookSync.pendingConflictsCount === 1 ? 'Conflict' : 'Conflicts'}
                </Badge>
              ) : workbookSync.authMode === 'public_readonly' ? (
                <Badge
                  variant="outline"
                  className="gap-1 border-border bg-secondary/60 text-xs font-medium text-muted-foreground"
                >
                  <Eye className="h-3 w-3" aria-hidden="true" />
                  Read-Only
                </Badge>
              ) : (
                <Badge
                  variant="outline"
                  className="gap-1 border-signal-emerald/40 bg-signal-emerald/10 text-xs font-medium text-signal-emerald"
                >
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  Synced
                </Badge>
              )}

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleSyncWorkbook}
                disabled={isSyncingWorkbook || !workbookSync.isEnabled}
                className="gap-1.5"
              >
                <RefreshCw
                  className={isSyncingWorkbook ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'}
                  aria-hidden="true"
                />
                <span>Sync Workbook</span>
              </Button>
            </>
          ) : null}

          <Button
            type="button"
            onClick={() => {
              setEditingJob(null);
              setFormModalOpen(true);
            }}
            className="gap-1.5"
          >
            <Plus className="h-4 w-4" />
            <span>Post Job</span>
          </Button>
        </div>
      </div>

      {/* Live Offer Celebration Banner */}
      {activeOffer ? (
        <OfferCelebrationBanner
          notice={activeOffer}
          showConfetti={showConfetti}
          onInspectJob={(id) => setDetailJobId(id)}
          onDismiss={() => {
            setActiveOffer(null);
            setShowConfetti(false);
          }}
        />
      ) : null}

      {/* Interactive 14-Day Deadline Radar Ribbon */}
      <DeadlineRadarRibbon jobs={jobs} onSelectJob={handleFocusJob} />

      {/* Docked Pinned Priorities */}
      <PinnedPrioritiesSection
        jobs={jobs}
        highlightedJobId={highlightedJobId}
        onOpenDetail={(id) => setDetailJobId(id)}
        onTogglePin={handleTogglePin}
        onToggleUpvote={handleToggleUpvote}
        onUpdateStatus={handleUpdateStatus}
      />

      {/* Filter, Search, Sort & Triple Board View Switcher */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card/70 p-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[210px] flex-1 sm:max-w-xs">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              aria-label="Search opportunities"
              placeholder="Search company, role, tag..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 pl-8 text-xs"
            />
          </div>

          <Select
            value={sortBy}
            onValueChange={(v) => setSortBy(v as JobSortOption)}
          >
            <SelectTrigger aria-label="Sort jobs" size="sm" className="h-8 w-[160px] text-xs">
              <SelectValue placeholder="Sort by" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="pinned">Sort: Pinned</SelectItem>
              <SelectItem value="deadline">Sort: Deadline Soonest</SelectItem>
              <SelectItem value="upvotes">Sort: Most Upvoted</SelectItem>
              <SelectItem value="company">Sort: Company</SelectItem>
              <SelectItem value="my_status">Sort: My Status</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={workModeFilter}
            onValueChange={(v) => setWorkModeFilter(v as 'ALL' | WorkMode)}
          >
            <SelectTrigger aria-label="Filter by work mode" size="sm" className="h-8 w-[130px] text-xs">
              <SelectValue placeholder="Work Mode" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Modes</SelectItem>
              {WORK_MODES.map((mode) => (
                <SelectItem key={mode} value={mode}>
                  {mode}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={statusFilter}
            onValueChange={(v) => setStatusFilter(v as 'ALL' | JobStatus)}
          >
            <SelectTrigger aria-label="Filter by my status" size="sm" className="h-8 w-[140px] text-xs">
              <SelectValue placeholder="My Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Statuses</SelectItem>
              {JOB_STATUSES.map((st) => (
                <SelectItem key={st} value={st}>
                  {st}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {allTags.length > 0 ? (
            <Select value={tagFilter} onValueChange={setTagFilter}>
              <SelectTrigger aria-label="Filter by tag" size="sm" className="h-8 w-[130px] text-xs">
                <SelectValue placeholder="Tag" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Tags</SelectItem>
                {allTags.map((tag) => (
                  <SelectItem key={tag} value={tag}>
                    {tag}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}

          {allSourceTabs.length > 0 ? (
            <Select value={sourceTabFilter} onValueChange={setSourceTabFilter}>
              <SelectTrigger aria-label="Filter by source tab" size="sm" className="h-8 w-[140px] text-xs">
                <SelectValue placeholder="Source Tab" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Tabs</SelectItem>
                {allSourceTabs.map((tab) => (
                  <SelectItem key={tab} value={tab}>
                    {tab}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}

          {allBuckets.length > 0 ? (
            <Select value={bucketFilter} onValueChange={setBucketFilter}>
              <SelectTrigger aria-label="Filter by bucket" size="sm" className="h-8 w-[135px] text-xs">
                <SelectValue placeholder="Bucket" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Buckets</SelectItem>
                {allBuckets.map((bucket) => (
                  <SelectItem key={bucket} value={bucket}>
                    {bucket}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}

          {allTracks.length > 0 ? (
            <Select value={trackFilter} onValueChange={setTrackFilter}>
              <SelectTrigger aria-label="Filter by track" size="sm" className="h-8 w-[135px] text-xs">
                <SelectValue placeholder="Track" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Tracks</SelectItem>
                {allTracks.map((track) => (
                  <SelectItem key={track} value={track}>
                    {track}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}

          <Select value={minFitFilter} onValueChange={setMinFitFilter}>
            <SelectTrigger aria-label="Filter by minimum fit score" size="sm" className="h-8 w-[125px] text-xs">
              <SelectValue placeholder="Min Fit" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Any Fit</SelectItem>
              <SelectItem value="6">Fit 6+</SelectItem>
              <SelectItem value="7">Fit 7+</SelectItem>
              <SelectItem value="8">Fit 8+</SelectItem>
              <SelectItem value="9">Fit 9+</SelectItem>
            </SelectContent>
          </Select>

          {hasActiveFilters ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={resetFilters}
              className="h-8 gap-1 text-xs text-muted-foreground"
            >
              <X className="h-3 w-3" />
              Reset
            </Button>
          ) : null}
        </div>

        {/* Triple Board View Switcher */}
        <Tabs
          value={view}
          onValueChange={(v) => setView(v as JobBoardView)}
          className="shrink-0"
        >
          <TabsList aria-label="Jobs view mode" className="h-8">
            <TabsTrigger value="board" className="gap-1.5 px-2.5 text-xs">
              <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Board</span>
            </TabsTrigger>
            <TabsTrigger value="matrix" className="gap-1.5 px-2.5 text-xs">
              <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Matrix</span>
            </TabsTrigger>
            <TabsTrigger value="agenda" className="gap-1.5 px-2.5 text-xs">
              <CalendarRange className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Agenda</span>
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* Main Content / Empty States */}
      {jobs.length === 0 ? (
        <EmptyState
          icon={Briefcase}
          title="No job opportunities yet"
          description="Post your squad's first internship or full-time role — paste a URL to auto-fill details, set deadlines on the 14-day radar, and track everyone's pipeline in real time."
          action={
            <Button
              type="button"
              onClick={() => {
                setEditingJob(null);
                setFormModalOpen(true);
              }}
              className="gap-1.5"
            >
              <Plus className="h-4 w-4" />
              <span>Post First Job</span>
            </Button>
          }
        />
      ) : filteredJobs.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No opportunities match your filters"
          description="Try clearing your search query, tag, work mode, or status filter to view all squad opportunities."
          action={
            <Button type="button" variant="outline" onClick={resetFilters}>
              Reset Filters
            </Button>
          }
        />
      ) : view === 'board' ? (
        <div
          data-testid="job-board-grid"
          className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3"
        >
          {filteredJobs.map((job) => (
            <JobCard
              key={job.id}
              job={job}
              members={members}
              isHighlighted={highlightedJobId === job.id}
              onOpenDetail={(id) => setDetailJobId(id)}
              onTogglePin={handleTogglePin}
              onToggleUpvote={handleToggleUpvote}
              onUpdateStatus={handleUpdateStatus}
            />
          ))}
        </div>
      ) : view === 'matrix' ? (
        <JobStatusMatrix
          jobs={filteredJobs}
          members={members}
          currentUserId={currentUserId}
          highlightedJobId={highlightedJobId}
          onOpenDetail={(id) => setDetailJobId(id)}
          onTogglePin={handleTogglePin}
          onToggleUpvote={handleToggleUpvote}
          onUpdateStatus={handleUpdateStatus}
        />
      ) : (
        <JobAgendaView
          jobs={filteredJobs}
          highlightedJobId={highlightedJobId}
          onOpenDetail={(id) => setDetailJobId(id)}
          onTogglePin={handleTogglePin}
          onToggleUpvote={handleToggleUpvote}
          onUpdateStatus={handleUpdateStatus}
        />
      )}

      {/* Add / Edit Modal */}
      <JobFormModal
        open={formModalOpen}
        onOpenChange={setFormModalOpen}
        squadId={squad.id}
        existingJobs={jobs}
        initialJob={editingJob}
        onInspectExisting={(id) => setDetailJobId(id)}
        onSuccess={(savedRow, mode) => {
          setJobs((prev) => {
            const existing = prev.find((j) => j.id === savedRow.id);
            const mapped = mapDbJobToBoardItem(
              savedRow,
              currentUserId,
              members,
              existing,
            );
            if (mode === 'edit') {
              return prev.map((j) => (j.id === mapped.id ? mapped : j));
            }
            return [mapped, ...prev];
          });
          toast.success(
            mode === 'edit' ? 'Opportunity updated' : 'Opportunity posted to squad',
          );
        }}
      />

      {/* Detail Sheet */}
      <JobDetailSheet
        job={detailJob}
        members={members}
        currentUserId={currentUserId}
        currentUserRole={currentUserRole}
        open={Boolean(detailJob)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setDetailJobId(null);
            if (searchParams.has('job')) {
              const next = new URLSearchParams(searchParams.toString());
              next.delete('job');
              const qs = next.toString();
              router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
            }
          }
        }}
        onEdit={(job) => {
          setDetailJobId(null);
          if (searchParams.has('job')) {
            const next = new URLSearchParams(searchParams.toString());
            next.delete('job');
            const qs = next.toString();
            router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
          }
          setEditingJob(job);
          setFormModalOpen(true);
        }}
        onDelete={handleDeleteJob}
        onTogglePin={handleTogglePin}
        onToggleUpvote={handleToggleUpvote}
        onUpdateStatus={handleUpdateStatus}
      />
    </div>
  );
}
