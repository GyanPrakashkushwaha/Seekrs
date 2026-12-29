# PROJECT.md — Seekrs ("Multiplayer Job & Internship War Room")

## 1. Architecture

Seekrs is a real-time collaborative "Mission Control" web application for small squads (4–5 peers) applying to jobs and internships together. Built on **Next.js 16 (App Router, TypeScript `strict: true`)**, **Tailwind CSS v4**, **shadcn/ui**, and **Lucide Icons**, backed by **Supabase** (Auth, PostgreSQL with Row-Level Security, Realtime + Presence, and private Storage).

### Core Architectural Layers
1. **Database & Security Boundary (`supabase/migrations/`)**:
   - 18 PostgreSQL tables strictly isolated by `squad_id` via `public.is_squad_member(uuid)` (`SECURITY DEFINER`, `STABLE`, `search_path = public`).
   - Composite foreign keys `(id, squad_id)` prevent cross-squad IDOR links at the relational engine level; database triggers guard `linked_job_id`, `parent_comment_id`, `squad_members.role`, and `mock_proposals` state transitions.
   - Atomic `SECURITY DEFINER` RPCs (`create_squad_with_owner`, `get_invite_preview`, `join_squad_by_invite_code`, `evaluate_and_lock_mock_proposal`, `cast_mock_decision`, `update_mock_slots_and_reset`, `toggle_mock_slot_availability`) serialize concurrent decisions using `SELECT ... FOR UPDATE`.
   - Private `resumes` Storage bucket enforcing `{squad_id}/{user_id}/{filename}.pdf` object-key RLS and short-TTL (120s) signed URLs.
2. **Server / Client Boundary (`src/lib/`)**:
   - `src/lib/supabase/server.ts` and `src/lib/supabase/admin.ts` enforce `import 'server-only'` so `SUPABASE_SERVICE_ROLE_KEY` and server-only utilities never enter `.next/static/` client bundles.
   - `src/lib/validators/` provides shared `zod@^3.25.76` schemas across forms, Server Actions, and API routes.
3. **Mission Control UI (`src/app/`, `src/components/`)**:
   - **Obsidian Radar** dark-first cockpit (`#09090B` / `#111216` / `#181A20`, `#23262F` hairlines, `#6366F1` / `#818CF8` indigo accent, emerald/rose/amber/sky signals) + **Warm Paper Studio** light mode via `next-themes`.
   - `Inter` UI font + `JetBrains Mono` (`.font-telemetry` with `tabular-nums`) for countdowns, coverage meters, and deadlines.
   - Slim 64px left rail (56px mobile bottom bar) + collapsible 320px right Squad Pulse drawer + `Cmd+K` global command palette.

---

## 2. Feature Inventory (`F-01`–`F-42`)

