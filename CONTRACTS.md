# CONTRACTS.md — Seekrs Authoritative Shared Contracts

> All parallel developers (`Dev 1`–`Dev 4`) and the E2E track MUST adhere strictly to these contracts. Do not alter files owned by Scaffold without orchestrator coordination.

---

## 1. Toolchain & Security Conventions

1. **Zod Version (`zod@^3.25.76`)**:
   - Use Zod v3 APIs exclusively (`z.record(schema)` or `z.record(z.string(), schema)`, `error.issues` or `error.flatten()`). Do NOT import `zod/v4`.
2. **Server-Only Boundaries**:
   - `src/lib/supabase/server.ts` and `src/lib/supabase/admin.ts` MUST keep `import 'server-only'`.
   - `SUPABASE_SERVICE_ROLE_KEY` MUST NEVER be referenced in client components or `NEXT_PUBLIC_*` env vars.
   - Do not import `src/lib/supabase/admin.ts` in normal user-facing routes/actions unless explicitly performing verified privileged operations (prefer user-scoped SSR client + RLS + `SECURITY DEFINER` RPCs).
3. **Markdown XSS Safety (`[rehypeSanitize, rehypeHighlight]`)**:
   - Always pass rehype plugins in exact order:
     `rehypePlugins={[rehypeSanitize, rehypeHighlight]}`
     so raw HTML / event handlers / `javascript:` URIs are stripped BEFORE `rehype-highlight` injects `hljs-*` class tokens.
4. **TypeScript**:
   - `strict: true` and `noUncheckedIndexedAccess: true` are enabled. Always narrow array/object indexing (`items[0]` may be `undefined`).

---

## 2. Database Schema Summary (18 Tables)

All tables live in `public`, have `ENABLE ROW LEVEL SECURITY`, and isolate squad data by `squad_id`:

| # | Table | Primary Purpose | Squad Isolation |
|---|---|---|---|
| 1 | `profiles` | 1:1 user metadata (`display_name`, `bio`, `target_roles`, `graduation_window`, `timezone`, links) | Self OR co-member of shared squad |
| 2 | `squads` | Squad workspace (`name`, `target_season`, `role_focus`, `invite_code`, `created_by`) | `is_squad_member(id)` |
| 3 | `squad_members` | Membership (`squad_id`, `user_id`, `role`, `resume_path`, `resume_file_name`, `resume_size_bytes`, `resume_updated_at`) | `is_squad_member(squad_id)` (insert via RPC only; `role` protected by trigger) |
| 4 | `jobs` | Shared opportunities (`company`, `title`, `url`, `normalized_url`, `location`, `work_mode`, `compensation`, `deadline_at`, `notes`, `tags`) | `is_squad_member(squad_id)` |
| 5 | `job_pins` | Pinned priorities (`job_id`, `pinned_by`, `pin_order`) | `is_squad_member(squad_id)` + composite FK `(job_id, squad_id)` |
| 6 | `job_upvotes` | Per-user job upvote (`job_id`, `user_id`) | `is_squad_member(squad_id)` + composite FK `(job_id, squad_id)` |
| 7 | `job_member_statuses` | Per-member pipeline status (`Not Applied`, `Applied`, `OA`, `Interview`, `Offer`, `Rejected`) | `is_squad_member(squad_id)` + composite FK `(job_id, squad_id)` |
| 8 | `mock_proposals` | Mock interview sessions (`title`, `focus_topic`, `custom_topic`, `linked_job_id`, `interviewer_id`, `interviewee_id`, `observer_ids`, `duration_minutes`, `meeting_link`, `status`, `locked_slot_id`, `locked_at`, `version`) | `is_squad_member(squad_id)` + trigger guarding `status`/`locked_*`/`linked_job_id` |
| 9 | `mock_slots` | 2–4 proposed UTC slots (`slot_order`, `starts_at`, `ends_at`) | `is_squad_member(squad_id)` + edits via RPC |
| 10 | `mock_slot_availability` | Participant slot availability (`AVAILABLE` / `UNAVAILABLE`) | `is_squad_member(squad_id)` |
| 11 | `mock_approvals` | Explicit decisions (`APPROVE` / `DECLINE`, `comment`) | `is_squad_member(squad_id)` (mutations via `cast_mock_decision` / `update_mock_slots_and_reset` RPCs only) |
| 12 | `mock_rubrics` | Post-mock feedback (`problem_solving_score`, `communication_score`, `code_quality_score`, `technical_depth_score`, `overall_recommendation`, `strengths`, `areas_to_improve`, `notes`) | `is_squad_member(squad_id)` |
| 13 | `interview_questions` | Question vault (`title`, `prompt_markdown`, `company`, `linked_job_id`, `round_type`, `difficulty`, `tags`, `solution_markdown`, `asked_at`) | `is_squad_member(squad_id)` + trigger guarding `linked_job_id` |
| 14 | `question_progress` | Per-member progress (`UNSEEN`, `SOLVED`, `NEED_REVIEW`, `is_bookmarked`) | `is_squad_member(squad_id)` |
| 15 | `question_comments` | Threaded question comments (`parent_comment_id`, `body`) | `is_squad_member(squad_id)` + trigger guarding `parent_comment_id` |
| 16 | `resume_comments` | PR-style anchored resume comments (`target_user_id`, `anchor_section`, `page_number`, `body`, `status`, `resolved_by`, `resolved_at`) | `is_squad_member(squad_id)` + trigger preventing non-author body edits |
| 17 | `activity_events` | Immutable squad pulse log (`event_type`, `entity_type`, `entity_id`, `metadata`) | `is_squad_member(squad_id)` (SELECT & INSERT only) |
| 18 | `external_stats_cache` | 6h+ TTL GitHub/LeetCode cache (`provider`, `username`, `stats`, `fetch_status`, `expires_at`) | `is_squad_member(squad_id)` |

