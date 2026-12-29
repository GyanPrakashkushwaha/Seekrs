---
description: Validate, dry-run, execute, and troubleshoot two-way multi-sheet Google Workbook sync for a Seekrs squad
---

# Workbook Sync Workflow

Use this workflow to connect, validate, dry-run, run two-way sync, and inspect outbox/conflict records for a squad's Google Workbook.

## 1. Configure Environment Variables

Set the following server-only variables in `.env.local` (and in your deployment host):

- `NEXT_PUBLIC_SUPABASE_URL` — Supabase project URL.
- `SUPABASE_SERVICE_ROLE_KEY` — Service role key (server-only; required for CLI and cron sync).
- `WORKBOOK_CREDENTIALS_KEY` — 32-byte AES-256-GCM key used to encrypt/decrypt per-squad credentials stored in `workbook_connections.encrypted_credentials`.
  - Generate with either:
    - `openssl rand -hex 32` (64 hex characters), or
    - `openssl rand -base64 32` (32-byte base64).
- `GOOGLE_SERVICE_ACCOUNT_JSON` — Optional default Google Service Account JSON (for read/write sync when not storing per-squad encrypted credentials). Share the target Google Sheet with the service account's `client_email` as **Editor** for two-way sync (or **Viewer** for pull-only).
- `CRON_SECRET` — Strong random bearer secret for `POST /api/cron/sync-workbooks` (`openssl rand -base64 32`).

> Never commit `.env.local`, service account JSON, or `WORKBOOK_CREDENTIALS_KEY`. Never expose any of these as `NEXT_PUBLIC_*`.

## 2. Validate Workbook Schema & Run a Dry-Run

Run a dry-run first to inspect discovered tabs, header inference (`opportunities`, `radar`, `questions`, or `ignore`), and sample inserts without mutating data:

```bash
NODE_OPTIONS=--conditions=react-server npm run sync:workbook -- --squad <SQUAD_UUID> --dry-run
```

To check specific tabs only:

```bash
NODE_OPTIONS=--conditions=react-server npm run sync:workbook -- --squad <SQUAD_UUID> --mode dry_run --tabs "Opportunities,Radar"
```

Verify in the output table:
- Every expected tab is listed with the right `suggestedType`.
- Header names match your tab mappings in `workbook_tab_mappings`.
- No warnings indicate missing required columns (e.g., `company`/`title` for opportunities or `startup` for radar).

## 3. Execute Sync

- **Two-way sync (CLI, requires service account or OAuth credentials):**
  ```bash
  NODE_OPTIONS=--conditions=react-server npm run sync:workbook -- --squad <SQUAD_UUID> --mode two_way
  ```
- **Pull-only sync (works with `public_readonly` workbooks):**
  ```bash
  NODE_OPTIONS=--conditions=react-server npm run sync:workbook -- --squad <SQUAD_UUID> --mode pull
  ```
- **Push-only outbox flush:**
  ```bash
  NODE_OPTIONS=--conditions=react-server npm run sync:workbook -- --squad <SQUAD_UUID> --mode push
  ```
- **Authenticated API trigger (squad member session required):**
  ```bash
  curl -X POST http://localhost:3000/api/sync/workbook \
    -H "Content-Type: application/json" \
    -H "Cookie: <supabase-session-cookie>" \
    -d '{"squadId":"<SQUAD_UUID>","mode":"two_way"}'
  ```
- **Scheduled cron trigger (flushes pending/retryable outbox items and syncs all enabled connections):**
  ```bash
  curl -X POST https://<your-host>/api/cron/sync-workbooks \
    -H "Authorization: Bearer $CRON_SECRET"
  ```
  `public_readonly` connections automatically run in `pull` mode; `service_account` / `oauth` connections run in `two_way` mode.

## 4. Inspect Logs, Outbox & Conflicts

Query recent sync logs, queued writes, and unresolved conflicts in Supabase SQL Editor:

```sql
-- Recent sync runs
SELECT started_at, direction, status, tabs_processed,
       inserted_count, updated_count, pushed_count, archived_count,
       conflict_count, error_summary
FROM public.workbook_sync_logs
WHERE squad_id = '<SQUAD_UUID>'
ORDER BY started_at DESC
LIMIT 10;

-- Pending or failed outbound sheet writes
SELECT entity_type, entity_id, operation, target_tab,
       status, attempts, next_retry_at, last_error
FROM public.sheet_write_outbox
WHERE squad_id = '<SQUAD_UUID>'
  AND status IN ('PENDING', 'FAILED')
ORDER BY created_at ASC;

-- Pending merge conflicts
SELECT id, entity_type, entity_id, tab_name,
       sheet_snapshot, app_snapshot, resolved_choice, created_at
FROM public.workbook_sync_conflicts
WHERE squad_id = '<SQUAD_UUID>'
  AND resolved_choice = 'PENDING'
ORDER BY created_at DESC;
```

## 5. Security Checklist

- `workbook_connections.encrypted_credentials` is revoked from `anon` and `authenticated` roles at the column level — only server-side admin workflows read or write it.
- Non-owner squad members can view workbook connection metadata, add radar entries, enqueue outbox writes, log syncs, and resolve conflicts, but only squad owners can modify `workbook_connections` or `workbook_tab_mappings`.
- If `WORKBOOK_CREDENTIALS_KEY` is rotated, re-save encrypted credentials for each squad connection using the new key.