| ID | Feature | Milestone | Primary Owner | Verification |
|---|---|---|---|---|
| `F-01` | Next.js App Router + TS `strict: true` + Tailwind v4 + shadcn/ui + Lucide + `server-only` guards | Scaffold | Scaffold | Build/Typecheck/Lint + Bundle Scan |
| `F-02` | "Mission Control" Dual Theme (Obsidian Radar dark / Warm Paper Studio light) | Scaffold + M1 | Scaffold + Dev 1 | Unit + E2E |
| `F-03` | Typography system (`Inter` + `JetBrains Mono` `.font-telemetry`) | Scaffold | Scaffold | Visual/DOM E2E |
| `F-04` | Responsive App Shell (64px left rail / mobile bottom bar + collapsible Squad Pulse drawer) | M1 | Dev 1 | E2E (Desktop + Mobile) |
| `F-05` | Rich empty states across all workspaces (zero stubbed core flows / fake prod data) | M1–M4 | Dev 1–4 | Unit + E2E |
| `F-06` | Route-level `loading.tsx` skeletons mirroring layout geometry | M1–M4 | Dev 1–4 | Build + E2E |
| `F-07` | 18-table SQL migrations + `CONTRACTS.md` + `src/types/*` + Zod validators + `.env.example` | Scaffold | Scaffold | Typecheck + Unit + Docker/Podman RLS |
| `F-08` | Auth via Google OAuth, GitHub OAuth, Email Magic Link (`/login`, `/auth/callback`, SSR middleware) | M1 | Dev 1 | Unit + E2E |
| `F-09` | Create Squad (`/squads/new`) via atomic `create_squad_with_owner` RPC | M1 | Dev 1 | RLS/RPC + E2E |
| `F-10` | Invite Link Preview (`/join/[code]`) via `get_invite_preview` (minimal non-sensitive fields only) | M1 | Dev 1 | RLS/RPC + E2E |
| `F-11` | Join Squad via invite link or manual code via `join_squad_by_invite_code` RPC | M1 | Dev 1 | RLS/RPC + E2E |
| `F-12` | Multi-squad workspace switcher, smart `/` redirect, Squad Settings (`/s/[squadId]/settings`) | M1 | Dev 1 | RLS + E2E |
| `F-13` | Strict `squad_id` RLS isolation across all 18 tables & `resumes` bucket via `is_squad_member` | Scaffold | Scaffold | `npm run test:rls` |
| `F-14` | Post/Edit/Delete Job Opportunity (URL, Company, Title, Location, Work Mode, Comp, Deadline, Notes, Tags) | M2 | Dev 2 | Unit + RLS + E2E |
| `F-15` | Smart URL Auto-Parser (`POST /api/jobs/parse-url`) OpenGraph + JSON-LD + SSRF protection + manual fallback | M2 | Dev 2 | Unit (SSRF/Parser) + E2E |
| `F-16` | Inline duplicate job opportunity warning within squad | M2 | Dev 2 | Unit + E2E |
| `F-17` | Upvoting (`job_upvotes`) & pinning (`job_pins`) in docked "Pinned Priorities" section | M2 | Dev 2 | Unit + RLS + E2E |
| `F-18` | Interactive 14-day Deadline Radar Ribbon + countdown badges (`<48h` rose, `<7d` amber, `Expired`) | M2 | Dev 2 | Unit + E2E |
| `F-19` | Job filtering & sorting (`Pinned`, `Deadline Soonest`, `Most Upvoted`, `Company`, `My Status`, search/tags) | M2 | Dev 2 | Unit + E2E |
| `F-20` | Triple Board View Switcher (`Board`, `Matrix`, `Agenda`) | M2 | Dev 2 | Unit + E2E |
| `F-21` | Real-time Per-Member Status Matrix (`Not Applied`, `Applied`, `OA`, `Interview`, `Offer`, `Rejected`) | M2 | Dev 2 | RLS + E2E |
| `F-22` | Offer Celebration Moment (reduced-motion-safe CSS confetti + live pulse banner) | M2 | Dev 2 | Unit + E2E |
| `F-23` | Propose Mock Interview (Title, Focus Topic, linked Job, roles, duration, meeting link, 2–4 UTC slots) | M3 | Dev 3 | Unit + RLS + E2E |
| `F-24` | Timezone-Smart Mock Slot Overlap Heatmap (viewer TZ badge, squad tooltip, emerald quorum glow) | M3 | Dev 3 | Unit + E2E |
| `F-25` | Per-slot availability toggles & explicit `Approve` / `Decline` decisions (`cast_mock_decision`) | M3 | Dev 3 | Unit + RLS/RPC + E2E |
| `F-26` | Deterministic auto-lock (`evaluate_and_lock_mock_proposal`) & clean reset (`update_mock_slots_and_reset`) | M3 | Dev 3 | Unit + RLS/RPC + E2E |
| `F-27` | Locked session RFC-5545 `.ics` download (`GET /api/mocks/[proposalId]/ics`), GCal link, countdown | M3 | Dev 3 | Unit + E2E |
| `F-28` | Post-Mock Feedback & Rubric Pad (`mock_rubrics`) | M3 | Dev 3 | Unit + RLS + E2E |
| `F-29` | Post Interview Question (Title, Markdown Prompt, Company, linked Job, Round, Difficulty, Tags, Solution, Date) | M4 | Dev 4 | Unit + RLS + E2E |
| `F-30` | Safe Markdown rendering (`react-markdown` + `remark-gfm` + `[rehypeSanitize, rehypeHighlight]`) | M4 | Dev 4 | Unit (XSS) + E2E |
| `F-31` | Blur-to-Reveal Interview Practice Mode (`Reveal Approach` toggle) | M4 | Dev 4 | Unit + E2E |
| `F-32` | Squad Coverage Meter (`X/N solved`) & filtering/searching | M4 | Dev 4 | Unit + E2E |
| `F-33` | Per-member progress (`Solved`, `Need Review`, `Bookmark`) & Threaded Comments (`question_comments`) | M4 | Dev 4 | RLS + E2E |
| `F-34` | Squad Roster & Member Profile drawer/page (bio, target roles, grad window, TZ, external links) | M4 | Dev 4 | Unit + RLS + E2E |
| `F-35` | PR-Style Peer Resume Lab upload/replacement with triple PDF validation to `resumes` bucket | M4 | Dev 4 | Unit (PDF) + RLS + E2E |
| `F-36` | Short-TTL signed URL (`/api/resumes/signed-url`), native `<iframe>` PDF viewer, fallback download card | M4 | Dev 4 | RLS Storage + E2E |
| `F-37` | Anchored Peer Resume Comments (`resume_comments`) with section/page tags & `Resolve` / `Reopen` | M4 | Dev 4 | RLS + E2E |
| `F-38` | Cached GitHub & LeetCode telemetry (`external_stats_cache`, 6h+ TTL) with graceful fallback | M4 | Dev 4 | Unit + RLS + E2E |
| `F-39` | Live Squad Presence Bar (Supabase Realtime Presence showing online members & active section) | M1 | Dev 1 | Unit + E2E |
| `F-40` | Real-Time Squad Pulse Feed (`activity_events` drawer) & Weekly Squad Momentum Strip | M1 | Dev 1 | Unit + RLS + E2E |
| `F-41` | Keyboard-first `Cmd+K` Global Command Palette + navigation chords (`G J`, `G M`, `G Q`, `G R`) | M1 | Dev 1 | Unit + E2E |
| `F-42` | One-time idempotent mock data seed (`supabase/seed.sql` + `scripts/seed-dev.ts` via `npm run seed:dev`) | Scaffold | Scaffold | Double-seed PG16 + E2E |

