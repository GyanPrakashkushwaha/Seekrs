import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/types/database';
import type {
  OutboxOperation,
  WorkbookAuthMode,
  WorkbookStatusSyncMode,
} from '@/types/domain';
import {
  appendRow,
  batchUpdateRows,
  columnIndexToA1,
  ensureSeekrsIdColumn,
  escapeSheetTabName,
  findRowIndexByKey,
  readSheetValues,
  resolveSheetsClient,
  SheetsApiError,
  type SheetBatchUpdateEntry,
  type SheetsClientHandle,
} from './google-sheets-client';
import {
  computeJobCanonicalHash,
  computeRadarCanonicalHash,
  formatApplicationStatusSummary,
  fuzzyMapHeaders,
  parseLocationAndWorkMode,
  type MemberStatusSummaryEntry,
} from './normalize';

export const MAX_OUTBOX_ATTEMPTS = 5;

export interface OutboxConnectionContext {
  id: string;
  squad_id: string;
  workbook_id: string;
  auth_mode: WorkbookAuthMode;
  status_sync_mode: WorkbookStatusSyncMode;
  encrypted_credentials?: string | null;
}

export interface FlushOutboxOptions {
  limit?: number;
  client?: SheetsClientHandle;
  now?: Date;
}

export interface FlushOutboxResult {
  pushedCount: number;
  failedCount: number;
  skippedCount: number;
  tabsTouched: string[];
  errors: string[];
}

/**
 * Exponential backoff delay in seconds: min(3600, 30 * 2^attempts).
 */
export function computeOutboxRetryDelaySeconds(attempts: number): number {
  const safeAttempts = Math.max(0, Math.floor(attempts));
  return Math.min(3600, 30 * 2 ** safeAttempts);
}

export function computeNextRetryAtIso(attempts: number, now: Date = new Date()): string {
  const delaySeconds = computeOutboxRetryDelaySeconds(attempts);
  return new Date(now.getTime() + delaySeconds * 1000).toISOString();
}

function toJsonObject(payload: Record<string, unknown> | undefined): Record<string, Json> {
  if (!payload) return {};
  const result: Record<string, Json> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (value === undefined) continue;
    if (
      value === null ||
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      result[key] = value;
    } else if (Array.isArray(value)) {
      result[key] = value.map((item) => (item === undefined ? null : (item as Json)));
    } else if (typeof value === 'object') {
      result[key] = toJsonObject(value as Record<string, unknown>);
    }
  }
  return result;
}

function parseColumnOverrides(raw: Json | null | undefined): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const overrides: Record<string, string> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (typeof val === 'string' && val.trim().length > 0) {
      overrides[key] = val.trim();
    }
  }
  return overrides;
}

function extractPreferredTab(
  payload: Record<string, unknown> | undefined,
): string | null {
  if (!payload) return null;
  const candidate = payload.sourceTab ?? payload.source_tab ?? payload.targetTab;
  if (typeof candidate === 'string' && candidate.trim().length > 0) {
    return candidate.trim().slice(0, 120);
  }
  return null;
}

async function resolveTargetTab(
  supabase: SupabaseClient<Database>,
  squadId: string,
  tabType: 'opportunities' | 'radar',
  preferredTab: string | null,
  fallbackDefault: string,
): Promise<string> {
  if (preferredTab) return preferredTab;

  const { data: mapping } = await supabase
    .from('workbook_tab_mappings')
    .select('tab_name')
    .eq('squad_id', squadId)
    .eq('tab_type', tabType)
    .eq('is_enabled', true)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (mapping?.tab_name) {
    return mapping.tab_name;
  }

  return fallbackDefault;
}

/**
 * Non-throwing helper to enqueue a job mutation for outbound Google Sheets sync.
 * Silently no-ops if the squad does not have an active writable workbook connection.
 */
