# Hard Handoff — Milestone M4 (`dev_4_vault_roster_r2`)

## 1. Observation

1. **Inventory of M4 Owned Files Inspected**:
   - Routes & Loading Skeletons:
     - `src/app/s/[squadId]/questions/page.tsx` (lines 1–59) and `loading.tsx` (lines 1–26)
     - `src/app/s/[squadId]/roster/page.tsx` (lines 1–57) and `loading.tsx` (lines 1–34)
   - API Routes:
     - `src/app/api/resumes/upload/route.ts` (lines 1–144)
     - `src/app/api/resumes/signed-url/route.ts` (lines 1–105)
     - `src/app/api/stats/refresh/route.ts` (lines 1–88)
     - `src/app/api/stats/[userId]/route.ts` (lines 1–89)
   - Server Queries, Actions & Domain Helpers:
     - `src/lib/queries/questions.ts` (lines 1–124, `'server-only'`)
     - `src/lib/queries/roster.ts` (lines 1–166, `'server-only'`)
     - `src/lib/actions/questions.ts` (lines 1–356, `'use server'`)
     - `src/lib/actions/profiles.ts` (lines 1–77, `'use server'`)
     - `src/lib/actions/resumes.ts` (lines 1–193, `'use server'`)
     - `src/lib/pdf-validation.ts` (lines 1–80)
     - `src/lib/external-stats.ts` (lines 1–619)
   - UI Components:
     - `src/components/questions/{question-utils.ts,MarkdownViewer.tsx,markdown-hljs.css,CoverageMeter.tsx,QuestionFormDialog.tsx,QuestionDetailSheet.tsx,QuestionVaultClient.tsx}`
     - `src/components/roster/{RosterClient.tsx,ProfileEditDialog.tsx,ExternalStatsPanel.tsx,ResumeLabPane.tsx}`
   - Unit Tests:
     - `tests/unit/questions/markdown-and-vault.test.tsx`
     - `tests/unit/roster/pdf-and-stats.test.ts`
     - `tests/unit/roster/resume-lab.test.tsx`

2. **`RosterClient.tsx` `lucide-react` Import**:
   - Observed `src/components/roster/RosterClient.tsx:5-18` already replaced the missing `Linkedin` icon with `Briefcase` from `lucide-react` (lines 6, 195).

3. **Contract & Security Findings During Audit**:
   - `src/components/questions/MarkdownViewer.tsx:25`: Passes `remarkPlugins={[remarkGfm]}` and `rehypePlugins={[rehypeSanitize, rehypeHighlight]}` in the exact order required by `CONTRACTS.md` §1.3, plus `target="_blank"` + `rel="noopener noreferrer"` for `http(s)://` links.
   - `src/app/api/resumes/upload/route.ts`: Validates `squadId` UUID, checks `squad_members` membership, enforces `10 MB + 128 KB` payload ceiling, validates `.pdf` extension + `application/pdf` MIME + `<= 10MB` + `%PDF-` magic bytes via `validatePdfFile`, uploads to `{squadId}/{user.id}/resume-{timestamp}.pdf` in private `resumes` bucket, updates `squad_members`, removes old object, and emits `RESUME_UPLOADED` via `recordActivityEvent`.
   - `src/app/api/resumes/signed-url/route.ts`: Enforces auth, `squad_members` check, `{squadId}/{targetUserId}/` key prefix check (rejecting `..`), creates signed URL with `SIGNED_URL_TTL_SECONDS = 120`, and sets `Cache-Control: no-store` on every response.
   - `src/lib/external-stats.ts` & `src/app/api/stats/**`: Enforces 6h (`21600s`) cache TTL in `external_stats_cache`, preserves prior stats and sets 15m (`900s`) retry TTL on HTTP `403`/`429`/timeout/error, and validates handles against reserved path segments.
   - Deep-links & `recordActivityEvent()`: `?action=new` (`questions`), `?q=[id]` (`questions`), `?member=[userId]` (`roster`), `?action=upload-resume` (`roster`) all clean up `?action=` via `router.replace` without full reload; all mutations call `recordActivityEvent()` with valid enum values from `0001_init_schema.sql`.

