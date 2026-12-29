# Hard Handoff — Phase 3 Integration, Build, RLS, Seed & Playwright E2E Verification (`worker_integration`)

## 1. Observation

1. **Initial Baseline & Discovered Issues**:
   - `npm run typecheck` (`tsc --noEmit`): exited `0`.
   - `npm run lint` (`eslint .`): exited `0` (0 errors, 0 warnings).
   - `npm test` (`vitest run`): when run concurrently with `eslint .`, `tests/unit/jobs/jobs-ui.test.tsx:147` timed out at `5000ms` (`5686ms`); when run standalone, all `18` test files (`112/112` tests) passed in `18.23s`.
   - `npm run test:rls`: passed `12/12` tests against `docker.io/library/postgres:16-alpine` via `podman`.
   - `supabase/seed.sql` double-run idempotency test on `postgres:16-alpine` (with `tests/rls/00_supabase_shim.sql` + `supabase/migrations/0001`–`0004`):
     - Run 1 counts: `{"profiles":5,"squads":1,"squad_members":5,"jobs":11,"job_pins":3,"job_upvotes":10,"job_member_statuses":11,"mock_proposals":3,"mock_slots":7,"mock_slot_availability":10,"mock_approvals":5,"mock_rubrics":1,"interview_questions":7,"question_progress":8,"question_comments":3,"resume_comments":4,"activity_events":16,"external_stats_cache":7,"storage.objects":1}`
     - Run 2 counts: identical (`SEED SQL IDEMPOTENT: OK`).
   - `tests/e2e/gateway-selftest.mjs`: passed all 6 sections (Auth PKCE/OTP/Password, RPCs & PostgREST 1-level FK embeds, Mock Proposal atomic quorum RPCs, Storage upload/RLS/signed URL PDF delivery, Realtime WS Presence & PG `LISTEN/NOTIFY` `postgres_changes`, Seeded `SEEKRS26` verification).
   - `scripts/seed-dev.ts`:
     - Line 1 used `import 'dotenv/config'` (which only reads `.env`, not `.env.local`), contradicting line 130 (`'NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in environment or .env.local'`).
     - `grep -rn "admin/users" tests/e2e/local-supabase-server.ts` returned no matches: the local E2E gateway does not implement `/auth/v1/admin/users`, so `scripts/seed-dev.ts` targets real hosted/local Supabase Auth Admin APIs (while `supabase/seed.sql` seeds local PG16 directly, verified via `gateway-selftest.mjs` and the PG16 idempotency check).
   - **Initial Playwright E2E failures**:
     1. Running `npm run build` read `.env.local` (`NEXT_PUBLIC_SUPABASE_URL=https://qmgdbhggbjvmhyxrtjxu.supabase.co`) and Turbopack compile-time inlined that hosted Supabase URL and anon key into `.next/` client and server bundles (verified via `grep -rn "qmgdbhggbjvmhyxrtjxu" .next/`). Consequently, `playwright.config.ts`'s `npx next start -p 3100` ignored runtime `webServer.env.NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321`, causing authenticated E2E routes (`/s/[squadId]/*`) to redirect to `/login`.
     2. After isolating the E2E production build into `.next-e2e` with gateway env vars, `81/84` Playwright tests passed (`2` skipped desktop-only keyboard tests on mobile) and `1` failed: `[mobile] tests/e2e/tier2-features.spec.ts:78` (`T2-03`), where line 94–95 clicked `Save Changes` and immediately executed `await page.reload()` without waiting for the async `updateSquadSettingsAction` Server Action to complete (`"Squad settings updated"` toast).

2. **Changes Applied**:
   - `/home/gyan/Internship/Seekrs/next.config.ts`: Added `distDir: process.env.NEXT_DIST_DIR || '.next'` and `allowedDevOrigins: ['127.0.0.1', 'localhost']`.
   - `/home/gyan/Internship/Seekrs/playwright.config.ts`: Set `NEXT_DIST_DIR: '.next-e2e'`, pointed `webServerEnv` strictly at the local gateway (`http://127.0.0.1:${gatewayPort}` / `gatewayKeys` unless `E2E_SUPABASE_*` overrides are set), and updated `webServer.command` (when `PW_USE_DEV !== '1'`) to `npx next build && npx next start -p ${e2ePort}` with `timeout: 180000`.
   - `/home/gyan/Internship/Seekrs/.gitignore`, `/home/gyan/Internship/Seekrs/eslint.config.mjs`, `/home/gyan/Internship/Seekrs/tsconfig.json`: Added `.next-e2e` ignore/exclude entries.
   - `/home/gyan/Internship/Seekrs/tests/e2e/tier2-features.spec.ts`: Added `await expect(page.getByText(/squad settings updated/i)).toBeVisible();` before `await page.reload();` in `T2-03` (line 95).
   - `/home/gyan/Internship/Seekrs/scripts/seed-dev.ts`: Replaced `import 'dotenv/config'` with explicit `dotenv.config({ path: '.env.local' })` (if present) followed by `dotenv.config()`.
   - `/home/gyan/Internship/Seekrs/PROJECT.md`: Marked `Scaffold`, `M1`, `M2`, `M3`, `M4`, and `E2E Track` milestones as `[DONE]` and `Integration, Tier 5 Hardening & Dual Review Gate` as `[IN PROGRESS — Integration Verified]`.