export async function enqueueJobOutbox(
  supabase: SupabaseClient<Database>,
  squadId: string,
  jobId: string,
  operation: OutboxOperation,
  payload: Record<string, unknown> = {},
): Promise<void> {
  try {
    const { data: connection } = await supabase
      .from('workbook_connections')
      .select('id, auth_mode, is_enabled')
      .eq('squad_id', squadId)
      .eq('is_enabled', true)
      .maybeSingle();

    if (!connection || connection.auth_mode === 'public_readonly') {
      return;
    }

    const preferredTab = extractPreferredTab(payload);
    const targetTab = await resolveTargetTab(
      supabase,
      squadId,
      'opportunities',
      preferredTab,
      'Internships',
    );

    await supabase.from('sheet_write_outbox').insert({
      squad_id: squadId,
      entity_type: 'job',
      entity_id: jobId,
      operation,
      target_tab: targetTab,
      payload: toJsonObject(payload),
      status: 'PENDING',
    });
  } catch {
    // Outbox enqueue must never fail the user's primary mutation.
  }
}

/**
 * Non-throwing helper to enqueue a Company Radar mutation for outbound Google Sheets sync.
 * Silently no-ops if the squad does not have an active writable workbook connection.
 */
export async function enqueueRadarOutbox(
  supabase: SupabaseClient<Database>,
  squadId: string,
  radarId: string,
  operation: OutboxOperation,
  payload: Record<string, unknown> = {},
): Promise<void> {
  try {
    const { data: connection } = await supabase
      .from('workbook_connections')
      .select('id, auth_mode, is_enabled')
      .eq('squad_id', squadId)
      .eq('is_enabled', true)
      .maybeSingle();

    if (!connection || connection.auth_mode === 'public_readonly') {
      return;
    }

    const preferredTab = extractPreferredTab(payload);
    const targetTab = await resolveTargetTab(
      supabase,
      squadId,
      'radar',
      preferredTab,
      'Radar',
    );

    await supabase.from('sheet_write_outbox').insert({
      squad_id: squadId,
      entity_type: 'radar',
      entity_id: radarId,
      operation,
      target_tab: targetTab,
      payload: toJsonObject(payload),
      status: 'PENDING',
    });
  } catch {
    // Outbox enqueue must never fail the user's primary mutation.
  }
}

function sanitizeOutboxError(err: unknown): string {
  const raw = err instanceof Error ? err.message : 'Outbox push failed';
  return raw
    .replace(/-----BEGIN [^-]+-----[\s\S]*?(?:-----END [^-]+-----|$)/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._\-+/=]+/gi, 'Bearer [REDACTED]')
    .replace(/"private_key"\s*:\s*"[^"]*"/gi, '"private_key":"[REDACTED]"')
    .slice(0, 500);
}

/**
 * Builds a row-sized array from canonical field values mapped through `colMap`.
 */
function buildRowValues(
  colCount: number,
  colMap: Record<string, number>,
  valuesByKey: Record<string, string | number>,
  existingRow?: string[],
): unknown[] {
  const row: unknown[] = Array.from({ length: colCount }, (_, idx) => existingRow?.[idx] ?? '');
  for (const [key, value] of Object.entries(valuesByKey)) {
    const colIdx = colMap[key];
    if (colIdx !== undefined && colIdx >= 0 && colIdx < colCount) {
      row[colIdx] = value;
    }
  }
  return row;
}

/**
 * Flushes pending/retryable outbound mutations in `sheet_write_outbox` for one squad.
 */
