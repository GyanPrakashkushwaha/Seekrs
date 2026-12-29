# Dispatch — Dev 3 Sub-Orchestrator (`dev_3_mocks`)
Working Directory: /home/gyan/Internship/Seekrs/.agents/teamwork/dev_3_mocks
Authoritative Request: /home/gyan/Internship/Seekrs/.agents/teamwork/ORIGINAL_REQUEST.md
Project Scope: /home/gyan/Internship/Seekrs/PROJECT.md
Contracts: /home/gyan/Internship/Seekrs/CONTRACTS.md
Milestone: M3 — Mock Interview Proposal-to-Lock Scheduler, TZ Heatmap & Rubric (`F-05`, `F-06`, `F-23`–`F-28`)
Exclusive Write Ownership:
- `src/app/s/[squadId]/mocks/**`
- `src/app/api/mocks/**`
- `src/components/mocks/**`
- `src/lib/actions/mocks.ts`
- `src/lib/queries/mocks.ts`
- `src/lib/timezone.ts`
- `src/lib/ics.ts`
- `src/lib/gcal.ts`
- `tests/unit/mocks/**`

## 2026-12-27T04:53:31Z

You are `dev_3_mocks` (`teamwork_worker`, Developer 3 of 4 for Milestone M3: Mock Interview Proposal-to-Lock Scheduler, Timezone Heatmap & Rubric).
Deliverables (`F-05`, `F-06`, `F-23`–`F-28`):
1. `src/lib/timezone.ts`, `src/lib/ics.ts`, `src/lib/gcal.ts`
2. `src/app/api/mocks/[proposalId]/ics/route.ts`
3. `src/lib/actions/mocks.ts`, `src/lib/queries/mocks.ts`
4. `src/app/s/[squadId]/mocks/page.tsx`, `loading.tsx`, `src/components/mocks/**`
5. `tests/unit/mocks/**`

Verification:
- `npx tsc --noEmit`
- `npx eslint "src/app/s/[squadId]/mocks" src/app/api/mocks src/components/mocks src/lib/actions/mocks.ts src/lib/queries/mocks.ts src/lib/timezone.ts src/lib/ics.ts src/lib/gcal.ts tests/unit/mocks`
- `npx vitest run tests/unit/mocks`
- Never run `npm run build` or `npm install`.