3. **Final Consecutive Verification Output (After Final Edit)**:
   Executed consecutively:
   `npm run typecheck && npm run lint && npm test && npm run test:rls && npm run build && (grep -rnE "SUPABASE_SERVICE_ROLE_KEY|service_role|createAdminClient" .next/static/ && exit 1 || echo "SECRET_SCAN_CLEAN") && npm run test:e2e`
   - `npm run typecheck` (`tsc --noEmit`): **exit 0**.
   - `npm run lint` (`eslint .`): **exit 0** (0 errors, 0 warnings).
   - `npm test` (`vitest run`): **18 passed (18 test files), 112 passed (112 tests)** in `14.50s`.
   - `npm run test:rls` (`node scripts/test-rls.mjs` on Podman `postgres:16-alpine`): **1 passed (1 file), 12 passed (12 tests)** in `1.26s`.
   - `npm run build` (`next build`, Next.js 16.5.3 Turbopack): **exit 0** (all 19 app routes + Proxy middleware compiled cleanly).
   - Client-bundle secret scan (`grep -rnE "SUPABASE_SERVICE_ROLE_KEY|service_role|createAdminClient" .next/static/`): **`SECRET_SCAN_CLEAN`** (0 matches).
   - `npm run test:e2e` (`playwright test`, desktop `1280x800` + mobile `390x844`): **82 passed, 2 skipped** (`T1-08` and `T2-15` desktop-only keyboard tests explicitly skipped on `mobile`), **0 failed** in `3.2m`.

## 2. Logic Chain

1. Because Next.js Turbopack inlines `NEXT_PUBLIC_*` environment variables at `next build` time, building `.next/` against `.env.local` (which targets a hosted Supabase instance) caused `next start` during E2E runs to send auth/DB requests to the hosted Supabase URL rather than the local gateway at `http://127.0.0.1:54321`.
2. Isolating E2E production builds into `.next-e2e` via `NEXT_DIST_DIR` in `next.config.ts` and `playwright.config.ts` ensures `npm run test:e2e` compiles and serves a genuine production `next build && next start` bundle wired to the local gateway, while preserving `.next/` untouched for production builds and client-bundle secret scanning—with zero test bypasses in `src/`.
3. Waiting for `"Squad settings updated"` in `T2-03` before `page.reload()` prevents Playwright from cancelling the in-flight `updateSquadSettingsAction` Server Action on mobile viewports.
4. Loading `.env.local` before `.env` in `scripts/seed-dev.ts` aligns `npm run seed:dev` with Next.js env conventions and the script's own error guidance.
5. Re-running all 6 required verification commands consecutively plus the secret scan after the final edit confirms zero regressions and full integration health across M1–M4 and all 42 E2E scenarios.

## 3. Caveats

- `scripts/seed-dev.ts` uses Supabase Auth Admin APIs (`supabase.auth.admin.*`), which are not implemented by `tests/e2e/local-supabase-server.ts`; therefore `scripts/seed-dev.ts` was verified statically (`typecheck`/`lint`) and for `.env.local` loading, while the equivalent seed dataset (`supabase/seed.sql`) was executed and verified idempotently twice in a row against `postgres:16-alpine` and exercised via `T2-17` (`SEEKRS26` smoke test) and `gateway-selftest.mjs`.
- During the initial parallel execution of `npm test` + `npm run lint` simultaneously, `tests/unit/jobs/jobs-ui.test.tsx:147` hit Vitest's `5000ms` default timeout under CPU contention (`5686ms`); in standalone and final consecutive runs it completed in `2178ms` with all 112 tests passing.

## 4. Conclusion

All 4 developer modules (`M1`–`M4`) and the Dual-Track E2E suite are integrated and verified. Every required check (`typecheck`, `lint`, `test`, `test:rls`, `supabase/seed.sql` double-run idempotency, `build`, client-bundle secret scan, and all 42 Playwright E2E scenarios across desktop and mobile) passes cleanly with exit code `0` and zero test bypasses in `src/`.

## 5. Verification Method

Run the full consecutive verification suite from `/home/gyan/Internship/Seekrs`:
```bash
npm run typecheck && npm run lint && npm test && npm run test:rls && npm run build && (grep -rnE "SUPABASE_SERVICE_ROLE_KEY|service_role|createAdminClient" .next/static/ && exit 1 || echo "SECRET_SCAN_CLEAN") && npm run test:e2e
```
Expected results:
- `typecheck`: exit `0`
- `lint`: exit `0` (0 errors/warnings)
- `test`: `18` test files, `112` tests passed
- `test:rls`: `1` test file, `12` tests passed against `postgres:16-alpine`
- `build`: exit `0`
- secret scan: `SECRET_SCAN_CLEAN` (0 matches in `.next/static/`)
- `test:e2e`: `82 passed`, `2 skipped` (desktop-only keyboard tests on `mobile`), `0 failed`

Files to inspect:
- `/home/gyan/Internship/Seekrs/next.config.ts`
- `/home/gyan/Internship/Seekrs/playwright.config.ts`
- `/home/gyan/Internship/Seekrs/scripts/seed-dev.ts`
- `/home/gyan/Internship/Seekrs/tests/e2e/tier2-features.spec.ts`
- `/home/gyan/Internship/Seekrs/PROJECT.md`
