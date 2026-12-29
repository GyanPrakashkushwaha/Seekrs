# Hard Handoff Report — `dev_2_jobs_r2` (M2: `F-05`, `F-06`, `F-14`–`F-22`)

## 1. Observation

Inspected all existing M2 files under exclusive write ownership against `/home/gyan/Internship/Seekrs/.agents/teamwork/ORIGINAL_REQUEST.md` (R3) and `/home/gyan/Internship/Seekrs/CONTRACTS.md`:

- **Server-side SSRF & URL Auto-Parser**:
  - `src/lib/ssrf.ts`: Starts with `import 'server-only';` (line 1). Implements bitwise IPv4 CIDR blocking (`0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10`, `127.0.0.0/8`, `169.254.0.0/16`, `172.16.0.0/12`, `192.0.0.0/24`, `192.0.2.0/24`, `198.18.0.0/15`, `198.51.100.0/24`, `203.0.113.0/24`, `192.168.0.0/16`, `224.0.0.0/4`, `240.0.0.0/4`), IPv6 CIDR blocking (`::/128`, `::1/128`, `::ffff:0:0/96`, `::/96`, `64:ff9b::/96`, `64:ff9b:1::/48`, `100::/64`, `2001:db8::/32`, `fc00::/7`, `fe80::/10`, `ff00::/8`), explicit IPv4-mapped IPv6 embedded 32-bit check (`isBlockedIp`, lines 244–261), pre-DNS IP literal/scheme/credential/port checks (`validatePublicHttpUrl`, lines 278–364), pinned socket `lookup` (`createPinnedLookup`, lines 383–417) passed to `node:http`/`node:https` (`agent: false`), max 3 redirect hops re-validated (`DEFAULT_MAX_REDIRECTS = 3`, lines 654–674), 5s total timeout (`DEFAULT_SSRF_TIMEOUT_MS = 5_000`), and 1MB body cap via `Content-Length` and streaming chunk accumulation (`DEFAULT_MAX_BODY_BYTES = 1_048_576`, lines 474–511).
  - `src/lib/job-parser.ts`: `parseJobHtml()` extracts JSON-LD `schema.org/JobPosting` (including `@graph`, `TELECOMMUTE`, `baseSalary`, `validThrough`, `description`), falls back to OpenGraph (`og:title`, `og:site_name`, `og:description`) and `<title>`/`<meta>` tags, decodes HTML entities safely without `RangeError` on out-of-range code points, and infers `workMode`.
  - `src/app/api/jobs/parse-url/route.ts`: Authenticates via `createClient().auth.getUser()`, validates body with `parseJobUrlRequestSchema`, and returns `CONTRACTS.md` §5 envelopes (`401` unauthenticated, `400` on `INVALID_URL` / `SSRF_BLOCKED` with `fallbackRequired: true, data: null`, `200` with `fallbackRequired: true` on `TOO_MANY_REDIRECTS` / `TIMEOUT` / `BODY_TOO_LARGE` / `FETCH_FAILED`, and `200` `PARSED` on success).
- **Queries, Actions & Domain Logic**:
  - `src/lib/deadline-radar.ts`: Implements `classifyDeadline()` (`expired`, `urgent` `<48h`, `warning` `<7d`, `upcoming` `7-14d`, `later`, `none`), `buildDeadlineRadarData()` (`expiredItems` + `Today..D+14` buckets), `detectDuplicateJobs()` (normalized URL + case-insensitive company/title + `excludeJobId`), `sortPinnedPriorities()` (pin order, upvotes, deadline urgency), and `filterAndSortJobs()` (search, `workMode`, `tag`, `myStatus`, and all 5 sort options: `pinned`, `deadline`, `upvotes`, `company`, `my_status`).
  - `src/lib/queries/jobs.ts`: `import 'server-only';` (line 1); `getSquadJobsBoardData(squadId)` loads squad, members + profiles, jobs, pins, upvotes, statuses, and recent `JOB_OFFER_CELEBRATION` events.
  - `src/lib/actions/jobs.ts`: `'use server';` actions `createJob`, `updateJob`, `deleteJob`, `toggleJobUpvote`, `toggleJobPin`, `updateJobMemberStatus` with Zod validation, `normalizeJobUrl`, `recordActivityEvent()` calls (`JOB_POSTED`, `JOB_PINNED`, `JOB_STATUS_UPDATED`, `JOB_OFFER_CELEBRATION`), and `revalidatePath`.
