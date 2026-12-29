'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowLeftRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  Eye,
  KeyRound,
  Loader2,
  RefreshCw,
  Save,
  ShieldCheck,
  Table2,
  Trash2,
  Unplug,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  disconnectWorkbookAction,
  resolveSyncConflictAction,
  retryFailedOutboxAction,
  saveTabMappingAction,
  saveWorkbookConnectionAction,
} from '@/lib/actions/workbook';
import type { WorkbookSettingsData } from '@/lib/queries/workbook';
import {
  WORKBOOK_AUTH_MODES,
  WORKBOOK_CONFLICT_POLICIES,
  WORKBOOK_STATUS_SYNC_MODES,
  WORKBOOK_TAB_TYPES,
  columnMapSchema,
  saveWorkbookConnectionSchema,
} from '@/lib/validators/workbook';
import { formatRelativeTime } from '@/lib/utils';
import type {
  OutboxStatus,
  SyncLogStatus,
  WorkbookAuthMode,
  WorkbookConflictPolicy,
  WorkbookStatusSyncMode,
  WorkbookSyncConflict,
  WorkbookTabMapping,
  WorkbookTabType,
} from '@/types/domain';
import type { Json } from '@/types/database';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ErrorBanner } from '@/components/shared/ErrorBanner';

export interface WorkbookSyncPanelProps {
  squadId: string;
  userRole: 'owner' | 'member';
  workbookData: WorkbookSettingsData;
}

interface SyncPreviewTabPayload {
  tabName: string;
  suggestedType: string;
  headers: string[];
  rowCount: number;
  toInsert: number;
  toUpdate: number;
  toSkip: number;
  toArchive: number;
  sampleRows: Array<Record<string, string>>;
}

interface SyncApiResultPayload {
  ok?: boolean;
  mode?: string;
  status?: string;
  insertedCount?: number;
  updatedCount?: number;
  pushedCount?: number;
  archivedCount?: number;
  conflictCount?: number;
  tabsProcessed?: string[];
  preview?: {
    tabs?: SyncPreviewTabPayload[];
    warnings?: string[];
  };
  error?: string;
  [key: string]: unknown;
}

const AUTH_MODE_LABELS: Record<WorkbookAuthMode, string> = {
  public_readonly: 'Public Read-Only (.xlsx)',
  service_account: 'Service Account (Two-Way)',
  oauth: 'OAuth (Two-Way)',
};

const STATUS_SYNC_LABELS: Record<WorkbookStatusSyncMode, string> = {
  squad_summary: 'Squad Summary',
  per_member_columns: 'Per-Member Columns',
  owner_status: 'Owner Status Only',
};

const CONFLICT_POLICY_LABELS: Record<WorkbookConflictPolicy, string> = {
  sheet_wins: 'Sheet Wins',
  app_wins: 'App Wins',
  newest_wins: 'Newest Wins',
};

const TAB_TYPE_LABELS: Record<WorkbookTabType, string> = {
  opportunities: 'Opportunities (Jobs)',
  radar: 'Company Radar',
  questions: 'Interview Questions',
  ignore: 'Ignore',
};

function syncLogBadgeClass(status: SyncLogStatus): string {
  switch (status) {
    case 'SUCCEEDED':
      return 'border-signal-emerald/30 bg-signal-emerald/10 text-signal-emerald';
    case 'DRY_RUN':
      return 'border-signal-sky/30 bg-signal-sky/10 text-signal-sky';
    case 'PARTIAL':
      return 'border-signal-amber/30 bg-signal-amber/10 text-signal-amber';
    case 'FAILED':
      return 'border-signal-rose/30 bg-signal-rose/10 text-signal-rose';
    case 'RUNNING':
    default:
      return 'border-border bg-elevated text-muted-foreground';
  }
}

function outboxBadgeClass(status: OutboxStatus): string {
  switch (status) {
    case 'DONE':
      return 'border-signal-emerald/30 bg-signal-emerald/10 text-signal-emerald';
    case 'FAILED':
      return 'border-signal-rose/30 bg-signal-rose/10 text-signal-rose';
    case 'PROCESSING':
      return 'border-signal-sky/30 bg-signal-sky/10 text-signal-sky';
    case 'PENDING':
    default:
      return 'border-signal-amber/30 bg-signal-amber/10 text-signal-amber';
  }
}

function formatSnapshotEntries(snapshot: Json): Array<[string, string]> {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    return [];
  }
  return Object.entries(snapshot).map(([key, value]) => {
    if (value === null || value === undefined) return [key, '—'];
    if (typeof value === 'string') return [key, value || '—'];
    if (typeof value === 'number' || typeof value === 'boolean') return [key, String(value)];
    return [key, JSON.stringify(value)];
  });
}

