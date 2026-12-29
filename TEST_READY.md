# TEST_READY.md — Seekrs E2E Test Suite Ready

## Status: READY FOR EXECUTION

The opaque-box Playwright E2E test infrastructure (`tests/e2e/**`, `TEST_INFRA.md`, `playwright.config.ts`) is complete, verified for TypeScript/ESLint cleanliness and gateway fidelity against containerized PostgreSQL 16 (`Podman`), and covers all **42 features (`F-01`–`F-42`)** across **42 Playwright specs** in Tiers 1–4 with **zero** test bypasses in `src/`.

---

## 1. Test Runner & Verification Commands

### Full Playwright E2E Suite (after production build `npm run build`)
```bash
npm run test:e2e
```
* Target desktop only:
  ```bash
  npx playwright test --project=desktop
  ```
* Target mobile only:
  ```bash
  npx playwright test --project=mobile
  ```
* Optional external Supabase override:
  ```bash
  E2E_SUPABASE_URL=https://... E2E_SUPABASE_ANON_KEY=... E2E_SUPABASE_SERVICE_ROLE_KEY=... npm run test:e2e
  ```

### Infrastructure & Static Verification Commands (Verified Passing)
* Gateway self-test (Podman/Docker PG16 + Auth PKCE/OTP + PostgREST + 7 RPCs + Storage RLS/Signed URL + Realtime WS Presence/PG NOTIFY + Seeded `SEEKRS26`):
  ```bash
  node tests/e2e/gateway-selftest.mjs
  ```
* TypeScript strict check (`tests/e2e/**` + workspace):
  ```bash
  npx tsc --noEmit
  ```
* ESLint check (`tests/e2e/**`):
  ```bash
  npx eslint tests/e2e
  ```
* Playwright test discovery:
  ```bash
  npx playwright test --list --project=desktop
  ```

---

## 2. Coverage Summary (Tiers 1–4 = 42 E2E Scenarios)

| Tier | Spec File | Cases | Scope |
|---|---|---|---|
| **Tier 1 — Smoke & Shell Health** | `tests/e2e/tier1-smoke.spec.ts` | **8** (`T1-01`–`T1-08`) | `/api/health`, `/login` providers & `?next=`, protected route auth redirect, `/` landing & onboarding, Obsidian Radar <-> Warm Paper Studio theme toggle, desktop left rail vs mobile bottom nav bar, fresh squad empty states (zero fake prod data), `Cmd+K`/`Ctrl+K` command palette |
| **Tier 2 — Core Single-User Journeys** | `tests/e2e/tier2-features.spec.ts` | **17** (`T2-01`–`T2-17`) | Create squad, `/join/[code]` non-sensitive preview, `/s/[squadId]/settings` metadata & invite code, job CRUD, inline duplicate warning, upvoting & Pinned Priorities, 14-day Deadline Radar Ribbon + badges, job filter/sort, Board/Matrix/Agenda switcher, mock proposal + UTC slots + viewer TZ badge, question Markdown + Blur-to-Reveal, Squad Coverage Meter, roster profile edit + stats fallback, PDF upload + native `<iframe>` + download card, `G J`/`G M`/`G Q`/`G R` chords, real OAuth PKCE `/login -> /auth/v1/authorize -> /auth/callback` flow, seeded `SEEKRS26` war room smoke check |
| **Tier 3 — Edge, Negative, Security & Responsive** | `tests/e2e/tier3-edge-security.spec.ts` | **10** (`T3-01`–`T3-10`) | Invalid invite code handling, non-member outsider (`userC`) RLS + UI + `/api/resumes/signed-url` isolation, SSRF rejection (`127.0.0.1`, `169.254.169.254`, `10.0.0.1`) + manual fallback, triple PDF validation rejections (bad magic bytes, non-PDF extension/MIME, `>10MB`), mock decline & slot-edit approval reset, Markdown XSS sanitization (`<script>`, `onerror`, `javascript:`), mobile `390x844` bottom tab bar & Pulse Sheet, `prefers-reduced-motion: reduce` Offer celebration, `?action=new` deep-links & URL cleanup, zero unhandled page errors across all squad routes |
| **Tier 4 — Multi-User Real-Time War Room** | `tests/e2e/tier4-multiuser-war-room.spec.ts` | **7** (`T4-01`–`T4-07`) | **J1**: Owner creates squad -> Peer previews & joins -> Roster sync; **J2**: Owner posts & pins job -> Peer sees live update & sets `Offer` -> Celebration banner; **J3**: Owner proposes 3-slot mock -> both confirm & `Approve` -> atomic `LOCKED` + RFC-5545 `.ics` + GCal link + Post-Mock Rubric; **J4**: Peer uploads PDF -> Owner views `<iframe>` & posts anchored comment -> Peer resolves; **J5**: Live Squad Presence Bar (User A + User B online); **J6**: Real-Time Squad Pulse Drawer live `activity_events` update; **J7**: Threaded question comments & Coverage Meter sync |
| **Total** | **4 spec files** | **42** | **100% of `F-01`–`F-42`** |

---

## 3. Feature Coverage Checklist (`F-01`–`F-42`)

