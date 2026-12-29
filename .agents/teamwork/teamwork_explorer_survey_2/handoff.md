# Handoff Report — `teamwork_explorer_survey_2` (Hard Handoff)

> **Summary**: Complete database schema (all 18 tables), RLS + Storage policies, Docker PostgreSQL RLS test shims, 6 atomic PostgreSQL RPCs, SSRF/PDF/Calendar/Stats API security contracts, Zod validator exports, and idempotent seed contracts (`supabase/seed.sql` + `scripts/seed-dev.ts`) are specified in `/home/gyan/Internship/Seekrs/.agents/teamwork/teamwork_explorer_survey_2/analysis.md`.

---

## 1. Observation

1. **Authoritative Requirements (`ORIGINAL_REQUEST.md`)**:
   - Read `/home/gyan/Internship/Seekrs/.agents/teamwork/ORIGINAL_REQUEST.md` lines 1–56.
   - R1 (line 13) mandates 18 tables (`squads`, `squad_members`, `jobs`, `job_pins`, `job_upvotes`, `job_member_statuses`, `mock_proposals`, `mock_slots`, `mock_slot_availability`, `mock_approvals`, `mock_rubrics`, `interview_questions`, `question_progress`, `question_comments`, `profiles`, `resume_comments`, `activity_events`, `external_stats_cache`) with strict RLS, private `resumes` bucket, Zod validation, `CONTRACTS.md`, `src/types/database.ts`, `src/types/domain.ts`, and `src/lib/validators/`.
   - R2 (line 16) mandates `public.is_squad_member(uuid)` (`SECURITY DEFINER`, `STABLE`, `search_path = public`) and atomic RPCs `create_squad_with_owner`, `join_squad_by_invite_code`, and `get_invite_preview`.
   - R3 (line 19) mandates `/api/jobs/parse-url` with DNS SSRF protection (loopback, private, link-local, CGNAT, unspecified, IPv4-mapped IPv6), max 3 redirect hops re-validated, 5s timeout, 1MB cap, OpenGraph + JSON-LD `schema.org/JobPosting`, manual fallback, duplicate opportunity warning, and statuses `Not Applied`..`Rejected`.
   - R4 (line 22) mandates 2–4 UTC mock slots, atomic RPCs `evaluate_and_lock_mock_proposal`, `cast_mock_decision`, `update_mock_slots_and_reset` with `SELECT ... FOR UPDATE`, clean reset on slot edit or decline, RFC-5545 `.ics` download, Google Calendar deep link, and `mock_rubrics`.
   - R5 (line 25) mandates `interview_questions`, per-member `Solved`/`Need Review`/`Bookmark`, and threaded `question_comments`.
   - R6 (line 28) mandates Squad Roster/`profiles`, triple PDF validation (`.pdf`, MIME, 10MB cap, `%PDF-` magic bytes), short-TTL signed URLs, `resume_comments` with section/page anchors and Resolve/Reopen states, and `external_stats_cache` with 6h+ TTL and graceful fallback.
   - Acceptance Criteria (lines 33–39) require `npm run test:rls` inside Docker with `auth.uid()` / `storage.objects` shims proving strict `squad_id` isolation for SELECT/INSERT/UPDATE/DELETE across all 18 tables, `resumes` Storage bucket policies, and atomic RPCs.
   - Follow-up (lines 42–56) requires a one-time idempotent mock data seed via both `scripts/seed-dev.ts` (`npm run seed:dev`) and `supabase/seed.sql`.
2. **Workspace & Environment**:
   - `list_dir` on `/home/gyan/Internship/Seekrs` showed a greenfield directory containing only `.agents/`.
   - Tool check command returned `v22.23.4` (Node), `10.9.9` (npm), `Docker version 29.10.2`, `psql (PostgreSQL) 18.3`.

---

## 2. Logic Chain

