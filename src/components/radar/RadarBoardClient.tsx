'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Archive,
  ArrowUpRight,
  Compass,
  Edit3,
  ExternalLink,
  Loader2,
  Plus,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { EmptyState } from '@/components/shared/EmptyState';
import { createClient } from '@/lib/supabase/client';
import { cn, getInitials, getSafeHttpHref } from '@/lib/utils';
import { WORK_MODES } from '@/lib/validators/job';
import { RADAR_OUTREACH_STATUSES } from '@/lib/validators/radar';
import {
  claimRadarOwner,
  createRadarItem,
  deleteRadarItem,
  promoteRadarToJob,
  updateRadarItem,
  updateRadarStatus,
} from '@/lib/actions/radar';
import type { SquadRadarMember } from '@/lib/queries/radar';
import type {
  CompanyRadar,
  RadarOutreachStatus,
  Squad,
  WorkMode,
} from '@/types/domain';

const STATUS_BADGE_CLASSES: Record<RadarOutreachStatus, string> = {
  'To Reach Out': 'border-border bg-secondary/70 text-muted-foreground',
  Contacted: 'border-primary/35 bg-primary/10 text-primary',
  Replied: 'border-signal-amber/40 bg-signal-amber/15 text-signal-amber',
  'Referral Secured': 'border-signal-emerald/45 bg-signal-emerald/15 text-signal-emerald',
  Archived: 'border-border/70 bg-secondary/40 text-muted-foreground',
};

const UNASSIGNED_OWNER = '__unassigned__';

