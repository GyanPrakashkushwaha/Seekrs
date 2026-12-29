import { createHash, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { runWorkbookSync } from '@/lib/workbook/engine';

export const dynamic = 'force-dynamic';

function sha256Digest(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

function verifyBearerToken(authHeader: string | null, expectedSecret: string): boolean {
  if (!authHeader) return false;
  const match = authHeader.match(/^Bearer\s+(\S.*)$/i);
  const providedToken = match?.[1]?.trim();
  if (!providedToken) return false;

  const actualDigest = sha256Digest(providedToken);
  const expectedDigest = sha256Digest(expectedSecret);
  return timingSafeEqual(actualDigest, expectedDigest);
}

function sanitizeError(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (!raw) return 'Workbook sync failed';
  const firstLine = raw.split(/\r?\n/, 1)[0] ?? '';
  const redacted = firstLine
    .replace(/-----BEGIN [^-]+-----[\s\S]*?(?:-----END [^-]+-----|$)/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._\-+/=]+/gi, 'Bearer [REDACTED]')
    .replace(/"private_key"\s*:\s*"[^"]*"/gi, '"private_key":"[REDACTED]"')
    .trim();
  if (!redacted) return 'Workbook sync failed';
  return redacted.length > 240 ? `${redacted.slice(0, 240)}...` : redacted;
}

interface CronSquadSummary {
  squadId: string;
  mode: 'pull' | 'two_way';
  status: 'SUCCEEDED' | 'PARTIAL' | 'FAILED' | 'DRY_RUN';
  insertedCount: number;
  updatedCount: number;
  pushedCount: number;
  archivedCount: number;
  conflictCount: number;
  error?: string;
}

export async function POST(request: Request) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) {
    return NextResponse.json(
      { ok: false, error: 'CRON_SECRET is not configured' },
      { status: 503 },
    );
  }

  const authHeader = request.headers.get('authorization');
  if (!verifyBearerToken(authHeader, cronSecret)) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const admin = createAdminClient();
    const { data: connections, error: connectionsError } = await admin
      .from('workbook_connections')
      .select('squad_id, auth_mode')
      .eq('is_enabled', true);

    if (connectionsError) {
      return NextResponse.json(
        { ok: false, error: sanitizeError(connectionsError.message) },
        { status: 500 },
      );
    }

    const activeConnections = connections ?? [];
    const nowIso = new Date().toISOString();

    const { count: pendingOutboxTotal } = await admin
      .from('sheet_write_outbox')
      .select('id', { count: 'exact', head: true })
      .in('status', ['PENDING', 'FAILED'])
      .lte('next_retry_at', nowIso);

    const pendingOutboxCount = pendingOutboxTotal ?? 0;

    const synced: CronSquadSummary[] = [];
    const failed: CronSquadSummary[] = [];

    for (const connection of activeConnections) {
      const mode: 'pull' | 'two_way' =
        connection.auth_mode === 'public_readonly' ? 'pull' : 'two_way';

      try {
        const result = await runWorkbookSync({
          squadId: connection.squad_id,
          mode,
          useAdmin: true,
        });

        const summary: CronSquadSummary = {
          squadId: connection.squad_id,
          mode,
          status: result.status,
          insertedCount: result.insertedCount,
          updatedCount: result.updatedCount,
          pushedCount: result.pushedCount,
          archivedCount: result.archivedCount,
          conflictCount: result.conflictCount,
          ...(result.error ? { error: sanitizeError(result.error) } : {}),
        };

        if (result.ok) {
          synced.push(summary);
        } else {
          failed.push(summary);
        }
      } catch (err) {
        failed.push({
          squadId: connection.squad_id,
          mode,
          status: 'FAILED',
          insertedCount: 0,
          updatedCount: 0,
          pushedCount: 0,
          archivedCount: 0,
          conflictCount: 0,
          error: sanitizeError(err),
        });
      }
    }

    return NextResponse.json(
      {
        ok: true,
        totalConnections: activeConnections.length,
        pendingOutboxCount,
        syncedCount: synced.length,
        failedCount: failed.length,
        synced,
        failed,
      },
      { status: 200 },
    );
  } catch (err) {
    return NextResponse.json({ ok: false, error: sanitizeError(err) }, { status: 500 });
  }
}
