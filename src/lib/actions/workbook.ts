'use server';

import { revalidatePath } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validators/common';
import {
  extractGoogleWorkbookId,
  resolveConflictSchema,
  saveTabMappingSchema,
  saveWorkbookConnectionSchema,
} from '@/lib/validators/workbook';
import {
  encryptCredentials,
  isCredentialsEncryptionConfigured,
  parseServiceAccountJson,
} from '@/lib/workbook/crypto';
import { resolveSyncConflictRecord, runWorkbookSync } from '@/lib/workbook/engine';
import type {
  ActionResult,
  WorkbookConnection,
  WorkbookSyncConflict,
  WorkbookTabMapping,
} from '@/types/domain';
import type { Json } from '@/types/database';

const WORKBOOK_CONNECTION_PUBLIC_COLUMNS =
  'id, squad_id, created_by, workbook_id, workbook_url, auth_mode, sync_interval_minutes, status_sync_mode, conflict_policy, auto_pin_fit_threshold, last_synced_at, is_enabled, created_at, updated_at' as const;

async function requireSquadMembership(squadId: string) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { supabase, user: null, role: null, error: 'Authentication required.' };
  }

  const { data: membership, error: membershipError } = await supabase
    .from('squad_members')
    .select('role')
    .eq('squad_id', squadId)
    .eq('user_id', user.id)
    .maybeSingle();

  if (membershipError || !membership) {
    return { supabase, user, role: null, error: 'You are not a member of this squad.' };
  }

  return { supabase, user, role: membership.role, error: null };
}

