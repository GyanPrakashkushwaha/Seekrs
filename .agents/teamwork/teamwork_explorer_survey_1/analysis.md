# Environment, Tooling & E2E Harness Analysis — Seekrs

**Core Summary:** `/home/gyan/Internship/Seekrs` is an uninitialized empty workspace with Node `v22.23.4`, npm `10.9.9`, `psql` `18.3`, and Google Chrome `157.0.8103.38`, where the Docker daemon is inactive/inaccessible (`permission denied` on `/var/run/docker.sock`) and `docker compose` is absent, **but rootless Podman `6.2.1` is fully operational and now has `docker.io/library/postgres:16-alpine` (PostgreSQL `16.16`) cached locally**. Pinning `typescript` to `^5.9.3` (not `latest` `7.1.2`), `eslint` to `^9.39.5` (not `latest` `10.17.0`), and using Tailwind CSS v4 (`^4.3.5`) with `shadcn@4.24.1` avoids peer-dependency breakage, while a `tests/e2e/` local Supabase-compatible HTTP/WebSocket gateway backed by Podman PostgreSQL 16 enables full multi-user Playwright E2E testing with zero external credentials and zero test bypasses in `src/`.

---

## 1. Local Development Environment Audit

### 1.1 Workspace & Git Status
- **Path**: `/home/gyan/Internship/Seekrs`
- **Contents (`ls -la`)**: Only `.agents/` exists; no `package.json`, `tsconfig.json`, `.gitignore`, or source files exist yet.
- **Git (`git status`, `git log`)**: `fatal: not a git repository`. Scaffold must run `git init` and establish `.gitignore` (ignoring `node_modules/`, `.next/`, `.env*.local`, `playwright-report/`, `test-results/`, and keeping `.agents/` untracked or excluded per project preference).

### 1.2 Installed Runtimes, CLI Tools & Caches

| Tool / Path | Status | Exact Observed Version / Details | Impact / Action Required |
|---|---|---|---|
| `node` | Installed (`/usr/bin/node`) | `v22.23.4` | Meets `next@16.5.3` (`>=20.9.0`) and `vitest@5.1.2` (`^22.12.0`). |
| `npm` / `npx` | Installed (`/usr/bin/npm`, `/usr/bin/npx`) | `10.9.9` | Use `npm` (`package-lock.json`) as the sole package manager. |
| `pnpm` | **Not found** | — | Do not use `pnpm` in scripts or docs; standardize on `npm`. |
| `docker` | Installed (`/usr/bin/docker`), **daemon unusable** | `Docker version 29.10.2, build 1.fc45`; `systemctl is-active docker` -> `inactive`; `/var/run/docker.sock` is `srw-rw---- root docker`; user `gyan` (`uid=1000`, groups `gyan,wheel,input`) gets `permission denied`; `sudo -n` requires password | **Blocking risk if scripts hardcode `docker`.** Scripts must auto-detect `docker` vs `podman`. |
| `docker compose` / `docker-compose` / `podman-compose` | **Not found** | `docker: unknown command: docker compose` | Do not depend on Compose files for `test:rls` or `test:e2e`; use single `docker run` / `podman run` commands. |
| `podman` | **Installed & working rootless** (`/usr/bin/podman`) | `podman version 6.2.1`; storage `/home/gyan/.local/share/containers/storage` (`amd64`); `podman.socket` disabled (`inactive`), CLI works directly | **Verified working container runtime.** `docker.io/library/postgres:16-alpine` (`f67ed0fd7192`, 310 MB, PostgreSQL `16.16`) is pulled and cached! |
| `psql` | Installed (`/usr/bin/psql`) | `psql (PostgreSQL) 18.3` (`postgresql-18.3-12.fc45.x86_64`) | Useful for debugging; local `postgres`/`pg_ctl`/`initdb` server binaries are not installed. |
| `supabase` CLI | **Not found** globally | Not on `$PATH`; `supabase@3.8.0` exists on npm | Do not require global `supabase`; run SQL migrations/RLS tests directly via `pg` / `psql` against `postgres:16-alpine`. |
| `playwright` CLI & browser cache | **Not found** | `playwright` not on `$PATH`; `~/.cache/ms-playwright` does not exist | Install `@playwright/test` locally (`devDependencies`), and either run `npx playwright install chromium` or use system Chrome. |
| `google-chrome` | **Installed & headless-verified** (`/usr/bin/google-chrome`) | `Google Chrome 157.0.8103.38` | Both `google-chrome --headless --dump-dom about:blank` and `--no-sandbox` succeed cleanly (outputs `<html><head></head><body></body></html>`). |
| `firefox` | Installed (`/usr/bin/firefox`) | Present (SELinux `restorecon` warning on `.config/mozilla`) | Prefer Chromium / Google Chrome for Playwright. |
| npm registry & container registry | **Online** | Queried `registry.npmjs.org` and pulled `docker.io/library/postgres:16-alpine` (~1.1 MiB/s) | Packages and Playwright browser binaries can be installed cleanly via `npm`. |

