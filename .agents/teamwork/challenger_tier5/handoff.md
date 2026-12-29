# Hard Handoff — Phase 3 Tier 5 Adversarial Coverage Hardening & Empirical Verification (`challenger_tier5`)

**Verdict**: `NO_REMAINING_GAPS` (0 confirmed bugs in `src/` or `supabase/`; all identified white-box route/edge-case test gaps closed and empirically verified)

---

## 1. Observation

### 1.1 White-Box Code & Test Gap Audit
Audited `src/` (153 files), `supabase/migrations/` (`0001`–`0004`), `supabase/seed.sql`, `scripts/seed-dev.ts`, `tests/unit/` (18 baseline files), `tests/rls/rls.test.ts`, and `tests/e2e/`:

1. **SSRF (`src/lib/ssrf.ts`, `src/app/api/jobs/parse-url/route.ts`)**:
   - `src/lib/ssrf.ts` blocks IPv4 private/loopback/link-local/CGNAT/unspecified CIDRs (`BLOCKED_IPV4_CIDRS` lines 109–124), IPv6 loopback/unspecified/IPv4-mapped/ULA/link-local/multicast/NAT64 (`BLOCKED_IPV6_CIDRS` lines 202–214 + explicit lower-32-bit `IPV4_MAPPED_PREFIX` check lines 247–252), non-80/443 ports (line 315), embedded credentials (line 307), all IP/octal/hex/decimal literals before DNS (line 335), and mixed `[public, private]` DNS sets (lines 632–640 + `createPinnedLookup` lines 399–404).
   - **Coverage gap identified**: `tests/unit/jobs/ssrf.test.ts` did not test `POST /api/jobs/parse-url` directly, multi-hop redirects hitting private IPs/DNS on hop 2/3, CGNAT/unspecified/IPv4-mapped IPv6 URL literals in `validatePublicHttpUrl`, octal/short/hex IPv4 URL forms, `:8080`/`:22` ports, single-sided credentials (`user@` / `:pass@`), or 3xx responses missing `Location`.

2. **Open Redirect (`src/app/auth/safe-redirect.ts`, `src/app/auth/callback/route.ts`, `src/middleware.ts`, `src/lib/utils.ts`)**:
   - `sanitizeAuthRedirectPath` (`src/app/auth/safe-redirect.ts:10–51`) rejects external URLs, `//`, `/\`, `\`, ASCII control characters (`[\u0000-\u001F\u007F]`), decoded `/%2f/`, `/%5c`, and dot-segment slash smuggling (`new URL('/a/%2e%2e//evil.com', 'http://seekrs.local').pathname` -> `'//evil.com'` caught at line 43).
   - `resolveRequestOrigin` (`src/app/auth/safe-redirect.ts:90–159`) inspects the rightmost `X-Forwarded-Host` entry against an allowlist (`request.nextUrl.host`, loopback dev aliases, `NEXT_PUBLIC_APP_URL`).
   - **Coverage gap identified**: `tests/unit/squads/redirect-and-actions.test.ts` did not invoke `GET /auth/callback` (`src/app/auth/callback/route.ts`) directly or probe dot-segment slash smuggling (`/.//evil.com`, `/a/%2e%2e//evil.com`, `/%2fevil.com`, `/%09/evil.com`, `/%00/evil.com`).