export async function saveWorkbookConnectionAction(input: {
  squadId: string;
  workbookUrl: string;
  authMode?: 'public_readonly' | 'service_account' | 'oauth';
  syncIntervalMinutes?: number;
  statusSyncMode?: 'squad_summary' | 'per_member_columns' | 'owner_status';
  conflictPolicy?: 'sheet_wins' | 'app_wins' | 'newest_wins';
  autoPinFitThreshold?: number | string | null;
  isEnabled?: boolean;
  serviceAccountJson?: string;
}): Promise<ActionResult<{ connection: WorkbookConnection; hasStoredCredentials: boolean }>> {
  const parsed = saveWorkbookConnectionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid workbook connection settings.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const { supabase, user, role, error: authError } = await requireSquadMembership(
    parsed.data.squadId,
  );
  if (authError || !user) {
    return { ok: false, error: authError ?? 'Authentication required.' };
  }
  if (role !== 'owner') {
    return { ok: false, error: 'Only squad owners can configure workbook sync.' };
  }

  const workbookId = extractGoogleWorkbookId(parsed.data.workbookUrl);
  if (!workbookId) {
    return {
      ok: false,
      error: 'Must be a valid https://docs.google.com/spreadsheets/d/... URL or Spreadsheet ID.',
    };
  }

  const normalizedUrl = parsed.data.workbookUrl.startsWith('https://')
    ? parsed.data.workbookUrl.trim()
    : `https://docs.google.com/spreadsheets/d/${workbookId}/edit`;

  const rawServiceAccount = parsed.data.serviceAccountJson?.trim() ?? '';
  let encryptedCredentials: string | undefined;

  if (rawServiceAccount.length > 0) {
    if (!isCredentialsEncryptionConfigured()) {
      return {
        ok: false,
        error:
          'WORKBOOK_CREDENTIALS_KEY is not configured on the server. Set a 32-byte key before storing service account JSON.',
      };
    }

    try {
      const validatedCreds = parseServiceAccountJson(rawServiceAccount);
      encryptedCredentials = encryptCredentials(
        JSON.stringify({
          type: 'service_account',
          client_email: validatedCreds.client_email,
          private_key: validatedCreds.private_key,
        }),
      );
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Service account JSON validation failed.',
      };
    }
  }

  // Use admin client ONLY when writing encrypted_credentials (column grant blocks authenticated).
  if (encryptedCredentials !== undefined) {
    try {
      const admin = createAdminClient();
      const { data: existing } = await admin
        .from('workbook_connections')
        .select('id')
        .eq('squad_id', parsed.data.squadId)
        .maybeSingle();

      const payload = {
        squad_id: parsed.data.squadId,
        created_by: user.id,
        workbook_id: workbookId,
        workbook_url: normalizedUrl,
        auth_mode: parsed.data.authMode,
        encrypted_credentials: encryptedCredentials,
        sync_interval_minutes: parsed.data.syncIntervalMinutes,
        status_sync_mode: parsed.data.statusSyncMode,
        conflict_policy: parsed.data.conflictPolicy,
        auto_pin_fit_threshold: parsed.data.autoPinFitThreshold ?? null,
        is_enabled: parsed.data.isEnabled,
      };

      const query = existing
        ? admin
            .from('workbook_connections')
            .update({
              workbook_id: payload.workbook_id,
              workbook_url: payload.workbook_url,
              auth_mode: payload.auth_mode,
              encrypted_credentials: payload.encrypted_credentials,
              sync_interval_minutes: payload.sync_interval_minutes,
              status_sync_mode: payload.status_sync_mode,
              conflict_policy: payload.conflict_policy,
              auto_pin_fit_threshold: payload.auto_pin_fit_threshold,
              is_enabled: payload.is_enabled,
            })
            .eq('id', existing.id)
            .eq('squad_id', parsed.data.squadId)
        : admin.from('workbook_connections').insert(payload);

      const { data, error } = await query
        .select(WORKBOOK_CONNECTION_PUBLIC_COLUMNS)
        .single();

      if (error || !data) {
        return {
          ok: false,
          error: error?.message ?? 'Failed to save workbook connection.',
        };
      }

      revalidatePath(`/s/${parsed.data.squadId}/settings`);
      return {
        ok: true,
        data: { connection: data, hasStoredCredentials: true },
      };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Unable to store encrypted workbook credentials.',
      };
    }
  }

  // Standard path without touching encrypted_credentials (uses user-scoped RLS client)
  const { data: existing } = await supabase
    .from('workbook_connections')
    .select('id')
    .eq('squad_id', parsed.data.squadId)
    .maybeSingle();

  const { data, error } = existing
    ? await supabase
        .from('workbook_connections')
        .update({
          workbook_id: workbookId,
          workbook_url: normalizedUrl,
          auth_mode: parsed.data.authMode,
          sync_interval_minutes: parsed.data.syncIntervalMinutes,
          status_sync_mode: parsed.data.statusSyncMode,
          conflict_policy: parsed.data.conflictPolicy,
          auto_pin_fit_threshold: parsed.data.autoPinFitThreshold ?? null,
          is_enabled: parsed.data.isEnabled,
        })
        .eq('id', existing.id)
        .eq('squad_id', parsed.data.squadId)
        .select(WORKBOOK_CONNECTION_PUBLIC_COLUMNS)
        .single()
    : await supabase
        .from('workbook_connections')
        .insert({
          squad_id: parsed.data.squadId,
          created_by: user.id,
          workbook_id: workbookId,
          workbook_url: normalizedUrl,
          auth_mode: parsed.data.authMode,
          sync_interval_minutes: parsed.data.syncIntervalMinutes,
          status_sync_mode: parsed.data.statusSyncMode,
          conflict_policy: parsed.data.conflictPolicy,
          auto_pin_fit_threshold: parsed.data.autoPinFitThreshold ?? null,
          is_enabled: parsed.data.isEnabled,
        })
        .select(WORKBOOK_CONNECTION_PUBLIC_COLUMNS)
        .single();

  if (error || !data) {
    return {
      ok: false,
      error: error?.message ?? 'Failed to save workbook connection.',
    };
  }

  let hasStoredCredentials = false;
  try {
    const admin = createAdminClient();
    const { data: secretMeta } = await admin
      .from('workbook_connections')
      .select('encrypted_credentials')
      .eq('id', data.id)
      .eq('squad_id', parsed.data.squadId)
      .maybeSingle();
    hasStoredCredentials = Boolean(secretMeta?.encrypted_credentials);
  } catch {
    hasStoredCredentials = false;
  }

  revalidatePath(`/s/${parsed.data.squadId}/settings`);
  return {
    ok: true,
    data: { connection: data, hasStoredCredentials },
  };
}

export async function saveTabMappingAction(input: {
  squadId: string;
  connectionId: string;
  tabName: string;
  tabType: 'opportunities' | 'radar' | 'questions' | 'ignore';
  columnMap?: Record<string, string>;
  isEnabled?: boolean;
}): Promise<ActionResult<WorkbookTabMapping>> {
  const parsed = saveTabMappingSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid tab mapping.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const { supabase, role, error: authError } = await requireSquadMembership(
    parsed.data.squadId,
  );
  if (authError) {
    return { ok: false, error: authError };
  }
  if (role !== 'owner') {
    return { ok: false, error: 'Only squad owners can update tab mappings.' };
  }

  const cleanColumnMap: Record<string, Json> = {};
  for (const [key, value] of Object.entries(parsed.data.columnMap ?? {})) {
    const cleanKey = key.trim();
    const cleanValue = value.trim();
    if (cleanKey && cleanValue) {
      cleanColumnMap[cleanKey] = cleanValue;
    }
  }

  const { data, error } = await supabase
    .from('workbook_tab_mappings')
    .upsert(
      {
        squad_id: parsed.data.squadId,
        connection_id: parsed.data.connectionId,
        tab_name: parsed.data.tabName,
        tab_type: parsed.data.tabType,
        column_map: cleanColumnMap,
        is_enabled: parsed.data.isEnabled,
      },
      { onConflict: 'connection_id,tab_name' },
    )
    .select('*')
    .single();

  if (error || !data) {
    return {
      ok: false,
      error: error?.message ?? 'Failed to save tab mapping.',
    };
  }

  revalidatePath(`/s/${parsed.data.squadId}/settings`);
  return { ok: true, data };
}

