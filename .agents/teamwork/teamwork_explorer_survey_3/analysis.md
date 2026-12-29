# Seekrs Survey 3 — Feature Inventory, "Mission Control" UI/UX, 4-Developer Parallel Architecture & E2E Scope

**Author**: `teamwork_explorer_survey_3`
**Source of Truth**: `/home/gyan/Internship/Seekrs/.agents/teamwork/ORIGINAL_REQUEST.md`
**Workspace State**: Greenfield (`/home/gyan/Internship/Seekrs` contains only `.agents/`).

---

## 1. Complete Granular Feature Inventory (N = 42 Features)

Every requirement in `R1`–`R6`, `Acceptance Criteria`, and `Follow-up — 2026-12-27T04:28:27Z` is decomposed into an atomic, testable Feature ID (`F-01`–`F-42`) so zero scope is dropped across the Implementation Track and E2E Testing Track.

### 1.1 R1 — Tech Stack, Design Language & Architecture Contracts (7 Features)

| ID | Feature | Primary Owner | Verification Tiers |
|---|---|---|---|
| `F-01` | Next.js App Router + TypeScript `strict: true` + Tailwind CSS + shadcn/ui + Lucide Icons + zero client-bundle secret leaks (`server-only` guards) | Scaffold | Build/Typecheck/Lint + Bundle Scan |
| `F-02` | "Mission Control" Dual Theme: Obsidian Radar dark-first (`#09090B`, `#111216`, `#181A20`, `#23262F`, `#6366F1`/`#818CF8`, emerald/rose/amber/sky) + Warm Paper Studio light mode (`next-themes`) | Scaffold + Dev 1 | Unit + E2E (Theme toggle) |
| `F-03` | Typography system: `Inter` / `Geist` UI font + `JetBrains Mono` (`tabular-nums`) for countdowns, deadlines, telemetry, and badges | Scaffold | Visual/DOM E2E |
| `F-04` | Responsive App Shell: slim left navigation rail (`64px` desktop, collapsible bottom nav bar on mobile `<768px`) + collapsible right Squad Pulse drawer | Dev 1 | E2E (Desktop + Mobile viewport) |
| `F-05` | Rich empty states across all workspaces with zero stubbed core flows and zero fake production data (`tests/` fixtures & opt-in `scripts/seed-dev.ts` only) | Dev 1–4 | Unit + E2E (Fresh squad states) |
| `F-06` | Loading skeletons (`loading.tsx` and suspense skeletons) across all squad routes | Dev 1–4 | E2E / Build check |
| `F-07` | 18-table SQL migrations + `CONTRACTS.md` + `src/types/{database,domain}.ts` + Zod validators (`src/lib/validators/*`) + `.env.example` | Scaffold | Typecheck + Unit (Zod) + Docker RLS |

### 1.2 R2 — Multi-Squad Workspaces, Access Control & Atomic RPCs (6 Features)

| ID | Feature | Primary Owner | Verification Tiers |
|---|---|---|---|
| `F-08` | Authentication via Google OAuth, GitHub OAuth, and Email Magic Link (`/login`, `/auth/callback`, SSR cookie middleware) | Dev 1 | Unit + E2E (Auth flow / test session) |
| `F-09` | Create Squad (`/squads/new`: name, target season/role focus, auto-generated shareable invite code/link) via atomic `create_squad_with_owner` RPC | Dev 1 | RLS/RPC + E2E |
| `F-10` | Invite Link Preview (`/join/[code]`) displaying only minimal non-sensitive preview data via `get_invite_preview` RPC (no PII/jobs leaked) | Dev 1 | RLS/RPC + E2E |
| `F-11` | Join Squad via invite link or manual invite code via atomic `join_squad_by_invite_code` RPC (with duplicate/invalid-code errors) | Dev 1 | RLS/RPC + E2E |
| `F-12` | Multi-squad workspace switcher, smart `/` landing redirect, and Squad Settings (`/s/[squadId]/settings` — copy/regenerate invite link, squad metadata) | Dev 1 | RLS + E2E |
| `F-13` | Strict `squad_id` RLS isolation across all 18 tables & `resumes` Storage bucket via `public.is_squad_member(uuid)` (`SECURITY DEFINER`, `STABLE`, `search_path = public`) | Scaffold | Docker PG RLS (`npm run test:rls`) |

### 1.3 R3 — Shared Job Opportunities Board, Pinning, Deadlines & Status Matrix (9 Features)

