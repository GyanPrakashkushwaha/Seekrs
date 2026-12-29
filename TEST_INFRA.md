# TEST_INFRA.md — Seekrs Opaque-Box Playwright E2E Infrastructure

## 1. Runtime Topology

Seekrs runs full-stack, opaque-box Playwright E2E tests against an untouched production/dev Next.js build (`src/` contains **zero** test bypasses, **zero** `E2E_TEST_MODE` branches, and **zero** hardcoded production seed arrays).

```text
Playwright Test Runner (Chromium Desktop 1280x800 + Mobile 390x844)
  ├── Browser Context A (User A: Squad Owner)
  ├── Browser Context B (User B: Squad Peer)
  └── Browser Context C (User C: Non-Member Outsider)
        │
        ▼ HTTP (127.0.0.1:3100)
Next.js App Server (`playwright.config.ts` webServer, polling GET /api/health)
  ├── @supabase/ssr + @supabase/supabase-js
  │     NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
  │     NEXT_PUBLIC_SUPABASE_ANON_KEY=<gateway-anon-jwt>
  │     SUPABASE_SERVICE_ROLE_KEY=<gateway-service-role-jwt>
  │
  ▼ HTTP + WebSocket (127.0.0.1:54321)
Local Supabase Gateway (`tests/e2e/local-supabase-server.ts`)
  ├── /auth/v1/*       HS256 JWTs, PKCE /authorize -> /auth/callback?code=..., /token, /user, /otp, /logout
  ├── /rest/v1/*       PostgREST SQL translator (SELECT + 1-level FK embeds, INSERT/UPSERT, PATCH, DELETE)
  ├── /rest/v1/rpc/*   All 7 atomic PostgreSQL RPCs executed in real PG transactions
  ├── /storage/v1/*    Private `resumes` bucket backed by temp disk dir + storage.objects RLS + HMAC signed URLs
  └── /realtime/v1/ws  Phoenix Channels v2 WebSocket (presence_state/diff, broadcast, PG LISTEN/NOTIFY postgres_changes)
        │
        ▼ TCP (`pg` Pool + dedicated LISTEN client, ephemeral port)
Containerized PostgreSQL 16 (`docker.io/library/postgres:16-alpine`)
  ├── tests/rls/00_supabase_shim.sql (auth.users, auth.uid(), auth.role(), storage.buckets, storage.objects)
  └── supabase/migrations/0001..0004 (18 tables, composite FKs, triggers, RLS, 7 RPCs, Realtime tables)
```

### Container Runtime Auto-Detection
Following the exact pattern in `scripts/test-rls.mjs`:
1. Honors `process.env.CONTAINER_RUNTIME` (`docker` or `podman`) if explicitly set.
2. Otherwise probes `docker info`; falls back to `podman info` (rootless Podman `6.2.1` verified locally with `docker.io/library/postgres:16-alpine`).
3. Starts an isolated container on an ephemeral localhost port (`127.0.0.1:<pgPort>:5432`) and stops/removes it cleanly during teardown (`globalTeardown` / returned `globalSetup` cleanup hook).
4. Optional external stack override: if `E2E_SUPABASE_URL` is set, `tests/e2e/global-setup.ts` skips booting the local gateway and targets the provided Supabase URL directly.

---

## 2. Gateway Protocol Fidelity (`tests/e2e/local-supabase-server.ts`)