export function RadarBoardClient({
  squad,
  currentUserId,
  currentUserRole,
  members,
  initialItems,
}: {
  squad: Pick<Squad, 'id' | 'name' | 'target_season' | 'role_focus'>;
  currentUserId: string;
  currentUserRole: 'owner' | 'member';
  members: SquadRadarMember[];
  initialItems: CompanyRadar[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [items, setItems] = useState<CompanyRadar[]>(initialItems);
  const [search, setSearch] = useState('');
  const [bucketFilter, setBucketFilter] = useState<'ALL' | string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | RadarOutreachStatus>('ALL');
  const [highlightedId, setHighlightedId] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<CompanyRadar | null>(null);
  const [promotingItem, setPromotingItem] = useState<CompanyRadar | null>(null);
  const [deletingItem, setDeletingItem] = useState<CompanyRadar | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [prevInitialItems, setPrevInitialItems] = useState<CompanyRadar[]>(initialItems);
  if (initialItems !== prevInitialItems) {
    setPrevInitialItems(initialItems);
    setItems(initialItems);
  }

  // Handle ?action=new and ?radar=[id] deep links
  useEffect(() => {
    const actionParam = searchParams.get('action');
    const radarParam = searchParams.get('radar');

    if (actionParam === 'new') {
      queueMicrotask(() => {
        setEditingItem(null);
        setFormOpen(true);
      });
      const next = new URLSearchParams(searchParams.toString());
      next.delete('action');
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    }

    if (radarParam) {
      queueMicrotask(() => {
        setHighlightedId(radarParam);
      });
    }
  }, [searchParams, pathname, router]);

  // Realtime subscription on company_radar
  useEffect(() => {
    let channel: ReturnType<ReturnType<typeof createClient>['channel']> | null = null;
    try {
      const supabase = createClient();
      channel = supabase
        .channel(`company-radar-${squad.id}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'company_radar',
            filter: `squad_id=eq.${squad.id}`,
          },
          () => {
            router.refresh();
          },
        )
        .subscribe();

      return () => {
        if (channel) {
          void supabase.removeChannel(channel);
        }
      };
    } catch {
      return undefined;
    }
  }, [squad.id, router]);

  const memberById = useMemo(
    () => new Map(members.map((m) => [m.userId, m])),
    [members],
  );

  const allBuckets = useMemo(() => {
    const set = new Set<string>();
    for (const item of items) {
      const b = item.bucket.trim();
      if (b) set.add(b);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== 'ALL' && item.outreach_status !== statusFilter) {
        return false;
      }
      if (
        bucketFilter !== 'ALL' &&
        item.bucket.trim().toLowerCase() !== bucketFilter.toLowerCase()
      ) {
        return false;
      }
      if (q) {
        const haystack = [
          item.startup,
          item.bucket,
          item.stage,
          item.why_watch,
          item.notes,
          item.outreach_status,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [items, search, bucketFilter, statusFilter]);

  const hasActiveFilters =
    search.trim() !== '' || bucketFilter !== 'ALL' || statusFilter !== 'ALL';

  function resetFilters() {
    setSearch('');
    setBucketFilter('ALL');
    setStatusFilter('ALL');
  }

  const handleStatusChange = useCallback(
    async (radarId: string, nextStatus: RadarOutreachStatus) => {
      const target = items.find((i) => i.id === radarId);
      if (!target || target.outreach_status === nextStatus) return;

      setItems((prev) =>
        prev.map((i) => (i.id === radarId ? { ...i, outreach_status: nextStatus } : i)),
      );

      const res = await updateRadarStatus({
        squadId: squad.id,
        radarId,
        outreachStatus: nextStatus,
      });

      if (!res.ok || !res.data) {
        toast.error(res.error ?? 'Could not update outreach status');
        setItems((prev) => prev.map((i) => (i.id === radarId ? target : i)));
        return;
      }

      setItems((prev) => prev.map((i) => (i.id === radarId ? res.data! : i)));
      toast.success(`Updated ${target.startup} to ${nextStatus}`);
    },
    [items, squad.id],
  );

  const handleOwnerChange = useCallback(
    async (radarId: string, ownerValue: string) => {
      const target = items.find((i) => i.id === radarId);
      if (!target) return;
      const nextOwnerId = ownerValue === UNASSIGNED_OWNER ? null : ownerValue;
      if (target.owner_user_id === nextOwnerId) return;

      setItems((prev) =>
        prev.map((i) => (i.id === radarId ? { ...i, owner_user_id: nextOwnerId } : i)),
      );

      const res = await claimRadarOwner({
        squadId: squad.id,
        radarId,
        ownerUserId: nextOwnerId,
      });

      if (!res.ok || !res.data) {
        toast.error(res.error ?? 'Could not assign outreach owner');
        setItems((prev) => prev.map((i) => (i.id === radarId ? target : i)));
        return;
      }

      setItems((prev) => prev.map((i) => (i.id === radarId ? res.data! : i)));
      const ownerName = nextOwnerId
        ? memberById.get(nextOwnerId)?.displayName ?? 'member'
        : null;
      toast.success(
        ownerName
          ? `${ownerName} claimed outreach for ${target.startup}`
          : `Unassigned outreach owner for ${target.startup}`,
      );
    },
    [items, squad.id, memberById],
  );

  const handleConfirmDelete = useCallback(async () => {
    if (!deletingItem) return;
    setIsDeleting(true);
    try {
      const res = await deleteRadarItem({
        squadId: squad.id,
        radarId: deletingItem.id,
      });
      if (!res.ok) {
        toast.error(res.error ?? 'Failed to remove radar company');
        return;
      }
      setItems((prev) => prev.filter((i) => i.id !== deletingItem.id));
      toast.success(`Removed ${deletingItem.startup} from radar`);
      setDeletingItem(null);
    } finally {
      setIsDeleting(false);
    }
  }, [deletingItem, squad.id]);

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
              Company Radar
            </h1>
            <span className="font-telemetry rounded-full border border-border bg-secondary/70 px-2.5 py-0.5 text-xs text-muted-foreground">
              {items.length} {items.length === 1 ? 'target' : 'targets'}
            </span>
          </div>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Track high-signal startups, assign warm outreach owners, and promote live roles to the Jobs Board.
          </p>
        </div>

        <Button
          type="button"
          onClick={() => {
            setEditingItem(null);
            setFormOpen(true);
          }}
          className="gap-1.5"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Add Company</span>
        </Button>
      </div>

      {/* Filters & Outreach Status Tabs */}
      <div className="space-y-3 rounded-xl border border-border bg-card/70 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[210px] flex-1 sm:max-w-xs">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              aria-label="Search radar companies"
              placeholder="Search startup, bucket, thesis..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 pl-8 text-xs"
            />
          </div>

          {allBuckets.length > 0 ? (
            <Select value={bucketFilter} onValueChange={setBucketFilter}>
              <SelectTrigger
                aria-label="Filter radar by bucket"
                size="sm"
                className="h-8 w-[150px] text-xs"
              >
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

          {hasActiveFilters ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={resetFilters}
              className="h-8 gap-1 text-xs text-muted-foreground"
            >
              <X className="h-3 w-3" aria-hidden="true" />
              Reset
            </Button>
          ) : null}
        </div>

        <Tabs
          value={statusFilter}
          onValueChange={(v) => setStatusFilter(v as 'ALL' | RadarOutreachStatus)}
        >
          <TabsList
            aria-label="Filter radar by outreach status"
            className="h-auto flex-wrap justify-start gap-1"
          >
            <TabsTrigger value="ALL" className="text-xs">
              All
            </TabsTrigger>
            {RADAR_OUTREACH_STATUSES.map((status) => (
              <TabsTrigger key={status} value={status} className="text-xs">
                {status}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      {/* Empty States or Radar Cards Grid */}
      {items.length === 0 ? (
        <EmptyState
          icon={Compass}
          title="No radar companies yet"
          description="Build your squad's watchlist of dream startups before roles open. Track funding stage, outreach owners, and promote any target to the Jobs Board in one click."
          action={
            <Button
              type="button"
              onClick={() => {
                setEditingItem(null);
                setFormOpen(true);
              }}
              className="gap-1.5"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add First Company</span>
            </Button>
          }
        />
      ) : filteredItems.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No radar targets match your filters"
          description="Try clearing your search, bucket, or outreach status filter to view all watchlist startups."
          action={
            <Button type="button" variant="outline" onClick={resetFilters}>
              Reset Filters
            </Button>
          }
        />
      ) : (
        <div
          data-testid="radar-board-grid"
          className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3"
        >
          {filteredItems.map((item) => {
            const safeCareersUrl = getSafeHttpHref(item.careers_url);
            const owner = item.owner_user_id
              ? memberById.get(item.owner_user_id)
              : undefined;
            const canDelete =
              item.created_by === currentUserId || currentUserRole === 'owner';

            return (
              <article
                key={item.id}
                id={`radar-card-${item.id}`}
                data-radar-id={item.id}
                className={cn(
                  'flex flex-col justify-between rounded-xl border border-border bg-card p-4 transition-all duration-300 hover:border-primary/40',
                  item.is_archived_in_sheet && 'opacity-75',
                  highlightedId === item.id &&
                    'ring-2 ring-primary border-primary/60 shadow-lg shadow-primary/20',
                )}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="truncate text-base font-semibold tracking-tight text-foreground">
                          {item.startup}
                        </h3>
                        {item.is_archived_in_sheet ? (
                          <Badge
                            variant="outline"
                            className="h-4 gap-0.5 border-border/80 bg-secondary/50 px-1.5 text-[10px] font-normal text-muted-foreground"
                          >
                            <Archive className="h-2.5 w-2.5" aria-hidden="true" />
                            Archived in sheet
                          </Badge>
                        ) : null}
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {item.bucket ? (
                          <Badge
                            variant="outline"
                            className="h-5 border-border/80 bg-secondary/40 px-1.5 text-[10px] font-medium text-foreground"
                          >
                            {item.bucket}
                          </Badge>
                        ) : null}
                        {item.stage ? (
                          <Badge
                            variant="outline"
                            className="h-5 border-primary/30 bg-primary/10 px-1.5 text-[10px] font-medium text-primary"
                          >
                            {item.stage}
                          </Badge>
                        ) : null}
                        <Badge
                          variant="outline"
                          className={cn(
                            'h-5 px-1.5 text-[10px] font-medium',
                            STATUS_BADGE_CLASSES[item.outreach_status],
                          )}
                        >
                          {item.outreach_status}
                        </Badge>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {safeCareersUrl ? (
                        <a
                          href={safeCareersUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open ${item.startup} careers page`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-transparent text-muted-foreground transition-colors hover:border-border hover:bg-accent hover:text-foreground"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </a>
                      ) : null}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Edit ${item.startup}`}
                        onClick={() => {
                          setEditingItem(item);
                          setFormOpen(true);
                        }}
                      >
                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                      {canDelete ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Delete ${item.startup}`}
                          onClick={() => setDeletingItem(item)}
                          className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  {item.why_watch ? (
                    <p className="mt-3 line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                      {item.why_watch}
                    </p>
                  ) : null}

                  {item.notes ? (
                    <p className="mt-2 line-clamp-2 rounded-md border border-border/60 bg-secondary/25 px-2.5 py-1.5 text-[11px] text-muted-foreground">
                      {item.notes}
                    </p>
                  ) : null}
                </div>

                {/* Controls Footer */}
                <div className="mt-4 space-y-2.5 border-t border-border/70 pt-3">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Select
                      value={item.outreach_status}
                      onValueChange={(v) =>
                        handleStatusChange(item.id, v as RadarOutreachStatus)
                      }
                    >
                      <SelectTrigger
                        aria-label={`Outreach status for ${item.startup}`}
                        size="sm"
                        className="h-8 w-full text-xs"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {RADAR_OUTREACH_STATUSES.map((status) => (
                          <SelectItem key={status} value={status}>
                            {status}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    <Select
                      value={item.owner_user_id ?? UNASSIGNED_OWNER}
                      onValueChange={(v) => handleOwnerChange(item.id, v)}
                    >
                      <SelectTrigger
                        aria-label={`Claim outreach for ${item.startup}`}
                        size="sm"
                        className="h-8 w-full text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          {owner ? (
                            <Avatar className="h-4 w-4 border border-border">
                              <AvatarImage
                                src={owner.avatarUrl ?? undefined}
                                alt={owner.displayName}
                              />
                              <AvatarFallback className="text-[8px]">
                                {getInitials(owner.displayName)}
                              </AvatarFallback>
                            </Avatar>
                          ) : (
                            <UserCheck className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                          )}
                          <SelectValue placeholder="Claim Outreach" />
                        </div>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={UNASSIGNED_OWNER}>Unassigned</SelectItem>
                        {members.map((m) => (
                          <SelectItem key={m.userId} value={m.userId}>
                            {m.displayName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setPromotingItem(item)}
                    className="w-full gap-1.5 text-xs"
                  >
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Promote to Job Board</span>
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Add / Edit Radar Dialog */}
      <RadarFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        squadId={squad.id}
        members={members}
        initialItem={editingItem}
        onSuccess={(saved, mode) => {
          setItems((prev) =>
            mode === 'edit'
              ? prev.map((i) => (i.id === saved.id ? saved : i))
              : [saved, ...prev],
          );
          toast.success(
            mode === 'edit'
              ? `Updated ${saved.startup}`
              : `Added ${saved.startup} to Company Radar`,
          );
        }}
      />

      {/* Promote to Job Board Dialog */}
      <PromoteToJobDialog
        item={promotingItem}
        squadId={squad.id}
        onClose={() => setPromotingItem(null)}
        onPromoted={(jobTitle, startup) => {
          toast.success(`Promoted ${startup} — ${jobTitle} to Jobs Board`);
          setPromotingItem(null);
          router.refresh();
        }}
      />

      {/* Delete Confirm Dialog */}
      <Dialog
        open={Boolean(deletingItem)}
        onOpenChange={(open) => {
          if (!open) setDeletingItem(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remove from Company Radar?</DialogTitle>
            <DialogDescription>
              {deletingItem
                ? `This will remove ${deletingItem.startup} from Seekrs. Linked Google Sheet rows are archived rather than deleted.`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeletingItem(null)}
              disabled={isDeleting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmDelete}
              disabled={isDeleting}
            >
              {isDeleting ? 'Removing...' : 'Confirm Remove'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function RadarFormDialog({
  open,
  onOpenChange,
  squadId,
  members,
  initialItem,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  squadId: string;
  members: SquadRadarMember[];
  initialItem: CompanyRadar | null;
  onSuccess: (item: CompanyRadar, mode: 'create' | 'edit') => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <RadarFormDialogBody
          key={initialItem?.id ?? 'new'}
          onOpenChange={onOpenChange}
          squadId={squadId}
          members={members}
          initialItem={initialItem}
          onSuccess={onSuccess}
        />
      ) : null}
    </Dialog>
  );
}

function RadarFormDialogBody({
  onOpenChange,
  squadId,
  members,
  initialItem,
  onSuccess,
}: {
  onOpenChange: (open: boolean) => void;
  squadId: string;
  members: SquadRadarMember[];
  initialItem: CompanyRadar | null;
  onSuccess: (item: CompanyRadar, mode: 'create' | 'edit') => void;
}) {
  const isEditing = Boolean(initialItem);
  const [startup, setStartup] = useState(initialItem?.startup ?? '');
  const [bucket, setBucket] = useState(initialItem?.bucket ?? '');
  const [stage, setStage] = useState(initialItem?.stage ?? '');
  const [whyWatch, setWhyWatch] = useState(initialItem?.why_watch ?? '');
  const [careersUrl, setCareersUrl] = useState(initialItem?.careers_url ?? '');
  const [outreachStatus, setOutreachStatus] = useState<RadarOutreachStatus>(
    initialItem?.outreach_status ?? 'To Reach Out',
  );
  const [ownerValue, setOwnerValue] = useState(
    initialItem?.owner_user_id ?? UNASSIGNED_OWNER,
  );
  const [notes, setNotes] = useState(initialItem?.notes ?? '');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setIsSubmitting(true);

    const payload = {
      squadId,
      startup: startup.trim(),
      bucket: bucket.trim(),
      stage: stage.trim(),
      whyWatch: whyWatch.trim(),
      careersUrl: careersUrl.trim() || null,
      outreachStatus,
      ownerUserId: ownerValue === UNASSIGNED_OWNER ? null : ownerValue,
      notes: notes.trim(),
    };

    try {
      const res =
        isEditing && initialItem
          ? await updateRadarItem({ ...payload, radarId: initialItem.id })
          : await createRadarItem(payload);

      if (!res.ok || !res.data) {
        setFormError(res.error ?? 'Failed to save radar company.');
        return;
      }

      onSuccess(res.data, isEditing ? 'edit' : 'create');
      onOpenChange(false);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>
          {isEditing ? 'Edit Radar Company' : 'Add Radar Company'}
        </DialogTitle>
        <DialogDescription>
          Track a startup on your squad watchlist before or during outreach.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="radar-startup">Startup Name *</Label>
          <Input
            id="radar-startup"
            required
            placeholder="Modal"
            value={startup}
            onChange={(e) => setStartup(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="radar-bucket">Bucket</Label>
            <Input
              id="radar-bucket"
              placeholder="AI Infra"
              value={bucket}
              onChange={(e) => setBucket(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="radar-stage">Stage</Label>
            <Input
              id="radar-stage"
              placeholder="Series A"
              value={stage}
              onChange={(e) => setStage(e.target.value)}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="radar-careers-url">Careers URL</Label>
          <Input
            id="radar-careers-url"
            type="url"
            placeholder="https://company.com/careers"
            value={careersUrl}
            onChange={(e) => setCareersUrl(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="radar-status">Outreach Status</Label>
            <Select
              value={outreachStatus}
              onValueChange={(v) => setOutreachStatus(v as RadarOutreachStatus)}
            >
              <SelectTrigger id="radar-status" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RADAR_OUTREACH_STATUSES.map((status) => (
                  <SelectItem key={status} value={status}>
                    {status}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="radar-owner">Outreach Owner</Label>
            <Select value={ownerValue} onValueChange={setOwnerValue}>
              <SelectTrigger id="radar-owner" className="w-full">
                <SelectValue placeholder="Unassigned" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={UNASSIGNED_OWNER}>Unassigned</SelectItem>
                {members.map((m) => (
                  <SelectItem key={m.userId} value={m.userId}>
                    {m.displayName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="radar-why-watch">Why Watch (Thesis)</Label>
          <Textarea
            id="radar-why-watch"
            rows={3}
            placeholder="Fast-growing infra team, strong eng blog, recent Series A..."
            value={whyWatch}
            onChange={(e) => setWhyWatch(e.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="radar-notes">Notes</Label>
          <Textarea
            id="radar-notes"
            rows={2}
            placeholder="Mutual connections, cold DM drafts, hiring manager links..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        {formError ? (
          <p role="alert" className="text-xs font-medium text-destructive">
            {formError}
          </p>
        ) : null}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? (
              <>
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                Saving...
              </>
            ) : isEditing ? (
              'Save Changes'
            ) : (
              'Add Company'
            )}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

function PromoteToJobDialog({
  item,
  squadId,
  onClose,
  onPromoted,
}: {
  item: CompanyRadar | null;
  squadId: string;
  onClose: () => void;
  onPromoted: (jobTitle: string, startup: string) => void;
}) {
  return (
    <Dialog
      open={Boolean(item)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {item ? (
        <PromoteToJobDialogBody
          key={item.id}
          item={item}
          squadId={squadId}
          onClose={onClose}
          onPromoted={onPromoted}
        />
      ) : null}
    </Dialog>
  );
}

function PromoteToJobDialogBody({
  item,
  squadId,
  onClose,
  onPromoted,
}: {
  item: CompanyRadar;
  squadId: string;
  onClose: () => void;
  onPromoted: (jobTitle: string, startup: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState(item.careers_url ?? '');
  const [location, setLocation] = useState('');
  const [workMode, setWorkMode] = useState<WorkMode>('Remote');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setIsSubmitting(true);

    try {
      const res = await promoteRadarToJob({
        squadId,
        radarId: item.id,
        title: title.trim(),
        url: url.trim() || null,
        location: location.trim(),
        workMode,
      });

      if (!res.ok || !res.data) {
        setFormError(res.error ?? 'Failed to promote company to Jobs Board.');
        return;
      }

      onPromoted(res.data.job.title, item.startup);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Promote {item.startup} to Job Board</DialogTitle>
        <DialogDescription>
          Create a shared job opportunity pre-filled with {item.startup}&apos;s bucket, stage, and thesis notes.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="promote-role-title">Role Title *</Label>
          <Input
            id="promote-role-title"
            required
            placeholder="Software Engineer Intern"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="promote-url">Job Posting URL (optional)</Label>
          <Input
            id="promote-url"
            type="url"
            placeholder="https://company.com/jobs/123"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="promote-location">Location</Label>
            <Input
              id="promote-location"
              placeholder="San Francisco, CA"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="promote-work-mode">Work Mode</Label>
            <Select value={workMode} onValueChange={(v) => setWorkMode(v as WorkMode)}>
              <SelectTrigger id="promote-work-mode" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {WORK_MODES.map((mode) => (
                  <SelectItem key={mode} value={mode}>
                    {mode}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {formError ? (
          <p role="alert" className="text-xs font-medium text-destructive">
            {formError}
          </p>
        ) : null}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? (
              <>
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                Promoting...
              </>
            ) : (
              'Create Job Opportunity'
            )}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