### 1.3 Verified Container Networking Proof
Executed rootless Podman Postgres 16 container lifecycle test:
```bash
CID=$(podman run -d --rm -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=seekrs_test -p 15432:5432 docker.io/library/postgres:16-alpine)
PGPASSWORD=postgres psql -h 127.0.0.1 -p 15432 -U postgres -d seekrs_test -c "SELECT version();"
# -> PostgreSQL 16.16 on x86_64-pc-linux-musl, compiled by gcc (Alpine 15.2.0) 15.2.0, 64-bit
podman stop "$CID"
```
**Container Runtime Detection Rule for `scripts/test-rls.*` and `tests/e2e/`:**
1. Respect `process.env.CONTAINER_RUNTIME` if explicitly set (`docker` or `podman`).
2. Otherwise probe `docker info` (succeeds in standard CI/Docker environments).
3. If `docker info` fails, probe `podman info` (succeeds locally on this workstation).
4. Execute `run -d --rm -p <ephemeral-port>:5432 ... docker.io/library/postgres:16-alpine` and always `stop` in a `finally` / `trap EXIT` cleanup handler.

---

## 2. Recommended Package Versions & Toolchain Configuration

### 2.1 Compatibility Traps Discovered via Registry Audit
1. **`typescript@latest` is `7.1.2` — DO NOT USE `latest`:**
   - `eslint-config-next@16.5.3` specifies `"typescript": ">=4.8.4 <6.1.0"` in `peerDependencies`.
   - Pin **`"typescript": "^5.9.3"`** (`5.9.3` is latest 5.x stable) to ensure clean `npm install`, ESLint compatibility, and predictable Next.js 16 typechecking.
2. **`eslint@latest` is `10.17.0` — DO NOT USE `latest`:**
   - `eslint-config-next@16.5.3` pulls `eslint-plugin-react@^7.37.0` (`"eslint": "^3 || ... || ^9.7"`) and `eslint-plugin-jsx-a11y@^6.10.0` (`"eslint": "^3 || ... || ^9"`), neither of which allows ESLint 10.
   - Pin **`"eslint": "^9.39.5"`** (`maintenance` dist-tag).
3. **`@types/node@latest` is `26.6.12` — MATCH LOCAL NODE 22:**
   - Pin **`"@types/node": "^22.13.14"`** (`ts5.0` dist-tag) so `tsc` targets APIs guaranteed present in Node `v22.23.4` (and satisfies `vitest@5.1.2` `^22.0.0 || >=24.0.0`).
4. **`zod` v3 vs v4 Ecosystem Split:**
   - `zod@latest` is `4.6.7`, while `zod@3.25.76` is the final v3 release. `shadcn@4.24.1` depends on `zod@^4.2.0` as a CLI tool dependency, which does **not** force app code to use v4.
   - **Recommendation:** Standardize app code on **`"zod": "^3.25.76"`** (or explicitly mandate `"zod": "^4.6.7"` in `CONTRACTS.md` with documented v4 API rules like 2-arg `z.record(z.string(), schema)` and `.issues`). Pinning `^3.25.76` is lowest-friction across all 4 developers and avoids subtle v3/v4 API mismatches.
