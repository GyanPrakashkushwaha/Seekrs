import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { recordActivityEvent } from '@/lib/activity';
import { createAdminClient } from '@/lib/supabase/admin';
import { normalizeJobUrl, safeHttpUrlSchema } from '@/lib/validators/common';
import type { Database, Json } from '@/types/database';
import type {
  QuestionDifficulty,
  QuestionRoundType,
  SyncDirection,
  SyncLogStatus,
  WorkbookTabType,
} from '@/types/domain';
import {
  discoverSheetsTabs,
  readSheetTab,
  resolveSheetsClient,
  type SheetsClientHandle,
} from './google-sheets-client';
import {
  computeCanonicalRowHash,
  computeExternalKey,
  computeJobCanonicalHash,
  computeRadarCanonicalHash,
  fuzzyMapHeaders,
  normalizeHeaderText,
  normalizeOutreachStatus,
  parseDeadlineField,
  parseExcelDate,
  parseFitScore,
  parseLocationAndWorkMode,
  parseTrackTags,
  suggestTabType,
  type MappableTabType,
} from './normalize';
import { enqueueJobOutbox, enqueueRadarOutbox, flushSquadOutbox } from './outbox';
import {
  fetchPublicWorkbookXlsx,
  parseWorkbookXlsxBuffer,
  type ParsedWorkbookRow,
  type ParsedWorkbookTab,
} from './xlsx-parser';

export interface RunWorkbookSyncInput {
  squadId: string;
  mode: 'dry_run' | 'pull' | 'push' | 'two_way';
  tabs?: string[];
  triggeredByUserId?: string;
  useAdmin?: boolean;
}

export interface WorkbookSyncPreviewTab {
  tabName: string;
  suggestedType: WorkbookTabType;
  headers: string[];
  rowCount: number;
  toInsert: number;
  toUpdate: number;
  toSkip: number;
  toArchive: number;
  sampleRows: Array<Record<string, string>>;
}

export interface RunWorkbookSyncResult {
  ok: boolean;
  status: Exclude<SyncLogStatus, 'RUNNING'>;
  logId?: string;
  tabsProcessed: string[];
  insertedCount: number;
  updatedCount: number;
  pushedCount: number;
  archivedCount: number;
  conflictCount: number;
  error?: string;
  preview?: {
    tabs: WorkbookSyncPreviewTab[];
    warnings: string[];
  };
}

export interface ResolveSyncConflictInput {
  squadId: string;
  conflictId: string;
  choice: 'SHEET' | 'APP';
  userId: string;
}

type AdminClient = SupabaseClient<Database>;
type JobRow = Database['public']['Tables']['jobs']['Row'];
type RadarRow = Database['public']['Tables']['company_radar']['Row'];
type QuestionRow = Database['public']['Tables']['interview_questions']['Row'];
type TabMappingRow = Database['public']['Tables']['workbook_tab_mappings']['Row'];

function sanitizeEngineError(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (!raw) return 'Workbook sync failed';
  return raw
    .replace(/-----BEGIN [^-]+-----[\s\S]*?(?:-----END [^-]+-----|$)/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._\-+/=]+/gi, 'Bearer [REDACTED]')
    .replace(/"private_key"\s*:\s*"[^"]*"/gi, '"private_key":"[REDACTED]"')
    .slice(0, 400);
}

function parseColumnOverrides(raw: Json | null | undefined): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const overrides: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string' && value.trim().length > 0) {
      overrides[key] = value.trim();
    }
  }
  return overrides;
}

function readCell(
  row: ParsedWorkbookRow,
  headers: string[],
  colMap: Record<string, number>,
  key: string,
): string {
  const colIdx = colMap[key];
  if (colIdx === undefined) return '';
  const header = headers[colIdx];
  if (!header) return '';
  return (row.cells[header] ?? '').trim();
}

