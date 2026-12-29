# BRIEFING — 2026-12-27T04:54:11Z

## Mission
Implement Milestone M4 for Seekrs: Shared Interview Question Vault, Squad Roster & Profiles, 6h External Stats Cache (GitHub/LeetCode), PR-Style Peer Resume Lab, and comprehensive unit tests (`F-05`, `F-06`, `F-29`–`F-38`).

## 🔒 My Identity
- Archetype: teamwork_worker
- Roles: implementer, qa, specialist
- Working directory: /home/gyan/Internship/Seekrs/.agents/teamwork/dev_4_vault_roster
- Original parent: 33418fb6-07a4-4add-bc70-e70d34083f7d
- Milestone: M4 — Question Vault, Squad Roster, Profiles, External Stats & PR-Style Peer Resume Lab

## 🔒 Key Constraints
- Exclusive Write Ownership ONLY:
  - `src/app/s/[squadId]/questions/**`
  - `src/app/s/[squadId]/roster/**`
  - `src/app/api/resumes/**`
  - `src/app/api/stats/**`
  - `src/components/questions/**`
  - `src/components/roster/**`
  - `src/lib/actions/{questions.ts,profiles.ts,resumes.ts}`
  - `src/lib/queries/{questions.ts,roster.ts}`
  - `src/lib/pdf-validation.ts`
  - `src/lib/external-stats.ts`
  - `tests/unit/questions/**`
  - `tests/unit/roster/**`
- NEVER run `npm run build` or `npm install`.
- NEVER import `src/lib/queries/jobs.ts` — query `public.jobs` directly via `src/lib/supabase/server.ts`.
- Use Zod v3 APIs exclusively (`zod@^3.25.76`).
- Markdown XSS Safety: `rehypePlugins={[rehypeSanitize, rehypeHighlight]}` in exact order.
- TypeScript `strict: true` and `noUncheckedIndexedAccess: true`.
- Keep `import 'server-only'` intact in `src/lib/supabase/server.ts` / `admin.ts`.

## Current Parent
- Conversation ID: 33418fb6-07a4-4add-bc70-e70d34083f7d
- Updated: 2026-12-27T04:54:11Z

## Task Summary
- **What to build**: Interview Question Vault, MarkdownViewer with XSS sanitization + Blur-to-Reveal + Squad Coverage Meter + Threaded Comments, Squad Roster & Profile Drawer/Edit, External Stats Cache (GitHub/LeetCode 6h TTL + fallback), PR-Style Peer Resume Lab (PDF upload/signed-url/iframe/anchored comments + Resolve/Reopen), and unit tests.
- **Success criteria**: `npx tsc --noEmit`, scoped `npx eslint`, and `npx vitest run tests/unit/questions tests/unit/roster` all pass with 0 errors.
- **Interface contracts**: `/home/gyan/Internship/Seekrs/CONTRACTS.md`
- **Code layout**: `/home/gyan/Internship/Seekrs/PROJECT.md`

## Key Decisions Made
- Initialized workspace and verified shared scaffold types, validators, migrations, and fixtures.

## Change Tracker
- **Files modified**: None yet (planning phase)
- **Build status**: Not yet run
- **Pending issues**: Implement all M4 modules and unit tests

## Quality Status
- **Build/test result**: Pending
- **Lint status**: Pending
- **Tests added/modified**: Pending

## Artifact Index
- `/home/gyan/Internship/Seekrs/.agents/teamwork/dev_4_vault_roster/DISPATCH.md` — Assignment log
- `/home/gyan/Internship/Seekrs/.agents/teamwork/dev_4_vault_roster/progress.md` — Liveness heartbeat