3. **Triple PDF Validation & Resume/Stats Routes (`src/lib/pdf-validation.ts`, `src/lib/validators/pdf.ts`, `src/app/api/resumes/upload/route.ts`, `src/app/api/resumes/signed-url/route.ts`, `src/app/api/stats/`)**:
   - `validatePdfFile` (`src/lib/pdf-validation.ts:41–79`) checks safe `.pdf` filename (no `/`, `\`, `..`, `\0`), `type === 'application/pdf'`, `0 < size <= 10MB` on both declared metadata and actual `arrayBuffer()` byteLength, and `%PDF-` magic bytes (`[0x25, 0x50, 0x44, 0x46, 0x2d]`).
   - `/api/resumes/upload/route.ts` enforces auth (`401`), `content-length` envelope cap (`413`), squad membership (`403`), PDF validation (`400`), rolls back the newly uploaded storage object if `squad_members` update fails (`500`, lines 107–113), and deletes `previousPath` only after DB metadata succeeds (lines 115–117).
   - `/api/resumes/signed-url/route.ts` enforces auth (`401`), squad membership (`403`), `{squadId}/{targetUserId}/` key prefix & no-`..` check (`403`, lines 64–73), 120s TTL, and `Cache-Control: no-store`.
   - **Coverage gap identified**: `tests/unit/roster/pdf-and-stats.test.ts` had no route-level unit tests for `/api/resumes/upload`, `/api/resumes/signed-url`, `/api/stats/refresh`, or `/api/stats/[userId]`, and did not probe PNG/ELF/partial-header spoofing or `file.size` mismatch.

4. **Atomic Mock Scheduler & RFC-5545 `.ics` (`supabase/migrations/0003_rpcs.sql`, `src/lib/ics.ts`, `src/lib/actions/mocks.ts`)**:
   - `0003_rpcs.sql` serializes mutations via `SELECT ... FOR UPDATE`, enforces `starts_at ASC, slot_order ASC, id ASC` deterministic tie-breaking, deletes stale approvals on `DECLINE` (`WHERE user_id <> v_uid`), clears both `mock_approvals` and `mock_slot_availability` on `update_mock_slots_and_reset`, and restricts decisions to required participants (`interviewer_id`, `interviewee_id`).
   - `src/lib/ics.ts` enforces `\r\n` CRLF, RFC-5545 escaping (`\\`, `\n`, `\;`, `\,`), 75-octet UTF-8 code-point-safe folding (`foldIcsLine` lines 46–75), and rejects control chars / embedded credentials in `URL:`.
   - **Coverage gap identified**: `tests/rls/rls.test.ts` did not test observer RPC denial, cross-squad RPC denial, decline-then-approve flip without premature lock, or full `mock_slot_availability` cleanup after `update_mock_slots_and_reset`; `ics.test.ts` did not explicitly test UTF-8 emoji/CJK straddling octet 73–76 or credential URL omission.

5. **Markdown XSS (`src/components/questions/MarkdownViewer.tsx`)**:
   - Uses `react-markdown` (no `rehype-raw`) + `remarkPlugins={[remarkGfm]}` + `rehypePlugins={[rehypeSanitize, rehypeHighlight]}` per `CONTRACTS.md` §1.3.
   - **Coverage gap identified**: `markdown-and-vault.test.tsx` tested `<script>`, `<img onerror>`, and `[Evil](javascript:alert(1))`, but did not test `<svg onload>`, `<iframe>`, `<details ontoggle>`, `JAVASCRIPT:`, `data:`, `vbscript:`, or HTML-entity-encoded `&#106;avascript:`.

6. **Seed & Production Safety (`src/`, `supabase/seed.sql`, `scripts/seed-dev.ts`, `.next/static/`)**:
   - `grep` across `src/` for `11111111-1111`, `seed.seekrs.app`, `BYPASS`, `PLAYWRIGHT`, `service_role`, `dangerouslySetInnerHTML`: 0 fake prod data matches and 0 test bypasses (only `JoinByCodeForm.tsx:75` uses `placeholder="SEEKRS26"` as an input placeholder).
   - `createAdminClient` and `SUPABASE_SERVICE_ROLE_KEY` appear exclusively in `src/lib/supabase/admin.ts` (which has `import 'server-only'`).
   - `scripts/fixtures/seed-resume.pdf` is `685` bytes starting with `%PDF-1.4`, matching `supabase/seed.sql:133`.
   - `scripts/seed-dev.ts` loads `.env.local` then `.env`, uses idempotent upserts + `{ onConflict: 'id', ignoreDuplicates: true }` on `mock_proposals` + `.is('locked_slot_id', null)` guards before locking/completing mocks #2 and #3. (Not executed against `.env.local` hosted Supabase per constraint.)

### 1.2 Adversarial Additions & Empirical Results
Added 5 adversarial unit test files and 1 PG16 RLS/RPC adversarial test (zero existing tests weakened, zero `src/` production files altered):
- `/home/gyan/Internship/Seekrs/tests/unit/jobs/adversarial-ssrf-and-route.test.ts` (9 tests)
- `/home/gyan/Internship/Seekrs/tests/unit/squads/adversarial-callback-redirect.test.ts` (4 tests)
- `/home/gyan/Internship/Seekrs/tests/unit/roster/adversarial-resume-and-stats-routes.test.ts` (8 tests; uses `// @vitest-environment node` for native `Request`/`FormData`/`File` handling)
- `/home/gyan/Internship/Seekrs/tests/unit/mocks/adversarial-ics.test.ts` (3 tests)
- `/home/gyan/Internship/Seekrs/tests/unit/questions/adversarial-markdown-xss.test.tsx` (1 test)
- `/home/gyan/Internship/Seekrs/tests/rls/rls.test.ts` (+1 test in `Atomic PostgreSQL RPCs`)

**Empirical Execution Outputs (after final edit)**:
1. `supabase/seed.sql` double-run idempotency on Podman `docker.io/library/postgres:16-alpine` (with `tests/rls/00_supabase_shim.sql` + `supabase/migrations/0001`–`0004`):
   - `RUN1`: `{"profiles":5,"squads":1,"squad_members":5,"jobs":11,"job_pins":3,"job_upvotes":10,"job_member_statuses":11,"mock_proposals":3,"mock_slots":7,"mock_slot_availability":10,"mock_approvals":5,"mock_rubrics":1,"interview_questions":7,"question_progress":8,"question_comments":3,"resume_comments":4,"activity_events":16,"external_stats_cache":7,"storage_objects":1}`
   - `RUN2`: identical (`SEED_IDEMPOTENT_OK`), exit `0`.
2. Consecutive full verification (`npm run typecheck && npm run lint && npm test && npm run test:rls && npm run build && (grep -rnE "SUPABASE_SERVICE_ROLE_KEY|service_role|createAdminClient" .next/static/ && exit 1 || echo "SECRET_SCAN_CLEAN")`):
   - `npm run typecheck` (`tsc --noEmit`): exit `0`
   - `npm run lint` (`eslint .`): exit `0` (0 errors, 0 warnings)
   - `npm test` (`vitest run`): **`23 passed (23)` test files, `137 passed (137)` tests** in `18.98s`
   - `npm run test:rls` (`node scripts/test-rls.mjs` on Podman `postgres:16-alpine`): **`1 passed (1)` test file, `13 passed (13)` tests** in `1.60s`
   - `npm run build` (`next build`, Next.js 16.5.3 Turbopack): exit `0`
   - `.next/static/` secret scan: **`SECRET_SCAN_CLEAN`** (0 matches)

---

## 2. Logic Chain

1. Static white-box inspection across `src/`, `supabase/migrations/`, `supabase/seed.sql`, and `scripts/seed-dev.ts` confirmed all 6 security/correctness boundaries enforce their contracts in implementation, while revealing unit/RLS test gaps around Next.js API route handlers (`POST /api/jobs/parse-url`, `GET /auth/callback`, `POST /api/resumes/upload`, `GET /api/resumes/signed-url`, `/api/stats/*`), multi-hop SSRF hops, dot-segment redirect smuggling, UTF-8 `.ics` fold boundaries, `<svg>`/`<iframe>`/entity-URI Markdown XSS vectors, and observer/decline-flip mock RPC behaviors.
2. Adding targeted adversarial tests in `tests/unit/` and `tests/rls/` executed those previously unprobed paths empirically against both Node/React/Vitest and real PostgreSQL 16 (Podman).
3. An initial jsdom `FormData`/`Blob` limitation (`TypeError: Vitest cannot read the bytes of a jsdom Blob`) in `adversarial-resume-and-stats-routes.test.ts` was resolved cleanly by setting `// @vitest-environment node` so `Request.formData()` uses Node's native `File`/`FormData` implementation.
4. Every adversarial test, typecheck, lint check, PG16 RLS test, production `next build`, `.next/static/` secret scan, and double-run `supabase/seed.sql` check passed with exit code `0`, yielding 0 confirmed defects in `src/` or `supabase/` and `NO_REMAINING_GAPS`.

---

## 3. Caveats

- **Hosted `scripts/seed-dev.ts` runtime**: Per safety constraints, `scripts/seed-dev.ts` was NOT executed against `.env.local` hosted Supabase; it was verified statically (`typecheck`, `lint`, SQL parity with `supabase/seed.sql`, `scripts/fixtures/seed-resume.pdf` header/size check) while `supabase/seed.sql` was executed idempotently twice in a row on Podman PG16.
- **Playwright E2E (`npm run test:e2e`)**: Not re-run in this audit because `src/` and `tests/e2e/` were unmodified (last verified `82 passed, 2 skipped, 0 failed` by `worker_integration`).
- **Non-blocking hardening notes (no defect)**:
  1. `src/lib/ssrf.ts:202–214` does not list deprecated 6to4 (`2002::/16`) or Teredo (`2001::/32`) prefixes in `BLOCKED_IPV6_CIDRS` (not required by spec; all loopback/private/link-local/CGNAT/unspecified/IPv4-mapped IPv6/NAT64 ranges are blocked).
  2. `src/lib/validators/pdf.ts:14–27` (`sanitizePdfFileName`) accepts `".pdf"` (4 chars) whereas `src/lib/validators/profile.ts:46` (`resumeFileMetaSchema`) requires `.min(5)`; `/api/resumes/upload` writes objects to a generated key `${squadId}/${user.id}/resume-${Date.now()}.pdf`, so there is no security or storage-key impact.

---

## 4. Conclusion

**Verdict: `NO_REMAINING_GAPS`**. No exploitable bugs or security bypasses were found in `src/` or `supabase/migrations/`. All white-box coverage gaps across SSRF/URL parsing, open-redirect `/auth/callback`, triple PDF validation & resume/stats routes, atomic mock RPCs & RFC-5545 `.ics` UTF-8 folding, Markdown XSS, and seed/production safety are now covered by executable adversarial tests and empirically verified green.

---

## 5. Verification Method

Run from `/home/gyan/Internship/Seekrs`:
```bash
npm run typecheck && npm run lint && npm test && npm run test:rls && npm run build && (grep -rnE "SUPABASE_SERVICE_ROLE_KEY|service_role|createAdminClient" .next/static/ && exit 1 || echo "SECRET_SCAN_CLEAN")
```
Expected results:
- `typecheck`: exit `0`
- `lint`: exit `0`
- `test`: `23 passed (23)` files, `137 passed (137)` tests
- `test:rls`: `1 passed (1)` file, `13 passed (13)` tests on `postgres:16-alpine`
- `build`: exit `0`
- Secret scan: `SECRET_SCAN_CLEAN`

Files added/updated by `challenger_tier5`:
- `/home/gyan/Internship/Seekrs/tests/unit/jobs/adversarial-ssrf-and-route.test.ts`
- `/home/gyan/Internship/Seekrs/tests/unit/squads/adversarial-callback-redirect.test.ts`
- `/home/gyan/Internship/Seekrs/tests/unit/roster/adversarial-resume-and-stats-routes.test.ts`
- `/home/gyan/Internship/Seekrs/tests/unit/mocks/adversarial-ics.test.ts`
- `/home/gyan/Internship/Seekrs/tests/unit/questions/adversarial-markdown-xss.test.tsx`
- `/home/gyan/Internship/Seekrs/tests/rls/rls.test.ts`
