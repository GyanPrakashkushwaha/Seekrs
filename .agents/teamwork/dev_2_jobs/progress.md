# Progress — `dev_2_jobs` (M2)

Last visited: 2026-12-27T05:00:00Z

## Completed Steps
- Implemented `src/lib/ssrf.ts` (bitwise IPv4 & IPv6 CIDR blocking, IPv4-mapped IPv6 extraction, DNS verification & pinned lookup via `node:http`/`node:https`, max 3 redirects, 5s timeout, 1MB cap).
- Implemented `src/lib/job-parser.ts` (JSON-LD `schema.org/JobPosting`, OpenGraph, `<title>`/meta fallback, HTML entity decoding, work mode inference).
- Implemented `src/app/api/jobs/parse-url/route.ts` (auth, Zod validation, `CONTRACTS.md` §5 response envelopes).
- Implemented `src/lib/deadline-radar.ts` (deadline classification, 14-day radar buckets, duplicate detection, pinned priority sorting, filtering/sorting).
- Implemented `src/lib/queries/jobs.ts` and `src/lib/actions/jobs.ts`.

## Current Step
- Implementing Jobs UI components (`src/components/jobs/**`) and routes (`src/app/s/[squadId]/jobs/page.tsx`, `loading.tsx`).