function readCellLinkOrText(
  row: ParsedWorkbookRow,
  headers: string[],
  colMap: Record<string, number>,
  key: string,
): string | null {
  const colIdx = colMap[key];
  if (colIdx === undefined) return null;
  const header = headers[colIdx];
  if (!header) return null;
  const embedded = row.links[header]?.trim();
  const candidate = embedded || (row.cells[header] ?? '').trim();
  if (!candidate) return null;
  const parsed = safeHttpUrlSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

function parseTruthyFlag(raw: string): boolean {
  const n = normalizeHeaderText(raw);
  return n === 'true' || n === 'yes' || n === '1' || n === 'y' || n === 'pinned';
}

function normalizeRoundType(raw: string): QuestionRoundType {
  const n = normalizeHeaderText(raw);
  if (n.includes('system') || n.includes('design')) return 'System Design';
  if (n.includes('behav') || n.includes('hr') || n.includes('culture')) return 'Behavioral';
  if (n.includes('oa') || n.includes('online') || n.includes('assessment')) return 'OA';
  return 'Technical';
}

function normalizeDifficulty(raw: string): QuestionDifficulty {
  const n = normalizeHeaderText(raw);
  if (n.includes('easy')) return 'Easy';
  if (n.includes('hard')) return 'Hard';
  return 'Medium';
}

function toJsonSnapshot(value: Record<string, unknown>): Record<string, Json> {
  const out: Record<string, Json> = {};
  for (const [k, v] of Object.entries(value)) {
    if (v === undefined) continue;
    if (
      v === null ||
      typeof v === 'string' ||
      typeof v === 'number' ||
      typeof v === 'boolean'
    ) {
      out[k] = v;
    } else if (Array.isArray(v)) {
      out[k] = v.map((item) => (item === undefined ? null : (item as Json)));
    }
  }
  return out;
}

async function loadWorkbookTabs(
  workbookId: string,
  client: SheetsClientHandle | null,
  warnings: string[],
): Promise<ParsedWorkbookTab[]> {
  if (client) {
    const discovered = await discoverSheetsTabs(client, workbookId);
    const tabs: ParsedWorkbookTab[] = [];
    for (const meta of discovered) {
      const parsed = await readSheetTab(client, workbookId, meta.title);
      tabs.push(parsed);
    }
    return tabs;
  }

  warnings.push('Using public .xlsx export fallback (read-only).');
  const xlsxBuffer = await fetchPublicWorkbookXlsx(workbookId);
  return parseWorkbookXlsxBuffer(xlsxBuffer);
}

interface ParsedOpportunityData {
  company: string;
  title: string;
  url: string | null;
  normalizedUrl: string | null;
  location: string;
  workMode: 'Remote' | 'Hybrid' | 'Onsite';
  compensation: string | null;
  bucket: string;
  stage: string;
  eligibility: string;
  fitScore: number | null;
  sheetTag: string;
  postedDeadlineRaw: string;
  deadlineAt: string | null;
  actionNote: string;
  sheetStatus: string;
  addedOn: string | null;
  tags: string[];
  pinnedFlag: boolean;
  externalKey: string;
  canonicalHash: string;
  rowNumber: number;
}

function parseOpportunityRow(
  tabName: string,
  headers: string[],
  colMap: Record<string, number>,
  row: ParsedWorkbookRow,
): ParsedOpportunityData | null {
  const company = readCell(row, headers, colMap, 'company').slice(0, 120);
  const title = readCell(row, headers, colMap, 'title').slice(0, 160);
  if (!company && !title) {
    return null;
  }

  const finalCompany = company || 'Unknown Company';
  const finalTitle = title || 'Open Role';
  const url = readCellLinkOrText(row, headers, colMap, 'url');
  const normalizedUrl = url ? normalizeJobUrl(url) : null;
  const seekrsId = readCell(row, headers, colMap, 'seekrsId') || null;
  const addedOn = parseExcelDate(readCell(row, headers, colMap, 'addedOn'));
  const bucket = readCell(row, headers, colMap, 'bucket').slice(0, 80);
  const stage = readCell(row, headers, colMap, 'stage').slice(0, 80);
  const sheetTag = readCell(row, headers, colMap, 'sheetTag').slice(0, 80);
  const tags = parseTrackTags(readCell(row, headers, colMap, 'tags'));
  const { location, workMode } = parseLocationAndWorkMode(
    readCell(row, headers, colMap, 'locationMode'),
  );
  const compensationRaw = readCell(row, headers, colMap, 'compensation').slice(0, 120);
  const compensation = compensationRaw || null;
  const eligibility = readCell(row, headers, colMap, 'eligibility').slice(0, 240);
  const rawPostedDeadline = readCell(row, headers, colMap, 'postedDeadlineRaw');
  const rawDeadlineDate = readCell(row, headers, colMap, 'deadlineDate');
  const parsedDeadline = parseDeadlineField(rawPostedDeadline || rawDeadlineDate);
  let deadlineAt = parsedDeadline.deadlineAt;
  if (!deadlineAt && rawDeadlineDate) {
    const isoDate = parseExcelDate(rawDeadlineDate);
    if (isoDate) {
      deadlineAt = `${isoDate}T00:00:00.000Z`;
    }
  }
  const postedDeadlineRaw = parsedDeadline.postedDeadlineRaw.slice(0, 240);
  const fitScore = parseFitScore(readCell(row, headers, colMap, 'fitScore'));
  const actionNote = readCell(row, headers, colMap, 'actionNote').slice(0, 2000);
  const sheetStatus = readCell(row, headers, colMap, 'sheetStatus').slice(0, 240);
  const pinnedFlag = parseTruthyFlag(readCell(row, headers, colMap, 'pinned'));

  const externalKey = computeExternalKey({
    seekrsId,
    url,
    tabName,
    companyOrStartup: finalCompany,
    roleTitle: finalTitle,
  });

  const canonicalHash = computeJobCanonicalHash({
    company: finalCompany,
    title: finalTitle,
    url,
    location,
    workMode,
    compensation,
    bucket,
    stage,
    eligibility,
    fitScore,
    sheetTag,
    postedDeadlineRaw,
    actionNote,
    sheetStatus,
    addedOn,
    tags,
  });

  return {
    company: finalCompany,
    title: finalTitle,
    url,
    normalizedUrl,
    location,
    workMode,
    compensation,
    bucket,
    stage,
    eligibility,
    fitScore,
    sheetTag,
    postedDeadlineRaw,
    deadlineAt,
    actionNote,
    sheetStatus,
    addedOn,
    tags,
    pinnedFlag,
    externalKey,
    canonicalHash,
    rowNumber: row.rowNumber,
  };
}

interface ParsedRadarData {
  startup: string;
  bucket: string;
  stage: string;
  whyWatch: string;
  careersUrl: string | null;
  normalizedUrl: string | null;
  outreachStatus: RadarRow['outreach_status'];
  notes: string;
  addedOn: string | null;
  externalKey: string;
  canonicalHash: string;
  rowNumber: number;
}

function parseRadarRow(
  tabName: string,
  headers: string[],
  colMap: Record<string, number>,
  row: ParsedWorkbookRow,
): ParsedRadarData | null {
  const startup = readCell(row, headers, colMap, 'startup').slice(0, 120);
  if (!startup) return null;

  const seekrsId = readCell(row, headers, colMap, 'seekrsId') || null;
  const careersUrl = readCellLinkOrText(row, headers, colMap, 'careersUrl');
  const normalizedUrl = careersUrl ? normalizeJobUrl(careersUrl) : null;
  const addedOn = parseExcelDate(readCell(row, headers, colMap, 'addedOn'));
  const bucket = readCell(row, headers, colMap, 'bucket').slice(0, 80);
  const stage = readCell(row, headers, colMap, 'stage').slice(0, 80);
  const whyWatch = readCell(row, headers, colMap, 'whyWatch').slice(0, 2000);
  const outreachStatus = normalizeOutreachStatus(
    readCell(row, headers, colMap, 'outreachStatus'),
  );
  const notes = readCell(row, headers, colMap, 'notes').slice(0, 5000);

  const externalKey = computeExternalKey({
    seekrsId,
    url: careersUrl,
    tabName,
    companyOrStartup: startup,
  });

  const canonicalHash = computeRadarCanonicalHash({
    startup,
    bucket,
    stage,
    whyWatch,
    careersUrl,
    outreachStatus,
    notes,
    addedOn,
  });

  return {
    startup,
    bucket,
    stage,
    whyWatch,
    careersUrl,
    normalizedUrl,
    outreachStatus,
    notes,
    addedOn,
    externalKey,
    canonicalHash,
    rowNumber: row.rowNumber,
  };
}

function matchExistingJob(
  parsed: ParsedOpportunityData,
  byExternalKey: Map<string, JobRow>,
  byId: Map<string, JobRow>,
  byNormalizedUrl: Map<string, JobRow>,
): JobRow | null {
  return (
    byExternalKey.get(parsed.externalKey) ??
    byId.get(parsed.externalKey) ??
    (parsed.normalizedUrl ? byNormalizedUrl.get(parsed.normalizedUrl) : undefined) ??
    null
  );
}

function matchExistingRadar(
  parsed: ParsedRadarData,
  byExternalKey: Map<string, RadarRow>,
  byId: Map<string, RadarRow>,
  byNormalizedUrl: Map<string, RadarRow>,
): RadarRow | null {
  return (
    byExternalKey.get(parsed.externalKey) ??
    byId.get(parsed.externalKey) ??
    (parsed.normalizedUrl ? byNormalizedUrl.get(parsed.normalizedUrl) : undefined) ??
    null
  );
}

function isDualEditConflict(
  existingLastSyncedHash: string | null,
  incomingHash: string,
  existingLastPushedAt: string | null,
  existingUpdatedAt: string,
): boolean {
  if (!existingLastSyncedHash || existingLastSyncedHash === incomingHash) {
    return false;
  }
  if (!existingLastPushedAt) {
    return false;
  }
  const pushedMs = Date.parse(existingLastPushedAt);
  const updatedMs = Date.parse(existingUpdatedAt);
  if (Number.isNaN(pushedMs) || Number.isNaN(updatedMs)) {
    return false;
  }
  // Allow 1s tolerance for the DB timestamp set during the push update itself
  return updatedMs > pushedMs + 1000;
}

export async function runWorkbookSync(
  input: RunWorkbookSyncInput,
): Promise<RunWorkbookSyncResult> {
  const direction: SyncDirection =
    input.mode === 'push' ? 'PUSH' : input.mode === 'two_way' ? 'TWO_WAY' : 'PULL';

  let admin: AdminClient;
  try {
    admin = createAdminClient();
  } catch (err) {
    return {
      ok: false,
      status: 'FAILED',
      tabsProcessed: [],
      insertedCount: 0,
      updatedCount: 0,
      pushedCount: 0,
      archivedCount: 0,
      conflictCount: 0,
      error: sanitizeEngineError(err),
    };
  }

  // Load connection including encrypted_credentials strictly scoped to squadId
  const { data: connection, error: connError } = await admin
    .from('workbook_connections')
    .select('*')
    .eq('squad_id', input.squadId)
    .maybeSingle();

  if (connError) {
    return {
      ok: false,
      status: 'FAILED',
      tabsProcessed: [],
      insertedCount: 0,
      updatedCount: 0,
      pushedCount: 0,
      archivedCount: 0,
      conflictCount: 0,
      error: sanitizeEngineError(connError.message),
    };
  }

  if (!connection || !connection.is_enabled) {
    return {
      ok: false,
      status: 'FAILED',
      tabsProcessed: [],
      insertedCount: 0,
      updatedCount: 0,
      pushedCount: 0,
      archivedCount: 0,
      conflictCount: 0,
      error: 'No active workbook connection configured for this squad.',
    };
  }

  const actorUserId = input.triggeredByUserId || connection.created_by;
  const warnings: string[] = [];
  const tabsProcessedSet = new Set<string>();
  let insertedCount = 0;
  let updatedCount = 0;
  let pushedCount = 0;
  let archivedCount = 0;
  let conflictCount = 0;
  // Create initial RUNNING log row
  const { data: createdLog } = await admin
    .from('workbook_sync_logs')
    .insert({
      squad_id: input.squadId,
      direction,
      status: 'RUNNING',
      tabs_processed: [],
    })
    .select('id')
    .maybeSingle();
  const logId: string | undefined = createdLog?.id;

  const finalizeLog = async (
    status: Exclude<SyncLogStatus, 'RUNNING'>,
    errorSummary?: string,
  ): Promise<void> => {
    if (!logId) return;
    await admin
      .from('workbook_sync_logs')
      .update({
        status,
        tabs_processed: Array.from(tabsProcessedSet),
        inserted_count: insertedCount,
        updated_count: updatedCount,
        pushed_count: pushedCount,
        archived_count: archivedCount,
        conflict_count: conflictCount,
        error_summary: errorSummary ? sanitizeEngineError(errorSummary) : null,
        finished_at: new Date().toISOString(),
      })
      .eq('id', logId)
      .eq('squad_id', input.squadId);
  };

  try {
    // Resolve Google Sheets API client when write/API credentials are configured
    let sheetsClient: SheetsClientHandle | null = null;
    if (connection.auth_mode !== 'public_readonly') {
      try {
        sheetsClient = resolveSheetsClient(connection.encrypted_credentials);
      } catch (err) {
        warnings.push(`Credentials error: ${sanitizeEngineError(err)}`);
      }
    }

    // ------------------------------------------------------------------
    // PUSH PHASE (push or two_way)
    // ------------------------------------------------------------------
    if (input.mode === 'push' || input.mode === 'two_way') {
      if (connection.auth_mode === 'public_readonly') {
        const msg = 'Workbook connection is read-only (public_readonly); push skipped.';
        warnings.push(msg);
        if (input.mode === 'push') {
          await finalizeLog('FAILED', msg);
          return {
            ok: false,
            status: 'FAILED',
            logId,
            tabsProcessed: [],
            insertedCount: 0,
            updatedCount: 0,
            pushedCount: 0,
            archivedCount: 0,
            conflictCount: 0,
            error: msg,
          };
        }
      } else {
        const outboxRes = await flushSquadOutbox(
          admin,
          {
            id: connection.id,
            squad_id: connection.squad_id,
            workbook_id: connection.workbook_id,
            auth_mode: connection.auth_mode,
            status_sync_mode: connection.status_sync_mode,
            encrypted_credentials: connection.encrypted_credentials,
          },
          { client: sheetsClient ?? undefined },
        );
        pushedCount += outboxRes.pushedCount;
        for (const t of outboxRes.tabsTouched) tabsProcessedSet.add(t);
        if (outboxRes.errors.length > 0) {
          warnings.push(...outboxRes.errors);
        }

        if (input.mode === 'push') {
          const finalStatus: Exclude<SyncLogStatus, 'RUNNING'> =
            outboxRes.failedCount > 0 || outboxRes.skippedCount > 0
              ? pushedCount > 0
                ? 'PARTIAL'
                : 'FAILED'
              : 'SUCCEEDED';
          const errSummary = warnings.length > 0 ? warnings.join(' | ') : undefined;

          await admin
            .from('workbook_connections')
            .update({ last_synced_at: new Date().toISOString() })
            .eq('id', connection.id)
            .eq('squad_id', input.squadId);

          await finalizeLog(finalStatus, errSummary);

          await recordActivityEvent(admin, {
            squadId: input.squadId,
            actorId: actorUserId,
            eventType: 'WORKBOOK_SYNCED',
            entityType: 'workbook',
            entityId: connection.id,
            metadata: {
              mode: input.mode,
              status: finalStatus,
              pushedCount,
              targetPath: `/s/${input.squadId}/settings`,
            },
          });

          return {
            ok: finalStatus !== 'FAILED',
            status: finalStatus,
            logId,
            tabsProcessed: Array.from(tabsProcessedSet),
            insertedCount,
            updatedCount,
            pushedCount,
            archivedCount,
            conflictCount,
            ...(errSummary ? { error: errSummary } : {}),
          };
        }
      }
    }

    // ------------------------------------------------------------------
    // LOAD WORKBOOK TABS (dry_run, pull, two_way)
    // ------------------------------------------------------------------
    const parsedTabs = await loadWorkbookTabs(connection.workbook_id, sheetsClient, warnings);

    const [{ data: existingMappingsData }, { data: existingJobsData }, { data: existingRadarData }] =
      await Promise.all([
        admin.from('workbook_tab_mappings').select('*').eq('squad_id', input.squadId),
        admin.from('jobs').select('*').eq('squad_id', input.squadId),
        admin.from('company_radar').select('*').eq('squad_id', input.squadId),
      ]);

    const mappingByTab = new Map<string, TabMappingRow>();
    for (const m of existingMappingsData ?? []) {
      mappingByTab.set(m.tab_name, m);
    }

    const existingJobs = existingJobsData ?? [];
    const jobByExternalKey = new Map<string, JobRow>();
    const jobById = new Map<string, JobRow>();
    const jobByNormalizedUrl = new Map<string, JobRow>();
    for (const j of existingJobs) {
      jobById.set(j.id, j);
      if (j.external_key) jobByExternalKey.set(j.external_key, j);
      if (j.normalized_url) jobByNormalizedUrl.set(j.normalized_url, j);
    }

    const existingRadar = existingRadarData ?? [];
    const radarByExternalKey = new Map<string, RadarRow>();
    const radarById = new Map<string, RadarRow>();
    const radarByNormalizedUrl = new Map<string, RadarRow>();
    for (const r of existingRadar) {
      radarById.set(r.id, r);
      if (r.external_key) radarByExternalKey.set(r.external_key, r);
      if (r.normalized_url) radarByNormalizedUrl.set(r.normalized_url, r);
    }

    const allowedTabsFilter =
      input.tabs && input.tabs.length > 0 ? new Set(input.tabs.map((t) => t.trim())) : null;

    // ------------------------------------------------------------------
    // DRY RUN PREVIEW (zero mutations to jobs / company_radar)
    // ------------------------------------------------------------------
    if (input.mode === 'dry_run') {
      const previewTabs: WorkbookSyncPreviewTab[] = [];

      for (const tab of parsedTabs) {
        if (allowedTabsFilter && !allowedTabsFilter.has(tab.tabName)) continue;

        const existingMap = mappingByTab.get(tab.tabName);
        const tabType = existingMap
          ? existingMap.tab_type
          : suggestTabType(tab.tabName, tab.headers);
        const overrides = parseColumnOverrides(existingMap?.column_map);

        let toInsert = 0;
        let toUpdate = 0;
        let toSkip = 0;
        let toArchive = 0;

        if (tabType === 'opportunities') {
          const colMap = fuzzyMapHeaders(tab.headers, 'opportunities', overrides);
          const seenIds = new Set<string>();
          for (const row of tab.rows) {
            const parsed = parseOpportunityRow(tab.tabName, tab.headers, colMap, row);
            if (!parsed) continue;
            const match = matchExistingJob(parsed, jobByExternalKey, jobById, jobByNormalizedUrl);
            if (!match) {
              toInsert += 1;
            } else {
              seenIds.add(match.id);
              if (match.last_synced_hash === parsed.canonicalHash && !match.is_archived_in_sheet) {
                toSkip += 1;
              } else {
                toUpdate += 1;
              }
            }
          }
          toArchive = existingJobs.filter(
            (j) => j.source_tab === tab.tabName && !j.is_archived_in_sheet && !seenIds.has(j.id),
          ).length;
        } else if (tabType === 'radar') {
          const colMap = fuzzyMapHeaders(tab.headers, 'radar', overrides);
          const seenIds = new Set<string>();
          for (const row of tab.rows) {
            const parsed = parseRadarRow(tab.tabName, tab.headers, colMap, row);
            if (!parsed) continue;
            const match = matchExistingRadar(
              parsed,
              radarByExternalKey,
              radarById,
              radarByNormalizedUrl,
            );
            if (!match) {
              toInsert += 1;
            } else {
              seenIds.add(match.id);
              if (match.last_synced_hash === parsed.canonicalHash && !match.is_archived_in_sheet) {
                toSkip += 1;
              } else {
                toUpdate += 1;
              }
            }
          }
          toArchive = existingRadar.filter(
            (r) => r.source_tab === tab.tabName && !r.is_archived_in_sheet && !seenIds.has(r.id),
          ).length;
        }

        tabsProcessedSet.add(tab.tabName);
        previewTabs.push({
          tabName: tab.tabName,
          suggestedType: tabType,
          headers: tab.headers,
          rowCount: tab.rows.length,
          toInsert,
          toUpdate,
          toSkip,
          toArchive,
          sampleRows: tab.rows.slice(0, 5).map((r) => r.cells),
        });
      }

      await finalizeLog('DRY_RUN', warnings.length > 0 ? warnings.join(' | ') : undefined);

      return {
        ok: true,
        status: 'DRY_RUN',
        logId,
        tabsProcessed: Array.from(tabsProcessedSet),
        insertedCount: 0,
        updatedCount: 0,
        pushedCount: 0,
        archivedCount: 0,
        conflictCount: 0,
        preview: {
          tabs: previewTabs,
          warnings,
        },
      };
    }

    // ------------------------------------------------------------------
    // PULL PHASE (pull or two_way)
    // ------------------------------------------------------------------
    // Load existing questions only if any tab maps to 'questions'
    let existingQuestionsLoaded = false;
    const questionByExternalKey = new Map<string, QuestionRow>();

    const autoPinThreshold =
      connection.auto_pin_fit_threshold !== null ? Number(connection.auto_pin_fit_threshold) : null;

    for (const tab of parsedTabs) {
      if (allowedTabsFilter && !allowedTabsFilter.has(tab.tabName)) continue;

      let mapping = mappingByTab.get(tab.tabName);
      if (!mapping) {
        const suggested = suggestTabType(tab.tabName, tab.headers);
        const { data: insertedMap } = await admin
          .from('workbook_tab_mappings')
          .insert({
            connection_id: connection.id,
            squad_id: input.squadId,
            tab_name: tab.tabName,
            tab_type: suggested,
            column_map: {},
            is_enabled: suggested !== 'ignore',
          })
          .select('*')
          .maybeSingle();

        if (insertedMap) {
          mapping = insertedMap;
          mappingByTab.set(tab.tabName, insertedMap);
        } else {
          mapping = {
            id: '',
            connection_id: connection.id,
            squad_id: input.squadId,
            tab_name: tab.tabName,
            tab_type: suggested,
            column_map: {},
            is_enabled: suggested !== 'ignore',
            last_tab_sync_at: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };
        }
      }

      if (!mapping.is_enabled || mapping.tab_type === 'ignore') {
        continue;
      }

      tabsProcessedSet.add(tab.tabName);
      const overrides = parseColumnOverrides(mapping.column_map);

      if (mapping.tab_type === 'opportunities') {
        const colMap = fuzzyMapHeaders(tab.headers, 'opportunities', overrides);
        const seenJobIds = new Set<string>();

        for (const row of tab.rows) {
          const parsed = parseOpportunityRow(tab.tabName, tab.headers, colMap, row);
          if (!parsed) continue;

          const existing = matchExistingJob(
            parsed,
            jobByExternalKey,
            jobById,
            jobByNormalizedUrl,
          );

          if (!existing) {
            const { data: insertedJob, error: insertError } = await admin
              .from('jobs')
              .insert({
                squad_id: input.squadId,
                created_by: actorUserId,
                company: parsed.company,
                title: parsed.title,
                url: parsed.url,
                normalized_url: parsed.normalizedUrl,
                location: parsed.location,
                work_mode: parsed.workMode,
                compensation: parsed.compensation,
                deadline_at: parsed.deadlineAt,
                tags: parsed.tags,
                bucket: parsed.bucket,
                stage: parsed.stage,
                eligibility: parsed.eligibility,
                fit_score: parsed.fitScore,
                sheet_tag: parsed.sheetTag,
                posted_deadline_raw: parsed.postedDeadlineRaw,
                action_note: parsed.actionNote,
                sheet_status: parsed.sheetStatus,
                added_on: parsed.addedOn,
                external_key: parsed.externalKey,
                source_tab: tab.tabName,
                source_row_number: parsed.rowNumber,
                last_synced_hash: parsed.canonicalHash,
                is_archived_in_sheet: false,
              })
              .select('*')
              .maybeSingle();

            if (insertError) {
              warnings.push(`Insert job "${parsed.company} - ${parsed.title}": ${insertError.message}`);
              continue;
            }

            if (insertedJob) {
              insertedCount += 1;
              seenJobIds.add(insertedJob.id);
              jobById.set(insertedJob.id, insertedJob);
              if (insertedJob.external_key) {
                jobByExternalKey.set(insertedJob.external_key, insertedJob);
              }
              if (insertedJob.normalized_url) {
                jobByNormalizedUrl.set(insertedJob.normalized_url, insertedJob);
              }

              // Auto-pin high-fit new jobs (or sheet Pinned flag)
              const shouldAutoPin =
                parsed.pinnedFlag ||
                (autoPinThreshold !== null &&
                  parsed.fitScore !== null &&
                  parsed.fitScore >= autoPinThreshold);
              if (shouldAutoPin) {
                await admin.from('job_pins').insert({
                  squad_id: input.squadId,
                  job_id: insertedJob.id,
                  pinned_by: actorUserId,
                  pin_order: 0,
                });
              }
            }
            continue;
          }

          seenJobIds.add(existing.id);

          // Echo prevention: skip untouched rows (preserve updated_at & squad metadata)
          if (
            existing.last_synced_hash === parsed.canonicalHash &&
            !existing.is_archived_in_sheet
          ) {
            continue;
          }

          // Detect true dual-edit conflict (sheet changed AND app updated after last push)
          const hasConflict = isDualEditConflict(
            existing.last_synced_hash,
            parsed.canonicalHash,
            existing.last_pushed_at,
            existing.updated_at,
          );

          if (hasConflict) {
            const sheetSnapshot = toJsonSnapshot({
              company: parsed.company,
              title: parsed.title,
              url: parsed.url,
              location: parsed.location,
              work_mode: parsed.workMode,
              compensation: parsed.compensation,
              deadline_at: parsed.deadlineAt,
              bucket: parsed.bucket,
              stage: parsed.stage,
              eligibility: parsed.eligibility,
              fit_score: parsed.fitScore,
              sheet_tag: parsed.sheetTag,
              posted_deadline_raw: parsed.postedDeadlineRaw,
              action_note: parsed.actionNote,
              sheet_status: parsed.sheetStatus,
              added_on: parsed.addedOn,
              tags: parsed.tags,
              canonicalHash: parsed.canonicalHash,
            });
            const appSnapshot = toJsonSnapshot({
              company: existing.company,
              title: existing.title,
              url: existing.url,
              location: existing.location,
              work_mode: existing.work_mode,
              compensation: existing.compensation,
              deadline_at: existing.deadline_at,
              bucket: existing.bucket,
              stage: existing.stage,
              eligibility: existing.eligibility,
              fit_score: existing.fit_score,
              sheet_tag: existing.sheet_tag,
              posted_deadline_raw: existing.posted_deadline_raw,
              action_note: existing.action_note,
              sheet_status: existing.sheet_status,
              added_on: existing.added_on,
              tags: existing.tags,
            });

            await admin.from('workbook_sync_conflicts').insert({
              squad_id: input.squadId,
              entity_type: 'job',
              entity_id: existing.id,
              tab_name: tab.tabName,
              sheet_snapshot: sheetSnapshot,
              app_snapshot: appSnapshot,
              resolved_choice: 'PENDING',
            });
            conflictCount += 1;

            if (connection.conflict_policy !== 'sheet_wins') {
              continue;
            }
          }

          // Preserve pins, upvotes, member statuses, mocks, questions, comments
          const { error: updateError } = await admin
            .from('jobs')
            .update({
              company: parsed.company,
              title: parsed.title,
              url: parsed.url,
              normalized_url: parsed.normalizedUrl,
              location: parsed.location,
              work_mode: parsed.workMode,
              compensation: parsed.compensation,
              deadline_at: parsed.deadlineAt,
              tags: parsed.tags,
              bucket: parsed.bucket,
              stage: parsed.stage,
              eligibility: parsed.eligibility,
              fit_score: parsed.fitScore,
              sheet_tag: parsed.sheetTag,
              posted_deadline_raw: parsed.postedDeadlineRaw,
              action_note: parsed.actionNote,
              sheet_status: parsed.sheetStatus,
              added_on: parsed.addedOn,
              external_key: parsed.externalKey,
              source_tab: tab.tabName,
              source_row_number: parsed.rowNumber,
              last_synced_hash: parsed.canonicalHash,
              is_archived_in_sheet: false,
            })
            .eq('id', existing.id)
            .eq('squad_id', input.squadId);

          if (updateError) {
            warnings.push(`Update job "${existing.id}": ${updateError.message}`);
            continue;
          }

          updatedCount += 1;
        }

        // Soft-archive rows that vanished from this tab (never delete!)
        for (const existing of existingJobs) {
          if (
            existing.source_tab === tab.tabName &&
            !existing.is_archived_in_sheet &&
            !seenJobIds.has(existing.id)
          ) {
            const { error: archError } = await admin
              .from('jobs')
              .update({ is_archived_in_sheet: true })
              .eq('id', existing.id)
              .eq('squad_id', input.squadId);
            if (!archError) {
              archivedCount += 1;
            }
          }
        }
      } else if (mapping.tab_type === 'radar') {
        const colMap = fuzzyMapHeaders(tab.headers, 'radar', overrides);
        const seenRadarIds = new Set<string>();

        for (const row of tab.rows) {
          const parsed = parseRadarRow(tab.tabName, tab.headers, colMap, row);
          if (!parsed) continue;

          const existing = matchExistingRadar(
            parsed,
            radarByExternalKey,
            radarById,
            radarByNormalizedUrl,
          );

          if (!existing) {
            const { data: insertedRadar, error: insertError } = await admin
              .from('company_radar')
              .insert({
                squad_id: input.squadId,
                created_by: actorUserId,
                startup: parsed.startup,
                bucket: parsed.bucket,
                stage: parsed.stage,
                why_watch: parsed.whyWatch,
                careers_url: parsed.careersUrl,
                normalized_url: parsed.normalizedUrl,
                outreach_status: parsed.outreachStatus,
                notes: parsed.notes,
                added_on: parsed.addedOn,
                external_key: parsed.externalKey,
                source_tab: tab.tabName,
                source_row_number: parsed.rowNumber,
                last_synced_hash: parsed.canonicalHash,
                is_archived_in_sheet: false,
              })
              .select('*')
              .maybeSingle();

            if (insertError) {
              warnings.push(`Insert radar "${parsed.startup}": ${insertError.message}`);
              continue;
            }

            if (insertedRadar) {
              insertedCount += 1;
              seenRadarIds.add(insertedRadar.id);
              radarById.set(insertedRadar.id, insertedRadar);
              if (insertedRadar.external_key) {
                radarByExternalKey.set(insertedRadar.external_key, insertedRadar);
              }
              if (insertedRadar.normalized_url) {
                radarByNormalizedUrl.set(insertedRadar.normalized_url, insertedRadar);
              }
            }
            continue;
          }

          seenRadarIds.add(existing.id);

          // Echo prevention
          if (
            existing.last_synced_hash === parsed.canonicalHash &&
            !existing.is_archived_in_sheet
          ) {
            continue;
          }

          const hasConflict = isDualEditConflict(
            existing.last_synced_hash,
            parsed.canonicalHash,
            existing.last_pushed_at,
            existing.updated_at,
          );

          if (hasConflict) {
            const sheetSnapshot = toJsonSnapshot({
              startup: parsed.startup,
              bucket: parsed.bucket,
              stage: parsed.stage,
              why_watch: parsed.whyWatch,
              careers_url: parsed.careersUrl,
              outreach_status: parsed.outreachStatus,
              notes: parsed.notes,
              added_on: parsed.addedOn,
              canonicalHash: parsed.canonicalHash,
            });
            const appSnapshot = toJsonSnapshot({
              startup: existing.startup,
              bucket: existing.bucket,
              stage: existing.stage,
              why_watch: existing.why_watch,
              careers_url: existing.careers_url,
              outreach_status: existing.outreach_status,
              notes: existing.notes,
              added_on: existing.added_on,
            });

            await admin.from('workbook_sync_conflicts').insert({
              squad_id: input.squadId,
              entity_type: 'radar',
              entity_id: existing.id,
              tab_name: tab.tabName,
              sheet_snapshot: sheetSnapshot,
              app_snapshot: appSnapshot,
              resolved_choice: 'PENDING',
            });
            conflictCount += 1;

            if (connection.conflict_policy !== 'sheet_wins') {
              continue;
            }
          }

          const { error: updateError } = await admin
            .from('company_radar')
            .update({
              startup: parsed.startup,
              bucket: parsed.bucket,
              stage: parsed.stage,
              why_watch: parsed.whyWatch,
              careers_url: parsed.careersUrl,
              normalized_url: parsed.normalizedUrl,
              outreach_status: parsed.outreachStatus,
              notes: parsed.notes,
              added_on: parsed.addedOn,
              external_key: parsed.externalKey,
              source_tab: tab.tabName,
              source_row_number: parsed.rowNumber,
              last_synced_hash: parsed.canonicalHash,
              is_archived_in_sheet: false,
            })
            .eq('id', existing.id)
            .eq('squad_id', input.squadId);

          if (updateError) {
            warnings.push(`Update radar "${existing.id}": ${updateError.message}`);
            continue;
          }

          updatedCount += 1;
        }

        // Soft-archive missing radar rows
        for (const existing of existingRadar) {
          if (
            existing.source_tab === tab.tabName &&
            !existing.is_archived_in_sheet &&
            !seenRadarIds.has(existing.id)
          ) {
            const { error: archError } = await admin
              .from('company_radar')
              .update({ is_archived_in_sheet: true })
              .eq('id', existing.id)
              .eq('squad_id', input.squadId);
            if (!archError) {
              archivedCount += 1;
            }
          }
        }
      } else if (mapping.tab_type === 'questions') {
        if (!existingQuestionsLoaded) {
          const { data: qRows } = await admin
            .from('interview_questions')
            .select('*')
            .eq('squad_id', input.squadId);
          for (const q of qRows ?? []) {
            if (q.external_key) {
              questionByExternalKey.set(q.external_key, q);
            }
          }
          existingQuestionsLoaded = true;
        }

        const colMap = fuzzyMapHeaders(tab.headers, 'questions' satisfies MappableTabType, overrides);
        for (const row of tab.rows) {
          const title = readCell(row, tab.headers, colMap, 'title').slice(0, 200);
          const promptMarkdown =
            readCell(row, tab.headers, colMap, 'promptMarkdown') || title;
          const company = readCell(row, tab.headers, colMap, 'company').slice(0, 120) || 'General';
          if (!title && !promptMarkdown) continue;

          const finalTitle = title || promptMarkdown.slice(0, 120);
          const roundType = normalizeRoundType(readCell(row, tab.headers, colMap, 'roundType'));
          const difficulty = normalizeDifficulty(readCell(row, tab.headers, colMap, 'difficulty'));
          const tags = parseTrackTags(readCell(row, tab.headers, colMap, 'tags'));
          const solutionMarkdown = readCell(row, tab.headers, colMap, 'solutionMarkdown');
          const askedAt = parseExcelDate(readCell(row, tab.headers, colMap, 'askedAt'));
          const seekrsId = readCell(row, tab.headers, colMap, 'seekrsId') || null;

          const externalKey = computeExternalKey({
            seekrsId,
            tabName: tab.tabName,
            companyOrStartup: company,
            roleTitle: finalTitle,
          });
          const canonicalHash = computeCanonicalRowHash({
            askedAt: askedAt ?? '',
            company,
            difficulty,
            promptMarkdown,
            roundType,
            solutionMarkdown,
            tags: [...tags].map((t) => t.toLowerCase()).sort(),
            title: finalTitle,
          });

          const existingQ = questionByExternalKey.get(externalKey);
          if (!existingQ) {
            const { data: insertedQ, error: qErr } = await admin
              .from('interview_questions')
              .insert({
                squad_id: input.squadId,
                created_by: actorUserId,
                title: finalTitle,
                prompt_markdown: promptMarkdown,
                company,
                round_type: roundType,
                difficulty,
                tags,
                solution_markdown: solutionMarkdown,
                asked_at: askedAt,
                external_key: externalKey,
                source_tab: tab.tabName,
                last_synced_hash: canonicalHash,
              })
              .select('*')
              .maybeSingle();

            if (!qErr && insertedQ) {
              insertedCount += 1;
              if (insertedQ.external_key) {
                questionByExternalKey.set(insertedQ.external_key, insertedQ);
              }
            }
          } else if (existingQ.last_synced_hash !== canonicalHash) {
            const { error: qUpdErr } = await admin
              .from('interview_questions')
              .update({
                title: finalTitle,
                prompt_markdown: promptMarkdown,
                company,
                round_type: roundType,
                difficulty,
                tags,
                solution_markdown: solutionMarkdown,
                asked_at: askedAt,
                source_tab: tab.tabName,
                last_synced_hash: canonicalHash,
              })
              .eq('id', existingQ.id)
              .eq('squad_id', input.squadId);
            if (!qUpdErr) {
              updatedCount += 1;
            }
          }
        }
      }

      if (mapping.id) {
        await admin
          .from('workbook_tab_mappings')
          .update({ last_tab_sync_at: new Date().toISOString() })
          .eq('id', mapping.id)
          .eq('squad_id', input.squadId);
      }
    }

    await admin
      .from('workbook_connections')
      .update({ last_synced_at: new Date().toISOString() })
      .eq('id', connection.id)
      .eq('squad_id', input.squadId);

    const hasWarnings = warnings.some((w) => !w.includes('read-only'));
    const finalStatus: Exclude<SyncLogStatus, 'RUNNING'> =
      conflictCount > 0 || hasWarnings ? 'PARTIAL' : 'SUCCEEDED';
    const errorSummary = warnings.length > 0 ? warnings.join(' | ') : undefined;

    await finalizeLog(finalStatus, errorSummary);

    await recordActivityEvent(admin, {
      squadId: input.squadId,
      actorId: actorUserId,
      eventType: 'WORKBOOK_SYNCED',
      entityType: 'workbook',
      entityId: connection.id,
      metadata: {
        mode: input.mode,
        status: finalStatus,
        insertedCount,
        updatedCount,
        pushedCount,
        archivedCount,
        conflictCount,
        tabsProcessed: Array.from(tabsProcessedSet),
        targetPath: `/s/${input.squadId}/settings`,
      },
    });

    return {
      ok: true,
      status: finalStatus,
      logId,
      tabsProcessed: Array.from(tabsProcessedSet),
      insertedCount,
      updatedCount,
      pushedCount,
      archivedCount,
      conflictCount,
      ...(errorSummary ? { error: errorSummary } : {}),
    };
  } catch (err) {
    const safeError = sanitizeEngineError(err);
    await finalizeLog('FAILED', safeError);
    return {
      ok: false,
      status: 'FAILED',
      logId,
      tabsProcessed: Array.from(tabsProcessedSet),
      insertedCount,
      updatedCount,
      pushedCount,
      archivedCount,
      conflictCount,
      error: safeError,
    };
  }
}

/**
 * Resolves a pending workbook sync conflict by either applying the SHEET snapshot
 * to the DB row or keeping the APP row and queueing an outbound UPDATE_ROW push.
 */
export async function resolveSyncConflictRecord(
  supabase: SupabaseClient<Database>,
  input: ResolveSyncConflictInput,
): Promise<{ ok: boolean; error?: string }> {
  const { data: conflict, error: fetchError } = await supabase
    .from('workbook_sync_conflicts')
    .select('*')
    .eq('id', input.conflictId)
    .eq('squad_id', input.squadId)
    .maybeSingle();

  if (fetchError || !conflict) {
    return { ok: false, error: 'Sync conflict not found.' };
  }

  if (conflict.resolved_choice !== 'PENDING') {
    return { ok: false, error: 'Conflict has already been resolved.' };
  }

  // Atomically claim the conflict row BEFORE applying side effects to prevent TOCTOU double-resolution
  const { data: claimedRow, error: claimErr } = await supabase
    .from('workbook_sync_conflicts')
    .update({
      resolved_choice: input.choice,
      resolved_by: input.userId,
      resolved_at: new Date().toISOString(),
    })
    .eq('id', input.conflictId)
    .eq('squad_id', input.squadId)
    .eq('resolved_choice', 'PENDING')
    .select('id')
    .maybeSingle();

  if (claimErr) {
    return { ok: false, error: claimErr.message };
  }
  if (!claimedRow) {
    return { ok: false, error: 'Conflict was already resolved.' };
  }

  const revertClaim = async () => {
    await supabase
      .from('workbook_sync_conflicts')
      .update({
        resolved_choice: 'PENDING',
        resolved_by: null,
        resolved_at: null,
      })
      .eq('id', input.conflictId)
      .eq('squad_id', input.squadId);
  };

  if (input.choice === 'SHEET') {
    const snap =
      conflict.sheet_snapshot &&
      typeof conflict.sheet_snapshot === 'object' &&
      !Array.isArray(conflict.sheet_snapshot)
        ? (conflict.sheet_snapshot as Record<string, unknown>)
        : {};

    if (conflict.entity_type === 'job') {
      const workModeRaw = snap.work_mode;
      const workMode: JobRow['work_mode'] =
        workModeRaw === 'Hybrid' || workModeRaw === 'Onsite' || workModeRaw === 'Remote'
          ? workModeRaw
          : 'Remote';
      const url = typeof snap.url === 'string' ? snap.url : null;

      const { error: updErr } = await supabase
        .from('jobs')
        .update({
          company: typeof snap.company === 'string' ? snap.company : undefined,
          title: typeof snap.title === 'string' ? snap.title : undefined,
          url,
          normalized_url: url ? normalizeJobUrl(url) : null,
          location: typeof snap.location === 'string' ? snap.location : '',
          work_mode: workMode,
          compensation: typeof snap.compensation === 'string' ? snap.compensation : null,
          deadline_at: typeof snap.deadline_at === 'string' ? snap.deadline_at : null,
          bucket: typeof snap.bucket === 'string' ? snap.bucket : '',
          stage: typeof snap.stage === 'string' ? snap.stage : '',
          eligibility: typeof snap.eligibility === 'string' ? snap.eligibility : '',
          fit_score: typeof snap.fit_score === 'number' ? snap.fit_score : null,
          sheet_tag: typeof snap.sheet_tag === 'string' ? snap.sheet_tag : '',
          posted_deadline_raw:
            typeof snap.posted_deadline_raw === 'string' ? snap.posted_deadline_raw : '',
          action_note: typeof snap.action_note === 'string' ? snap.action_note : '',
          sheet_status: typeof snap.sheet_status === 'string' ? snap.sheet_status : '',
          added_on: typeof snap.added_on === 'string' ? snap.added_on : null,
          tags: Array.isArray(snap.tags)
            ? snap.tags.filter((t): t is string => typeof t === 'string')
            : [],
          last_synced_hash:
            typeof snap.canonicalHash === 'string' ? snap.canonicalHash : undefined,
          is_archived_in_sheet: false,
        })
        .eq('id', conflict.entity_id)
        .eq('squad_id', input.squadId);

      if (updErr) {
        await revertClaim();
        return { ok: false, error: updErr.message };
      }
    } else {
      const careersUrl = typeof snap.careers_url === 'string' ? snap.careers_url : null;
      const outreachStatus = normalizeOutreachStatus(snap.outreach_status);

      const { error: updErr } = await supabase
        .from('company_radar')
        .update({
          startup: typeof snap.startup === 'string' ? snap.startup : undefined,
          bucket: typeof snap.bucket === 'string' ? snap.bucket : '',
          stage: typeof snap.stage === 'string' ? snap.stage : '',
          why_watch: typeof snap.why_watch === 'string' ? snap.why_watch : '',
          careers_url: careersUrl,
          normalized_url: careersUrl ? normalizeJobUrl(careersUrl) : null,
          outreach_status: outreachStatus,
          notes: typeof snap.notes === 'string' ? snap.notes : '',
          added_on: typeof snap.added_on === 'string' ? snap.added_on : null,
          last_synced_hash:
            typeof snap.canonicalHash === 'string' ? snap.canonicalHash : undefined,
          is_archived_in_sheet: false,
        })
        .eq('id', conflict.entity_id)
        .eq('squad_id', input.squadId);

      if (updErr) {
        await revertClaim();
        return { ok: false, error: updErr.message };
      }
    }
  } else {
    // APP wins: enqueue outbound UPDATE_ROW so the sheet converges to the app snapshot
    try {
      if (conflict.entity_type === 'job') {
        await enqueueJobOutbox(supabase, input.squadId, conflict.entity_id, 'UPDATE_ROW', {
          sourceTab: conflict.tab_name,
          conflictResolution: 'APP',
        });
      } else {
        await enqueueRadarOutbox(supabase, input.squadId, conflict.entity_id, 'UPDATE_ROW', {
          sourceTab: conflict.tab_name,
          conflictResolution: 'APP',
        });
      }
    } catch (err) {
      await revertClaim();
      return { ok: false, error: err instanceof Error ? err.message : 'Failed to enqueue push' };
    }
  }

  return { ok: true };
}