1. **Cross-Squad IDOR Prevention at Schema Level (Observation 1 → `analysis.md` §1.1–1.2)**:
   - Checking `public.is_squad_member(squad_id)` in RLS alone does not stop a user who belongs to Squad A from inserting a child row with `(squad_id = Squad A, job_id = <Job in Squad B>)`.
   - Therefore, parent tables (`jobs`, `mock_proposals`, `mock_slots`, `interview_questions`, `question_comments`, `squad_members`) define composite `UNIQUE (id, squad_id)` constraints, and child tables enforce composite `FOREIGN KEY (ref_id, squad_id) REFERENCES parent(id, squad_id) ON DELETE CASCADE`. Nullable links (`linked_job_id`) use `BEFORE INSERT OR UPDATE` triggers to verify `jobs.squad_id = NEW.squad_id`.
2. **Multi-Squad Membership vs. Resume/Stats Isolation (Observation 1 → `analysis.md` §1.2, §2.2, §2.3)**:
   - Users can belong to multiple squads (R2). `profiles` is 1:1 with `auth.users(id)` (populated automatically via `on_auth_user_created` trigger so PostgREST joins work reliably) and RLS restricts `profiles` SELECT to `auth.uid() = id` or users sharing a `squad_id` in `squad_members`.
   - Squad-scoped resume storage uses key format `{squad_id}/{user_id}/{file}.pdf` with `resume_path` metadata on `squad_members` and `squad_id` on `resume_comments` and `external_stats_cache`, guaranteeing strict `squad_id` isolation across `resumes` Storage policies and all 18 tables.
3. **Non-Recursive RLS & Privilege Escalation Prevention (`analysis.md` §2.1–2.2)**:
   - `public.is_squad_member(uuid)` and `public.is_squad_owner(uuid)` are `SECURITY DEFINER`, `STABLE`, `SET search_path = public` to prevent infinite RLS recursion on `squad_members`.
   - Direct `INSERT` on `squad_members` and `mock_approvals`, and direct `UPDATE/DELETE` on `mock_slots` and `activity_events`, are blocked by RLS (`false`) and mediated exclusively through `SECURITY DEFINER` RPCs; triggers block `squad_members.role` self-escalation and direct `mock_proposals.locked_*` tampering.
   - `FORCE ROW LEVEL SECURITY` is intentionally omitted so `postgres`-owned `SECURITY DEFINER` RPCs bypass RLS while `authenticated`/`anon` roles always enforce RLS; Docker tests must switch to `SET LOCAL ROLE authenticated` with `request.jwt.claim.sub`.
4. **Atomic RPC Locking, Deterministic Tie-Breaking & Clean Resets (`analysis.md` §3.1–3.7)**:
   - `evaluate_and_lock_mock_proposal`, `cast_mock_decision`, and `update_mock_slots_and_reset` acquire `SELECT ... FOR UPDATE` on `mock_proposals` to serialize concurrent decisions/edits.
   - Auto-lock occurs iff both `interviewer_id` and `interviewee_id` hold `decision = 'APPROVE'` and at least one slot has both marked `AVAILABLE`. Deterministic winner selection orders matching slots by `starts_at ASC, slot_order ASC, id ASC LIMIT 1`.
   - `cast_mock_decision('DECLINE')` deletes the other participant's stale `APPROVE` row(s) while keeping the decliner's `'DECLINE'` + comment and sets `status = 'CHANGES_REQUESTED'`; `update_mock_slots_and_reset` deletes all `mock_approvals`, `mock_slot_availability`, and `mock_slots` and resets `status = 'PROPOSED'`.
5. **Defense-in-Depth for SSRF, PDF Magic Bytes & Seeding (`analysis.md` §4–5)**:
   - `/api/jobs/parse-url` uses `node:net` bitwise CIDR blocking (covering RFC1918, loopback, link-local, CGNAT `100.64.0.0/10`, unspecified `0.0.0.0/8` & `::`, IPv4-mapped IPv6 `::ffff:0:0/96`, ULA `fc00::/7`), custom `undici` socket `lookup` hook against DNS rebinding TOCTOU, `redirect: 'manual'` with max 3 hops re-validated, 5s `AbortController`, and 1MB streaming byte cap.
   - PDF uploads route through `POST /api/resumes/upload` so `%PDF-` (`0x25 0x50 0x44 0x46 0x2D`) magic bytes are verified server-side before writing to the private `resumes` bucket, and `GET /api/resumes/signed-url` issues 120s-TTL signed URLs.
   - Both `supabase/seed.sql` and `scripts/seed-dev.ts` use fixed deterministic UUIDs, `@seed.seekrs.app` emails, relative `now() + interval ...` timestamps, and `ON CONFLICT` / idempotent admin lookup + real `%PDF-1.4` upload.

