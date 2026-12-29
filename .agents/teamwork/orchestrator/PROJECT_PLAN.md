# Seekrs Master Project Plan & Reconciled Architecture

This document reconciles Survey 1 (`teamwork_explorer_survey_1`), Survey 2 (`teamwork_explorer_survey_2`), and Survey 3 (`teamwork_explorer_survey_3`) into the single authoritative blueprint for `PROJECT.md`, `CONTRACTS.md`, and the 4-developer parallel execution.

## 1. Environment & Toolchain Decisions
- **Package Manager**: `npm` (`package-lock.json`).
- **Pinned Versions** (verified against Node `v22.23.4` and `registry.npmjs.org`):
  - `next@^16.5.3`, `react@^19.3.1`, `react-dom@^19.3.1`
  - `typescript@^5.9.3` (strict: `true`, `noUncheckedIndexedAccess: true`; NOT `7.1.2` which breaks `eslint-config-next`)
  - `eslint@^9.39.5` + `eslint-config-next@^16.5.3` (NOT `10.17.0`)
  - `@types/node@^22.13.14`, `@types/react@^19.3.4`, `@types/react-dom@^19.3.0`
  - Tailwind CSS v4 (`tailwindcss@^4.3.5`, `@tailwindcss/postcss@^4.3.5`, `tw-animate-css@^1.5.0`) + `shadcn@4.24.1` (`radix-ui@^1.10.1`, `lucide-react@^1.96.0`, `cmdk@^1.1.1`, `class-variance-authority@^0.7.1`, `clsx@^2.1.1`, `tailwind-merge@^3.7.3`)
  - `@supabase/supabase-js@^2.121.0`, `@supabase/ssr@^0.12.7`
  - `zod@^3.25.76` (standardized on v3 across all 4 developers)
  - `next-themes@^0.4.6`
  - `react-markdown@^10.1.0`, `remark-gfm@^4.0.1`, `rehype-highlight@^7.0.2`, `rehype-sanitize@^6.0.0` (with `[rehypeSanitize, rehypeHighlight]` order so XSS is stripped before code highlighting)
  - `vitest@^5.1.2`, `vite@^8.4.6`, `@vitejs/plugin-react@^6.4.0`, `@testing-library/react@^16.3.3`, `@testing-library/dom@^10.4.2`, `@testing-library/jest-dom@^8.0.0`, `jsdom@^31.3.0`
  - `pg@^8.23.1`, `@types/pg@^8.23.1`, `tsx@^4.19.0`, `dotenv@^16.4.7`
  - `@playwright/test@^1.66.1`, `ws@^8.23.4`, `@types/ws@^8.18.2`
  - `server-only` (explicitly enforce server-only module boundaries for `admin.ts`, `ssrf.ts`, etc.)
- **Container Runtime Auto-Detection**:
  - Local environment has rootless `podman 6.2.1` with `docker.io/library/postgres:16-alpine` cached, while `/var/run/docker.sock` is inactive/permission-denied.
  - `scripts/test-rls.mjs` and `tests/e2e/global-setup.ts` MUST auto-detect `CONTAINER_RUNTIME` -> `docker info` -> `podman info` and manage `postgres:16-alpine` without `docker compose`.
- **Playwright Browser Resolution**:
  - Install Playwright Chromium (`npx playwright install chromium`) OR fall back to `/usr/bin/google-chrome` (`157.0.8103.38`) if `~/.cache/ms-playwright` is unavailable.

## 2. Canonical Route & API Map
- `/` — Root smart router (unauthenticated Mission Control landing -> `/login`; authenticated 0 squads -> `/squads/new` / onboarding; authenticated >=1 squad -> `/s/[lastSquadId]/jobs`)
- `/login` — Google OAuth, GitHub OAuth, Email Magic Link (`?next=` preserved)
- `/auth/callback` — OAuth/Magic Link code exchange (validates relative `next` path against open-redirect!)
- `/join/[code]` — Invite preview via `get_invite_preview(code)` + 1-click join / sign-in redirect
- `/squads/new` — Create squad (`create_squad_with_owner`)
- `/s/[squadId]` — Redirects to `/s/[squadId]/jobs`
- `/s/[squadId]/jobs` — Shared Job Opportunities Board (`?action=new`, `?job=[id]`)
- `/s/[squadId]/mocks` — Mock Interview Proposal-to-Lock Scheduler & Rubric (`?action=new`, `?mock=[id]`)
- `/s/[squadId]/questions` — Shared Interview Question Vault (`?action=new`, `?q=[id]`)
- `/s/[squadId]/roster` — Squad Roster, Member Profile Drawer, External Stats & PR-Style Peer Resume Lab (`?member=[userId]`, `?action=upload-resume`)
- `/s/[squadId]/settings` — Squad metadata, invite code copy/regenerate, member management
- **APIs**:
  - `GET /api/health` (Scaffold)
  - `POST /api/jobs/parse-url` (Dev 2)
  - `GET /api/mocks/[proposalId]/ics` (Dev 3)
  - `POST /api/resumes/upload` (Dev 4)
  - `GET /api/resumes/signed-url` (Dev 4)
  - `POST /api/stats/refresh` & `GET /api/stats/[userId]` (Dev 4)