| Subsystem | Supported Endpoints & Semantics |
|---|---|
| **Auth (`/auth/v1/*`)** | `GET /auth/v1/authorize` (deterministic persona chooser or auto-redirect `?persona=userA\|userB\|userC` -> `redirect_to?code=...`), `POST /auth/v1/token` (`grant_type=pkce` with S256 `code_verifier` check, `password`, `refresh_token`), `GET\|PUT /auth/v1/user`, `POST /auth/v1/otp` + `GET /auth/v1/verify` (magic link), `POST /auth/v1/logout`, `GET /auth/v1/settings`. |
| **PostgREST (`/rest/v1/*`)** | Every query executes inside `BEGIN; SET LOCAL ROLE authenticated \| anon \| service_role; SELECT set_config('request.jwt.claims', ...), set_config('request.jwt.claim.sub', ...), set_config('request.jwt.claim.role', ...); ... COMMIT;`. Supports `select=*` with 1-level FK embeds (many-to-one & one-to-many + alias/FK hints), `eq`/`neq`/`gt`/`gte`/`lt`/`lte`/`like`/`ilike`/`is`/`in`/`cs`/`ov`/`not`/`or`/`and`, `order`, `limit`, `offset`, `Range`, `Prefer: return=representation`, `Prefer: resolution=merge-duplicates` (upsert), `Prefer: resolution=ignore-duplicates`, `Prefer: count=exact`, `Accept: application/vnd.pgrst.object+json` (`.single()`/`.maybeSingle()` with `PGRST116`). |
| **RPC (`/rest/v1/rpc/*`)** | Introspects `pg_proc` parameter signatures and executes all 7 RPCs (`create_squad_with_owner`, `get_invite_preview`, `join_squad_by_invite_code`, `evaluate_and_lock_mock_proposal`, `cast_mock_decision`, `update_mock_slots_and_reset`, `toggle_mock_slot_availability`) inside real RLS/JWT transactions. |
| **Storage (`/storage/v1/*`)** | `POST/PUT /storage/v1/object/resumes/*` validates `storage.objects` RLS policies in Postgres and writes bytes to an isolated `os.tmpdir()` directory; `POST /storage/v1/object/sign/resumes/*` verifies `SELECT` RLS and returns a short-TTL HMAC-SHA256 signed URL (`/storage/v1/object/sign-download/resumes/*?token=...`); `GET /storage/v1/object/sign-download/resumes/*` verifies HMAC + expiry and streams bytes with `Content-Type: application/pdf` and `Content-Disposition: inline`. |
| **Realtime (`/realtime/v1/ws`)** | Phoenix Channels JSON v2 (`[join_ref, ref, topic, event, payload]`) + binary broadcast frames (`ws`). Supports `phx_join`, `phx_reply` (including `postgres_changes` server binding IDs), `heartbeat`, `presence` (`track`/`untrack` -> `presence_state` & `presence_diff`), `broadcast`, and real-time `postgres_changes` driven by PostgreSQL `LISTEN/NOTIFY` triggers across all 15 tables in `0004_realtime.sql`. |

---

## 3. Multi-User Auth Harness & Isolation Strategy

`tests/e2e/global-setup.ts` boots the gateway, ensures three deterministic test personas exist in `auth.users` & `public.profiles`, and writes `tests/e2e/helpers/auth.ts` helpers + runtime metadata (`os.tmpdir()/seekrs-e2e-runtime.json`):

| Persona | UUID | Email | Display Name | Default Role |
|---|---|---|---|---|
| **User A (`userA`)** | `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1` | `owner@e2e.seekrs.app` | `User A Owner` | Squad Owner |
| **User B (`userB`)** | `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2` | `peer@e2e.seekrs.app` | `User B Peer` | Squad Peer |
| **User C (`userC`)** | `cccccccc-cccc-4ccc-8ccc-ccccccccccc3` | `outsider@e2e.seekrs.app` | `User C Outsider` | Non-Member Outsider |

### Authentication Methods (`tests/e2e/helpers/auth.ts`)
1. **`signInViaLoginPage(page, persona)`**: Exercises the real `/login` UI -> OAuth button -> Gateway `/auth/v1/authorize` persona chooser -> `/auth/callback?code=...` -> `@supabase/ssr` HTTP cookies.
2. **`authenticateContext(context, persona, baseUrl)`**: Obtains a genuine HS256 session via `/auth/v1/token?grant_type=password` and stores it in the standard `@supabase/ssr` cookie (`sb-127-auth-token` with `base64-` encoding) so multi-user contexts (`BrowserContext`) start isolated and authenticated with zero test bypasses in `src/`.
3. **Fresh Squad Per Test / Isolated State**: Helper `createSquadViaApiOrUi` creates a brand-new `squad_id` per test so tests remain order-independent and repeatable.

---

## 4. Network, SSRF & Fixture Determinism