---

## 3. Security Helpers, Storage & Atomic RPC Signatures

### Helpers (`supabase/migrations/0002_rls_and_storage.sql`)
- `public.is_squad_member(p_squad_id uuid) RETURNS boolean` (`STABLE SECURITY DEFINER SET search_path = public`)
- `public.is_squad_owner(p_squad_id uuid) RETURNS boolean` (`STABLE SECURITY DEFINER SET search_path = public`)
- `public.try_parse_uuid(p_text text) RETURNS uuid` (`IMMUTABLE`)

### Private Storage Bucket (`resumes`)
- Bucket: `id = 'resumes'`, `public = false`, `file_size_limit = 10485760`, `allowed_mime_types = ARRAY['application/pdf']`.
- Canonical object key: `{squad_id}/{user_id}/{filename}.pdf` (2 folder segments; enforced by `storage.objects` RLS policies).

### Atomic RPCs (`supabase/migrations/0003_rpcs.sql`)
1. `public.create_squad_with_owner(p_name text, p_target_season text DEFAULT '', p_role_focus text DEFAULT '') RETURNS public.squads` *(authenticated)*
2. `public.get_invite_preview(p_invite_code text) RETURNS TABLE (squad_id uuid, name text, target_season text, role_focus text, member_count bigint)` *(anon, authenticated — returns ONLY non-sensitive metadata)*
3. `public.join_squad_by_invite_code(p_invite_code text) RETURNS public.squads` *(authenticated)*
4. `public.evaluate_and_lock_mock_proposal(p_proposal_id uuid) RETURNS public.mock_proposals` *(authenticated — `SELECT ... FOR UPDATE`, deterministic `starts_at ASC, slot_order ASC, id ASC` tie-break)*
5. `public.cast_mock_decision(p_proposal_id uuid, p_decision text, p_comment text DEFAULT NULL) RETURNS public.mock_proposals` *(authenticated — `'APPROVE' | 'DECLINE'`, decline clears prior approvals and sets `CHANGES_REQUESTED`, approve triggers `evaluate_and_lock_mock_proposal`)*
6. `public.update_mock_slots_and_reset(p_proposal_id uuid, p_slots jsonb) RETURNS public.mock_proposals` *(authenticated — replaces 2–4 slots, clears `mock_approvals` & `mock_slot_availability`, resets status to `'PROPOSED'`, increments `version`, logs `MOCK_SLOTS_RESET`)*
7. `public.toggle_mock_slot_availability(p_slot_id uuid, p_status text) RETURNS public.mock_slot_availability` *(authenticated — upserts `'AVAILABLE' | 'UNAVAILABLE'` while proposal is `PROPOSED` or `CHANGES_REQUESTED`)*