5. **Tailwind CSS v4 vs v3 + shadcn/ui:**
   - `tailwindcss@latest` is `4.3.5` (`@tailwindcss/postcss@4.3.5`) and `shadcn@latest` is `4.24.1`, which natively scaffolds Tailwind v4 + React 19 + `tw-animate-css@^1.5.0`.
   - **Recommendation: Use Tailwind CSS v4 (`^4.3.5`) + `@tailwindcss/postcss` (`^4.3.5`) + `shadcn@4.24.1`.**
   - Key config:
     - `postcss.config.mjs`: `{ plugins: { "@tailwindcss/postcss": {} } }`
     - `src/app/globals.css`: `@import "tailwindcss";`, `@import "tw-animate-css";`, `@custom-variant dark (&:is(.dark *));`, and `@theme inline { ... }` mapping Obsidian Radar (`#09090B`, `#111216`, `#181A20`, `#23262F`, `#6366F1`/`#818CF8`) and Warm Paper Studio CSS variables for `next-themes` (`attribute="class"`).
6. **`rehype-highlight` + `rehype-sanitize` Plugin Ordering Trap:**
   - `rehype-sanitize@6.0.0` strips `className` attributes (`language-*`, `hljs-*`) by default!
   - If `rehypePlugins={[rehypeHighlight, rehypeSanitize]}` runs with default schema, syntax highlighting classes are stripped.
   - **Fix:** Either place `rehypeSanitize` **before** `rehypeHighlight` (`rehypePlugins={[rehypeSanitize, rehypeHighlight]}`) OR pass a custom `rehypeSanitize` schema extending `defaultSchema` to allow `code`/`span` `className` matching `/^(language-|hljs)/` while stripping all unsafe tags/handlers (`script`, `onerror`, `javascript:` URIs). Putting `[rehypeSanitize, rehypeHighlight]` sanitizes raw HTML/MDAST *before* `lowlight`/`rehype-highlight` generates safe `hljs-*` `<span>` tokens — verify with a unit test against XSS payloads!

### 2.2 Exact Recommended `dependencies` & `devDependencies`

#### `dependencies`
| Package | Recommended Version | Registry Verified Latest | Purpose |
|---|---|---|---|
| `next` | `^16.5.3` | `16.5.3` | App Router, Server Actions, Route Handlers, Middleware |
| `react` | `^19.3.1` | `19.3.1` | React 19 runtime |
| `react-dom` | `^19.3.1` | `19.3.1` | React 19 DOM |
| `@supabase/supabase-js` | `^2.121.0` | `2.121.0` | Auth, PostgREST, RPC, Realtime + Presence, Storage |
| `@supabase/ssr` | `^0.12.7` | `0.12.7` | Cookie-based SSR & Middleware Supabase client (`peerDep: ^2.114.0`) |
| `zod` | `^3.25.76` | `4.6.7` (`3.25.76` final v3) | Strict schema validation for forms, server actions, API routes |
| `next-themes` | `^0.4.6` | `0.4.6` | Obsidian Radar (dark) / Warm Paper Studio (light) switching |
| `lucide-react` | `^1.96.0` | `1.96.0` | Iconography |
| `radix-ui` | `^1.10.1` | `1.10.1` | Unified Radix primitives for shadcn/ui v4 (plus any individual `@radix-ui/react-*` if `shadcn` adds them) |
| `cmdk` | `^1.1.1` | `1.1.1` | `Cmd+K` global command palette (`shadcn` Command component) |
| `class-variance-authority` | `^0.7.1` | `0.7.1` | Component variant styling |
| `clsx` | `^2.1.1` | `2.1.1` | Conditional classnames |
| `tailwind-merge` | `^3.7.3` | `3.7.3` | Tailwind class deduplication (`cn()`) |
| `react-markdown` | `^10.1.0` | `10.1.0` | Question Vault Markdown rendering (`react >= 18`) |
| `remark-gfm` | `^4.0.1` | `4.0.1` | GitHub-Flavored Markdown tables, task lists, strikethrough |
| `rehype-highlight` | `^7.0.2` | `7.0.2` | Code block syntax highlighting (via `lowlight` / `highlight.js`) |
| `rehype-sanitize` | `^6.0.0` | `6.0.0` | HTML sanitization against XSS |

