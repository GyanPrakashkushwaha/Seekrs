# BRIEFING — 2026-12-27T04:55:00Z

## Mission
Implement Milestone M2 (`F-05`, `F-06`, `F-14`–`F-22`): SSRF-Hardened Smart URL Auto-Parser, Jobs CRUD/Actions/Queries, 14-day Deadline Radar, Triple Board View Switcher, Real-time Per-Member Status Matrix, Offer Celebration Moment, and comprehensive Vitest unit tests.

## 🔒 My Identity
- Archetype: teamwork_worker
- Roles: implementer, qa, specialist
- Working directory: /home/gyan/Internship/Seekrs/.agents/teamwork/dev_2_jobs
- Original parent: 33418fb6-07a4-4add-bc70-e70d34083f7d
- Milestone: M2 — Shared Jobs Board, SSRF Parser, Deadline Radar & Status Matrix

## 🔒 Key Constraints
- Exclusive write ownership: `src/app/s/[squadId]/jobs/**`, `src/app/api/jobs/**`, `src/components/jobs/**`, `src/lib/actions/jobs.ts`, `src/lib/queries/jobs.ts`, `src/lib/ssrf.ts`, `src/lib/job-parser.ts`, `src/lib/deadline-radar.ts`, `tests/unit/jobs/**`.
- Do NOT touch files outside exclusive ownership.
- Do NOT run `npm run build` or `npm install`.
- TypeScript `strict: true` and `noUncheckedIndexedAccess: true`.
- Zod v3 APIs only (`zod@^3.25.76`).
- `server-only` on `src/lib/ssrf.ts`, `src/lib/supabase/server.ts`.

## Current Parent
- Conversation ID: 33418fb6-07a4-4add-bc70-e70d34083f7d
- Updated: 2026-12-27T04:55:00Z

## Task Summary
- **What to build**: SSRF-hardened URL parser (`ssrf.ts`, `job-parser.ts`, `/api/jobs/parse-url`), server actions & queries (`actions/jobs.ts`, `queries/jobs.ts`), deadline radar math (`deadline-radar.ts`), Jobs Board UI (`src/app/s/[squadId]/jobs/*`, `src/components/jobs/*`), and unit tests (`tests/unit/jobs/*`).
- **Success criteria**: `npx tsc --noEmit`, `npx eslint ...`, and `npx vitest run tests/unit/jobs` all pass with 0 errors and genuine, thorough implementations.
- **Interface contracts**: `/home/gyan/Internship/Seekrs/CONTRACTS.md`
- **Code layout**: `/home/gyan/Internship/Seekrs/PROJECT.md`

## Key Decisions Made
- Use Node built-in `node:http` and `node:https` with custom `lookup` function, `AbortController`, manual redirect handling (max 3 hops), 5000ms timeout, and 1,048,576-byte body cap in `src/lib/ssrf.ts` (zero external `undici` dependency needed since `package.json` doesn't list `undici`).
- Implement bitwise IPv4 & IPv6 CIDR matching via `node:net` (`isIPv4`, `isIPv6`), handling IPv4-mapped IPv6 (`::ffff:0:0/96` in both dotted and hex forms) by extracting the 32-bit IPv4 address and checking against all blocked IPv4 CIDRs.

## Change Tracker
- **Files modified**: None yet (starting implementation)
- **Build status**: Not run yet
- **Pending issues**: Implement all M2 deliverables and verify with tsc/eslint/vitest

## Quality Status
- **Build/test result**: Pending
- **Lint status**: Pending
- **Tests added/modified**: Pending

## Artifact Index
- `/home/gyan/Internship/Seekrs/.agents/teamwork/dev_2_jobs/DISPATCH.md` — Dispatch instructions
- `/home/gyan/Internship/Seekrs/.agents/teamwork/dev_2_jobs/progress.md` — Heartbeat log