---

## 3. Caveats

- Workspace `/home/gyan/Internship/Seekrs` is greenfield; no SQL migrations, TypeScript files, or `package.json` exist yet, so SQL execution and tests could not be run during this read-only Survey phase.
- `supabase/seed.sql` alone populates `storage.objects` metadata for local/SQL-editor parity, but hosted Supabase Storage signed URLs require an actual binary object in the `resumes` bucket — hence `scripts/seed-dev.ts` (`npm run seed:dev`) is required to upload the sample `%PDF-1.4` binary to Storage.
- Peer explorers (`teamwork_explorer_survey_1` and `teamwork_explorer_survey_3`) are running in parallel; exact file paths for `src/lib/` helpers or UI routes should be harmonized during the `CONTRACTS.md` & Scaffold milestone.

---

## 4. Conclusion

The complete backend contract is ready for the `CONTRACTS.md` & Scaffold phase in `/home/gyan/Internship/Seekrs/.agents/teamwork/teamwork_explorer_survey_2/analysis.md`, covering:
1. Exact DDL specification for all **18 tables**, composite cross-squad FKs, triggers, and indexes.
2. Complete **RLS policies** across all 18 tables (`SELECT`/`INSERT`/`UPDATE`/`DELETE`), private `resumes` `storage.objects` policies, and **Docker PostgreSQL RLS shim** (`tests/rls/00_supabase_shim.sql`).
3. Exact signatures and transactional logic for all **6 atomic RPCs** (`create_squad_with_owner`, `get_invite_preview`, `join_squad_by_invite_code`, `evaluate_and_lock_mock_proposal`, `cast_mock_decision`, `update_mock_slots_and_reset`) plus optional `toggle_mock_slot_availability`.
4. Full specifications for **SSRF-protected `/api/jobs/parse-url`**, **triple PDF validation + 120s signed URLs**, **RFC-5545 `.ics` + Google Calendar deep link**, **6h+ `external_stats_cache` + fallback**, **Zod validators in `src/lib/validators/`**, and **idempotent SQL/TS seed contracts**.

---

## 5. Verification Method

Once migrations, validators, API routes, and seed scripts are scaffolded/implemented, independently verify using:
1. **Contract Inspection**: Confirm all 18 tables, composite FKs, RLS policies, and 6 RPCs in `supabase/migrations/*.sql` match `/home/gyan/Internship/Seekrs/.agents/teamwork/teamwork_explorer_survey_2/analysis.md`.
2. **Static & Unit Suite**:
   - `npm run typecheck && npm run lint && npm test && npm run build` (must all exit `0`, with unit tests covering SSRF IPv4/IPv6/CGNAT/redirect/timeout/1MB checks, triple PDF validation + `%PDF-` bytes, RFC-5545 CRLF `.ics` output, 6h stats cache & fallback, and all Zod schemas).
3. **Docker PostgreSQL RLS & Seed Verification**:
   - Run `npm run test:rls` against `postgres:16-alpine` initialized with `tests/rls/00_supabase_shim.sql` + `supabase/migrations/*.sql`, verifying cross-squad isolation (`SELECT`/`INSERT`/`UPDATE`/`DELETE`) across all 18 tables, `storage.objects`, and all 6 RPCs using `SET LOCAL ROLE authenticated`.
   - Apply `supabase/seed.sql` twice consecutively on the Docker Postgres test instance (`psql -f supabase/seed.sql`) and assert exit `0` with unchanged row counts (idempotency).
4. **Invalidation Conditions**: Any table missing `ENABLE ROW LEVEL SECURITY`, any policy allowing cross-squad reads/writes, `FORCE ROW LEVEL SECURITY` breaking `SECURITY DEFINER` RPCs, missing `SET search_path = public`, or missing `%PDF-` server-side byte verification invalidates this contract's security guarantees.
