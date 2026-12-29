# BRIEFING — 2026-12-27T04:30:56Z

## Mission
Specify exact database, RLS, RPC, storage, security, seed, and validation contracts for Seekrs (R1–R6 + Acceptance Criteria + Follow-up Seed) in `analysis.md` and `handoff.md` before parallel implementation.

## 🔒 My Identity
- Archetype: teamwork_explorer
- Roles: explorer, synthesizer
- Working directory: /home/gyan/Internship/Seekrs/.agents/teamwork/teamwork_explorer_survey_2
- Original parent: 33418fb6-07a4-4add-bc70-e70d34083f7d
- Milestone: Survey (Database, Security & Backend Contracts)

## 🔒 Key Constraints
- Read-only investigation — do NOT create or modify any source files in `/home/gyan/Internship/Seekrs` (only write to `.agents/teamwork/teamwork_explorer_survey_2/`).
- Cover all 18 required tables, complete RLS + `storage.objects` + Docker Postgres RLS shims, 6 atomic RPCs, SSRF-protected `/api/jobs/parse-url`, triple PDF validation & signed URLs, RFC-5545 `.ics` & Google Calendar deep links, `external_stats_cache` (6h+ TTL), all Zod schemas for `src/lib/validators/`, and idempotent mock data seed contracts (`supabase/seed.sql` + `scripts/seed-dev.ts`).

## Current Parent
- Conversation ID: 33418fb6-07a4-4add-bc70-e70d34083f7d
- Updated: 2026-12-27T04:30:56Z

## Investigation State
- **Explored paths**:
  - `/home/gyan/Internship/Seekrs/.agents/teamwork/ORIGINAL_REQUEST.md` (lines 1–56)
  - `/home/gyan/Internship/Seekrs/.agents/teamwork/orchestrator/BRIEFING.md`
  - `/home/gyan/Internship/Seekrs` (greenfield)
- **Key findings**:
  - Environment has Node v22.23.4, npm 10.9.9, Docker 29.10.2, psql 18.3.
  - Composite `(id, squad_id)` FKs + `is_squad_member(uuid)` prevent cross-squad IDOR at both RLS and FK layers.
  - Server-side `/api/resumes/upload` is required to enforce `%PDF-` magic bytes before Storage write.
  - Both `supabase/seed.sql` (deterministic UUIDs + `ON CONFLICT DO NOTHING` + relative timestamps) and `scripts/seed-dev.ts` (real `%PDF-1.4` storage upload + `admin.createUser` idempotency) are required.
- **Unexplored areas**: None within read-only Survey scope.

## Key Decisions Made
- Delivered full contracts in `analysis.md` and 5-component `handoff.md`.

## Artifact Index
- `/home/gyan/Internship/Seekrs/.agents/teamwork/teamwork_explorer_survey_2/DISPATCH.md` — Dispatch log
- `/home/gyan/Internship/Seekrs/.agents/teamwork/teamwork_explorer_survey_2/progress.md` — Heartbeat log
- `/home/gyan/Internship/Seekrs/.agents/teamwork/teamwork_explorer_survey_2/analysis.md` — Full DB, RLS, RPC, Security, Validator & Seed Contracts
- `/home/gyan/Internship/Seekrs/.agents/teamwork/teamwork_explorer_survey_2/handoff.md` — 5-Component Handoff Report