function normalizeColumnMapText(raw: Json): string {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return '{}';
  }
  const entries = Object.entries(raw).filter(
    ([, val]) => typeof val === 'string',
  ) as Array<[string, string]>;
  if (entries.length === 0) return '{}';
  return JSON.stringify(Object.fromEntries(entries), null, 2);
}

interface TabMappingRowEditorProps {
  squadId: string;
  mapping: WorkbookTabMapping;
  isOwner: boolean;
  onSaved: () => void;
}

function TabMappingRowEditor({
  squadId,
  mapping,
  isOwner,
  onSaved,
}: TabMappingRowEditorProps) {
  const [tabType, setTabType] = useState<WorkbookTabType>(mapping.tab_type);
  const [isEnabled, setIsEnabled] = useState<boolean>(mapping.is_enabled);
  const [columnMapText, setColumnMapText] = useState<string>(() =>
    normalizeColumnMapText(mapping.column_map),
  );
  const [expanded, setExpanded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [rowError, setRowError] = useState<string | null>(null);

  async function handleSave() {
    if (!isOwner) return;
    setRowError(null);

    let parsedMap: Record<string, string> = {};
    try {
      const jsonVal: unknown = columnMapText.trim() ? JSON.parse(columnMapText) : {};
      const mapCheck = columnMapSchema.safeParse(jsonVal);
      if (!mapCheck.success) {
        setRowError(mapCheck.error.issues[0]?.message ?? 'Column map must be string key/value pairs.');
        return;
      }
      parsedMap = mapCheck.data;
    } catch {
      setRowError('Column override must be valid JSON.');
      return;
    }

    setSaving(true);
    try {
      const result = await saveTabMappingAction({
        squadId,
        connectionId: mapping.connection_id,
        tabName: mapping.tab_name,
        tabType,
        columnMap: parsedMap,
        isEnabled,
      });
      if (!result.ok) {
        setRowError(result.error ?? 'Failed to save tab mapping.');
      } else {
        toast.success(`Saved mapping for "${mapping.tab_name}"`);
        onSaved();
      }
    } catch (err) {
      setRowError(err instanceof Error ? err.message : 'Unable to save tab mapping.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-lg border border-border bg-elevated/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-border bg-card text-muted-foreground hover:text-foreground"
            aria-label={`Toggle column overrides for ${mapping.tab_name}`}
          >
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
          <div className="min-w-0">
            <p className="truncate font-telemetry text-sm font-medium text-foreground">
              {mapping.tab_name}
            </p>
            <p className="text-xs text-muted-foreground">
              {mapping.last_tab_sync_at
                ? `Last synced ${formatRelativeTime(mapping.last_tab_sync_at)}`
                : 'Not synced yet'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label={`Tab type for ${mapping.tab_name}`}
            value={tabType}
            onChange={(e) => setTabType(e.target.value as WorkbookTabType)}
            disabled={!isOwner || saving}
            className="h-8 rounded-md border border-input bg-card px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          >
            {WORKBOOK_TAB_TYPES.map((t) => (
              <option key={t} value={t}>
                {TAB_TYPE_LABELS[t]}
              </option>
            ))}
          </select>

          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Checkbox
              checked={isEnabled}
              onCheckedChange={(checked) => setIsEnabled(checked === true)}
              disabled={!isOwner || saving}
              aria-label={`Enable sync for ${mapping.tab_name}`}
            />
            <span>Enabled</span>
          </label>

          {isOwner ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleSave}
              disabled={saving}
              className="h-8"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Save</span>
            </Button>
          ) : null}
        </div>
      </div>

      {expanded ? (
        <div className="mt-3 space-y-1.5 border-t border-border/80 pt-3">
          <Label
            htmlFor={`col-map-${mapping.id}`}
            className="text-xs text-muted-foreground"
          >
            Column Overrides (JSON map: canonical field → sheet header)
          </Label>
          <Textarea
            id={`col-map-${mapping.id}`}
            value={columnMapText}
            onChange={(e) => setColumnMapText(e.target.value)}
            disabled={!isOwner || saving}
            rows={4}
            className="font-telemetry text-xs"
            placeholder={'{\n  "company": "Organization",\n  "title": "Position"\n}'}
          />
        </div>
      ) : null}

      {rowError ? (
        <p className="mt-2 text-xs text-signal-rose" role="alert">
          {rowError}
        </p>
      ) : null}
    </div>
  );
}

interface ConflictCardProps {
  conflict: WorkbookSyncConflict;
  onResolve: (conflictId: string, choice: 'SHEET' | 'APP') => Promise<void>;
  resolvingId: string | null;
}

function ConflictCard({ conflict, onResolve, resolvingId }: ConflictCardProps) {
  const sheetEntries = formatSnapshotEntries(conflict.sheet_snapshot);
  const appEntries = formatSnapshotEntries(conflict.app_snapshot);
  const isResolving = resolvingId === conflict.id;

  return (
    <div
      data-testid={`sync-conflict-${conflict.id}`}
      className="space-y-3 rounded-lg border border-signal-amber/40 bg-signal-amber/5 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="border-signal-amber/40 text-signal-amber">
            Pending Conflict
          </Badge>
          <Badge variant="secondary" className="uppercase">
            {conflict.entity_type}
          </Badge>
          <span className="font-telemetry text-xs text-muted-foreground">
            Tab: {conflict.tab_name}
          </span>
        </div>
        <span className="font-telemetry text-xs text-muted-foreground">
          {formatRelativeTime(conflict.created_at)}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="rounded-md border border-border bg-card p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-signal-sky">
            Sheet Snapshot
          </p>
          {sheetEntries.length > 0 ? (
            <dl className="space-y-1 text-xs">
              {sheetEntries.map(([k, v]) => (
                <div key={k} className="flex items-start justify-between gap-2">
                  <dt className="font-telemetry text-muted-foreground">{k}</dt>
                  <dd className="max-w-[65%] break-words text-right text-foreground">{v}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <pre className="overflow-x-auto font-telemetry text-xs text-muted-foreground">
              {JSON.stringify(conflict.sheet_snapshot, null, 2)}
            </pre>
          )}
        </div>

        <div className="rounded-md border border-border bg-card p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-signal-emerald">
            App Snapshot
          </p>
          {appEntries.length > 0 ? (
            <dl className="space-y-1 text-xs">
              {appEntries.map(([k, v]) => (
                <div key={k} className="flex items-start justify-between gap-2">
                  <dt className="font-telemetry text-muted-foreground">{k}</dt>
                  <dd className="max-w-[65%] break-words text-right text-foreground">{v}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <pre className="overflow-x-auto font-telemetry text-xs text-muted-foreground">
              {JSON.stringify(conflict.app_snapshot, null, 2)}
            </pre>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isResolving}
          onClick={() => onResolve(conflict.id, 'SHEET')}
        >
          {isResolving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : null}
          <span>Keep Sheet</span>
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={isResolving}
          onClick={() => onResolve(conflict.id, 'APP')}
        >
          {isResolving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : null}
          <span>Keep App</span>
        </Button>
      </div>
    </div>
  );
}

export function WorkbookSyncPanel({
  squadId,
  userRole,
  workbookData,
}: WorkbookSyncPanelProps) {
  const router = useRouter();
  const isOwner = userRole === 'owner';
  const existing = workbookData.connection;

  const [workbookUrl, setWorkbookUrl] = useState(existing?.workbook_url ?? '');
  const [authMode, setAuthMode] = useState<WorkbookAuthMode>(
    existing?.auth_mode ?? 'public_readonly',
  );
  const [syncIntervalMinutes, setSyncIntervalMinutes] = useState(
    String(existing?.sync_interval_minutes ?? 15),
  );
  const [statusSyncMode, setStatusSyncMode] = useState<WorkbookStatusSyncMode>(
    existing?.status_sync_mode ?? 'squad_summary',
  );
  const [conflictPolicy, setConflictPolicy] = useState<WorkbookConflictPolicy>(
    existing?.conflict_policy ?? 'sheet_wins',
  );
  const [autoPinFitThreshold, setAutoPinFitThreshold] = useState(
    existing?.auto_pin_fit_threshold !== null && existing?.auto_pin_fit_threshold !== undefined
      ? String(existing.auto_pin_fit_threshold)
      : '',
  );
  const [isEnabled, setIsEnabled] = useState(existing?.is_enabled ?? true);
  const [serviceAccountJson, setServiceAccountJson] = useState('');
  const [hasStoredCredentials, setHasStoredCredentials] = useState(
    workbookData.hasStoredCredentials,
  );
  const [hasSavedConnection, setHasSavedConnection] = useState(Boolean(existing));

  const [savingConnection, setSavingConnection] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [syncingMode, setSyncingMode] = useState<'dry_run' | 'pull' | 'two_way' | null>(null);
  const [previewResult, setPreviewResult] = useState<SyncApiResultPayload | null>(null);
  const [resolvingConflictId, setResolvingConflictId] = useState<string | null>(null);
  const [retryingOutbox, setRetryingOutbox] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const pendingConflicts = workbookData.conflicts.filter(
    (c) => c.resolved_choice === 'PENDING',
  );
  const resolvedConflicts = workbookData.conflicts.filter(
    (c) => c.resolved_choice !== 'PENDING',
  );

  async function handleSaveConnection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isOwner) return;

    setErrorMessage(null);
    const parsedInterval = Number(syncIntervalMinutes);
    const parsed = saveWorkbookConnectionSchema.safeParse({
      squadId,
      workbookUrl,
      authMode,
      syncIntervalMinutes: Number.isFinite(parsedInterval) ? Math.round(parsedInterval) : 15,
      statusSyncMode,
      conflictPolicy,
      autoPinFitThreshold: autoPinFitThreshold.trim() === '' ? null : autoPinFitThreshold,
      isEnabled,
      serviceAccountJson: serviceAccountJson.trim() ? serviceAccountJson : undefined,
    });

    if (!parsed.success) {
      setErrorMessage(
        parsed.error.issues[0]?.message ?? 'Invalid workbook connection configuration.',
      );
      return;
    }

    setSavingConnection(true);
    try {
      const result = await saveWorkbookConnectionAction(parsed.data);
      if (!result.ok || !result.data) {
        setErrorMessage(result.error ?? 'Failed to save workbook connection.');
      } else {
        setHasSavedConnection(true);
        setHasStoredCredentials(result.data.hasStoredCredentials);
        setServiceAccountJson('');
        toast.success('Workbook connection saved');
        router.refresh();
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to save workbook connection.',
      );
    } finally {
      setSavingConnection(false);
    }
  }

  async function handleDisconnect() {
    if (!isOwner) return;
    setErrorMessage(null);
    setDisconnecting(true);
    try {
      const result = await disconnectWorkbookAction(squadId);
      if (!result.ok) {
        setErrorMessage(result.error ?? 'Failed to disconnect workbook.');
      } else {
        setHasSavedConnection(false);
        setHasStoredCredentials(false);
        setConfirmDisconnect(false);
        setPreviewResult(null);
        setWorkbookUrl('');
        toast.success('Workbook disconnected');
        router.refresh();
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to disconnect workbook.',
      );
    } finally {
      setDisconnecting(false);
    }
  }

  async function handleRunSync(mode: 'dry_run' | 'pull' | 'two_way') {
    setErrorMessage(null);
    setSyncingMode(mode);
    try {
      const res = await fetch('/api/sync/workbook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ squadId, mode }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        result?: SyncApiResultPayload;
      };

      if (!res.ok || !json.ok) {
        setErrorMessage(json.error ?? `Sync (${mode}) failed.`);
        return;
      }

      const payload = json.result ?? {};
      setPreviewResult({ ...payload, mode });

      if (mode === 'dry_run') {
        toast.success('Dry-run preview completed');
      } else {
        const ins = Number(payload.insertedCount ?? 0);
        const upd = Number(payload.updatedCount ?? 0);
        const pushed = Number(payload.pushedCount ?? 0);
        toast.success(
          `Sync complete: ${ins} inserted, ${upd} updated${pushed > 0 ? `, ${pushed} pushed` : ''}`,
        );
        router.refresh();
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Network error during sync.');
    } finally {
      setSyncingMode(null);
    }
  }

  async function handleResolveConflict(conflictId: string, choice: 'SHEET' | 'APP') {
    setErrorMessage(null);
    setResolvingConflictId(conflictId);
    try {
      const result = await resolveSyncConflictAction({ squadId, conflictId, choice });
      if (!result.ok) {
        setErrorMessage(result.error ?? 'Failed to resolve conflict.');
      } else {
        toast.success(
          choice === 'SHEET'
            ? 'Conflict resolved: kept Sheet values'
            : 'Conflict resolved: kept App values',
        );
        router.refresh();
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to resolve conflict.');
    } finally {
      setResolvingConflictId(null);
    }
  }

  async function handleRetryFailedOutbox() {
    if (!isOwner) return;
    setErrorMessage(null);
    setRetryingOutbox(true);
    try {
      const result = await retryFailedOutboxAction(squadId, { runPush: true });
      if (!result.ok || !result.data) {
        setErrorMessage(result.error ?? 'Failed to retry outbox items.');
      } else {
        const { resetCount, pushedCount, pushError } = result.data;
        if (pushError) {
          toast.warning(`Reset ${resetCount} items; push reported: ${pushError}`);
        } else {
          toast.success(
            `Reset ${resetCount} failed outbox item${resetCount === 1 ? '' : 's'}${pushedCount > 0 ? ` and pushed ${pushedCount}` : ''}`,
          );
        }
        router.refresh();
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to retry failed outbox writes.',
      );
    } finally {
      setRetryingOutbox(false);
    }
  }

  const previewTabList = previewResult?.preview?.tabs ?? [];
  const previewWarnings = previewResult?.preview?.warnings ?? [];

  return (
    <div className="space-y-6">
      {errorMessage ? <ErrorBanner title="Workbook sync error" message={errorMessage} /> : null}

      {/* 1. Connection Form */}
      <Card className="border-border bg-card">
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Database className="h-4 w-4 text-primary" aria-hidden="true" />
                <span>Google Workbook Connection</span>
              </CardTitle>
              <CardDescription className="mt-1">
                {isOwner
                  ? 'Connect a multi-tab Google Sheet to sync Jobs, Company Radar, and optional Interview Questions.'
                  : 'Read-only status. Only squad owners can modify workbook sync settings.'}
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {hasSavedConnection ? (
                <Badge
                  variant="outline"
                  className={
                    isEnabled
                      ? 'border-signal-emerald/30 bg-signal-emerald/10 text-signal-emerald'
                      : 'border-signal-amber/30 bg-signal-amber/10 text-signal-amber'
                  }
                >
                  {isEnabled ? 'Enabled' : 'Paused'}
                </Badge>
              ) : (
                <Badge variant="secondary">Not Connected</Badge>
              )}
              {hasStoredCredentials ? (
                <Badge
                  variant="outline"
                  className="gap-1 border-signal-sky/30 bg-signal-sky/10 text-signal-sky"
                >
                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  <span>Encrypted credentials stored</span>
                </Badge>
              ) : null}
            </div>
          </div>
          {(workbookData.envHasServiceAccount || workbookData.envHasEncryptionKey) && (
            <div className="mt-2 flex flex-wrap gap-2">
              {workbookData.envHasServiceAccount ? (
                <Badge variant="outline" className="gap-1 font-telemetry text-[11px]">
                  <KeyRound className="h-3 w-3" aria-hidden="true" />
                  <span>Server Service Account Ready</span>
                </Badge>
              ) : null}
              {workbookData.envHasEncryptionKey ? (
                <Badge variant="outline" className="gap-1 font-telemetry text-[11px]">
                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  <span>Encryption Key Ready</span>
                </Badge>
              ) : null}
            </div>
          )}
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveConnection} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="workbook-url-input">Google Sheet URL or Spreadsheet ID</Label>
              <Input
                id="workbook-url-input"
                value={workbookUrl}
                onChange={(e) => setWorkbookUrl(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/1AbC.../edit or Spreadsheet ID"
                disabled={!isOwner || savingConnection}
                required
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="workbook-auth-mode">Auth Mode</Label>
                <select
                  id="workbook-auth-mode"
                  value={authMode}
                  onChange={(e) => setAuthMode(e.target.value as WorkbookAuthMode)}
                  disabled={!isOwner || savingConnection}
                  className="flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                >
                  {WORKBOOK_AUTH_MODES.map((m) => (
                    <option key={m} value={m}>
                      {AUTH_MODE_LABELS[m]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="workbook-sync-interval">Sync Interval (minutes)</Label>
                <Input
                  id="workbook-sync-interval"
                  type="number"
                  min={5}
                  max={1440}
                  value={syncIntervalMinutes}
                  onChange={(e) => setSyncIntervalMinutes(e.target.value)}
                  disabled={!isOwner || savingConnection}
                  className="font-telemetry"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="workbook-auto-pin">Auto-Pin Fit Threshold (0–10)</Label>
                <Input
                  id="workbook-auto-pin"
                  type="number"
                  min={0}
                  max={10}
                  step="0.5"
                  value={autoPinFitThreshold}
                  onChange={(e) => setAutoPinFitThreshold(e.target.value)}
                  placeholder="Optional (e.g. 8.5)"
                  disabled={!isOwner || savingConnection}
                  className="font-telemetry"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="workbook-status-mode">Status Sync Mode</Label>
                <select
                  id="workbook-status-mode"
                  value={statusSyncMode}
                  onChange={(e) =>
                    setStatusSyncMode(e.target.value as WorkbookStatusSyncMode)
                  }
                  disabled={!isOwner || savingConnection}
                  className="flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                >
                  {WORKBOOK_STATUS_SYNC_MODES.map((m) => (
                    <option key={m} value={m}>
                      {STATUS_SYNC_LABELS[m]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="workbook-conflict-policy">Conflict Policy</Label>
                <select
                  id="workbook-conflict-policy"
                  value={conflictPolicy}
                  onChange={(e) =>
                    setConflictPolicy(e.target.value as WorkbookConflictPolicy)
                  }
                  disabled={!isOwner || savingConnection}
                  className="flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                >
                  {WORKBOOK_CONFLICT_POLICIES.map((p) => (
                    <option key={p} value={p}>
                      {CONFLICT_POLICY_LABELS[p]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-end pb-1.5">
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <Checkbox
                    id="workbook-enabled-toggle"
                    checked={isEnabled}
                    onCheckedChange={(checked) => setIsEnabled(checked === true)}
                    disabled={!isOwner || savingConnection}
                  />
                  <span>Enable Sync</span>
                </label>
              </div>
            </div>

            {isOwner ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="workbook-sa-json">
                    Service Account JSON (write-only, optional)
                  </Label>
                  {hasStoredCredentials ? (
                    <span className="text-xs text-signal-sky">
                      Leave blank to keep stored credentials
                    </span>
                  ) : null}
                </div>
                <Textarea
                  id="workbook-sa-json"
                  value={serviceAccountJson}
                  onChange={(e) => setServiceAccountJson(e.target.value)}
                  disabled={savingConnection}
                  rows={3}
                  autoComplete="off"
                  spellCheck={false}
                  className="font-telemetry text-xs"
                  placeholder='{"type":"service_account","client_email":"...","private_key":"..."}'
                />
                <p className="text-xs text-muted-foreground">
                  Encrypted server-side with AES-256-GCM before storage and never returned to the browser.
                </p>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <p className="font-telemetry text-xs text-muted-foreground">
                {existing?.last_synced_at
                  ? `Last synced ${formatRelativeTime(existing.last_synced_at)}`
                  : 'Never synced'}
              </p>

              {isOwner ? (
                <div className="flex flex-wrap items-center gap-2">
                  {hasSavedConnection && !confirmDisconnect ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setConfirmDisconnect(true)}
                      disabled={disconnecting}
                    >
                      <Unplug className="h-4 w-4" aria-hidden="true" />
                      <span>Disconnect</span>
                    </Button>
                  ) : null}
                  {confirmDisconnect ? (
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        onClick={handleDisconnect}
                        disabled={disconnecting}
                      >
                        {disconnecting ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span>Confirm Disconnect</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setConfirmDisconnect(false)}
                        disabled={disconnecting}
                      >
                        Cancel
                      </Button>
                    </div>
                  ) : null}
                  <Button type="submit" disabled={savingConnection}>
                    {savingConnection ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Save className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>Save Connection</span>
                  </Button>
                </div>
              ) : null}
            </div>
          </form>
        </CardContent>
      </Card>

      {/* 2. Actions Bar & Dry-Run Preview */}
      <Card className="border-border bg-card">
        <CardHeader>
          <CardTitle className="text-base">Sync Actions</CardTitle>
          <CardDescription>
            Preview discovered tabs safely, pull new rows into Seekrs, or run a full two-way sync.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              type="button"
              variant="outline"
              disabled={!hasSavedConnection || syncingMode !== null}
              onClick={() => handleRunSync('dry_run')}
            >
              {syncingMode === 'dry_run' ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Dry-Run Preview</span>
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={!hasSavedConnection || syncingMode !== null}
              onClick={() => handleRunSync('pull')}
            >
              {syncingMode === 'pull' ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Pull Now</span>
            </Button>
            <Button
              type="button"
              disabled={!hasSavedConnection || syncingMode !== null}
              onClick={() => handleRunSync('two_way')}
            >
              {syncingMode === 'two_way' ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Two-Way Sync</span>
            </Button>
          </div>

          {!hasSavedConnection ? (
            <p className="text-xs text-muted-foreground">
              Save a Google Workbook connection above to enable syncing.
            </p>
          ) : null}

          {previewResult ? (
            <div
              data-testid="sync-preview-panel"
              className="space-y-3 rounded-lg border border-border bg-elevated/50 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-signal-emerald" aria-hidden="true" />
                  <span className="text-sm font-medium text-foreground">
                    {previewResult.mode === 'dry_run'
                      ? 'Dry-Run Preview Result'
                      : `Sync Summary (${previewResult.mode ?? 'completed'})`}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 font-telemetry text-xs">
                  <Badge variant="outline">Inserted: {Number(previewResult.insertedCount ?? 0)}</Badge>
                  <Badge variant="outline">Updated: {Number(previewResult.updatedCount ?? 0)}</Badge>
                  <Badge variant="outline">Pushed: {Number(previewResult.pushedCount ?? 0)}</Badge>
                  <Badge variant="outline">Archived: {Number(previewResult.archivedCount ?? 0)}</Badge>
                  <Badge variant="outline">Conflicts: {Number(previewResult.conflictCount ?? 0)}</Badge>
                </div>
              </div>

              {previewTabList.length > 0 ? (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {previewTabList.map((tab, idx) => {
                    const sampleItems = tab.sampleRows.slice(0, 3);

                    return (
                      <div
                        key={`${tab.tabName}-${idx}`}
                        className="rounded-md border border-border bg-card p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-telemetry text-xs font-semibold text-foreground">
                            {tab.tabName}
                          </span>
                          <Badge variant="secondary" className="text-[10px] uppercase">
                            {tab.suggestedType}
                          </Badge>
                        </div>
                        <p className="mt-1 font-telemetry text-xs text-muted-foreground">
                          {tab.rowCount} row{tab.rowCount === 1 ? '' : 's'} · +{tab.toInsert} insert · ~{tab.toUpdate} update · {tab.toSkip} skip
                          {tab.toArchive > 0 ? ` · ${tab.toArchive} archive` : ''}
                        </p>
                        {sampleItems.length > 0 ? (
                          <ul className="mt-2 space-y-1 border-t border-border/60 pt-2 text-xs text-muted-foreground">
                            {sampleItems.map((sample, sIdx) => {
                              const summary = Object.entries(sample)
                                .filter(([, v]) => v.trim().length > 0)
                                .slice(0, 3)
                                .map(([k, v]) => `${k}: ${v}`)
                                .join(' · ');
                              return (
                                <li key={sIdx} className="truncate font-telemetry">
                                  {summary || JSON.stringify(sample)}
                                </li>
                              );
                            })}
                          </ul>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : Array.isArray(previewResult.tabsProcessed) &&
                previewResult.tabsProcessed.length > 0 ? (
                <p className="font-telemetry text-xs text-muted-foreground">
                  Tabs processed: {previewResult.tabsProcessed.join(', ')}
                </p>
              ) : null}

              {previewWarnings.length > 0 ? (
                <div className="rounded-md border border-signal-amber/30 bg-signal-amber/10 p-2.5 text-xs text-signal-amber">
                  {previewWarnings.join(' · ')}
                </div>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* 3. Tab Registry & Fuzzy Column Mapper */}
      <Card className="border-border bg-card">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Table2 className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>Tab Registry & Column Mapper</span>
          </CardTitle>
          <CardDescription>
            Assign each discovered workbook tab to Jobs, Company Radar, Questions, or Ignore, and override column headers if needed.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {workbookData.tabMappings.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              No workbook tabs mapped yet. Run <span className="font-medium text-foreground">Dry-Run Preview</span> or <span className="font-medium text-foreground">Pull Now</span> to auto-discover tabs.
            </div>
          ) : (
            <div className="space-y-2.5">
              {workbookData.tabMappings.map((mapping) => (
                <TabMappingRowEditor
                  key={`${mapping.id}-${mapping.updated_at}`}
                  squadId={squadId}
                  mapping={mapping}
                  isOwner={isOwner}
                  onSaved={() => router.refresh()}
                />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 4. Sync Conflicts Resolver */}
      <Card className="border-border bg-card">
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <AlertTriangle
                className={`h-4 w-4 ${pendingConflicts.length > 0 ? 'text-signal-amber' : 'text-muted-foreground'}`}
                aria-hidden="true"
              />
              <span>Sync Conflicts Resolver</span>
            </CardTitle>
            <CardDescription className="mt-1">
              Review divergent edits between Google Sheets and Seekrs and choose the source of truth.
            </CardDescription>
          </div>
          <Badge
            variant={pendingConflicts.length > 0 ? 'default' : 'outline'}
            className="font-telemetry"
          >
            {pendingConflicts.length} pending
          </Badge>
        </CardHeader>
        <CardContent className="space-y-4">
          {pendingConflicts.length === 0 ? (
            <p className="text-sm text-muted-foreground">No pending sync conflicts.</p>
          ) : (
            <div className="space-y-3">
              {pendingConflicts.map((conflict) => (
                <ConflictCard
                  key={conflict.id}
                  conflict={conflict}
                  onResolve={handleResolveConflict}
                  resolvingId={resolvingConflictId}
                />
              ))}
            </div>
          )}

          {resolvedConflicts.length > 0 ? (
            <div className="border-t border-border pt-3">
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Recently Resolved ({resolvedConflicts.length})
              </p>
              <div className="divide-y divide-border/70">
                {resolvedConflicts.map((conflict) => (
                  <div
                    key={conflict.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="uppercase">
                        {conflict.entity_type}
                      </Badge>
                      <span className="font-telemetry text-foreground">{conflict.tab_name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary">Kept {conflict.resolved_choice}</Badge>
                      <span className="font-telemetry text-muted-foreground">
                        {conflict.resolved_at
                          ? formatRelativeTime(conflict.resolved_at)
                          : formatRelativeTime(conflict.created_at)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* 5. Outbox Queue */}
      <Card className="border-border bg-card">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <div>
            <CardTitle className="text-base">Outbox Queue</CardTitle>
            <CardDescription className="mt-1">
              Pending and recent app-to-sheet write operations.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className="border-signal-amber/30 bg-signal-amber/10 font-telemetry text-signal-amber"
            >
              Pending: {workbookData.pendingCount}
            </Badge>
            <Badge
              variant="outline"
              className="border-signal-rose/30 bg-signal-rose/10 font-telemetry text-signal-rose"
            >
              Failed: {workbookData.failedCount}
            </Badge>
            <Badge
              variant="outline"
              className="border-signal-emerald/30 bg-signal-emerald/10 font-telemetry text-signal-emerald"
            >
              Done: {workbookData.doneCount}
            </Badge>
            {isOwner ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={retryingOutbox || workbookData.failedCount === 0}
                onClick={handleRetryFailedOutbox}
              >
                {retryingOutbox ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Retry Failed</span>
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          {workbookData.outboxItems.length === 0 ? (
            <p className="text-sm text-muted-foreground">No outbox writes queued yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="pb-2 pr-3 font-medium">Operation</th>
                    <th className="pb-2 pr-3 font-medium">Entity</th>
                    <th className="pb-2 pr-3 font-medium">Target Tab</th>
                    <th className="pb-2 pr-3 font-medium">Status</th>
                    <th className="pb-2 pr-3 font-medium">Attempts</th>
                    <th className="pb-2 pr-3 font-medium">Updated</th>
                    <th className="pb-2 font-medium">Error</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {workbookData.outboxItems.map((item) => (
                    <tr key={item.id}>
                      <td className="py-2 pr-3 font-telemetry text-foreground">
                        {item.operation}
                      </td>
                      <td className="py-2 pr-3 uppercase text-muted-foreground">
                        {item.entity_type}
                      </td>
                      <td className="py-2 pr-3 font-telemetry text-foreground">
                        {item.target_tab}
                      </td>
                      <td className="py-2 pr-3">
                        <Badge variant="outline" className={outboxBadgeClass(item.status)}>
                          {item.status}
                        </Badge>
                      </td>
                      <td className="py-2 pr-3 font-telemetry text-muted-foreground">
                        {item.attempts}
                      </td>
                      <td className="py-2 pr-3 font-telemetry text-muted-foreground">
                        {formatRelativeTime(item.updated_at)}
                      </td>
                      <td className="max-w-[240px] truncate py-2 text-signal-rose">
                        {item.last_error ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 6. Recent Sync Logs */}
      <Card className="border-border bg-card">
        <CardHeader>
          <CardTitle className="text-base">Recent Sync Logs</CardTitle>
          <CardDescription>Latest 20 pull, push, dry-run, and two-way sync executions.</CardDescription>
        </CardHeader>
        <CardContent>
          {workbookData.syncLogs.length === 0 ? (
            <p className="text-sm text-muted-foreground">No sync runs recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="pb-2 pr-3 font-medium">Direction</th>
                    <th className="pb-2 pr-3 font-medium">Status</th>
                    <th className="pb-2 pr-3 font-medium">Tabs</th>
                    <th className="pb-2 pr-3 font-medium">Ins</th>
                    <th className="pb-2 pr-3 font-medium">Upd</th>
                    <th className="pb-2 pr-3 font-medium">Push</th>
                    <th className="pb-2 pr-3 font-medium">Arch</th>
                    <th className="pb-2 pr-3 font-medium">Conf</th>
                    <th className="pb-2 pr-3 font-medium">Started</th>
                    <th className="pb-2 font-medium">Error</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {workbookData.syncLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2 pr-3 font-telemetry text-foreground">
                        {log.direction}
                      </td>
                      <td className="py-2 pr-3">
                        <Badge variant="outline" className={syncLogBadgeClass(log.status)}>
                          {log.status}
                        </Badge>
                      </td>
                      <td className="max-w-[160px] truncate py-2 pr-3 font-telemetry text-muted-foreground">
                        {log.tabs_processed.length > 0 ? log.tabs_processed.join(', ') : '—'}
                      </td>
                      <td className="py-2 pr-3 font-telemetry text-foreground">
                        {log.inserted_count}
                      </td>
                      <td className="py-2 pr-3 font-telemetry text-foreground">
                        {log.updated_count}
                      </td>
                      <td className="py-2 pr-3 font-telemetry text-foreground">
                        {log.pushed_count}
                      </td>
                      <td className="py-2 pr-3 font-telemetry text-foreground">
                        {log.archived_count}
                      </td>
                      <td className="py-2 pr-3 font-telemetry text-foreground">
                        {log.conflict_count}
                      </td>
                      <td className="py-2 pr-3 font-telemetry text-muted-foreground">
                        {formatRelativeTime(log.started_at)}
                      </td>
                      <td className="max-w-[220px] truncate py-2 text-signal-rose">
                        {log.error_summary ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