#### `devDependencies`
| Package | Recommended Version | Registry Verified Latest | Purpose |
|---|---|---|---|
| `typescript` | `^5.9.3` | `7.1.2` (`5.9.3` pinned) | TypeScript compiler (`"strict": true`, satisfies `eslint-config-next <6.1.0`) |
| `@types/node` | `^22.13.14` | `26.6.12` (`ts5.0` pinned) | Node 22 types matching local runtime |
| `@types/react` | `^19.3.4` | `19.3.4` | React 19 types |
| `@types/react-dom` | `^19.3.0` | `19.3.0` | React DOM 19 types |
| `tailwindcss` | `^4.3.5` | `4.3.5` | Tailwind CSS v4 core |
| `@tailwindcss/postcss` | `^4.3.5` | `4.3.5` | Tailwind v4 PostCSS plugin |
| `tw-animate-css` | `^1.5.0` | `1.5.0` | Animation utilities for `shadcn` Tailwind v4 components |
| `eslint` | `^9.39.5` | `10.17.0` (`9.39.5` pinned) | ESLint 9 (`maintenance`), compatible with all Next 16 ESLint plugins |
| `eslint-config-next` | `^16.5.3` | `16.5.3` | Next.js flat-config ESLint rules |
| `vitest` | `^5.1.2` | `5.1.2` | Unit & integration test runner |
| `vite` | `^8.4.6` | `8.4.6` | Vite bundler for Vitest |
| `@vitejs/plugin-react` | `^6.4.0` | `6.4.0` | React JSX transform for Vitest (`peerDep: vite ^8.0.0`) |
| `@testing-library/react` | `^16.3.3` | `16.3.3` | React 19 component testing |
| `@testing-library/dom` | `^10.4.2` | `10.4.2` | Peer dependency for Testing Library |
| `@testing-library/jest-dom` | `^8.0.0` | `8.0.0` | DOM assertion matchers |
| `jsdom` | `^31.3.0` | `31.3.0` | Browser DOM simulation in Vitest |
| `pg` | `^8.23.1` | `8.23.1` | PostgreSQL client for RLS test runner & E2E local harness |
| `@types/pg` | `^8.23.1` | `8.23.1` | TypeScript definitions for `pg` |
| `@playwright/test` | `^1.66.1` | `1.66.1` | Multi-context E2E browser testing |
| `ws` | `^8.23.4` | `8.23.4` | WebSocket server for local E2E Realtime/Presence emulator |
| `@types/ws` | `^8.18.2` | `8.18.2` | TypeScript definitions for `ws` |

### 2.3 Toolchain & Script Configuration
- **`tsconfig.json`**:
  - `"strict": true`, `"noUncheckedIndexedAccess": true`, `"noEmit": true`, `"isolatedModules": true`, `"moduleResolution": "bundler"`, `"jsx": "react-jsx"`, `"paths": { "@/*": ["./src/*"] }`.
  - Include `next-env.d.ts`, `**/*.ts`, `**/*.tsx`, `.next/types/**/*.ts` — exclude `supabase/`, `playwright-report/`, `test-results/`.
- **`package.json` scripts**:
  - `"dev": "next dev --turbopack"`
  - `"build": "next build"`
  - `"start": "next start"`
  - `"typecheck": "tsc --noEmit"`
  - `"lint": "eslint ."`
  - `"test": "vitest run"`
  - `"test:rls": "node scripts/test-rls.mjs"` (auto-detects `docker` or `podman`, boots `postgres:16-alpine` on an ephemeral port, applies `supabase/migrations/*.sql` + `tests/helpers/supabase-shims.sql`, runs `vitest run --config vitest.rls.config.ts`, stops container in `finally`)
  - `"test:e2e": "playwright test"` (starts local Podman/Docker Postgres + local Supabase emulator + `next start` / `next dev` via `webServer` / `globalSetup`)