- **Route & UI Components**:
  - `src/app/s/[squadId]/jobs/page.tsx` and `src/app/s/[squadId]/jobs/loading.tsx`: UUID validation, auth redirect, `Suspense` + `PageSkeleton`, and route-level loading skeleton.
  - `src/components/jobs/`:
    - `JobsBoardClient.tsx`: Triple Board View Switcher (`board`, `matrix`, `agenda`), search/filter/sort controls, Supabase Realtime `postgres_changes` subscriptions (`jobs`, `job_pins`, `job_upvotes`, `job_member_statuses`, `activity_events`), `?action=new` & `?job=[id]` deep-link handling, rich `EmptyState`s.
    - `DeadlineRadarRibbon.tsx`: Interactive 14-day radar + `Expired` bucket with clickable dots that scroll to and highlight matching job cards.
    - `PinnedPrioritiesSection.tsx`: Docked section sorted via `sortPinnedPriorities`.
    - `JobCard.tsx`, `JobStatusMatrix.tsx`, `JobAgendaView.tsx`, `JobDetailSheet.tsx`: Per-member status matrix (`Not Applied`, `Applied`, `OA`, `Interview`, `Offer`, `Rejected`), one-click status selector, upvotes, pins, `JetBrains Mono` `.font-telemetry` badges (`Due < 48h`, `Due < 7d`, `Expired`).
    - `JobFormModal.tsx`: Smart URL auto-fill, graceful manual fallback banner (`data-testid="manual-fallback-banner"`), inline duplicate warning (`data-testid="duplicate-job-warning"`), tag management, create/edit actions.
    - `OfferCelebrationBanner.tsx` + `src/app/globals.css` (lines 130–156): Live pulse banner + CSS confetti burst disabled under `@media (prefers-reduced-motion: reduce)`.
- **Targeted Edits Made in `dev_2_jobs_r2`**:
  - Observed `tests/unit/jobs/jobs-ui.test.tsx` (lines 1–2) already used `fireEvent` from `@testing-library/react` (no `@testing-library/user-event` import remained).
  - Edited `src/components/jobs/JobsBoardClient.tsx`:
    - `handleFocusJob` (lines 320–327): Added `else if (!el) { setDetailJobId(jobId); }` fallback when a radar-selected job card is hidden by active filters.
    - `JobDetailSheet` `onEdit` (lines 761–771): Cleared `?job` query parameter via `router.replace` before opening edit modal so subsequent `router.refresh()` calls do not unexpectedly re-open `JobDetailSheet`.
  - Edited `tests/unit/jobs/jobs-ui.test.tsx` (lines 232–271): Added unit test `'handles ?action=new and ?job=[id] deep-link query params'`.

- **Verification Commands & Observed Results**:
  1. `npx tsc --noEmit` -> Exit code `0`, no output (0 errors).
  2. `npx eslint "src/app/s/[squadId]/jobs" src/app/api/jobs src/components/jobs src/lib/actions/jobs.ts src/lib/queries/jobs.ts src/lib/ssrf.ts src/lib/job-parser.ts src/lib/deadline-radar.ts tests/unit/jobs` -> Exit code `0`, no output (0 errors/warnings).
  3. `npx vitest run tests/unit/jobs` -> Exit code `0`, `Test Files  4 passed (4)`, `Tests  29 passed (29)` (`deadline-radar.test.ts` 6/6, `ssrf.test.ts` 9/9, `job-parser.test.ts` 8/8, `jobs-ui.test.tsx` 6/6).

## 2. Logic Chain

1. All M2 requirements in `ORIGINAL_REQUEST.md` (R3) and `CONTRACTS.md` (§1, §4, §5, §6) map 1:1 to implemented files under our exclusive write-ownership paths.
2. Checking `JobsBoardClient.tsx` revealed two subtle edge cases when interacting with URL deep-links (`?job=[id]` during `Edit`) and clicking a Deadline Radar dot while a filter hides that job's card; both were fixed minimally inside `JobsBoardClient.tsx` and covered by unit tests.
3. Re-running `tsc --noEmit`, targeted `eslint`, and `vitest run tests/unit/jobs` after the final edit yielded exit code 0 across all checks with zero errors and 29/29 passing tests.

## 3. Caveats

- Per dispatch instructions, `npm run build` and `npm install` were NOT executed while parallel workers are active; full Next.js production build (`npm run build`), full-repo `npm test`, Docker/Podman RLS (`npm run test:rls`), and Playwright E2E (`npm run test:e2e`) remain for the integration phase.
- Unit tests mock `@/lib/supabase/server`, `@/lib/supabase/client`, `@/lib/actions/jobs`, and `node:http` request streams for isolated deterministic testing.

## 4. Conclusion

M2 (`F-05`, `F-06`, `F-14`–`F-22`) is complete, verified against `ORIGINAL_REQUEST.md` and `CONTRACTS.md`, and clean on TypeScript, ESLint, and all 29 unit tests under `tests/unit/jobs`.

## 5. Verification Method

Run the following commands from `/home/gyan/Internship/Seekrs` (without modifying files outside M2):
1. `npx tsc --noEmit` — Expected: exit code 0, 0 diagnostics.
2. `npx eslint "src/app/s/[squadId]/jobs" src/app/api/jobs src/components/jobs src/lib/actions/jobs.ts src/lib/queries/jobs.ts src/lib/ssrf.ts src/lib/job-parser.ts src/lib/deadline-radar.ts tests/unit/jobs` — Expected: exit code 0, 0 lint errors/warnings.
3. `npx vitest run tests/unit/jobs` — Expected: exit code 0, 4 test files passed, 29 tests passed.
4. Invalidation conditions: Any TypeScript error in M2 files, any ESLint error/warning on owned paths, or any failing test in `tests/unit/jobs/`.