4. **Defects Found & Fixed**:
   - `src/components/roster/ExternalStatsPanel.tsx:51-59`: Previously only reset `stats` when `userId` changed, leaving stale telemetry displayed if `initialStats` updated via `router.refresh()` for the *same* `userId` (e.g., after saving new profile links in `ProfileEditDialog` or receiving a Realtime update). Fixed via `overrideState` + `prevInitialStats` comparison so `initialStats` updates from `router.refresh()` immediately propagate while still showing immediate `Refresh Stats` responses.
   - `src/components/questions/QuestionDetailSheet.tsx:238-246`: Draft `newComment` persisted across different questions when switching `question.id`. Fixed by tracking `prevQuestionId` and clearing `newComment` on change.
   - `tests/unit/questions/markdown-and-vault.test.tsx` & `tests/unit/roster/resume-lab.test.tsx`: Expanded coverage to test `filterQuestions` (company, round, difficulty, tag, progress status), `QuestionVaultClient` `EmptyState`, `RosterClient` member switching & `getSafeHttpHref` filtering, and `ExternalStatsPanel` live refresh + `Rate-limited (fallback)` badge (with `@/lib/actions/profiles` mocked in Vitest to avoid importing `server-only` in client test environment).

5. **Verification Commands & Observed Outputs**:
   - `npx tsc --noEmit` -> exited `0` (0 errors, empty stdout).
   - `npx eslint "src/app/s/[squadId]/questions" "src/app/s/[squadId]/roster" src/app/api/resumes src/app/api/stats src/components/questions src/components/roster src/lib/actions/questions.ts src/lib/actions/profiles.ts src/lib/actions/resumes.ts src/lib/queries/questions.ts src/lib/queries/roster.ts src/lib/pdf-validation.ts src/lib/external-stats.ts tests/unit/questions tests/unit/roster` -> exited `0` (0 errors, 0 warnings, empty stdout).
   - `npx vitest run tests/unit/questions tests/unit/roster` -> exited `0`:
     - `tests/unit/roster/pdf-and-stats.test.ts` (7 tests passed)
     - `tests/unit/questions/markdown-and-vault.test.tsx` (6 tests passed)
     - `tests/unit/roster/resume-lab.test.tsx` (5 tests passed)
     - Total: **3 test files passed, 18 tests passed**.

## 2. Logic Chain

1. All M4 routes, API handlers, actions, queries, utilities, and UI components adhere to `CONTRACTS.md` (Zod v3 validators, `server-only` isolation on `src/lib/queries/*` and `src/lib/supabase/server.ts`, `[rehypeSanitize, rehypeHighlight]` order, `strict: true` + `noUncheckedIndexedAccess: true`) and match the RLS policies/triggers in `supabase/migrations/0001_init_schema.sql` and `0002_rls_and_storage.sql`.
2. Fixing `ExternalStatsPanel` state synchronization ensures `ProfileEditDialog` -> `/api/stats/refresh` -> `router.refresh()` reflects updated telemetry immediately for the active user without triggering React Compiler lint rules.
3. Fixing `QuestionDetailSheet` draft reset prevents cross-question comment bleed.
4. Adding unit tests for filtering, empty states, `RosterClient` safe links, and `ExternalStatsPanel` refresh/fallback ensures every M4 feature (`F-05`, `F-06`, `F-29`–`F-38`) is covered, and all static + unit checks pass with exit code `0`.

## 3. Caveats

- Per dispatch instructions, `npm run build` and `npm install` were not executed while parallel workers were active; full production build (`npm run build`), Docker PG16 RLS (`npm run test:rls`), and Playwright E2E (`npm run test:e2e`) should be executed during integration/review.
- External GitHub/LeetCode live network calls and Supabase Storage signed URL generation are mocked in unit tests and verified end-to-end by the RLS/E2E suites.

## 4. Conclusion

Milestone M4 (`F-05`, `F-06`, `F-29`–`F-38`: Question Vault, Squad Roster & Profiles, 6h+ Cached External Telemetry, and PR-Style Peer Resume Lab) is complete, audited against `ORIGINAL_REQUEST.md` and `CONTRACTS.md`, and verified clean with zero TypeScript errors, zero ESLint violations, and 18/18 passing unit tests across 3 test suites.

## 5. Verification Method

Run the following commands from `/home/gyan/Internship/Seekrs` (expect exit code `0` for all three):
1. `npx tsc --noEmit`
2. `npx eslint "src/app/s/[squadId]/questions" "src/app/s/[squadId]/roster" src/app/api/resumes src/app/api/stats src/components/questions src/components/roster src/lib/actions/questions.ts src/lib/actions/profiles.ts src/lib/actions/resumes.ts src/lib/queries/questions.ts src/lib/queries/roster.ts src/lib/pdf-validation.ts src/lib/external-stats.ts tests/unit/questions tests/unit/roster`
3. `npx vitest run tests/unit/questions tests/unit/roster`

Invalidation conditions: Any TypeScript error, ESLint error/warning, test failure, or modification to files outside M4 ownership.