export async function resolveSyncConflictAction(input: {
  squadId: string;
  conflictId: string;
  choice: 'SHEET' | 'APP';
}): Promise<ActionResult<{ conflict?: WorkbookSyncConflict }>> {
  const parsed = resolveConflictSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid conflict resolution input.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    };
  }

  const { supabase, user, error: authError } = await requireSquadMembership(parsed.data.squadId);
  if (authError || !user) {
    return { ok: false, error: authError ?? 'Authentication required.' };
  }

  try {
    const resolved = await resolveSyncConflictRecord(supabase, {
      squadId: parsed.data.squadId,
      conflictId: parsed.data.conflictId,
      choice: parsed.data.choice,
      userId: user.id,
    });

    if (!resolved.ok) {
      return { ok: false, error: resolved.error ?? 'Failed to resolve sync conflict.' };
    }

    revalidatePath(`/s/${parsed.data.squadId}/settings`);
    revalidatePath(`/s/${parsed.data.squadId}/jobs`);
    revalidatePath(`/s/${parsed.data.squadId}/radar`);
    return { ok: true, data: {} };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to resolve sync conflict.',
    };
  }
}

export async function retryFailedOutboxAction(
  squadId: string,
  options?: { runPush?: boolean },
): Promise<ActionResult<{ resetCount: number; pushedCount: number; pushError?: string }>> {
  const parsedId = uuidSchema.safeParse(squadId);
  if (!parsedId.success) {
    return { ok: false, error: 'Invalid squad ID.' };
  }

  const { supabase, user, role, error: authError } = await requireSquadMembership(
    parsedId.data,
  );
  if (authError || !user) {
    return { ok: false, error: authError ?? 'Authentication required.' };
  }
  if (role !== 'owner') {
    return { ok: false, error: 'Only squad owners can retry failed outbox writes.' };
  }

  const { data: resetRows, error: resetError } = await supabase
    .from('sheet_write_outbox')
    .update({
      status: 'PENDING',
      next_retry_at: new Date().toISOString(),
      last_error: null,
    })
    .eq('squad_id', parsedId.data)
    .eq('status', 'FAILED')
    .select('id');

  if (resetError) {
    return {
      ok: false,
      error: resetError.message ?? 'Failed to reset failed outbox items.',
    };
  }

  const resetCount = resetRows?.length ?? 0;
  let pushedCount = 0;
  let pushError: string | undefined;

  if (options?.runPush) {
    try {
      const pushResult = await runWorkbookSync({
        squadId: parsedId.data,
        mode: 'push',
        triggeredByUserId: user.id,
      });
      pushedCount = pushResult.pushedCount ?? 0;
      if (!pushResult.ok && pushResult.error) {
        pushError = pushResult.error;
      }
    } catch (err) {
      pushError = err instanceof Error ? err.message : 'Push attempt failed.';
    }
  }

  revalidatePath(`/s/${parsedId.data}/settings`);
  return {
    ok: true,
    data: { resetCount, pushedCount, ...(pushError ? { pushError } : {}) },
  };
}

export async function disconnectWorkbookAction(
  squadId: string,
): Promise<ActionResult<void>> {
  const parsedId = uuidSchema.safeParse(squadId);
  if (!parsedId.success) {
    return { ok: false, error: 'Invalid squad ID.' };
  }

  const { supabase, role, error: authError } = await requireSquadMembership(parsedId.data);
  if (authError) {
    return { ok: false, error: authError };
  }
  if (role !== 'owner') {
    return { ok: false, error: 'Only squad owners can disconnect the workbook.' };
  }

  const { error } = await supabase
    .from('workbook_connections')
    .delete()
    .eq('squad_id', parsedId.data);

  if (error) {
    return {
      ok: false,
      error: error.message ?? 'Failed to disconnect workbook.',
    };
  }

  revalidatePath(`/s/${parsedId.data}/settings`);
  return { ok: true };
}