---

## 4. Canonical Route Map

| Route | Auth | Owner | Notes / Query Params |
|---|---|---|---|
| `/` | Optional | Dev 1 | Authed w/ >=1 squad -> `/s/[lastSquadId]/jobs`; 0 squads -> onboarding; unauthed -> landing |
| `/login` | Public | Dev 1 | Google OAuth, GitHub OAuth, Magic Link (`?next=` preserved) |
| `/auth/callback` | Public | Dev 1 | Code exchange; validates relative `next` path against open redirect |
| `/join/[code]` | Public/Authed | Dev 1 | Calls `get_invite_preview(code)` + 1-click join or sign-in redirect |
| `/squads/new` | Authed | Dev 1 | Create squad -> `/s/[squadId]/jobs` |
| `/s/[squadId]` | Squad Member | Dev 1 | Redirects to `/s/[squadId]/jobs` |
| `/s/[squadId]/jobs` | Squad Member | Dev 2 | `?action=new` opens Add Job modal; `?job=[id]` opens detail |
| `/s/[squadId]/mocks` | Squad Member | Dev 3 | `?action=new` opens Propose Mock modal; `?mock=[id]` highlights/opens mock |
| `/s/[squadId]/questions` | Squad Member | Dev 4 | `?action=new` opens Add Question modal; `?q=[id]` opens question |
| `/s/[squadId]/roster` | Squad Member | Dev 4 | `?member=[userId]` selects member; `?action=upload-resume` opens upload |
| `/s/[squadId]/settings` | Squad Member | Dev 1 | Squad metadata, invite link copy/regenerate, member list |

---

## 5. API Route Envelopes

- **`GET /api/health`** *(Scaffold)*
  - `200 OK`: `{ ok: true, timestamp: string }`
- **`POST /api/jobs/parse-url`** *(Dev 2)*
  - Request: `{ url: string }` (`parseJobUrlRequestSchema`)
  - SSRF/Invalid URL -> `400`: `{ ok: false, code: 'INVALID_URL' | 'SSRF_BLOCKED', fallbackRequired: true, message: string, data: null }`
  - Upstream failure/timeout/>1MB/redirect-limit -> `200`: `{ ok: false, code: 'TOO_MANY_REDIRECTS' | 'TIMEOUT' | 'BODY_TOO_LARGE' | 'FETCH_FAILED', fallbackRequired: true, message: string, data: { url: string, normalizedUrl: string | null } }`
  - Success -> `200`: `{ ok: true, code: 'PARSED', fallbackRequired: false, data: { url: string, normalizedUrl: string, company?: string, title?: string, location?: string, workMode?: WorkMode, compensation?: string, deadlineAt?: string, notes?: string } }`
- **`GET /api/mocks/[proposalId]/ics`** *(Dev 3)*
  - Auth + squad member + `status IN ('LOCKED', 'COMPLETED')`
  - `200 OK`: `Content-Type: text/calendar; charset=utf-8`, `Content-Disposition: attachment; filename="seekrs-mock-<proposalId>.ics"`, strict `\r\n` CRLF RFC-5545 body.
- **`POST /api/resumes/upload`** *(Dev 4)*
  - `multipart/form-data`: `squadId` (UUID), `file` (PDF passing extension + MIME + <=10MB + `%PDF-` magic bytes)
  - `200 OK`: `{ ok: true, resumePath: string, resumeFileName: string, resumeSizeBytes: number, resumeUpdatedAt: string }`
- **`GET /api/resumes/signed-url?squadId=...&targetUserId=...`** *(Dev 4)*
  - Auth + squad membership verified; `Cache-Control: no-store`
  - `200 OK`: `{ ok: true, signedUrl: string, fileName: string, sizeBytes: number, updatedAt: string, expiresInSeconds: 120 }`