| ID | Feature | Primary Owner | Verification Tiers |
|---|---|---|---|
| `F-14` | Post/Edit/Delete Job Opportunity (Job URL, Company, Role Title, Location/Work Mode `Remote`/`Hybrid`/`Onsite`, optional Compensation/Stipend, optional Application Deadline, Notes, Tags) | Dev 2 | Unit (Zod) + RLS + E2E |
| `F-15` | Smart URL Auto-Parser API (`/api/jobs/parse-url`) supporting OpenGraph + JSON-LD `schema.org/JobPosting` with SSRF protection (DNS resolution blocking loopback/private/link-local/CGNAT/unspecified/IPv4-mapped IPv6, max 3 re-validated redirects, 5s timeout, 1MB cap) + graceful manual fallback | Dev 2 | Unit (SSRF + parser) + E2E |
| `F-16` | Inline duplicate job opportunity warning within squad (canonical URL / normalized Company+Role detection before submit) | Dev 2 | Unit + E2E |
| `F-17` | Upvoting (`job_upvotes`) & pinning (`job_pins`) in a docked "Pinned Priorities" section sorted by pin order/upvotes and urgency | Dev 2 | Unit + RLS + E2E |
| `F-18` | Interactive 14-day Deadline Radar Ribbon above Jobs Board (clickable urgency dots scrolling/highlighting matching cards) + countdown badges (`Due < 48h` rose, `Due < 7d` amber, `Expired` muted) | Dev 2 | Unit (radar math) + E2E |
| `F-19` | Job filtering & sorting (`Pinned`, `Deadline Soonest`, `Most Upvoted`, `Company`, `My Status` + search/work-mode/tag filters) | Dev 2 | Unit + E2E |
| `F-20` | Triple Board View Switcher (`Board`, `Matrix`, `Agenda`) | Dev 2 | Unit + E2E |
| `F-21` | Real-time Per-Member Status Matrix (`Not Applied`, `Applied`, `OA`, `Interview`, `Offer`, `Rejected`) with one-click updates (`job_member_statuses`) | Dev 2 | RLS + E2E (multi-user sync) |
| `F-22` | Offer Celebration Moment: reduced-motion-safe CSS confetti + live pulse banner when advancing a job to `Offer` | Dev 2 | Unit + E2E |

### 1.4 R4 — Mock Interview Proposal-to-Lock Scheduler & Rubric (6 Features)

| ID | Feature | Primary Owner | Verification Tiers |
|---|---|---|---|
| `F-23` | Propose Mock Interview (Title, Focus Topic `DSA`/`System Design`/`Behavioral`/`Resume Grill`/`Custom`, optional linked Job, roles `Interviewer`/`Interviewee`/`Observer(s)`, duration `30m`/`45m`/`60m`, optional meeting link, 2–4 UTC slots) | Dev 3 | Unit (Zod) + RLS + E2E |
| `F-24` | Timezone-Smart Mock Slot Overlap Heatmap (viewer local TZ badge, distributed-squad tooltip preview, emerald quorum-ready glow) | Dev 3 | Unit (TZ/overlap) + E2E |
| `F-25` | Per-slot availability toggles (`Available`/`Unavailable`) + explicit `Approve` / `Decline / Request Changes` decision with optional comment (`cast_mock_decision`, `evaluate_and_lock_mock_proposal` with `SELECT ... FOR UPDATE`) | Dev 3 | Unit + RLS/RPC + E2E |
| `F-26` | Deterministic auto-lock to `LOCKED` on winning slot when all required participants approve & ≥1 slot has 100% overlap; editing slots (`update_mock_slots_and_reset`) or declining resets approvals cleanly + logs `activity_events` | Dev 3 | Unit + RLS/RPC + E2E (multi-user) |
| `F-27` | Locked session calendar & timing: RFC-5545 `.ics` download, Google Calendar deep link, and live session countdown | Dev 3 | Unit (`.ics` + GCal) + E2E |
| `F-28` | Post-Mock Feedback & Rubric Pad (`mock_rubrics`): structured ratings + strengths / areas to improve | Dev 3 | Unit + RLS + E2E |

### 1.5 R5 — Shared Interview Question Vault (5 Features)

| ID | Feature | Primary Owner | Verification Tiers |
|---|---|---|---|
| `F-29` | Post Interview Question (Title, Markdown Prompt, Company Name, optional linked Job, Round Type `OA`/`Technical`/`System Design`/`Behavioral`, Difficulty `Easy`/`Medium`/`Hard`, Tags, Solution/Approach Notes, Date encountered) | Dev 4 | Unit (Zod) + RLS + E2E |
| `F-30` | Safe Markdown rendering (`react-markdown` + `remark-gfm` + `rehype-highlight` + `rehype-sanitize`) | Dev 4 | Unit (XSS sanitize) + E2E |
| `F-31` | Blur-to-Reveal Interview Practice Mode (`Reveal Approach` toggle) | Dev 4 | Unit + E2E |
| `F-32` | Squad Coverage Meter (`X/N solved`) & filtering/searching by company, round, difficulty, tags, or linked job | Dev 4 | Unit + E2E |
| `F-33` | Per-member question tracking (`Solved`, `Need Review`, `Bookmark` via `question_progress`) & Threaded Discussion Comments (`question_comments`) | Dev 4 | RLS + E2E |

### 1.6 R6 — Squad Profiles, Peer Resume Lab & War Room Enhancements (8 Features)

