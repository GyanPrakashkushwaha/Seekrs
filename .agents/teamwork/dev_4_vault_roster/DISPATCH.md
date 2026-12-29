# Dispatch — Dev 4 Sub-Orchestrator (`dev_4_vault_roster`)
Working Directory: /home/gyan/Internship/Seekrs/.agents/teamwork/dev_4_vault_roster
Authoritative Request: /home/gyan/Internship/Seekrs/.agents/teamwork/ORIGINAL_REQUEST.md
Project Scope: /home/gyan/Internship/Seekrs/PROJECT.md
Contracts: /home/gyan/Internship/Seekrs/CONTRACTS.md
Milestone: M4 — Question Vault, Squad Roster, Profiles, External Stats & PR-Style Peer Resume Lab (`F-05`, `F-06`, `F-29`–`F-38`)
Exclusive Write Ownership:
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

## 2026-12-27T04:53:31Z
Assigned M4 Deliverables (`F-05`, `F-06`, `F-29`–`F-38`):
1. Shared Interview Question Vault (`/s/[squadId]/questions/page.tsx`, `loading.tsx`, `src/components/questions/**`, `src/lib/actions/questions.ts`, `src/lib/queries/questions.ts`).
2. Squad Roster, Profiles & 6h External Stats Cache (`/s/[squadId]/roster/page.tsx`, `loading.tsx`, `src/components/roster/**`, `src/lib/actions/profiles.ts`, `src/lib/queries/roster.ts`, `src/lib/external-stats.ts`, `src/app/api/stats/**`).
3. PR-Style Peer Resume Lab (`src/lib/pdf-validation.ts`, `src/app/api/resumes/upload/route.ts`, `src/app/api/resumes/signed-url/route.ts`, `src/lib/actions/resumes.ts`, `src/components/roster/**`).
4. Unit Tests (`tests/unit/questions/**`, `tests/unit/roster/**`).
Verify with `npx tsc --noEmit`, scoped `npx eslint`, and `npx vitest run tests/unit/questions tests/unit/roster`.