- **`POST /api/stats/refresh`** *(Dev 4)* & **`GET /api/stats/[userId]?squadId=...`** *(Dev 4)*
  - Request (`POST`): `{ squadId: string, userId: string, force?: boolean }` (`refreshStatsSchema`)
  - `200 OK`: `{ ok: true, cached: boolean, stale: boolean, providers: { github?: ExternalStatsEntry, leetcode?: ExternalStatsEntry } }`

---

## 6. Cross-Module Integration Contracts

### 6.1 URL `?action=` & Deep-Link Contracts (`Dev 1` CommandPalette <-> `Dev 2/3/4`)
`CommandPalette` navigates cleanly via URL query parameters without importing any feature module:
- Post Job: `/s/[squadId]/jobs?action=new`
- Propose Mock: `/s/[squadId]/mocks?action=new`
- Add Question: `/s/[squadId]/questions?action=new`
- Upload Resume: `/s/[squadId]/roster?action=upload-resume`

Each feature page inspects `action` on mount, opens the corresponding dialog/drawer, and removes `?action=` via `router.replace` without full-page reload.

### 6.2 `recordActivityEvent()` (`src/lib/activity.ts`)
All mutations call `recordActivityEvent(supabase, input)`:
```ts
await recordActivityEvent(supabase, {
  squadId,
  actorId: user.id,
  eventType: 'JOB_POSTED', // strictly typed ActivityEventType
  entityType: 'job',       // 'squad' | 'job' | 'mock_proposal' | 'interview_question' | 'resume'
  entityId: job.id,
  metadata: { company: job.company, title: job.title, targetPath: `/s/${squadId}/jobs?job=${job.id}` },
});
```
`SquadPulseDrawer` (`Dev 1`) subscribes to `activity_events` via Supabase Realtime `postgres_changes` and uses `metadata.targetPath` (or derives from `entity_type` + `entity_id`) for one-click navigation.

### 6.3 Linked Job Selector (`Dev 3` & `Dev 4`)
`Dev 3` and `Dev 4` query `public.jobs` (`select('id, company, title, work_mode').eq('squad_id', squadId)`) directly using `src/lib/supabase/server.ts` or `client.ts` and `src/types/database.ts`. Never import from `src/lib/queries/jobs.ts`.

---

## 7. Authoritative Zod Validators (`src/lib/validators/`)

- `common.ts`: `uuidSchema`, `safeHttpUrlSchema`, `optionalSafeHttpUrlSchema`, `normalizeJobUrl`, `tagsSchema`
- `squad.ts`: `inviteCodeSchema`, `createSquadSchema`, `joinSquadSchema`, `updateSquadSchema`
- `job.ts`: `WORK_MODES`, `JOB_STATUSES`, `workModeSchema`, `jobStatusSchema`, `parseJobUrlRequestSchema`, `createJobSchema`, `updateJobSchema`, `updateJobStatusSchema`, `toggleJobPinSchema`
- `mock.ts`: `MOCK_TOPICS`, `MOCK_DURATIONS`, `MOCK_DECISIONS`, `MOCK_AVAILABILITY`, `MOCK_RECOMMENDATIONS`, `mockSlotInputSchema`, `createMockProposalSchema`, `updateMockSlotsSchema`, `toggleMockAvailabilitySchema`, `castMockDecisionSchema`, `createMockRubricSchema`
- `question.ts`: `ROUND_TYPES`, `DIFFICULTIES`, `QUESTION_PROGRESS_STATUSES`, `createQuestionSchema`, `updateQuestionSchema`, `upsertQuestionProgressSchema`, `createQuestionCommentSchema`
- `profile.ts`: `updateProfileSchema`, `resumeFileMetaSchema`, `createResumeCommentSchema`, `updateResumeCommentSchema`, `refreshStatsSchema`
- `pdf.ts`: `MAX_RESUME_BYTES`, `PDF_MAGIC_BYTES`, `hasPdfMagicBytes`, `sanitizePdfFileName`, `validatePdfFileMeta`, `validatePdfUpload`