- [x] `F-01` App Router, TS strict, health endpoint (`T1-01`, `T1-04`)
- [x] `F-02` Dual Theme Obsidian Radar / Warm Paper Studio (`T1-05`)
- [x] `F-03` Typography tokens (`T1-05`)
- [x] `F-04` Responsive App Shell — desktop rail / mobile bottom bar + Pulse Sheet (`T1-06`, `T3-07`)
- [x] `F-05` Rich empty states across all workspaces (`T1-07`)
- [x] `F-06` Route loading & transition health (`T3-10`)
- [x] `F-07` 18-table SQL schema, RPCs, Zod contracts (`gateway-selftest.mjs`, `T2-01`–`T4-07`)
- [x] `F-08` Auth providers, `/login`, `/auth/callback` PKCE, protected route redirect (`T1-02`, `T1-03`, `T2-16`)
- [x] `F-09` Create Squad via `create_squad_with_owner` (`T2-01`, `T4-01`)
- [x] `F-10` Invite Link Preview via `get_invite_preview` (`T2-02`, `T4-01`)
- [x] `F-11` Join Squad via `join_squad_by_invite_code` & invalid code error (`T3-01`, `T4-01`)
- [x] `F-12` Multi-squad `/` launchpad & Squad Settings (`T1-04`, `T2-03`)
- [x] `F-13` Strict `squad_id` RLS isolation across UI, PostgREST, Storage & APIs (`T3-02`, `gateway-selftest.mjs`)
- [x] `F-14` Job Opportunity CRUD (`T2-04`)
- [x] `F-15` Smart URL Auto-Parser SSRF protection + manual fallback (`T3-03`)
- [x] `F-16` Inline duplicate job opportunity warning (`T2-05`)
- [x] `F-17` Upvoting & Pinned Priorities (`T2-06`, `T4-02`)
- [x] `F-18` 14-day Deadline Radar Ribbon + `<48h`/`<7d` badges (`T2-07`)
- [x] `F-19` Job filtering & sorting (`T2-08`)
- [x] `F-20` Triple Board View Switcher: `Board` / `Matrix` / `Agenda` (`T2-09`)
- [x] `F-21` Real-time Per-Member Status Matrix (`T4-02`)
- [x] `F-22` Offer Celebration Moment + `prefers-reduced-motion` safety (`T3-08`, `T4-02`)
- [x] `F-23` Propose Mock Interview with 2–4 UTC slots (`T2-10`, `T4-03`)
- [x] `F-24` Timezone-Smart Mock Slot Overlap Heatmap & viewer TZ badge (`T2-10`, `T4-03`)
- [x] `F-25` Per-slot availability & `Approve`/`Decline` decisions (`T4-03`)
- [x] `F-26` Deterministic atomic auto-lock & clean reset on decline/slot edit (`T3-05`, `T4-03`, `gateway-selftest.mjs`)
- [x] `F-27` RFC-5545 `.ics` export & Google Calendar deep link (`T4-03`)
- [x] `F-28` Post-Mock Feedback & Rubric Pad (`T4-03`)
- [x] `F-29` Post Interview Question (`T2-11`)
- [x] `F-30` Safe Markdown rendering & XSS sanitization (`T2-11`, `T3-06`)
- [x] `F-31` Blur-to-Reveal Interview Practice Mode (`T2-11`)
- [x] `F-32` Squad Coverage Meter (`T2-12`, `T4-07`)
- [x] `F-33` Per-member question progress & threaded comments (`T2-12`, `T4-07`)
- [x] `F-34` Squad Roster & profile drawer/edit (`T2-13`)
- [x] `F-35` Peer Resume Lab triple PDF validation & upload (`T2-14`, `T3-04`, `T4-04`)
- [x] `F-36` Short-TTL signed URL, native `<iframe>` PDF preview & fallback download (`T2-14`, `T4-04`)
- [x] `F-37` Anchored Peer Resume Comments with Resolve/Reopen (`T4-04`)
- [x] `F-38` Cached GitHub/LeetCode telemetry with graceful fallback (`T2-13`, `T2-17`)
- [x] `F-39` Live Squad Presence Bar (`T4-05`, `gateway-selftest.mjs`)
- [x] `F-40` Real-Time Squad Pulse Feed & Weekly Momentum Strip (`T4-06`, `gateway-selftest.mjs`)
- [x] `F-41` `Cmd+K` Command Palette, `G J`/`G M`/`G Q`/`G R` chords, `?action=new` deep-links (`T1-08`, `T2-15`, `T3-09`)
- [x] `F-42` One-time idempotent mock data seed `SEEKRS26` (`T2-17`, `gateway-selftest.mjs`)

---

## 4. Infrastructure Artifacts

- `/home/gyan/Internship/Seekrs/TEST_INFRA.md`
- `/home/gyan/Internship/Seekrs/playwright.config.ts`
- `/home/gyan/Internship/Seekrs/tests/e2e/local-supabase-server.ts`
- `/home/gyan/Internship/Seekrs/tests/e2e/global-setup.ts`
- `/home/gyan/Internship/Seekrs/tests/e2e/global-teardown.ts`
- `/home/gyan/Internship/Seekrs/tests/e2e/gateway-selftest.mjs`
- `/home/gyan/Internship/Seekrs/tests/e2e/helpers/auth.ts`
- `/home/gyan/Internship/Seekrs/tests/e2e/helpers/fixtures.ts`
- `/home/gyan/Internship/Seekrs/tests/e2e/tier1-smoke.spec.ts`
- `/home/gyan/Internship/Seekrs/tests/e2e/tier2-features.spec.ts`
- `/home/gyan/Internship/Seekrs/tests/e2e/tier3-edge-security.spec.ts`
- `/home/gyan/Internship/Seekrs/tests/e2e/tier4-multiuser-war-room.spec.ts`