- **Playwright Browser Resolution (`playwright.config.ts`)**:
  - Recommended: run `npx playwright install chromium` during setup so standard Playwright Chromium is cached in `~/.cache/ms-playwright`.
  - Fallback / Zero-Download Option: if `~/.cache/ms-playwright` is absent or `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` is set (and `/usr/bin/google-chrome` exists), pass `launchOptions: { executablePath: '/usr/bin/google-chrome' }` (or `channel: 'chrome'`). Note: we verified `/usr/bin/google-chrome` (`157.0.8103.38`) runs headless both with and without `--no-sandbox` cleanly!

---

## 3. Clean Playwright E2E Architecture Without External Supabase Cloud Credentials

### Design Constraints to Satisfy Simultaneously
1. **Zero fake production data & zero integrity violations**: Production code in `src/` must contain no hardcoded mock users, no fake seed arrays, and no `if (testMode) skipAuth()` backdoors.
2. **Real PostgreSQL RLS, migrations & atomic RPCs**: E2E tests must exercise actual SQL migrations, `is_squad_member()`, `create_squad_with_owner`, `join_squad_by_invite_code`, `get_invite_preview`, `evaluate_and_lock_mock_proposal`, `cast_mock_decision`, `update_mock_slots_and_reset`, and Storage `resumes` rules — not in-memory JS stubs that diverge from Postgres behavior.
3. **Multi-user real-time workflow**: Two+ independent Playwright `browser.newContext()` sessions (Peer A & Peer B) must authenticate cleanly, share squad state, see Live Squad Presence Bar updates, upload/preview real PDF bytes in `<iframe src=...>`, and verify offer celebrations / `.ics` downloads.

### Recommended Architecture: Out-of-Process Local Supabase Gateway (`tests/e2e/local-supabase-server.ts`) + Podman/Docker Postgres 16

Instead of modifying `src/` with test adapters, keep `src/` **100% standard `@supabase/supabase-js` + `@supabase/ssr`** and point `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_ANON_KEY` (only during `npm run test:e2e`) at a **test-only local HTTP + WebSocket Supabase Gateway** inside `tests/e2e/`:

```
Playwright Browser Context A (Peer A) ──┐
Playwright Browser Context B (Peer B) ──┼──> Next.js App (127.0.0.1:3100, untouched src/)
                                        │        │  (@supabase/ssr + @supabase/supabase-js)
                                        │        ▼
                                        └──> Local Supabase Gateway (tests/e2e/local-supabase-server.ts, 127.0.0.1:<port>)
                                                 ├── /auth/v1/*       (HS256 JWTs, /authorize -> /auth/callback?code=..., /token, /user, /otp)
                                                 ├── /rest/v1/*       (PostgREST query + /rpc/* -> pg transaction with SET LOCAL ROLE authenticated + request.jwt.claims)
                                                 ├── /storage/v1/*    (Disk temp dir + RLS check against storage.objects + HMAC-signed PDF serving for <iframe>)
                                                 └── /realtime/v1/ws  (Phoenix Channels JSON WS for Presence + postgres_changes/broadcast fan-out)
                                                          │
                                                          ▼
                                             Podman/Docker postgres:16-alpine (ephemeral port)
                                             (Exact supabase/migrations/*.sql + tests/helpers/supabase-shims.sql)
```