## 3. Reconciled Ownership & Execution Phases
- **Phase 1: Contract & Scaffold (`teamwork_worker_scaffold`)**
  - Creates `PROJECT.md`, `CONTRACTS.md`, `.gitignore`, `.env.example`, `package.json`, `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`, `components.json`, `vitest.config.ts`, `vitest.rls.config.ts`, `playwright.config.ts`, `eslint.config.mjs`.
  - Creates `supabase/migrations/0001_init_schema.sql` .. `0004_realtime.sql`, `supabase/seed.sql`, `scripts/seed-dev.ts`, `scripts/fixtures/seed-resume.pdf`, `scripts/test-rls.mjs`.
  - Creates `tests/rls/00_supabase_shim.sql`, `tests/rls/rls.test.ts` (full 18-table + `resumes` storage + 6 RPCs verification), `tests/setup/vitest.setup.ts`, `tests/fixtures/sample-resume.pdf`, `tests/fixtures/invalid-magic.pdf`.
  - Creates `src/types/database.ts`, `src/types/domain.ts`, `src/lib/validators/{common,squad,job,mock,question,profile,pdf}.ts`, `src/lib/supabase/{client,server,middleware,admin}.ts`, `src/lib/utils.ts`, `src/lib/activity.ts`, `src/app/globals.css`, `src/app/layout.tsx`, `src/app/api/health/route.ts`, `src/components/ui/*` (shadcn/ui), `src/components/shared/{EmptyState,PageSkeleton,ThemeToggle,ErrorBanner}.tsx`.
  - Runs `git init`, `npm install`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:rls`, `npm run build`, and tests idempotent double-execution of `supabase/seed.sql` on Podman Postgres.
- **Phase 2: 4 Parallel Developer Sub-orchestrators + Parallel E2E Testing Orchestrator**
  - `dev_1_shell_squads` (`teamwork_orchestrator`): Auth, Squads, War Room Shell, PresenceBar, SquadPulseDrawer, MomentumStrip, CommandPalette (`Cmd+K` + chords `G J`, `G M`, `G Q`, `G R`).
  - `dev_2_jobs` (`teamwork_orchestrator`): Jobs Board, SSRF-hardened URL Auto-Parser, Duplicate Warning, Pinning/Upvoting, 14-day Deadline Radar Ribbon, Triple View Switcher (`Board`/`Matrix`/`Agenda`), Status Matrix, Offer Celebration.
  - `dev_3_mocks` (`teamwork_orchestrator`): Mock Scheduler, TZ Heatmap, Slot Availability & Quorum RPC integration (`cast_mock_decision`, `evaluate_and_lock_mock_proposal`, `update_mock_slots_and_reset`), RFC-5545 `.ics` export, Google Calendar deep link, Live Countdown, Post-Mock Rubric Pad.
  - `dev_4_vault_roster` (`teamwork_orchestrator`): Interview Question Vault (safe Markdown `[rehypeSanitize, rehypeHighlight]`, Blur-to-Reveal, Squad Coverage Meter, filters, per-member progress, threaded comments) + Squad Roster & Profiles + 6h `external_stats_cache` + PR-Style Peer Resume Lab (triple PDF validation, signed URL `<iframe>` + fallback download, anchored `resume_comments` with Resolve/Reopen).
  - `e2e_testing_orchestrator` (`teamwork_orchestrator`): Dual-Track opaque-box E2E test suite (`TEST_INFRA.md`, `tests/e2e/local-supabase-server.ts`, `tests/e2e/global-setup.ts`, 42 Playwright tests across Tiers 1–4, `TEST_READY.md`).
- **Phase 3: Final Integration, Seed Verification & Tier 5 Adversarial Hardening**
  - `final_integration_orchestrator`: Runs full `typecheck`, `lint`, `test`, `test:rls`, `build`, idempotent `supabase/seed.sql` + `scripts/seed-dev.ts` verification, and `test:e2e` Tiers 1–4 until 100% pass.
  - `tier5_hardening_orchestrator`: White-box Challenger -> Worker -> Reviewer adversarial coverage hardening (Tier 5).
- **Phase 4: Dual Independent Review Gate + Challenger + Forensic Auditor**
  - `Reviewer_1` (Code Quality, Architecture, Security, SSRF, PDF, Secret Scan, RLS)
  - `Reviewer_2` (Product Completeness R1–R6, UI/UX, Seed Data, Empty States, Responsive, E2E)
  - `teamwork_challenger` (Empirical adversarial verification)
  - `teamwork_auditor` (Forensic Integrity Audit — binary veto)
  - Must achieve `VERDICT: PASS` from BOTH `Reviewer_1` and `Reviewer_2` in the same review cycle + `CLEAN` audit before reporting to Sentinel.
