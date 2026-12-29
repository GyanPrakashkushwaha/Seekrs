# BRIEFING — 2026-12-27T04:55:00Z

## Mission
Build Milestone M3 (`F-05`, `F-06`, `F-23`–`F-28`): Mock Interview Proposal-to-Lock Scheduler, Timezone Heatmap, RFC-5545 `.ics` & Google Calendar export, and Post-Mock Feedback & Rubric Pad.

## 🔒 My Identity
- Archetype: teamwork_worker
- Roles: implementer, qa, specialist
- Working directory: /home/gyan/Internship/Seekrs/.agents/teamwork/dev_3_mocks
- Original parent: 33418fb6-07a4-4add-bc70-e70d34083f7d
- Milestone: M3 (Mock Interview Proposal-to-Lock Scheduler, Timezone Heatmap & Rubric)

## 🔒 Key Constraints
- Exclusive Write Ownership: `src/app/s/[squadId]/mocks/**`, `src/app/api/mocks/**`, `src/components/mocks/**`, `src/lib/actions/mocks.ts`, `src/lib/queries/mocks.ts`, `src/lib/timezone.ts`, `src/lib/ics.ts`, `src/lib/gcal.ts`, `tests/unit/mocks/**`.
- Do NOT run `npm run build` or `npm install`.
- Do NOT import `src/lib/queries/jobs.ts` (query `public.jobs` directly via `src/lib/supabase/server.ts` per `CONTRACTS.md` §6.3).
- TypeScript `strict: true` and `noUncheckedIndexedAccess: true`.
- Zod v3 APIs only (`src/lib/validators/mock.ts`).
- Verify with `npx tsc --noEmit`, scoped `npx eslint`, and `npx vitest run tests/unit/mocks`.

## Current Parent
- Conversation ID: 33418fb6-07a4-4add-bc70-e70d34083f7d
- Updated: 2026-12-27T04:55:00Z

## Task Summary
- **What to build**: Timezone/ICS/GCal utilities, `/api/mocks/[proposalId]/ics` route, `mocks` server actions & queries, `/s/[squadId]/mocks` page + loading + interactive scheduler/heatmap/rubric components, and comprehensive unit tests.
- **Success criteria**: Typecheck, ESLint, and Vitest unit tests all pass cleanly with zero integrity shortcuts.
- **Interface contracts**: `/home/gyan/Internship/Seekrs/CONTRACTS.md`
- **Code layout**: `/home/gyan/Internship/Seekrs/PROJECT.md` §5

## Key Decisions Made
- Starting investigation & design of M3 utilities, server actions/queries, API route, UI components, and unit tests.

## Change Tracker
- **Files modified**: (pending)
- **Build status**: not yet run
- **Pending issues**: none

## Quality Status
- **Build/test result**: not yet run
- **Lint status**: not yet run
- **Tests added/modified**: none yet

## Artifact Index
- `/home/gyan/Internship/Seekrs/CONTRACTS.md` — Authoritative contracts & RPC signatures
- `/home/gyan/Internship/Seekrs/src/lib/validators/mock.ts` — Zod schemas for mock proposals, slots, availability, decisions, rubrics
- `/home/gyan/Internship/Seekrs/supabase/migrations/0003_rpcs.sql` — Atomic RPCs for mock decisions, availability, slot reset, and deterministic auto-lock