| ID | Feature | Primary Owner | Verification Tiers |
|---|---|---|---|
| `F-34` | Squad Roster page & Member Profile drawer/panel (display name, avatar, bio, target roles, graduation date/availability window, timezone, links: GitHub, LinkedIn, LeetCode, Portfolio/Personal Site, X/Other) | Dev 4 | Unit + RLS + E2E |
| `F-35` | PR-Style Peer Resume Lab upload/replacement with triple validation (`.pdf` extension + `application/pdf` MIME + 10MB cap + `%PDF-` magic bytes) to private `resumes` Storage bucket | Dev 4 | Unit (PDF validation) + RLS Storage + E2E |
| `F-36` | Short-TTL signed URL generation (`/api/resumes/[userId]/url`), native `<iframe>` PDF viewer, and fallback download card | Dev 4 | RLS Storage + E2E |
| `F-37` | Anchored Peer Resume Feedback Comments (`resume_comments`) beside preview with section/page anchor tags and `Resolve` / `Reopen` states | Dev 4 | RLS + E2E (multi-user) |
| `F-38` | Cached GitHub & LeetCode telemetry (`external_stats_cache`, 6h+ TTL) with graceful fallback if rate-limited or private | Dev 4 | Unit (6h cache + fallback) + RLS + E2E |
| `F-39` | Live Squad Presence Bar (Supabase Realtime Presence showing online members & active section) | Dev 1 | Unit + E2E (multi-user) |
| `F-40` | Real-Time Squad Pulse Feed (`activity_events` in collapsible right drawer) & Weekly Squad Momentum Strip | Dev 1 | Unit + RLS + E2E |
| `F-41` | Keyboard-first `Cmd+K` Global Command Palette (quick actions + navigation chords `G J`, `G M`, `G Q`, `G R`) | Dev 1 | Unit (`Cmd+K`/chords) + E2E |

### 1.7 Follow-up (2026-12-27T04:28:27Z) — One-Time Idempotent Mock Data Seed (1 Feature)

| ID | Feature | Primary Owner | Verification Tiers |
|---|---|---|---|
| `F-42` | One-time idempotent mock data seed (`scripts/seed-dev.ts` via `npm run seed:dev` + `supabase/seed.sql` for SQL Editor / `supabase db reset`): 4–5 squad members, profiles + `external_stats_cache`, sample PDF resume + anchored `resume_comments` (open & resolved), 10–12 jobs (all modes, tags, comp, `<48h`/`<7d`/expired deadlines, pins, upvotes, statuses incl. `Interview` & `Offer`), 3 mocks (`proposed`, `locked`, `completed` w/ `mock_rubrics`), 6–8 questions (all rounds/difficulties, Markdown + highlighted solutions, progress, comments), and chronological `activity_events`. Core production flows remain 100% real Supabase queries. | Scaffold (Author) + Integration/Hardening (Verify Idempotency) | Docker PG / Seed Idempotency Check (`seed` × 2) + E2E |

---

## 2. "Mission Control" UI/UX & Next.js App Router Route Map

### 2.1 Color Tokens & Typography (`globals.css` + `tailwind.config.ts`)

Use CSS custom properties mapped to Tailwind tokens so Obsidian Radar (`dark`, default) and Warm Paper Studio (`light`) switch instantaneously via `next-themes` (`attribute="class"`, `defaultTheme="dark"`).

| Token | Obsidian Radar (`dark`) | Warm Paper Studio (`light`) | Usage |
|---|---|---|---|
| `--bg-canvas` | `#09090B` | `#FAF8F5` | Primary cockpit background |
| `--bg-surface` | `#111216` | `#FFFFFF` | Cards, panels, left rail, pulse drawer |
| `--bg-elevated` | `#181A20` | `#F3F0EA` | Hover states, modals, input wells, matrix headers |
| `--border-hairline` | `#23262F` | `#E4E0D8` | 1px crisp structural hairlines |
| `--text-primary` | `#F4F4F5` | `#18181B` | Headings, primary labels |
| `--text-muted` | `#A1A1AA` | `#52525B` | Metadata, secondary telemetry |
| `--accent-primary` | `#6366F1` | `#4F46E5` | Primary CTAs, active rail indicator |
| `--accent-glow` | `#818CF8` | `#6366F1` | Focus rings, hover highlights, active chords |
| `--signal-emerald` | `#10B981` | `#059669` | `Offer`, `LOCKED`, `Solved`, `100% Overlap`, Online |
| `--signal-rose` | `#F43F5E` | `#E11D48` | `Due < 48h`, `Rejected`, `Declined`, destructive |
| `--signal-amber` | `#F59E0B` | `#D97706` | `Due < 7d`, `OA`, `Need Review`, pending quorum |
| `--signal-sky` | `#0EA5E9` | `#0284C7` | `Applied`, `Interview`, `Info`, link badges |