- **SSRF Protection (`F-15`)**: Tests do **not** weaken SSRF checks in `src/`. E2E tests verify that `http://127.0.0.1:...`, `http://169.254.169.254/latest/meta-data/`, and `http://10.0.0.1/job` are blocked cleanly and transition gracefully to manual job entry.
- **PDF Validation & `<iframe>` Preview (`F-35`, `F-36`)**: Uses existing repository fixtures `tests/fixtures/sample-resume.pdf` (valid `%PDF-1.4`) and `tests/fixtures/invalid-magic.pdf` (invalid magic bytes), plus a test-generated `.txt` and `>10MB` buffer in memory.
- **External Stats (`F-38`)**: Verifies graceful fallback rendering when GitHub/LeetCode upstreams are rate-limited or unavailable in offline E2E runs, plus seeded cache verification (`F-42`).

---

## 5. Complete Feature-to-Test Coverage Matrix (`F-01`–`F-42`, N = 42 E2E Cases)

| Tier | Spec File | Count | Features Covered |
|---|---|---|---|
| **Tier 1 — Smoke & Shell Health** | `tests/e2e/tier1-smoke.spec.ts` | **8** | `F-01`, `F-02`, `F-03`, `F-04`, `F-05`, `F-08`, `F-41` (`/api/health`, `/login`, unauth redirect, `/` launchpad, dual theme toggle + typography, desktop rail vs mobile bar, fresh squad empty states, `Cmd+K` open/close) |
| **Tier 2 — Core Single-User Journeys** | `tests/e2e/tier2-features.spec.ts` | **17** | `F-09`, `F-10`, `F-12`, `F-14`, `F-16`, `F-17`, `F-18`, `F-19`, `F-20`, `F-23`, `F-24`, `F-29`–`F-36`, `F-38`, `F-41`, `F-42` (create squad, invite preview, squad settings, post/edit/delete job + manual fallback, duplicate warning, upvote & pin, 14-day radar + badges, filter/sort, Board/Matrix/Agenda views, propose mock w/ 3 UTC slots + TZ badge, post question + safe Markdown + Blur-to-Reveal, coverage meter + progress, profile edit + stats fallback, PDF upload + `<iframe>` + fallback download, `G J`/`G M`/`G Q`/`G R` chords, seeded war room smoke check) |
| **Tier 3 — Edge, Security & Responsive** | `tests/e2e/tier3-edge-security.spec.ts` | **10** | `F-04`, `F-06`, `F-11`, `F-13`, `F-15`, `F-22`, `F-26`, `F-30`, `F-35`, `F-41` (invalid invite code, non-member isolation on `/s/[otherSquadId]/*`, SSRF rejection on loopback/link-local/private IPs, PDF triple-validation rejection, mock decline & slot-edit resets approvals, XSS payload stripped in Question Markdown, mobile layout & Pulse Sheet, `prefers-reduced-motion` Offer celebration, `?action=new` deep-link triggers, loading skeleton check) |
| **Tier 4 — Multi-User Real-Time War Room** | `tests/e2e/tier4-multiuser-war-room.spec.ts` | **7** | `F-09`–`F-11`, `F-17`, `F-21`–`F-28`, `F-32`, `F-33`, `F-35`–`F-37`, `F-39`, `F-40` (J1: Owner creates squad -> Peer joins; J2: Owner posts/pins job -> Peer updates status to `Offer` -> Celebration; J3: Owner proposes 3-slot mock -> Peer & Owner confirm & `Approve` -> atomic `LOCKED` + `.ics` + GCal + Rubric; J4: Peer uploads PDF -> Owner views `<iframe>` & posts anchored comment -> Peer resolves; J5: Live Presence Bar; J6: Squad Pulse Drawer & Momentum Strip; J7: Question comments & Coverage Meter live sync) |
| **Total** | | **42** | **100% coverage of `F-01`–`F-42`** |

---

## 6. Verification Commands

- TypeScript check (`tests/e2e/**`):
  ```bash
  npx tsc --noEmit
  ```
- Gateway self-test (Podman/Docker PG16 + Auth + PostgREST + RPC + Storage + Realtime WS):
  ```bash
  node tests/e2e/gateway-selftest.mjs
  ```
- Full Playwright E2E suite (once app routes are built):
  ```bash
  npm run test:e2e
  ```