#### Why This Design Achieves Zero Integrity Violations
1. **Production Code Purity (`src/`)**: Zero `E2E_TEST_MODE` branches, zero `pg` imports in `src/`, zero client-bundle leaks, zero auth bypasses. The exact same `next build` output works against both Supabase Cloud and the E2E gateway.
2. **Real Auth & SSR Cookies**: `/auth/v1/authorize?provider=github` (or `google` / `/auth/v1/otp` magic link) issues an auth code that redirects to Next.js's real `/auth/callback?code=...` route, which runs `supabase.auth.exchangeCodeForSession(code)` and sets real `@supabase/ssr` HTTP cookies! For multi-user tests, a deterministic test-persona query param on the gateway's local OAuth page (e.g. clicking "Continue as Test Peer A / Peer B" rendered by the local gateway's `/auth/v1/authorize` endpoint, or calling `/auth/v1/token?grant_type=password` for seeded `tests/e2e` users) creates genuine signed JWT sessions per browser context.
3. **Real Postgres RLS & Atomic RPCs**: Every `/rest/v1/` and `/rest/v1/rpc/` request executes inside a `pg` transaction:
   ```sql
   BEGIN;
   SET LOCAL ROLE authenticated; -- or anon if no valid JWT
   SELECT set_config('request.jwt.claims', $1, true);
   SELECT set_config('request.jwt.claim.sub', $2, true);
   -- execute translated query or SELECT * FROM public.<rpc>(...)
   COMMIT;
   ```
   This guarantees `auth.uid()`, `public.is_squad_member()`, and `SELECT ... FOR UPDATE` concurrency locks execute on real PostgreSQL 16.
4. **Real PDF Storage & `<iframe>` Preview**: `/storage/v1/object/resumes/...` verifies the caller's JWT & squad membership against `storage.objects` RLS policies in Postgres, persists the uploaded PDF bytes to a temp directory (`os.tmpdir()`), and `/storage/v1/object/sign/resumes/...` returns a real short-TTL HMAC-signed HTTP URL that renders natively in the browser `<iframe>` with `Content-Type: application/pdf` and `Content-Disposition: inline`.
5. **Real Multi-User Presence & Live Updates**: The `ws` server implements the Phoenix Channel frames (`phx_join`, `phx_reply`, `heartbeat`, `presence`, `presence_state`, `presence_diff`, `broadcast`, `postgres_changes`) expected by `@supabase/realtime-js`. When Peer A and Peer B open the workspace in two Playwright contexts, Presence syncs live, and mutations notify connected subscribers (or trigger `router.refresh()` / realtime listeners).
6. **External SSRF & Stats Endpoints in E2E**:
   - Smart URL Auto-Parser (`R3`): Playwright can serve a local mock job-posting HTML fixture from an ephemeral test HTTP server — note carefully that SSRF protection blocks `127.0.0.1`! To test BOTH SSRF blocking (`http://127.0.0.1/...` -> 400/rejected) AND happy-path parsing in E2E cleanly, either:
     - Use a dedicated E2E test-only fixture URL tested via unit/integration tests with mocked DNS/fetch, and test manual job entry + SSRF rejection of `http://127.0.0.1` in E2E, OR
     - Avoid weakening SSRF rules in `src/` (never whitelist `127.0.0.1` in app code!). In E2E, verify SSRF blocks `http://127.0.0.1:...` gracefully and transitions cleanly to manual fallback / completes job creation! That preserves 100% security integrity.
   - GitHub/LeetCode telemetry (`R6`): `external_stats_cache` gracefully handles rate-limit/offline fallback as required by R6; unit/integration tests mock `fetch` for live parse validation.

#### Practical Caveat on the Local Supabase Gateway
- Writing a generic full-spec PostgREST parser is unnecessary; the gateway in `tests/e2e/local-supabase-server.ts` only needs to support the PostgREST query patterns actually used in `src/` (table CRUD, `select=...` with single-level foreign-key joins if used, `eq`/`in`/`ilike`/`gte`/`lte`/`order`/`limit`, `Prefer: return=representation`, `rpc/*`, `upsert`). Keeping DB access in `src/` clean (explicit RPCs + straightforward `.from().select()` queries rather than deeply nested 4-level PostgREST embeds) makes both the app and the E2E gateway rock-solid and fast!
- Optionally, if `process.env.E2E_SUPABASE_URL` is provided (e.g., an external local Supabase CLI stack in a developer's environment), `tests/e2e/global-setup.ts` can target it instead of starting the local gateway.

---

## 4. Verification Summary of All Audited Claims
- Directory listing & git checks executed directly in `/home/gyan/Internship/Seekrs`.
- Binary versions verified directly via `--version` and `which`.
- Docker socket failure (`permission denied` on `/var/run/docker.sock`, `systemctl is-active docker` -> `inactive`) and Podman success (`postgres:16-alpine` pulled, cached as `f67ed0fd7192`, TCP connection tested via `psql 18.3` on `127.0.0.1:15432`) directly executed and verified.
- All npm versions, `peerDependencies`, and `engines` verified directly via `npm view` against `registry.npmjs.org`.
- Google Chrome headless verified directly via `/usr/bin/google-chrome --headless --dump-dom about:blank`.
