import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { syncWorkbookRequestSchema } from '@/lib/validators/workbook';
import { runWorkbookSync } from '@/lib/workbook/engine';

export const dynamic = 'force-dynamic';

function sanitizeSyncError(err: unknown): string {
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

export async function POST(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 });
    }

    const parsed = syncWorkbookRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Invalid sync request body',
          issues: parsed.error.issues,
        },
        { status: 400 },
      );
    }

    const { squadId, mode, tabs } = parsed.data;

    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
    }

    const { data: membership, error: membershipError } = await supabase
      .from('squad_members')
      .select('id')
      .eq('squad_id', squadId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (membershipError || !membership) {
      return NextResponse.json({ ok: false, error: 'Forbidden' }, { status: 403 });
    }

    const result = await runWorkbookSync({
      squadId,
      mode,
      tabs,
      triggeredByUserId: user.id,
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: sanitizeSyncError(result.error ?? 'Workbook sync failed'),
          result: {
            ...result,
            error: result.error ? sanitizeSyncError(result.error) : undefined,
          },
        },
        { status: 500 },
      );
    }

    return NextResponse.json({ ok: true, result }, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: sanitizeSyncError(err) },
      { status: 500 },
    );
  }
}