**Typography**:
- Sans UI (`--font-sans`): `Inter` / `Geist` via `next/font/google` (`Inter` + `JetBrains_Mono`, or `geist` package if desired — `Inter` + `JetBrains_Mono` from `next/font/google` requires zero external binary downloads and works cleanly offline/in CI builds when configured or fallback-safe).
- Monospace Telemetry (`--font-mono`): `JetBrains Mono` with utility class `.font-telemetry` (`font-family: var(--font-mono); font-variant-numeric: tabular-nums;`) applied to all deadline countdowns, slot timestamps, quorum ratios (`3/4`), coverage meters (`12/30 solved`), and momentum strip counters.

### 2.2 App Shell Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ TOP TELEMETRY BAR (56px)                                                    │
│ [Squad Switcher ▾] │ [Live Presence Avatars + Active Section] │ [Momentum]  │
│                                      [⌘K Search/Actions] [Theme] [Pulse ◧]  │
├──────┬───────────────────────────────────────────────────────┬──────────────┤
│ SLIM │ MAIN WORKSPACE CANVAS                                 │ SQUAD PULSE  │
│ RAIL │                                                       │ DRAWER       │
│ 64px │  Route Content:                                       │ (320px,      │
│      │  - /s/[squadId]/jobs      (Radar + Pinned + Views)    │  collapsible)│
│ [J]  │  - /s/[squadId]/mocks     (Heatmap + Quorum + Rubric) │              │
│ [M]  │  - /s/[squadId]/questions (Coverage + Blur Practice)  │ Live feed of │
│ [Q]  │  - /s/[squadId]/roster    (Profiles + Resume Lab)     │ activity_    │
│ [R]  │  - /s/[squadId]/settings  (Invite + Squad Config)     │ events       │
│      │                                                       │              │
│ [⚙]  │                                                       │              │
└──────┴───────────────────────────────────────────────────────┴──────────────┘
Mobile (<768px): Left Rail collapses to a fixed 56px Bottom Tab Bar (Jobs, Mocks,
Questions, Roster, Settings); Squad Pulse Drawer opens as a slide-over Sheet.
```

### 2.3 Cleanest Next.js App Router Route Map

Note on `G R` chord alignment: Using `/s/[squadId]/roster` as the canonical route for Squad Roster + Member Profiles + Peer Resume Lab makes `G J` (Jobs), `G M` (Mocks), `G Q` (Questions), and `G R` (Roster & Resumes) 1:1 mnemonic. Adding `/s/[squadId]/page.tsx` as a redirect to `/s/[squadId]/jobs` ensures clean deep links.

| Route | Auth Required | Purpose | Owner |
|---|---|---|---|
| `/` | Optional | Authenticated with ≥1 squad → redirect to `/s/[lastSquadId]/jobs`; 0 squads → onboarding launchpad; unauthenticated → clean Mission Control landing + Sign In CTA | Dev 1 |
| `/login` | No (redirects if authed) | Google OAuth, GitHub OAuth, Email Magic Link sign-in (`?next=` preserved for `/join/[code]`) | Dev 1 |
| `/auth/callback` | Public callback | Exchanges Supabase OAuth/Magic Link code for SSR session cookie and redirects safely to validated relative `next` path | Dev 1 |
| `/join/[code]` | Preview public / Join authed | Calls `get_invite_preview(code)` for minimal preview (squad name, focus, member count). If signed in: 1-click "Join Squad"; if signed out: "Sign in to Join" preserving `/join/[code]` | Dev 1 |
| `/squads/new` | Yes | Create Squad form (Name, Target Season/Role Focus) → `create_squad_with_owner` → redirects to `/s/[newSquadId]/jobs` | Dev 1 |
| `/s/[squadId]` | Squad Member | Server redirect to `/s/[squadId]/jobs` | Dev 1 |
| `/s/[squadId]/jobs` | Squad Member | Shared Job Opportunities Board (`?action=new` opens Add Job modal; `?job=[id]` opens detail drawer) | Dev 2 |
| `/s/[squadId]/mocks` | Squad Member | Mock Interview Proposal-to-Lock Scheduler & Rubric (`?action=new` opens Propose Mock modal) | Dev 3 |
| `/s/[squadId]/questions` | Squad Member | Shared Interview Question Vault (`?action=new` opens Add Question modal) | Dev 4 |
| `/s/[squadId]/roster` | Squad Member | Squad Roster, Member Profile Drawer, External Stats & PR-Style Peer Resume Lab (`?member=[userId]` selects member; `?action=upload-resume` opens upload) | Dev 4 |
| `/s/[squadId]/settings` | Squad Member | Squad metadata, shareable invite link copy, invite code regeneration, member list | Dev 1 |

**API Route Handlers** (all Zod-validated, strict auth + `is_squad_member` authorization, server-only):
- `POST /api/jobs/parse-url` — SSRF-hardened OpenGraph + JSON-LD `JobPosting` parser (Dev 2)
- `GET /api/mocks/[mockId]/ics` — RFC-5545 `.ics` file download for locked mock sessions (Dev 3)
- `POST /api/resumes/upload` — Triple-validated PDF upload to private `resumes` bucket (Dev 4)
- `GET /api/resumes/[userId]/url` — Short-TTL signed URL generator scoped to shared squad membership (Dev 4)
- `GET /api/stats/[userId]` — 6h+ cached GitHub & LeetCode telemetry via `external_stats_cache` (Dev 4)
- `GET /api/health` — Minimal healthcheck for Playwright `webServer` readiness (`{ ok: true }`) (Scaffold)

### 2.4 Signature UX Components & Behavior Specifications

1. **Rich Empty States & Loading Skeletons (`F-05`, `F-06`)**:
   - Every workspace (`Jobs`, `Mocks`, `Questions`, `Roster`, `Pulse Feed`) ships a tailored empty state with Lucide iconography, concise mission-control copy, and a primary CTA button (`Post First Opportunity`, `Propose First Mock`, `Add First Question`, `Upload Your Resume`). Zero seeded fake data in production.
   - Route-level `loading.tsx` files mirror actual layout geometry (ribbon skeleton + 3-column card grid, heatmap skeleton, split-pane resume skeleton).
2. **14-Day Deadline Radar Ribbon & Countdown Badges (`F-18`)**:
   - Horizontal 14-day timeline (`Today` .. `D+14` + `Expired` pill) rendered directly above the Jobs Board.
   - Each job with a deadline within 14 days plots an interactive urgency dot colored by remaining time (`< 48h` rose pulsing dot, `< 7d` amber dot, `7–14d` sky dot). Clicking a dot smoothly scrolls to (`scrollIntoView`) and briefly highlights (`ring-2 ring-indigo-400`) the matching job card(s).
   - Card badges use `JetBrains Mono` (`tabular-nums`): `Due in 14h` (`Due < 48h` rose), `Due in 5d` (`Due < 7d` amber), `Expired` (muted zinc).
3. **Triple Board View Switcher (`F-20`) & Offer Celebration (`F-22`)**:
   - Segmented control switching cleanly between:
     - `Board`: Docked "Pinned Priorities" strip on top + responsive card grid below with inline per-member status pills.
     - `Matrix`: High-density table (`Job × Squad Member`) with one-click status dropdowns (`Not Applied`, `Applied`, `OA`, `Interview`, `Offer`, `Rejected`).
     - `Agenda`: Chronological deadline timeline grouped by `Overdue`, `Next 48 Hours`, `This Week`, `Next Week`, `Later / No Deadline`.
   - Advancing any status pill to `Offer` triggers **Offer Celebration Moment**: a lightweight pure-CSS confetti burst (`@media (prefers-reduced-motion: reduce)` disables particle motion and shows a static emerald glow instead) + a squad-wide live pulse banner (`"🎉 [Member] landed an Offer at [Company]!"`).
4. **Timezone-Smart Mock Slot Overlap Heatmap (`F-24`)**:
   - Header displays viewer's detected IANA timezone badge (e.g., `Viewer TZ: America/New_York (UTC-5)`).
   - Each of the 2–4 proposed slots renders as a heatmap row/column showing each required participant's availability cell (`Available` emerald / `Unavailable` rose / `Pending` muted).
   - Hovering/focusing a slot displays a distributed-squad tooltip converting the UTC slot into every participant's profile timezone (falling back to UTC if unset).
   - Slots with 100% required-participant availability render an **emerald quorum-ready glow** (`border-emerald-500/60 shadow-[0_0_16px_rgba(16,185,129,0.2)]`).
5. **Blur-to-Reveal Interview Practice Mode (`F-31`) & Squad Coverage Meter (`F-32`)**:
   - Question Vault header displays Squad Coverage Meter (`X/N solved` progress bar + `tabular-nums` fraction).
   - Global or per-card "Practice Mode" keeps `Solution / Approach Notes` blurred (`blur-md select-none`) behind a clean `Reveal Approach` toggle button so peers can test themselves before reading hints.
6. **PR-Style Peer Resume Lab (`F-35`, `F-36`, `F-37`)**:
   - Split-pane workspace on desktop (stacked tabs on mobile):
     - Left/Center (60%): Native `<iframe src={signedUrl} title="..." />` PDF preview + persistent fallback download/open-in-new-tab card (critical for mobile/headless browsers where inline PDF plugins vary) + Upload/Replace PDF dropzone.
     - Right (40%): Anchored Feedback Comments stream (`Page 1 · Experience`, `Header`, `Projects`, `Skills`, etc.) with `Resolve` / `Reopen` toggle buttons and filter (`Open` / `Resolved` / `All`).
7. **Keyboard-First `Cmd+K` Command Palette & Chords (`F-41`)**:
   - `Cmd+K` / `Ctrl+K` opens Command Palette anywhere inside `/s/[squadId]/*`.
   - Quick actions: `Post Job Opportunity`, `Propose Mock Interview`, `Add Interview Question`, `Upload Resume`, `Toggle Light/Dark Theme`, `Toggle Squad Pulse Drawer`, `Switch Squad`.
   - Two-key navigation chords (ignored when focus is inside `input`, `textarea`, `select`, or `[contenteditable="true"]`): `G` then `J` → Jobs, `G` then `M` → Mocks, `G` then `Q` → Questions, `G` then `R` → Roster & Resumes.

---

## 3. 4-Developer (`N_DEVELOPERS: 4`) Parallel Module Decomposition & File Ownership

To ensure **zero merge conflicts and zero file overwrite collisions**, the project runs in two sequential stages:
1. **Shared Contract & Scaffold Step** (runs first, single owner, locks shared contracts/schemas/types/primitives).
2. **4 Parallel Developers (`Dev 1`–`Dev 4`)** (strictly non-overlapping directory/file write-ownership).

### 3.1 Phase 2 — Contract & Scaffold Ownership (Prerequisite Before Parallel Devs)

Only the Scaffold agent writes these files. Parallel developers **READ ONLY** from these paths:

```text
CONTRACTS.md
.env.example
package.json                         # Includes "seed:dev": "tsx scripts/seed-dev.ts"
tsconfig.json                        # strict: true
next.config.ts
tailwind.config.ts
postcss.config.mjs
components.json
vitest.config.ts
playwright.config.ts
scripts/seed-dev.ts                  # Idempotent CLI seed (4-5 members, PDF upload, jobs, 3 mocks, 6-8 Qs, stats, activity)
scripts/fixtures/seed-resume.pdf     # Minimal valid %PDF-1.4 resume asset uploaded by seed-dev.ts
scripts/run-rls-tests.sh             # Docker PostgreSQL RLS runner
supabase/
  config.toml
  seed.sql                           # Idempotent SQL Editor / `supabase db reset` mock seed (mirrors seed-dev.ts)
  migrations/
    0001_enums_and_core_tables.sql   # All 18 tables + indexes + updated_at triggers
    0002_rls_policies.sql            # public.is_squad_member(uuid) + RLS on all 18 tables
    0003_storage_resumes.sql         # Private 'resumes' bucket + storage.objects RLS
    0004_rpcs.sql                    # create_squad_with_owner, join_squad_by_invite_code,
                                     # get_invite_preview, cast_mock_decision,
                                     # evaluate_and_lock_mock_proposal, update_mock_slots_and_reset
src/
  types/
    database.ts                      # Typed Supabase DB schema matching all 18 tables & RPCs
    domain.ts                        # App DTOs, enums, activity event union types
  lib/
    utils.ts                         # cn(), formatting helpers
    activity.ts                      # recordActivityEvent() shared helper
    supabase/
      client.ts                      # Browser Supabase client (NEXT_PUBLIC_* only)
      server.ts                      # Server component/action Supabase client ('server-only')
      middleware.ts                  # updateSession() helper for SSR auth refresh
      admin.ts                       # Service-role helper strictly guarded with 'server-only'
    validators/
      squads.ts                      # Zod schemas for squads, invite codes
      jobs.ts                        # Zod schemas for jobs, parse-url, status updates
      mocks.ts                       # Zod schemas for mock proposals, slots, decisions, rubrics
      questions.ts                   # Zod schemas for questions, progress, comments
      roster.ts                      # Zod schemas for profiles, resume comments, stats
  app/
    globals.css                      # Obsidian Radar + Warm Paper Studio tokens + reduced-motion confetti CSS
    layout.tsx                       # Root HTML, Inter + JetBrains Mono, ThemeProvider, Toaster
    api/
      health/route.ts                # GET /api/health
  components/
    ui/*                             # Base shadcn/ui primitives
    shared/
      EmptyState.tsx
      PageSkeleton.tsx
      ThemeToggle.tsx
tests/
  rls/*                              # Real Docker PostgreSQL RLS + RPC verification suite
  setup/vitest.setup.ts              # Shared Vitest setup
```

### 3.2 Phase 3 — Parallel Developer File Ownership Matrix (`Dev 1`–`Dev 4`)

**Strict Rule**: No developer may create or edit files outside their assigned paths below.

| Module | Developer | Exclusive Write Ownership |
|---|---|---|
| **Auth, Squads & War Room Shell** (`R2` + `R6 War Room`) | **Dev 1** | `src/middleware.ts`<br>`src/app/page.tsx`<br>`src/app/login/**`<br>`src/app/auth/**`<br>`src/app/join/**`<br>`src/app/squads/**`<br>`src/app/s/[squadId]/layout.tsx`<br>`src/app/s/[squadId]/page.tsx`<br>`src/app/s/[squadId]/settings/**`<br>`src/components/shell/**`<br>`src/components/war-room/**`<br>`src/components/squads/**`<br>`src/lib/actions/squads.ts`<br>`src/lib/queries/war-room.ts`<br>`tests/unit/squads/**`<br>`tests/unit/war-room/**` |
| **Shared Jobs Board, Parser & Matrix** (`R3`) | **Dev 2** | `src/app/s/[squadId]/jobs/**`<br>`src/app/api/jobs/**`<br>`src/components/jobs/**`<br>`src/lib/actions/jobs.ts`<br>`src/lib/queries/jobs.ts`<br>`src/lib/ssrf.ts`<br>`src/lib/job-parser.ts`<br>`src/lib/deadline-radar.ts`<br>`tests/unit/jobs/**` |
| **Mock Scheduler, Heatmap & Rubric** (`R4`) | **Dev 3** | `src/app/s/[squadId]/mocks/**`<br>`src/app/api/mocks/**`<br>`src/components/mocks/**`<br>`src/lib/actions/mocks.ts`<br>`src/lib/queries/mocks.ts`<br>`src/lib/timezone.ts`<br>`src/lib/ics.ts`<br>`src/lib/gcal.ts`<br>`tests/unit/mocks/**` |
| **Question Vault, Roster & Resume Lab** (`R5` + `R6 Profiles/Resumes`) | **Dev 4** | `src/app/s/[squadId]/questions/**`<br>`src/app/s/[squadId]/roster/**`<br>`src/app/api/resumes/**`<br>`src/app/api/stats/**`<br>`src/components/questions/**`<br>`src/components/roster/**`<br>`src/lib/actions/questions.ts`<br>`src/lib/actions/profiles.ts`<br>`src/lib/actions/resumes.ts`<br>`src/lib/queries/questions.ts`<br>`src/lib/queries/roster.ts`<br>`src/lib/pdf-validation.ts`<br>`src/lib/external-stats.ts`<br>`tests/unit/questions/**`<br>`tests/unit/roster/**` |
| **E2E Testing Track** (Dual-Track) | **E2E Orchestrator / Engineers** | `tests/e2e/**`<br>`TEST_INFRA.md`<br>`TEST_READY.md` |

### 3.3 Zero-Coupling Integration Contracts Between Developers

1. **`Cmd+K` Quick Actions (`Dev 1` ↔ `Dev 2/3/4`)**:
   - `CommandPalette` (`Dev 1`) never imports components from `Dev 2/3/4`.
   - Selecting "Post Job", "Propose Mock", "Add Question", or "Upload Resume" navigates to `/s/[squadId]/jobs?action=new`, `/s/[squadId]/mocks?action=new`, `/s/[squadId]/questions?action=new`, or `/s/[squadId]/roster?action=upload-resume`.
   - Each workspace page checks `searchParams.action` on mount, opens its modal, and clears the query param cleanly.
2. **Linked Job Selector (`Dev 3` & `Dev 4` ↔ `Dev 2`)**:
   - `Dev 3` (Mocks) and `Dev 4` (Questions) query `jobs` (`id, company, role_title`) directly via `src/lib/supabase/server.ts` or `client.ts` using `src/types/database.ts`. No imports from `src/lib/queries/jobs.ts`.
3. **Squad Pulse & Momentum (`Dev 1` ↔ `Dev 2/3/4`)**:
   - `Dev 2`, `Dev 3`, `Dev 4` call `recordActivityEvent()` from `Scaffold`'s `src/lib/activity.ts` when key mutations happen (job posted, offer celebrated, mock proposed/locked/reset, question added/solved, resume uploaded/commented/resolved).
   - `Dev 1`'s `SquadPulseDrawer` subscribes to Supabase Realtime `postgres_changes` on `activity_events` and renders typed event cards without importing any feature module.
4. **Live Squad Presence (`Dev 1`)**:
   - `src/app/s/[squadId]/layout.tsx` (`Dev 1`) inspects `usePathname()` to derive `active_section` (`jobs`, `mocks`, `questions`, `roster`, `settings`) and broadcasts Supabase Realtime Presence automatically.
5. **Cross-Navigation Links (e.g., Pulse Feed item → Job/Mock/Question/Resume)**:
   - Every `activity_events` row stores `target_path` (or `entity_type` + `entity_id`) so `SquadPulseDrawer` links directly to `/s/[squadId]/jobs?job=...`, `/s/[squadId]/mocks?mock=...`, `/s/[squadId]/questions?q=...`, or `/s/[squadId]/roster?member=...`.

---

## 4. E2E Testing Track Scope (`TEST_INFRA.md`, 4-Tier Counts & User Journeys)

### 4.1 `TEST_INFRA.md` Requirements

The E2E Testing Track must produce `TEST_INFRA.md` documenting:
1. **Runtime Topology**: Next.js production/dev server on `http://localhost:3000` (via `playwright.config.ts` `webServer` polling `GET /api/health`) backed by local Supabase / Docker PostgreSQL + Auth + Storage + Realtime (`supabase start` or Docker Compose test stack).
2. **Test Auth & Multi-User Isolation Harness**:
   - Deterministic creation of 2+ distinct authenticated browser contexts (`User A: Squad Owner`, `User B: Squad Peer`, `User C: Non-Member Outsider`) using either real Supabase Magic Link / Admin test-token login endpoint gated strictly when `NODE_ENV !== 'production'` / test-only setup, or Playwright `storageState` files generated in `global-setup.ts`.
   - Each test suite creates a fresh isolated squad (`squad_id`) so parallel/repeated runs never collide.
3. **Network & External Service Determinism**:
   - Local mock HTTP server (bound to a test harness or `page.route` / test-only target) for `/api/jobs/parse-url` OpenGraph + JSON-LD E2E tests (note: SSRF check blocks `127.0.0.1` by default, so E2E verifies SSRF rejection on `127.0.0.1` / `169.254.169.254` AND tests manual fallback + mocked external stats/parser responses cleanly).
   - Valid minimal `%PDF-1.4` fixture stored exclusively in `tests/fixtures/sample-resume.pdf` (plus invalid `.txt` disguised as `.pdf` in `tests/fixtures/invalid-magic.pdf`).
4. **Verification Command**: `npm run test:e2e` executes Playwright headless Chromium across desktop (`1280×800`) and mobile (`390×844`) projects with screenshot/trace on failure.

### 4.2 4-Tier Test Sizing (Scaled to N = 42 Features)

| Tier | Category | Target Test Count | Scope Mapped to N = 42 Features |
|---|---|---|---|
| **Tier 1** | Smoke & Shell Health | **8 tests** | `/api/health`, `/login` render, unauthenticated redirect guard, root `/`, theme toggle (`Obsidian Radar` ↔ `Warm Paper Studio`), desktop left rail vs mobile bottom bar, empty states on fresh squad, `Cmd+K` open/close |
| **Tier 2** | Core Single-User Feature Journeys | **17 tests** | Create squad (`F-09`), invite preview (`F-10`), post job + manual fallback (`F-14`), duplicate warning (`F-16`), upvote & pin (`F-17`), deadline radar click + badges (`F-18`), filter/sort (`F-19`), Triple Board View Switcher (`F-20`), propose mock with 3 UTC slots + TZ badge (`F-23`,`F-24`), post question + Markdown sanitization + Blur-to-Reveal (`F-29`–`F-31`), coverage meter + progress toggles (`F-32`,`F-33`), profile edit + external stats fallback (`F-34`,`F-38`), PDF upload + `<iframe>` preview + fallback download (`F-35`,`F-36`), keyboard chords `G J`/`G M`/`G Q`/`G R` (`F-41`), seeded war-room smoke verification (`F-42`) |
| **Tier 3** | Edge, Negative, Security & Responsive Cases | **10 tests** | Invalid invite code (`F-11`), non-member 403/404 isolation on `/s/[otherSquadId]/*` (`F-13`), SSRF URL rejection (`127.0.0.1`, `169.254.169.254`, `10.0.0.1`) (`F-15`), PDF triple validation rejection (wrong extension, >10MB, bad `%PDF-` magic bytes) (`F-35`), mock decline/slot-edit resets approvals (`F-26`), XSS payload stripped in Question Markdown (`F-30`), mobile viewport layout & Pulse Sheet (`F-04`), `prefers-reduced-motion` Offer celebration (`F-22`), URL `?action=new` deep trigger, loading skeleton presence (`F-06`) |
| **Tier 4** | Multi-User Real-Time & End-to-End War Room Journeys | **7 tests** | **J1**: Owner creates squad → Peer previews `/join/[code]` & joins (`F-09`–`F-11`)<br>**J2**: Owner posts & pins job → Peer sees live update & updates status pill to `Offer` → Offer Celebration banner (`F-17`,`F-21`,`F-22`)<br>**J3**: Owner proposes mock with 3 slots → Peer + Owner confirm availability & `Approve` → deterministic `LOCKED` transition + `.ics` download + GCal link + Post-Mock Rubric (`F-23`–`F-28`)<br>**J4**: Peer uploads PDF resume → Owner views `<iframe>` preview, posts anchored comment → Peer resolves comment (`F-35`–`F-37`)<br>**J5**: Live Squad Presence Bar shows both online members & active sections (`F-39`)<br>**J6**: Real-Time Squad Pulse Drawer & Weekly Momentum Strip update live across tabs (`F-40`)<br>**J7**: Question comment thread & Squad Coverage Meter sync across 2 members (`F-32`,`F-33`) |
| **Total** | **Playwright E2E Suite** | **42 E2E specs/cases** | 1:1 coverage across all 42 features (`F-01`–`F-42`) |

*(Note: Complemented by `tests/unit/**` Vitest + RTL tests covering all algorithmic/validation units listed in Acceptance Criteria, `tests/rls/**` Docker PostgreSQL tests proving RLS + RPCs across all 18 tables + `resumes` bucket, and one-time idempotency execution of `npm run seed:dev` + `supabase/seed.sql`.)*