export async function flushSquadOutbox(
  supabase: SupabaseClient<Database>,
  connection: OutboxConnectionContext,
  opts: FlushOutboxOptions = {},
): Promise<FlushOutboxResult> {
  const now = opts.now ?? new Date();
  const nowIso = now.toISOString();
  const limit = Math.min(250, Math.max(1, opts.limit ?? 100));

  if (connection.auth_mode === 'public_readonly') {
    return {
      pushedCount: 0,
      failedCount: 0,
      skippedCount: 0,
      tabsTouched: [],
      errors: ['Workbook connection is read-only (public_readonly); push skipped.'],
    };
  }

  const { data: pendingItems, error: fetchError } = await supabase
    .from('sheet_write_outbox')
    .select('*')
    .eq('squad_id', connection.squad_id)
    .in('status', ['PENDING', 'FAILED'])
    .lt('attempts', MAX_OUTBOX_ATTEMPTS)
    .lte('next_retry_at', nowIso)
    .order('created_at', { ascending: true })
    .limit(limit);

  if (fetchError) {
    return {
      pushedCount: 0,
      failedCount: 0,
      skippedCount: 0,
      tabsTouched: [],
      errors: [sanitizeOutboxError(fetchError.message)],
    };
  }

  const items = pendingItems ?? [];
  if (items.length === 0) {
    return {
      pushedCount: 0,
      failedCount: 0,
      skippedCount: 0,
      tabsTouched: [],
      errors: [],
    };
  }

  let client: SheetsClientHandle | null = opts.client ?? null;
  if (!client) {
    try {
      client = resolveSheetsClient(connection.encrypted_credentials);
    } catch (err) {
      return {
        pushedCount: 0,
        failedCount: 0,
        skippedCount: items.length,
        tabsTouched: [],
        errors: [sanitizeOutboxError(err)],
      };
    }
  }

  if (!client) {
    return {
      pushedCount: 0,
      failedCount: 0,
      skippedCount: items.length,
      tabsTouched: [],
      errors: ['No Google Sheets write credentials configured (service account JSON missing).'],
    };
  }

  // Load tab mappings for column overrides
  const { data: mappingsData } = await supabase
    .from('workbook_tab_mappings')
    .select('tab_name, tab_type, column_map')
    .eq('squad_id', connection.squad_id);

  const mappingByTab = new Map<
    string,
    { tabType: 'opportunities' | 'radar' | 'questions' | 'ignore'; overrides: Record<string, string> }
  >();
  for (const m of mappingsData ?? []) {
    mappingByTab.set(m.tab_name, {
      tabType: m.tab_type,
      overrides: parseColumnOverrides(m.column_map),
    });
  }

  // Group items by target tab to minimize Sheets reads/writes
  const itemsByTab = new Map<string, typeof items>();
  for (const item of items) {
    const group = itemsByTab.get(item.target_tab);
    if (group) {
      group.push(item);
    } else {
      itemsByTab.set(item.target_tab, [item]);
    }
  }

  let pushedCount = 0;
  let failedCount = 0;
  const skippedCount = 0;
  const tabsTouched: string[] = [];
  const errors: string[] = [];

  // Load squad member display names & roles once for status summary formatting
  const { data: squadMembers } = await supabase
    .from('squad_members')
    .select('user_id, role')
    .eq('squad_id', connection.squad_id);

  const memberIds = (squadMembers ?? []).map((m) => m.user_id);
  const memberRoleMap = new Map<string, 'owner' | 'member'>();
  for (const m of squadMembers ?? []) {
    memberRoleMap.set(m.user_id, m.role);
  }

  const profileNameMap = new Map<string, string>();
  if (memberIds.length > 0) {
    const { data: profiles } = await supabase
      .from('profiles')
      .select('id, display_name')
      .in('id', memberIds);
    for (const p of profiles ?? []) {
      profileNameMap.set(p.id, p.display_name || 'Member');
    }
  }

  for (const [tabName, tabItems] of itemsByTab.entries()) {
    tabsTouched.push(tabName);
    let sheetRows: string[][] = [];
    let headers: string[] = [];
    let seekrsIdColIdx = -1;

    try {
      sheetRows = await readSheetValues(client, connection.workbook_id, tabName);
      headers = [...(sheetRows[0] ?? [])];
      seekrsIdColIdx = await ensureSeekrsIdColumn(
        client,
        connection.workbook_id,
        tabName,
        headers,
      );
      if (seekrsIdColIdx >= headers.length) {
        headers.push('Seekrs ID');
      }
    } catch (err) {
      const errorMsg = sanitizeOutboxError(err);
      const isRetryable = err instanceof SheetsApiError ? err.isRetryable : true;
      errors.push(`Tab "${tabName}": ${errorMsg}`);

      for (const item of tabItems) {
        const nextAttempts = item.attempts + 1;
        await supabase
          .from('sheet_write_outbox')
          .update({
            status: 'FAILED',
            attempts: nextAttempts,
            last_error: errorMsg,
            next_retry_at:
              isRetryable && nextAttempts < MAX_OUTBOX_ATTEMPTS
                ? computeNextRetryAtIso(nextAttempts, now)
                : nowIso,
          })
          .eq('id', item.id)
          .eq('squad_id', connection.squad_id);
        failedCount += 1;
      }
      continue;
    }

    const mappingMeta = mappingByTab.get(tabName);
    const colCount = headers.length;
    const pendingBatchUpdates: SheetBatchUpdateEntry[] = [];
    const batchPostWriteCallbacks: Array<{ itemId: string; attempts: number; run: () => Promise<void> }> = [];

    for (const item of tabItems) {
      try {
        await supabase
          .from('sheet_write_outbox')
          .update({ status: 'PROCESSING' })
          .eq('id', item.id)
          .eq('squad_id', connection.squad_id);

        if (item.entity_type === 'job') {
          const { data: job } = await supabase
            .from('jobs')
            .select('*')
            .eq('id', item.entity_id)
            .eq('squad_id', connection.squad_id)
            .maybeSingle();

          if (!job) {
            const payload =
              item.payload && typeof item.payload === 'object' && !Array.isArray(item.payload)
                ? (item.payload as Record<string, unknown>)
                : {};

            if (payload.archived === true) {
              const colMap = fuzzyMapHeaders(headers, 'opportunities', mappingMeta?.overrides);
              colMap.seekrsId = seekrsIdColIdx;

              const targetKeys = [
                typeof payload.externalKey === 'string' ? payload.externalKey : '',
                item.entity_id,
              ].filter(Boolean);
              let rowNumber = findRowIndexByKey(sheetRows, seekrsIdColIdx, targetKeys);

              if (rowNumber === null && colMap.url !== undefined) {
                const urlTargets = [
                  typeof payload.url === 'string' ? payload.url : '',
                  typeof payload.normalizedUrl === 'string' ? payload.normalizedUrl : '',
                ].filter(Boolean);
                if (urlTargets.length > 0) {
                  rowNumber = findRowIndexByKey(sheetRows, colMap.url, urlTargets);
                }
              }

              const statusColIdx = colMap.sheetStatus;
              if (rowNumber !== null && statusColIdx !== undefined) {
                const archiveStatus =
                  typeof payload.sheetStatus === 'string' && payload.sheetStatus.trim()
                    ? payload.sheetStatus.trim()
                    : 'Archived';
                const statusColLetter = columnIndexToA1(statusColIdx);
                pendingBatchUpdates.push({
                  range: `${escapeSheetTabName(tabName)}!${statusColLetter}${rowNumber}`,
                  values: [[archiveStatus]],
                });
                const existingRow = sheetRows[rowNumber - 1];
                if (existingRow) {
                  existingRow[statusColIdx] = archiveStatus;
                }
                batchPostWriteCallbacks.push({
                  itemId: item.id,
                  attempts: item.attempts,
                  run: async () => {
                    await supabase
                      .from('sheet_write_outbox')
                      .update({ status: 'DONE', last_error: null })
                      .eq('id', item.id)
                      .eq('squad_id', connection.squad_id);
                  },
                });
                continue;
              }
            }

            await supabase
              .from('sheet_write_outbox')
              .update({ status: 'DONE', last_error: 'Entity removed before push' })
              .eq('id', item.id)
              .eq('squad_id', connection.squad_id);
            continue;
          }

          const [{ data: memberStatuses }, { data: pinRow }] = await Promise.all([
            supabase
              .from('job_member_statuses')
              .select('user_id, status')
              .eq('squad_id', connection.squad_id)
              .eq('job_id', job.id),
            supabase
              .from('job_pins')
              .select('id')
              .eq('squad_id', connection.squad_id)
              .eq('job_id', job.id)
              .maybeSingle(),
          ]);

          const statusEntries: MemberStatusSummaryEntry[] = (memberStatuses ?? []).map((ms) => ({
            displayName: profileNameMap.get(ms.user_id) ?? 'Member',
            status: ms.status,
            isOwner: memberRoleMap.get(ms.user_id) === 'owner',
          }));

          const computedStatus =
            statusEntries.length > 0
              ? formatApplicationStatusSummary(connection.status_sync_mode, statusEntries)
              : job.sheet_status || 'Not Applied';

          const colMap = fuzzyMapHeaders(headers, 'opportunities', mappingMeta?.overrides);
          colMap.seekrsId = seekrsIdColIdx;

          const formattedLocationMode = (() => {
            const loc = job.location.trim();
            if (!loc) return job.work_mode;
            if (parseLocationAndWorkMode(loc).workMode === job.work_mode) {
              return loc;
            }
            return `${loc} (${job.work_mode})`;
          })();
          const reparsedLocationMode = parseLocationAndWorkMode(formattedLocationMode);
          const coercedFitScore =
            job.fit_score === null || job.fit_score === undefined
              ? null
              : Number.isFinite(Number(job.fit_score))
                ? Number(job.fit_score)
                : null;

          const externalKey = job.external_key || job.id;
          const canonicalHash = computeJobCanonicalHash({
            company: job.company,
            title: job.title,
            url: job.url,
            location: reparsedLocationMode.location.slice(0, 120),
            workMode: reparsedLocationMode.workMode,
            compensation: job.compensation,
            bucket: job.bucket,
            stage: job.stage,
            eligibility: job.eligibility,
            fitScore: coercedFitScore,
            sheetTag: job.sheet_tag,
            postedDeadlineRaw: job.posted_deadline_raw,
            actionNote: job.action_note,
            sheetStatus: computedStatus,
            addedOn: job.added_on,
            tags: job.tags,
          });

          const targetKeys = [externalKey, job.id].filter(Boolean);
          let rowNumber = findRowIndexByKey(sheetRows, seekrsIdColIdx, targetKeys);

          // Fallback: match by URL column if row was originally imported without Seekrs ID
          if (rowNumber === null && colMap.url !== undefined && (job.normalized_url || job.url)) {
            const urlTargets = [job.url, job.normalized_url].filter((u): u is string => Boolean(u));
            rowNumber = findRowIndexByKey(sheetRows, colMap.url, urlTargets);
          }

          const fieldValues: Record<string, string | number> = {
            seekrsId: externalKey,
            addedOn: job.added_on ?? '',
            bucket: job.bucket,
            sheetTag: job.sheet_tag,
            company: job.company,
            stage: job.stage,
            title: job.title,
            tags: job.tags.join(', '),
            locationMode: formattedLocationMode,
            compensation: job.compensation ?? '',
            eligibility: job.eligibility,
            postedDeadlineRaw: job.posted_deadline_raw,
            deadlineDate: job.deadline_at ? job.deadline_at.slice(0, 10) : '',
            fitScore: job.fit_score ?? '',
            url: job.url ?? '',
            actionNote: job.action_note,
            sheetStatus: computedStatus,
            pinned: pinRow ? 'Yes' : 'No',
          };

          const markJobDone = async (finalRowNumber: number) => {
            await supabase
              .from('jobs')
              .update({
                external_key: externalKey,
                source_tab: tabName,
                source_row_number: finalRowNumber,
                sheet_status: computedStatus,
                last_synced_hash: canonicalHash,
                last_pushed_at: new Date().toISOString(),
                is_archived_in_sheet: false,
              })
              .eq('id', job.id)
              .eq('squad_id', connection.squad_id);

            await supabase
              .from('sheet_write_outbox')
              .update({ status: 'DONE', last_error: null })
              .eq('id', item.id)
              .eq('squad_id', connection.squad_id);
          };

          if (rowNumber !== null) {
            const existingRow = sheetRows[rowNumber - 1];
            const updatedRow = buildRowValues(colCount, colMap, fieldValues, existingRow);
            const endCol = columnIndexToA1(Math.max(0, colCount - 1));
            pendingBatchUpdates.push({
              range: `${escapeSheetTabName(tabName)}!A${rowNumber}:${endCol}${rowNumber}`,
              values: [updatedRow],
            });
            sheetRows[rowNumber - 1] = updatedRow.map((v) => String(v ?? ''));
            const finalRowNumber = rowNumber;
            batchPostWriteCallbacks.push({
              itemId: item.id,
              attempts: item.attempts,
              run: () => markJobDone(finalRowNumber),
            });
          } else {
            const newRow = buildRowValues(colCount, colMap, fieldValues);
            await appendRow(client, connection.workbook_id, tabName, newRow);
            sheetRows.push(newRow.map((v) => String(v ?? '')));
            await markJobDone(sheetRows.length);
            pushedCount += 1;
          }
        } else {
          // Radar entity
          const { data: radar } = await supabase
            .from('company_radar')
            .select('*')
            .eq('id', item.entity_id)
            .eq('squad_id', connection.squad_id)
            .maybeSingle();

          if (!radar) {
            const payload =
              item.payload && typeof item.payload === 'object' && !Array.isArray(item.payload)
                ? (item.payload as Record<string, unknown>)
                : {};

            if (payload.archived === true) {
              const colMap = fuzzyMapHeaders(headers, 'radar', mappingMeta?.overrides);
              colMap.seekrsId = seekrsIdColIdx;

              const targetKeys = [
                typeof payload.externalKey === 'string' ? payload.externalKey : '',
                item.entity_id,
              ].filter(Boolean);
              let rowNumber = findRowIndexByKey(sheetRows, seekrsIdColIdx, targetKeys);

              if (rowNumber === null && colMap.careersUrl !== undefined) {
                const urlTargets = [
                  typeof payload.careersUrl === 'string' ? payload.careersUrl : '',
                  typeof payload.normalizedUrl === 'string' ? payload.normalizedUrl : '',
                ].filter(Boolean);
                if (urlTargets.length > 0) {
                  rowNumber = findRowIndexByKey(sheetRows, colMap.careersUrl, urlTargets);
                }
              }

              const statusColIdx = colMap.outreachStatus;
              if (rowNumber !== null && statusColIdx !== undefined) {
                const archiveStatus =
                  typeof payload.outreachStatus === 'string' && payload.outreachStatus.trim()
                    ? payload.outreachStatus.trim()
                    : 'Archived';
                const statusColLetter = columnIndexToA1(statusColIdx);
                pendingBatchUpdates.push({
                  range: `${escapeSheetTabName(tabName)}!${statusColLetter}${rowNumber}`,
                  values: [[archiveStatus]],
                });
                const existingRow = sheetRows[rowNumber - 1];
                if (existingRow) {
                  existingRow[statusColIdx] = archiveStatus;
                }
                batchPostWriteCallbacks.push({
                  itemId: item.id,
                  attempts: item.attempts,
                  run: async () => {
                    await supabase
                      .from('sheet_write_outbox')
                      .update({ status: 'DONE', last_error: null })
                      .eq('id', item.id)
                      .eq('squad_id', connection.squad_id);
                  },
                });
                continue;
              }
            }

            await supabase
              .from('sheet_write_outbox')
              .update({ status: 'DONE', last_error: 'Entity removed before push' })
              .eq('id', item.id)
              .eq('squad_id', connection.squad_id);
            continue;
          }

          const colMap = fuzzyMapHeaders(headers, 'radar', mappingMeta?.overrides);
          colMap.seekrsId = seekrsIdColIdx;

          const externalKey = radar.external_key || radar.id;
          const canonicalHash = computeRadarCanonicalHash({
            startup: radar.startup,
            bucket: radar.bucket,
            stage: radar.stage,
            whyWatch: radar.why_watch,
            careersUrl: radar.careers_url,
            outreachStatus: radar.outreach_status,
            notes: radar.notes,
            addedOn: radar.added_on,
          });

          const targetKeys = [externalKey, radar.id].filter(Boolean);
          let rowNumber = findRowIndexByKey(sheetRows, seekrsIdColIdx, targetKeys);

          if (
            rowNumber === null &&
            colMap.careersUrl !== undefined &&
            (radar.normalized_url || radar.careers_url)
          ) {
            const urlTargets = [radar.careers_url, radar.normalized_url].filter(
              (u): u is string => Boolean(u),
            );
            rowNumber = findRowIndexByKey(sheetRows, colMap.careersUrl, urlTargets);
          }

          const fieldValues: Record<string, string | number> = {
            seekrsId: externalKey,
            addedOn: radar.added_on ?? '',
            bucket: radar.bucket,
            startup: radar.startup,
            stage: radar.stage,
            whyWatch: radar.why_watch,
            careersUrl: radar.careers_url ?? '',
            outreachStatus: radar.outreach_status,
            notes: radar.notes,
          };

          const markRadarDone = async (finalRowNumber: number) => {
            await supabase
              .from('company_radar')
              .update({
                external_key: externalKey,
                source_tab: tabName,
                source_row_number: finalRowNumber,
                last_synced_hash: canonicalHash,
                last_pushed_at: new Date().toISOString(),
                is_archived_in_sheet: false,
              })
              .eq('id', radar.id)
              .eq('squad_id', connection.squad_id);

            await supabase
              .from('sheet_write_outbox')
              .update({ status: 'DONE', last_error: null })
              .eq('id', item.id)
              .eq('squad_id', connection.squad_id);
          };

          if (rowNumber !== null) {
            const existingRow = sheetRows[rowNumber - 1];
            const updatedRow = buildRowValues(colCount, colMap, fieldValues, existingRow);
            const endCol = columnIndexToA1(Math.max(0, colCount - 1));
            pendingBatchUpdates.push({
              range: `${escapeSheetTabName(tabName)}!A${rowNumber}:${endCol}${rowNumber}`,
              values: [updatedRow],
            });
            sheetRows[rowNumber - 1] = updatedRow.map((v) => String(v ?? ''));
            const finalRowNumber = rowNumber;
            batchPostWriteCallbacks.push({
              itemId: item.id,
              attempts: item.attempts,
              run: () => markRadarDone(finalRowNumber),
            });
          } else {
            const newRow = buildRowValues(colCount, colMap, fieldValues);
            await appendRow(client, connection.workbook_id, tabName, newRow);
            sheetRows.push(newRow.map((v) => String(v ?? '')));
            await markRadarDone(sheetRows.length);
            pushedCount += 1;
          }
        }
      } catch (err) {
        const errorMsg = sanitizeOutboxError(err);
        const isRetryable = err instanceof SheetsApiError ? err.isRetryable : true;
        const nextAttempts = item.attempts + 1;
        errors.push(`Item ${item.id}: ${errorMsg}`);

        await supabase
          .from('sheet_write_outbox')
          .update({
            status: 'FAILED',
            attempts: nextAttempts,
            last_error: errorMsg,
            next_retry_at:
              isRetryable && nextAttempts < MAX_OUTBOX_ATTEMPTS
                ? computeNextRetryAtIso(nextAttempts, now)
                : nowIso,
          })
          .eq('id', item.id)
          .eq('squad_id', connection.squad_id);
        failedCount += 1;
      }
    }

    // Flush batched cell updates for this tab
    if (pendingBatchUpdates.length > 0) {
      try {
        await batchUpdateRows(client, connection.workbook_id, pendingBatchUpdates);
        for (const cb of batchPostWriteCallbacks) {
          await cb.run();
          pushedCount += 1;
        }
      } catch (err) {
        const errorMsg = sanitizeOutboxError(err);
        const isRetryable = err instanceof SheetsApiError ? err.isRetryable : true;
        errors.push(`Batch update "${tabName}": ${errorMsg}`);

        for (const cb of batchPostWriteCallbacks) {
          const nextAttempts = cb.attempts + 1;
          await supabase
            .from('sheet_write_outbox')
            .update({
              status: 'FAILED',
              attempts: nextAttempts,
              last_error: errorMsg,
              next_retry_at:
                isRetryable && nextAttempts < MAX_OUTBOX_ATTEMPTS
                  ? computeNextRetryAtIso(nextAttempts, now)
                  : nowIso,
            })
            .eq('id', cb.itemId)
            .eq('squad_id', connection.squad_id);
          failedCount += 1;
        }
      }
    }
  }

  return {
    pushedCount,
    failedCount,
    skippedCount,
    tabsTouched,
    errors,
  };
}