---

## 3. Milestones

1. **Scaffold (Phase 1 — Foundation) `[DONE]`**: Root configs, `PROJECT.md`, `CONTRACTS.md`, SQL migrations (`0001`–`0004`), `supabase/seed.sql`, `scripts/seed-dev.ts`, Podman/Docker PG16 RLS suite (`npm run test:rls`), TypeScript types, Zod validators, Supabase clients, design tokens, shadcn/ui primitives, shared components, health endpoint.
2. **M1 (`Dev 1` — Auth, Squads & War Room Shell) `[DONE]`**: `F-02`, `F-04`, `F-08`–`F-12`, `F-39`–`F-41`.
3. **M2 (`Dev 2` — Shared Jobs Board, Parser & Matrix) `[DONE]`**: `F-14`–`F-22`.
4. **M3 (`Dev 3` — Mock Scheduler, Heatmap & Rubric) `[DONE]`**: `F-23`–`F-28`.
5. **M4 (`Dev 4` — Question Vault, Roster & Resume Lab) `[DONE]`**: `F-29`–`F-38`.
6. **E2E Track (`E2E Testing Orchestrator`) `[DONE]`**: `TEST_INFRA.md`, local Supabase gateway (`tests/e2e/local-supabase-server.ts`), 42 Playwright tests across Tiers 1–4, `TEST_READY.md`.
7. **Integration, Tier 5 Hardening & Dual Review Gate `[IN PROGRESS — Integration Verified]`**: Full `typecheck`, `lint`, `test`, `test:rls`, `build`, seed idempotency, `test:e2e`, Tier 5 adversarial hardening, and simultaneous `VERDICT: PASS` from `Reviewer_1` & `Reviewer_2` + `CLEAN` from `teamwork_auditor`.

