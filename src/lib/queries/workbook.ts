import 'server-only';

import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import type {
  SheetWriteOutboxItem,
  WorkbookConnection,
  WorkbookSyncConflict,
  WorkbookSyncLog,
  WorkbookTabMapping,
} from '@/types/domain';

export interface WorkbookSettingsData {
  connection: WorkbookConnection | null;
  hasStoredCredentials: boolean;
  tabMappings: WorkbookTabMapping[];
  syncLogs: WorkbookSyncLog[];
  outboxItems: SheetWriteOutboxItem[];
  pendingCount: number;
  failedCount: number;
  doneCount: number;
  conflicts: WorkbookSyncConflict[];
  envHasServiceAccount: boolean;
  envHasEncryptionKey: boolean;
}

const WORKBOOK_CONNECTION_PUBLIC_COLUMNS =
  'id, squad_id, created_by, workbook_id, workbook_url, auth_mode, sync_interval_minutes, status_sync_mode, conflict_policy, auto_pin_fit_threshold, last_synced_at, is_enabled, created_at, updated_at' as const;

export async function getSquadWorkbookSettingsData(
  squadId: string,
): Promise<WorkbookSettingsData> {
  const supabase = await createClient();

  const [
    connectionResult,
    tabMappingsResult,
    syncLogsResult,
    outboxItemsResult,
    pendingCountResult,
    failedCountResult,
    doneCountResult,
    pendingConflictsResult,
    resolvedConflictsResult,
  ] = await Promise.all([
    supabase
      .from('workbook_connections')
      .select(WORKBOOK_CONNECTION_PUBLIC_COLUMNS)
      .eq('squad_id', squadId)
      .maybeSingle(),
    supabase
      .from('workbook_tab_mappings')
      .select('*')
      .eq('squad_id', squadId)
      .order('tab_name', { ascending: true }),
    supabase
      .from('workbook_sync_logs')
      .select('*')
      .eq('squad_id', squadId)
      .order('started_at', { ascending: false })
      .limit(20),
    supabase
      .from('sheet_write_outbox')
      .select('*')
      .eq('squad_id', squadId)
      .order('created_at', { ascending: false })
      .limit(30),
    supabase
      .from('sheet_write_outbox')
      .select('id', { count: 'exact', head: true })
      .eq('squad_id', squadId)
      .eq('status', 'PENDING'),
    supabase
      .from('sheet_write_outbox')
      .select('id', { count: 'exact', head: true })
      .eq('squad_id', squadId)
      .eq('status', 'FAILED'),
    supabase
      .from('sheet_write_outbox')
      .select('id', { count: 'exact', head: true })
      .eq('squad_id', squadId)
      .eq('status', 'DONE'),
    supabase
      .from('workbook_sync_conflicts')
      .select('*')
      .eq('squad_id', squadId)
      .eq('resolved_choice', 'PENDING')
      .order('created_at', { ascending: false }),
    supabase
      .from('workbook_sync_conflicts')
      .select('*')
      .eq('squad_id', squadId)
      .neq('resolved_choice', 'PENDING')
      .order('resolved_at', { ascending: false })
      .limit(10),
  ]);

  const connection: WorkbookConnection | null = connectionResult.data ?? null;

  // Determine if encrypted credentials are stored without ever returning them.
  // Only check via admin client after the user-scoped RLS query verified squad access.
  let hasStoredCredentials = false;
  if (connection) {
    try {
      const admin = createAdminClient();
      const { data: secretMeta } = await admin
        .from('workbook_connections')
        .select('encrypted_credentials')
        .eq('id', connection.id)
        .eq('squad_id', squadId)
        .maybeSingle();
      hasStoredCredentials = Boolean(secretMeta?.encrypted_credentials);
    } catch {
      hasStoredCredentials = false;
    }
  }

  const conflicts: WorkbookSyncConflict[] = [
    ...(pendingConflictsResult.data ?? []),
    ...(resolvedConflictsResult.data ?? []),
  ];

  return {
    connection,
    hasStoredCredentials,
    tabMappings: tabMappingsResult.data ?? [],
    syncLogs: syncLogsResult.data ?? [],
    outboxItems: outboxItemsResult.data ?? [],
    pendingCount: pendingCountResult.count ?? 0,
    failedCount: failedCountResult.count ?? 0,
    doneCount: doneCountResult.count ?? 0,
    conflicts,
    envHasServiceAccount: Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim()),
    envHasEncryptionKey: Boolean(process.env.WORKBOOK_CREDENTIALS_KEY?.trim()),
  };
}