---

## 4. Interface Contracts

Authoritative cross-module interfaces, SQL schema details, RLS/RPC signatures, API envelopes, Zod schemas, URL `?action=` deep-link conventions, and `recordActivityEvent()` contracts are defined in `/home/gyan/Internship/Seekrs/CONTRACTS.md`.

---

## 5. Code Layout & Non-Overlapping File Ownership

### Shared Foundation (Scaffold — READ-ONLY for Dev 1–4)
```text
PROJECT.md
CONTRACTS.md
.gitignore
.env.example
package.json
tsconfig.json
next.config.ts
postcss.config.mjs
eslint.config.mjs
components.json
vitest.config.ts
vitest.rls.config.ts
playwright.config.ts
scripts/
  seed-dev.ts
  test-rls.mjs
  fixtures/seed-resume.pdf
supabase/
  config.toml
  seed.sql
  migrations/
    0001_init_schema.sql
    0002_rls_and_storage.sql
    0003_rpcs.sql
    0004_realtime.sql
src/
  types/{database.ts,domain.ts}
  lib/
    utils.ts
    activity.ts
    supabase/{client.ts,server.ts,middleware.ts,admin.ts}
    validators/{common.ts,squad.ts,job.ts,mock.ts,question.ts,profile.ts,pdf.ts}
  app/
    globals.css
    layout.tsx
    api/health/route.ts
  components/
    ui/*
    shared/{EmptyState.tsx,PageSkeleton.tsx,ThemeToggle.tsx,ErrorBanner.tsx}
tests/
  setup/vitest.setup.ts
  fixtures/{sample-resume.pdf,invalid-magic.pdf}
  rls/{00_supabase_shim.sql,rls.test.ts}
  unit/validators/validators.test.ts
```

### Parallel Developer Exclusive Write Ownership
- **Dev 1 (`dev_1_shell_squads`)**:
  - `src/middleware.ts`, `src/app/page.tsx`, `src/app/login/**`, `src/app/auth/**`, `src/app/join/**`, `src/app/squads/**`
  - `src/app/s/[squadId]/layout.tsx`, `src/app/s/[squadId]/page.tsx`, `src/app/s/[squadId]/settings/**`
  - `src/components/shell/**`, `src/components/war-room/**`, `src/components/squads/**`
  - `src/lib/actions/squads.ts`, `src/lib/queries/war-room.ts`
  - `tests/unit/squads/**`, `tests/unit/war-room/**`
- **Dev 2 (`dev_2_jobs`)**:
  - `src/app/s/[squadId]/jobs/**`, `src/app/api/jobs/**`, `src/components/jobs/**`
  - `src/lib/actions/jobs.ts`, `src/lib/queries/jobs.ts`, `src/lib/ssrf.ts`, `src/lib/job-parser.ts`, `src/lib/deadline-radar.ts`
  - `tests/unit/jobs/**`
- **Dev 3 (`dev_3_mocks`)**:
  - `src/app/s/[squadId]/mocks/**`, `src/app/api/mocks/**`, `src/components/mocks/**`
  - `src/lib/actions/mocks.ts`, `src/lib/queries/mocks.ts`, `src/lib/timezone.ts`, `src/lib/ics.ts`, `src/lib/gcal.ts`
  - `tests/unit/mocks/**`
- **Dev 4 (`dev_4_vault_roster`)**:
  - `src/app/s/[squadId]/questions/**`, `src/app/s/[squadId]/roster/**`
  - `src/app/api/resumes/**`, `src/app/api/stats/**`
  - `src/components/questions/**`, `src/components/roster/**`
  - `src/lib/actions/{questions.ts,profiles.ts,resumes.ts}`, `src/lib/queries/{questions.ts,roster.ts}`
  - `src/lib/pdf-validation.ts`, `src/lib/external-stats.ts`
  - `tests/unit/questions/**`, `tests/unit/roster/**`
- **E2E Track (`e2e_testing_orchestrator`)**:
  - `tests/e2e/**`, `TEST_INFRA.md`, `TEST_READY.md`
