# TestPulse Tahap 6: Desktop Companion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build an Electron tray companion that connects to a TestPulse account by device login and raises OS notifications from a server-side event feed. The work also covers the API, web pages, tests, CI and release that support it.

**Architecture:**
- **API:** two modules. `devices` owns the device codes and the read-only `tpd_` desktop tokens. `notifications` writes events inside the transactions that cause them (run ingest, crowd report submit) and serves a cursor feed plus a summary.
- **`apps/desktop`:** pure logic lives in `src/core`, with side effects injected. Electron wiring lives in `src/main`, and a small React renderer handles login and settings.
- **Web:** adds `/connect` (approve a code) and `/account` (connected desktops).

**Tech Stack:**
- API: Fastify 5, Drizzle, Postgres.
- Web: React 19, React Router 7, Tailwind/shadcn.
- Shared: Zod 4.
- Desktop: Electron (latest stable, pinned) with electron-vite and electron-builder.
- Tests: Vitest, Testcontainers, Playwright (including `_electron`), Pact JS, StrykerJS, k6, ZAP.

**Spec:** `docs/superpowers/specs/2026-11-30-testpulse-tahap6-design.md`

## Global Constraints

- All user-facing copy is in Indonesian. Commit messages are in English with no attribution lines.
- CSP is never loosened, in web or in the Electron renderer: no `unsafe-inline` and no `unsafe-eval`.
- Never print or log secrets: device codes, `tpd_` tokens, passwords, cookies.
- Error bodies use the existing shape `{ error: { code, message } }`. The new codes are: `AUTHORIZATION_PENDING`, `SLOW_DOWN`, `ACCESS_DENIED`, `EXPIRED_TOKEN`, `DEVICE_CODE_NOT_FOUND`, `DESKTOP_TOKEN_LIMIT`, `DESKTOP_TOKEN_NOT_FOUND`.
- **Device code values:**
  - `expiresIn` 600 seconds; `interval` 5 seconds.
  - User code alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, 8 characters, shown as `XXXX-XXXX`.
  - `clientName` is trimmed, 1–80 characters, with no control characters.
  - Codes older than 24 hours are purged.
  - Approval attempts are limited to 20 per user per hour.
- **Desktop token:**
  - Format `tpd_` + 43 base64url characters, matching `^tpd_[A-Za-z0-9_-]{43}$`. Stored as a SHA-256 hash.
  - At most 10 active tokens per user.
  - `lastUsedAt` is written at most once per minute.
  - Valid only on `/api/v1/desktop/*`. Everywhere else it is ignored, so the caller is treated as anonymous.
- **Events and feed:**
  - Retention is 30 days. The feed page size is 100.
  - A feed call without a cursor returns no events and the current cursor.
  - `crowd_report_submitted` events go only to testers and admins.
- **Desktop app:**
  - Polling defaults to 60 s, with an allowed range of 30–900 s.
  - Backoff doubles up to 15 minutes.
  - More than 3 same-kind events in one project within one poll are aggregated.
  - Pause lasts 1 hour. Auto-start defaults to off.
  - `baseUrl` must be https, except `localhost` and `127.0.0.1`.
- **Electron hardening:** `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true`; navigation and `window.open` are denied. `shell.openExternal` only opens URLs whose origin equals the `baseUrl` origin.
- The test mode `TESTPULSE_DESKTOP_TEST=1` installs recorders only when the app is not packaged, or when the smoke test sets it explicitly.
- Versions: the root `package.json` and `apps/desktop/package.json` are both `0.6.0`. The release tag is `desktop-v0.6.0`.
- Lock order stays project → (cycle → participant →) report, as in Tahap 5. The new per-(project, branch) advisory lock in ingest is taken before the existing project `FOR NO KEY UPDATE`.

## Review Focus

1. **Parallel device-code exchange:** two concurrent `POST /devices/token` calls for one approved code must yield exactly one token; the other call gets `EXPIRED_TOKEN`. Tested in Task 4.
2. **Parallel uploads to one branch:** the events must never show two `run_failed` in a row without a `run_recovered` between them, for the order in which the runs committed. Tested in Task 6.
3. **`tpd_` token on old endpoints:** on every pre-existing endpoint, including public-project reads, a `tpd_` Bearer must behave exactly like an anonymous caller. Tested in Task 8.
4. **Membership changes:** a member who is removed, or demoted to viewer, must stop receiving that project's crowd events on the next feed call. Tested in Task 7.
5. **URLs from the feed:** a feed `path` containing an absolute URL, `//host`, `\\host` or `javascript:` must never be opened. `resolveWebUrl` returns `null` and nothing is opened. Tested in Tasks 10 and 13.

---

### Task 1: Shared schemas and error codes

**Files:**
- Create: `packages/shared/src/schemas/desktop.ts`, `packages/shared/src/schemas/desktop.test.ts`
- Modify: `packages/shared/src/index.ts` (export), `packages/shared/src/errors.ts` (7 codes)

**Interfaces:**
- **Produces, constants:** `DEVICE_CODE_TTL_SECONDS = 600`, `DEVICE_POLL_INTERVAL_SECONDS = 5`, `USER_CODE_ALPHABET`, `MAX_DESKTOP_TOKENS = 10`, `DEVICE_APPROVALS_PER_HOUR = 20`, `NOTIFICATION_RETENTION_DAYS = 30`, `FEED_PAGE_SIZE = 100`, `NOTIFICATION_KINDS = ["run_failed", "run_recovered", "flaky_new", "crowd_report_submitted"] as const`.
- **Produces, request bodies:**
  - `createDeviceCodeBody { clientName }`
  - `deviceTokenBody { deviceCode }`
- **Produces, DTOs:**
  - `deviceCodeDto { deviceCode, userCode, verificationUrl, expiresIn, interval }`
  - `deviceCodeInfoDto { clientName, expiresAt }`
  - `deviceApprovalDto { clientName }`
  - `deviceTokenDto { token, tokenId, user: { id, name } }`
  - `desktopTokenDto { id, name, createdAt, lastUsedAt: string | null }`
  - `feedEventDto`: a discriminated union on `kind`. Every member has `{ id: string, kind, project: { slug, name }, branch: string | null, createdAt, path }` plus `data`:
    - `run_failed` / `run_recovered`: `{ runName: string | null, failed: number, total: number, version: string | null }`
    - `flaky_new`: `{ count: number, names: string[] }` (at most 5 names)
    - `crowd_report_submitted`: `{ number, title, cycleNumber, cycleTitle }`
  - `feedPageDto { events, nextCursor: string, gap: boolean }`
  - `desktopProjectDto { slug, name, role }`
  - `desktopSummaryDto { projects: Array<{ slug, name, role, branch: string | null, lastRun: { id, status: "passed" | "failed", failed, total, createdAt, path } | null, flakyCount: number, awaitingTriage: number | null }> }`
- All DTOs strip unknown keys. None has an email field.

- [ ] **Step 1: Write failing tests** in `desktop.test.ts`:
  - `createDeviceCodeBody` trims `clientName`, accepts 1 and 80 characters, rejects 0, 81 and `"a\u0007"`.
  - `feedEventDto` parses each of the four kinds and rejects an unknown `kind`.
  - `flaky_new` data with 6 names is rejected.
  - `desktopTokenDto.parse({ …, email: "x@y" })` has no `email`.
  - The constants equal the values in Global Constraints.
- [ ] **Step 2: Run** `pnpm --filter @testpulse/shared test:unit -- desktop`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the schemas and add the 7 codes to the `ErrorCode` union in `errors.ts`.
- [ ] **Step 4: Run** the same command plus `pnpm --filter @testpulse/shared build`. Expected: PASS, and the build succeeds.
- [ ] **Step 5: Commit** `feat(shared): desktop device, token, feed, and summary schemas`

---

### Task 2: Migration 0008

**Files:**
- Modify: `apps/api/src/db/schema.ts` (tables `deviceCodes`, `desktopTokens`, `notificationEvents`)
- Create: `apps/api/drizzle/0008_*.sql` (generated by `pnpm --filter @testpulse/api db:generate`), `apps/api/test/integration/migration-0008.int.test.ts`

**Interfaces:**
- **`deviceCodes`:**
  - Columns: `id uuid pk`, `deviceCodeHash text unique`, `userCode text`, `clientName text`, `status text` (CHECK `pending | approved | denied | consumed`), `userId uuid null → users (set null)`, `expiresAt`, `lastPolledAt null`, `createdAt`.
  - Partial unique index on `user_code` `WHERE status IN ('pending','approved')`.
- **`desktopTokens`:**
  - Columns: `id uuid pk`, `userId → users (cascade)`, `tokenHash text unique`, `name text`, `createdAt`, `lastUsedAt null`, `revokedAt null`.
  - Index `(user_id) WHERE revoked_at IS NULL`.
- **`notificationEvents`:**
  - Columns: `id bigserial pk`, `projectId → projects (cascade)`, `kind text` (CHECK the 4 kinds), `branch text null`, `runId uuid null → runs (set null)`, `crowdReportId uuid null → crowd_reports (set null)`, `payload jsonb not null`, `createdAt`.
  - Indexes `(project_id, id)` and `(created_at)`.

- [ ] **Step 1: Write the failing test** `migration-0008.int.test.ts`, following `migration-0007.int.test.ts`:
  - Apply the migrations up to 0007, seed one Tahap 5 project with a run, a cycle and a crowd report, then apply all migrations.
  - Assert the Tahap 5 rows are intact and the three new tables exist and are empty.
  - Assert a second `pending` row with the same `user_code` violates the unique index, while a `consumed` one does not.
  - Assert deleting the project cascades its `notification_events`.
  - Use `closePoolAndDropDatabase` from `./drop-database.js` in `afterAll`.
- [ ] **Step 2: Run** `pnpm --filter @testpulse/api exec vitest run --project integration test/integration/migration-0008.int.test.ts`. Expected: FAIL.
- [ ] **Step 3: Add the tables** to `schema.ts` and generate the migration. The generated SQL must only create tables and indexes.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): migration 0008 for device codes, desktop tokens, and notification events`

---

### Task 3: Device-code domain

**Files:**
- Create: `apps/api/src/modules/devices/domain/codes.ts`, `codes.test.ts`

**Interfaces:**
- **Produces:**
  - `generateUserCode(random?: (n: number) => Buffer): string`. Returns `XXXX-XXXX` over `USER_CODE_ALPHABET`, using rejection sampling (no modulo bias).
  - `normalizeUserCode(input: string): string | null`. Uppercases, strips spaces and `-`, and requires exactly 8 alphabet characters. Returns the canonical `XXXX-XXXX` or `null`.
  - `type DeviceCodeStatus = "pending" | "approved" | "denied" | "consumed"`.
  - `deviceCodeDecision(row: { status: DeviceCodeStatus; expiresAt: Date }, action: "approve" | "deny", now: Date): "approved" | "denied" | "not_found"`. Expired or non-pending codes return `"not_found"`.
  - `pollOutcome(row: { status; expiresAt: Date; lastPolledAt: Date | null }, now: Date, intervalSeconds = 5): "pending" | "slow_down" | "denied" | "expired" | "issue"`.
    - Expiry and `consumed` return `"expired"` (checked first).
    - `denied` returns `"denied"`.
    - `approved` returns `"issue"`.
    - `pending` with `now - lastPolledAt < interval` returns `"slow_down"`; otherwise `"pending"`.

- [ ] **Step 1: Write failing tests:**
  - **`generateUserCode`:** with a fixed byte source the result is a deterministic code. A source that yields bytes ≥ 224 is re-sampled, so no character beyond index 31 appears. The result always matches `/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/`.
  - **`normalizeUserCode`:** `"abcd2345"` → `"ABCD-2345"`, and `" ab cd-23 45 "` → `"ABCD-2345"`. `"ABCD-234O"`, `"ABCD-2341"` and `"ABC-2345"` → `null`.
  - **`pollOutcome`:** a full table covering every status crossed with expired / not expired, including `expiresAt === now` treated as expired. Slow-down boundaries at exactly 5 s ("pending") and 4.999 s ("slow_down").
  - **`deviceCodeDecision`:** every status, crossed with expired, crossed with both actions.
- [ ] **Step 2: Run** `pnpm --filter @testpulse/api test:unit -- devices`. Expected: FAIL.
- [ ] **Step 3: Implement** the functions.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): device-code domain rules`

---

### Task 4: Device flow, desktop tokens, and token routes

**Files:**
- Create:
  - `apps/api/src/modules/devices/repository.ts`, `routes.ts`
  - `apps/api/src/modules/devices/token-auth.ts` (+ `token-auth.test.ts`)
  - `apps/api/test/integration/devices.int.test.ts`
- Modify: `apps/api/src/app.ts` (register `deviceRoutes(api, config)`), `tests/support/api-client.ts`

**Interfaces:**
- **Consumes:** Task 1 schemas and Task 3 domain; `generateToken` and `hashToken` from `modules/auth/domain/tokens.ts`; `parseBearer` from `modules/tokens/auth.ts`; `loadUser` and `requireUser` from `modules/auth/service.ts`.
- **Produces, routes:**
  - `POST /devices/codes` (rate limited) → `201 deviceCodeDto`, with `verificationUrl = ${config.appOrigin}/connect?code=${userCode}`.
  - `GET /devices/codes/:userCode` (login required) → `deviceCodeInfoDto`, or `404 DEVICE_CODE_NOT_FOUND`.
  - `POST /devices/codes/:userCode/approve` (login) → `200 deviceApprovalDto`. Returns `409 DESKTOP_TOKEN_LIMIT` when the user already has 10 active tokens; `429 RATE_LIMITED` after 20 attempts per user per hour.
  - `POST /devices/codes/:userCode/deny` (login) → `204`.
  - `POST /devices/token` → `200 deviceTokenDto`, or `400` with `AUTHORIZATION_PENDING`, `SLOW_DOWN`, `ACCESS_DENIED` or `EXPIRED_TOKEN`.
  - `GET /me/desktop-tokens` (login) → `desktopTokenDto[]`.
  - `DELETE /me/desktop-tokens/:id` (login) → `204`, or `404 DESKTOP_TOKEN_NOT_FOUND`.
- **Produces, token auth (in `token-auth.ts`):**
  - `DESKTOP_TOKEN_PATTERN = /^tpd_[A-Za-z0-9_-]{43}$/`.
  - `generateDesktopToken(): string`, which is `"tpd_" + generateToken()`.
  - `authenticateDesktopToken(db: Db, authorization: string | undefined): Promise<{ tokenId: string; user: { id: string; name: string } } | null>`. It also touches `lastUsedAt` when that is null or older than 60 s.
  - `requireDesktopToken`: a Fastify preHandler that sets `req.desktop = { tokenId, user }` or throws `401 UNAUTHENTICATED`. Session cookies are ignored here.
- **Produces, test client (`TestApi`):** `createDeviceCode(clientName?)`, `approveDeviceCode(user, userCode)`, `exchangeDeviceCode(deviceCode)`, `connectDesktop(user): Promise<{ token: string; tokenId: string }>` (create, approve, then exchange after 5 s using an injected clock skip, see Step 3), and `revokeDesktopToken(user, id)`.
- **Approval storage:** the approval attempt counter lives in an in-process LRU keyed by user id with a 1-hour window, reusing `modules/results/lru-cache.ts`.

- [ ] **Step 1: Write failing tests:**
  - **`token-auth.test.ts`:** pattern accept/reject; `generateDesktopToken` matches the pattern; `parseBearer` reuse.
  - **`devices.int.test.ts`:**
    - **Happy path:** create, lookup, approve, then exchange → token. The token works on `GET /desktop/session-check` (a temporary internal route is NOT allowed; use `DELETE /desktop/session`, which Task 7 adds). In this task, assert the token row exists with `tokenHash = sha256(token)` and that the raw token never appears in the DB.
    - **Pending and slow_down:** exchange before approval → `AUTHORIZATION_PENDING`. Two polls 1 s apart (clock injected through `buildApp` option `now?: () => Date`, added here) → `SLOW_DOWN`.
    - **Denied:** deny → exchange gives `ACCESS_DENIED`.
    - **Expired:** at the TTL → lookup `404`, and exchange gives `EXPIRED_TOKEN`.
    - **Single use:** a second exchange after success → `EXPIRED_TOKEN`.
    - **Review Focus 1:** approve, then two exchanges in parallel → exactly one `200` and one `EXPIRED_TOKEN`; the DB has one token.
    - **Token limit:** the 11th approval → `409 DESKTOP_TOKEN_LIMIT`, and the code stays pending.
    - **Approval rate limit:** the 21st approval attempt (wrong codes) within an hour → `429`.
    - **Lookup normalization:** lookup and approve accept lowercase and without the dash.
    - **Purge:** a code older than 24 h is deleted when a new code is created.
    - **Token routes:** list shows only the caller's active tokens, newest first; revoking another user's token → `404 DESKTOP_TOKEN_NOT_FOUND`.
    - **Privacy:** no email anywhere (`expectNoEmail` pattern from `crowd-helpers.ts`).
- [ ] **Step 2: Run** `pnpm --filter @testpulse/api test:unit -- token-auth` and `pnpm --filter @testpulse/api exec vitest run --project integration test/integration/devices.int.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the repository (exchange uses `SELECT … FOR UPDATE` on the code row inside a transaction), the routes and the token auth. Add `now?: () => Date` to `BuildAppOptions`, defaulting to `() => new Date()`, and use it only in this module.
- [ ] **Step 4: Run** both commands. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): device login and desktop tokens`

---

### Task 5: Notification-event domain

**Files:**
- Create: `apps/api/src/modules/notifications/domain/events.ts`, `events.test.ts`

**Interfaces:**
- **Produces:**
  - `runStatus(totals: { failed: number }): "passed" | "failed"`
  - `runTransition(previous: "passed" | "failed" | null, current: "passed" | "failed"): "run_failed" | "run_recovered" | null`, following spec §5.2.
  - `newFlakyTests(current: Array<{ testCaseId: string; suite: string; name: string }>, flakyInLast30Days: ReadonlySet<string>): { count: number; names: string[] } | null`. Returns `null` when nothing is new. `names` holds at most 5 entries in the form `suite › name`, sorted.
  - `isGap(cursorAt: Date, now: Date): boolean`, which is `cursorAt < now - 30 days`.
  - `retentionCutoff(now: Date): Date`.
  - `encodeFeedCursor(id: bigint | string, at: Date): string` and `decodeFeedCursor(raw: string): { id: string; at: Date } | null`, built on `encodeCursor` / `decodeCursor` from `modules/crowd/cursor.ts` with tag `"feed"`.

- [ ] **Step 1: Write failing tests:**
  - **`runTransition`:** all 6 rows of the §5.2 table.
  - **`runStatus`:** `{ failed: 0 }` → passed, and `{ failed: 1 }` → failed.
  - **`newFlakyTests`:** none new → `null`; 7 new → `count: 7` with 5 sorted names; an id already in the set is excluded.
  - **`isGap`:** exactly 30 days → `false`; 30 days + 1 ms → `true`.
  - **Feed cursor:** round-trips; tampered, other-tag and empty cursors → `null`.
- [ ] **Step 2: Run** `pnpm --filter @testpulse/api test:unit -- notifications`. Expected: FAIL.
- [ ] **Step 3: Implement** the functions.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): notification event rules`

---

### Task 6: Write events in ingest and crowd submit

**Files:**
- Create: `apps/api/src/modules/notifications/repository.ts`, `apps/api/test/integration/notification-events.int.test.ts`
- Modify: `apps/api/src/modules/results/repository.ts` (`insertRun`), `apps/api/src/modules/crowd/reports.repository.ts` (`submitReport`)

**Interfaces:**
- **Consumes:** Task 5.
- **Produces:**
  - `recordRunEvents(tx, input: { projectId; branch; runId; runName: string | null; version: string | null; totals: { failed: number; total: number } }, now: Date): Promise<void>`. It:
    1. takes `pg_advisory_xact_lock(hashtextextended('ingest:' || projectId || ':' || branch, 0))`;
    2. reads the previous run on the branch (`created_at, id` desc, excluding `runId`);
    3. inserts the transition event;
    4. computes `flaky_new` from this run's `flakyInRun` results against `test_results` joined to `runs` on the same project and branch in `[now - 30d, run created_at)`;
    5. calls `purgeOldEvents`.
  - `recordCrowdReportEvent(tx, input: { projectId; crowdReportId; number; title; cycleNumber; cycleTitle }, now: Date): Promise<void>`, which also purges.
  - `purgeOldEvents(tx, projectId, now): Promise<void>`
- **Call sites:**
  - `insertRun` calls `recordRunEvents` after inserting the results and before the project `FOR NO KEY UPDATE`. The advisory lock is taken first inside `recordRunEvents`, so lock it at the very start of the transaction: move the lock call to the top of `insertRun` through an exported `lockBranch(tx, projectId, branch)`.
  - `submitReport` calls `recordCrowdReportEvent` before commit.

- [ ] **Step 1: Write failing tests** in `notification-events.int.test.ts`:
  - **Transitions:** each row of §5.2 through real uploads (`buildJUnit` helper patterns from `results.int.test.ts`), checking the `payload` values.
  - **Branches:** a failing run on another branch does not affect `main`'s transitions.
  - **Review Focus 2:** 6 parallel uploads (failed, passed, failed, …) to one branch → the events, ordered by id, alternate with no two equal consecutive kinds, and the count matches the transitions implied by run commit order.
  - **`flaky_new`:** first flaky → one event with names; the same test flaky again within 30 days → no event; flaky again after 31 days (rows backdated with SQL) → an event.
  - **Crowd:** submitting a crowd report → one `crowd_report_submitted` event with the payload.
  - **Retention:** a 31-day-old event is deleted on the next ingest of that project; another project's old event is kept.
  - **Atomicity:** an ingest that fails after the run insert (forced with an invalid result) leaves no event.
- [ ] **Step 2: Run** `pnpm --filter @testpulse/api exec vitest run --project integration test/integration/notification-events.int.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the repository and wire the call sites.
- [ ] **Step 4: Run** the new file, then the full `pnpm test:int` (the existing `results` and `crowd` suites must stay green). Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): record run, flaky, and crowd notification events`

---

### Task 7: Feed, summary, projects, and session endpoints

**Files:**
- Create: `apps/api/src/modules/notifications/routes.ts`, `feed.repository.ts`, `apps/api/test/integration/desktop-feed.int.test.ts`
- Modify: `apps/api/src/app.ts` (register `desktopRoutes(api, readOpts)`)

**Interfaces:**
- **Consumes:** `requireDesktopToken` (Task 4), Task 5 cursor helpers, `defaultBranch` logic (port the rule from web `ProjectResults.defaultBranch`: `main` when present, otherwise the newest-run branch, using `listBranchHeads`), and `listFlakyTests` for `flakyCount`.
- **Produces:**
  - `GET /desktop/feed?cursor=` → `feedPageDto`, building `path` per spec §6.1.
  - `GET /desktop/summary` → `desktopSummaryDto`.
  - `GET /desktop/projects` → `desktopProjectDto[]`.
  - `DELETE /desktop/session` → `204`; it revokes the caller's token.
  - Feed SQL joins `memberships` for the token user on every call. Crowd events require role `tester` or `admin`.
  - All reads use `withStatementTimeout` like the other read routes.

- [ ] **Step 1: Write failing tests:**
  - **No cursor:** `events: []`, and the returned cursor makes a later event appear on the next call.
  - **Paging:** 150 events → 100 + 50 across two pages, ordered by id ascending.
  - **Bad cursor:** a tampered cursor → `400 VALIDATION_ERROR fields.cursor`.
  - **Gap:** a cursor with `at` older than 30 days → `gap: true`.
  - **Membership:** events of a project the user is not a member of never appear.
  - **Viewer:** a viewer gets run and flaky events but not crowd events.
  - **Review Focus 4:** an admin receives a crowd event; after demotion to viewer the next call lacks new crowd events; after removal from the project, no events of that project appear.
  - **Summary:** branch default rules (main present / absent / no runs), `lastRun.status`, `flakyCount`, and `awaitingTriage` (`null` for viewers).
  - **Auth:** a session cookie on `/desktop/*` → `401`; a revoked token → `401`; `DELETE /desktop/session` → `204`, then `401`.
  - **Privacy:** no email in any response.
- [ ] **Step 2: Run** `pnpm --filter @testpulse/api exec vitest run --project integration test/integration/desktop-feed.int.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the routes and repository.
- [ ] **Step 4: Run** the new file and the full `pnpm test:int`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(api): desktop feed, summary, projects, and session endpoints`

---

### Task 8: API tests through the proxy and the authorization matrix

**Files:**
- Create: `tests/api/desktop.spec.ts`
- Modify: `tests/api/authorization-matrix.ts`, `tests/api/authorization.spec.ts`, `tests/support/api-client.ts` (desktop request context helper)

**Interfaces:**
- **Consumes:** the Task 4 `TestApi` helpers.
- **Produces:**
  - Matrix rows for every endpoint in spec §6.5.
  - A new replay describe, "Token desktop di luar endpoint desktop": for every pre-existing `MATRIX` row with `bearerIgnored !== false`, an anonymous request carrying a valid `tpd_` token gives the anonymous status. This covers Review Focus 3.
  - Desktop endpoints with a session cookie → 401, and with a CI token → 401.

- [ ] **Step 1: Write the tests:**
  - **`desktop.spec.ts`:** the full device flow through nginx, with every response parsed by shared schemas.
  - **Feed after uploads:** upload a failing run with a CI token → the feed shows `run_failed` with a `path` matching `/p/<slug>/runs/<uuid>`.
  - **Body scan:** scan every body for email.
- [ ] **Step 2: Run them against the stack:**
  ```bash
  docker compose up -d --build --wait
  ```
  then, from `tests/`:
  ```bash
  BASE_URL=http://localhost:8080 npx playwright test --project=api --workers=4
  ```
  Expected: PASS. If a new row fails because existing behaviour is wrong, fix the API in the owning module first, test-first.
- [ ] **Step 3: Show the gate can fail.** Temporarily make `authenticateDesktopToken` also accept the session cookie (do not commit), confirm the cookie-on-desktop cells fail, then revert.
- [ ] **Step 4: Commit** `test(api): authorization matrix and proxy tests for desktop endpoints`

---

### Task 9: Web `/connect`, `/account`, and the web Pact interactions

**Files:**
- Create:
  - `apps/web/src/pages/ConnectPage.tsx`, `apps/web/src/pages/AccountPage.tsx`
  - `apps/web/test/contract/devices.pact.test.ts`
  - `tests/e2e/desktop-connect.spec.ts`, `tests/pages/ConnectPage.ts`
- Modify:
  - `apps/web/src/lib/api.ts` (`api.devices.info/approve/deny`, `api.desktopTokens.list/revoke`)
  - `apps/web/src/App.tsx`: `/connect` and `/account` inside `RequireAuth`
  - `apps/web/src/components/Layout.tsx`: the current user name becomes a link to `/account` with unchanged text and `data-testid="current-user"`
  - `apps/web/test/contract/pact.ts`: states `deviceCodePending`, `desktopTokenActive`, `desktopTokenLimit`, constants `USER_CODE = "ABCD-2345"`, `DESKTOP_TOKEN_ID`
  - `apps/api/test/contract/states.ts`: matching handlers

**Interfaces:**
- **Consumes:** the Task 4 routes.
- **Produces:**
  - testids from spec §9: `connect-code`, `connect-client`, `connect-approve`, `connect-deny`, `connect-result`, `connect-code-input`, `desktop-tokens`, `desktop-token-<id>`, `desktop-token-revoke-<id>`, `desktop-download`.
  - The download link is `https://github.com/Safeqq/testpulse/releases/latest`.

- [ ] **Step 1: Write failing tests:**
  - **Pact:** `GET` info (200, `DEVICE_CODE_NOT_FOUND`), approve (200, `DESKTOP_TOKEN_LIMIT`), deny 204, list, revoke (204, `DESKTOP_TOKEN_NOT_FOUND`).
  - **E2E, `/connect`:**
    - Anonymous visit to `/connect?code=…` → login, then back to `/connect?code=…`.
    - Approve → `connect-result` "Aplikasi desktop terhubung", and an exchange through the API then returns a token.
    - Deny → result, and exchange gives `ACCESS_DENIED`.
    - Wrong or expired code → not-found state.
    - Manual input with a lowercase code works.
    - With the limit reached → the message links to `/account`.
  - **E2E, `/account`:**
    - Lists two tokens.
    - Revoke with inline confirm → the row disappears and that token gets 401 on `/desktop/feed`.
    - `desktop-download` has the releases href with `target="_blank"` and `rel="noopener noreferrer"`.
  - **Quality:** a11y in both themes; no overflow at 375 px.
- [ ] **Step 2: Run** `pnpm test:contract`, then from `tests/`:
  ```bash
  PLAYWRIGHT_BROWSERS_PATH='C:\pw-browsers' BASE_URL=http://localhost:8080 npx playwright test e2e/desktop-connect.spec.ts --project e2e-chromium
  ```
  on the old stack. Expected: FAIL.
- [ ] **Step 3: Implement** the pages (native inputs, inline confirm, `text-link` token for links, `[overflow-wrap:anywhere]` for long names), the client methods and the Pact states.
- [ ] **Step 4: Run** contract, then rebuild web, then the E2E on all 3 browsers, then `pnpm test:visual`. If the header link changes baselines, inspect them and regenerate only the affected ones. Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): connect page and connected desktops on the account page`

---

### Task 10: `apps/desktop` scaffold and core logic

**Files:**
- Create:
  - `apps/desktop/package.json` (`@testpulse/desktop`, version `0.6.0`; scripts `dev`, `build` (electron-vite), `pack` (`electron-builder --dir`), `dist`, `test:unit`, `test:mutation`, `test:contract`, `typecheck`, `lint` through the root config)
  - `apps/desktop/electron.vite.config.ts`, `electron-builder.yml`, `tsconfig*.json`, `vitest.config.ts` (projects `unit` and `contract`; coverage gate 80% on `src/core/**`), `stryker.config.mjs` (mutate `src/core/**/*.ts` excluding tests; thresholds `{ high: 90, low: 80, break: 80 }`; vitest runner)
  - `apps/desktop/src/core/{settings,urls,poller,notify,tray-state,device-login}.ts` and a `.test.ts` for each
- Modify: `pnpm-workspace.yaml` (already covers `apps/*`), root `eslint.config` (include the desktop globs)

**Interfaces:**
- **Produces, `settings.ts`:**
  - `desktopSettingsSchema`: `{ baseUrl: string (default "https://testpulse-d2p.pages.dev"), watchedProjects: string[] | null (null = all member projects), kinds: { runs: boolean; flaky: boolean; crowd: boolean } (all true), pollSeconds: number (int 30–900, default 60), autoStart: boolean (false), pausedUntil: string | null }`.
  - `parseSettings(raw: unknown): { settings: DesktopSettings; warning: string | null }`. Invalid or corrupt input returns the defaults plus a warning. A `baseUrl` that is not https (and not localhost or 127.0.0.1) is invalid.
- **Produces, `urls.ts`:** `resolveWebUrl(baseUrl: string, path: string): string | null`. `path` must start with a single `/`, not `//` or `/\`. The result's origin must equal the `baseUrl` origin. Anything else returns `null`.
- **Produces, `poller.ts`:**
  - `nextDelayMs(pollSeconds: number, consecutiveFailures: number): number`, which is `min(pollSeconds * 2^failures, 900) * 1000`.
  - `createPoller(deps: { fetchFeed(cursor: string | null): Promise<FeedResult>; onEvents(events: FeedEvent[], gap: boolean): void; onAuthLost(): void; onStatus(status: "connected" | "offline"): void; loadCursor(): string | null; saveCursor(c: string): void })`, returning `{ tick(): Promise<{ delayMs: number }> }`.
  - `FeedResult = { kind: "ok"; page: FeedPage } | { kind: "unauthorized" } | { kind: "error" }`.
  - Dedup holds the last 500 event ids.
- **Produces, `notify.ts`:**
  - `buildNotifications(events: FeedEvent[], ctx: { kinds; watched: (slug: string) => boolean; defaultBranch: (slug: string) => string | null; pausedUntil: Date | null; now: Date }): Array<{ title: string; body: string; path: string }>`
  - The copy is exactly as in spec §8.2. More than 3 same-kind events in one project → one notification:
    - run kinds: "<n> kejadian CI · <project>";
    - flaky: "<n> test flaky baru · <project>";
    - crowd: "<n> laporan crowd baru · <project>".
  - Each notification's `path` is the project dashboard `/p/<slug>`.
- **Produces, `tray-state.ts`:** `trayModel(input: { status: "signed_out" | "connected" | "offline"; summary: DesktopSummary | null; watched: (slug) => boolean; paused: boolean }): { icon: "grey" | "green" | "red"; badge: boolean; tooltip: string; items: Array<{ label: string; path: string }> }`. The label format follows spec §8.2, for example `● Toko Demo · main: gagal 3 test · 2 flaky · 1 laporan`.
- **Produces, `device-login.ts`:** `interpretTokenResponse(status: number, body: unknown): { type: "pending" } | { type: "slow_down" } | { type: "denied" } | { type: "expired" } | { type: "success"; token: string; user: { id; name } } | { type: "error"; message: string }`.

- [ ] **Step 1: Write failing unit tests** for each module, covering the values in Global Constraints:
  - **Backoff:** 60 → 120 → 240 → 480 → 900 → 900, and reset after success.
  - **Agregasi:** at 3 and 4 events.
  - **Branch filter and pause:** events on a non-default branch are filtered out; pause boundaries apply.
  - **Review Focus 5 (`resolveWebUrl`):** `"https://evil.test/x"`, `"//evil.test"`, `"/\\evil.test"`, `"javascript:alert(1)"` and `"/p/a"` against a different-port base → `null`.
  - **Settings:** corrupt JSON → defaults plus warning; `http://example.com` → invalid; `http://localhost:8080` → valid.
  - **Poller:** a 401 calls `onAuthLost` and stops advancing the cursor; `gap` is passed through; duplicate ids are dropped.
  - **Device login:** every status mapping.
- [ ] **Step 2: Run** `pnpm install` then `pnpm --filter @testpulse/desktop test:unit`. Expected: FAIL.
- [ ] **Step 3: Implement** the core modules. Nothing in `src/core` may import `electron`.
- [ ] **Step 4: Run** `pnpm --filter @testpulse/desktop test:unit -- --coverage` and `pnpm --filter @testpulse/desktop test:mutation`. Expected: PASS, coverage ≥ 80%, mutation ≥ 80%. Survivors must be killed or excluded with a reason, following the Tahap 4 convention.
- [ ] **Step 5: Commit** `feat(desktop): scaffold and core logic for polling, notifications, tray, and settings`

---

### Task 11: Electron main, preload, and renderer

**Files:**
- Create:
  - `apps/desktop/src/main/{index,app-controller,api-client,token-store,tray,notifier,windows,ipc,test-hooks}.ts`
  - `apps/desktop/src/preload/index.ts`
  - `apps/desktop/src/renderer/{index.html,main.tsx,App.tsx,screens/{SignIn,Projects,About}.tsx,styles.css}`
  - `apps/desktop/src/main/ipc.test.ts`, `apps/desktop/src/main/api-client.test.ts`
  - `apps/desktop/resources/tray-{grey,green,red}{,-badge}.png`

**Interfaces:**
- **Consumes:** Task 10 core and Task 1 schemas.
- **Produces, `api-client.ts`:** `createApiClient(baseUrl: string, token: () => string | null, fetchImpl = fetch)` with `createDeviceCode`, `exchange`, `feed`, `summary`, `projects` and `signOut`. Every response is parsed by the shared schemas.
- **Produces, `token-store.ts`:** `createTokenStore(deps: { safeStorage; userDataDir })` returning `{ load(): string | null; save(token): { persisted: boolean }; clear(): void }`. When `safeStorage.isEncryptionAvailable()` is false, the token stays in memory only.
- **Produces, `ipc.ts`:** Zod schemas for every channel:
  - `auth:start`, `auth:cancel`, `auth:signOut`;
  - `settings:get`, `settings:set` (payload is a partial of `desktopSettingsSchema`);
  - `projects:list`;
  - `app:openWeb` (payload `{ path: string }`, routed through `resolveWebUrl`).
  - `handleIpc(channel, payload)` rejects unknown channels and invalid payloads.
- **Produces, `test-hooks.ts`:** when the test mode is active (spec §8.4), it sets `globalThis.__testpulseDesktop = { notifications: Array<{ title; body; path }>, tray: TrayModel | null, opened: string[], status: string }`, and the notifier, tray and openExternal write to it. `userData` comes from `TESTPULSE_DESKTOP_USER_DATA`, the base URL override from `TESTPULSE_DESKTOP_BASE_URL`, and the minimum poll from `TESTPULSE_DESKTOP_POLL_MS`.
- **Produces, window behaviour:**
  - A single-instance lock.
  - Closing the window hides it.
  - The tray menu is built from `trayModel`.
  - `app.setLoginItemSettings` follows `autoStart`.
- **Produces, `windows.ts`:** exactly the Global Constraints `webPreferences`, a renderer CSP meta (`default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'none'`), `will-navigate` → `preventDefault`, and `setWindowOpenHandler` → `{ action: "deny" }`.
- **Produces, renderer screens and testids:**
  - `signin-code`, `signin-open-browser`, `signin-status`, `signin-retry`;
  - `projects-list`, `project-toggle-<slug>`, `kind-runs`, `kind-flaky`, `kind-crowd`, `poll-seconds`, `auto-start`, `base-url`, `settings-save`;
  - `about-version`, `sign-out`.
  - Light and dark themes follow the system and reuse the web theme tokens, copied as CSS variables.

- [ ] **Step 1: Write failing tests:**
  - **`ipc.test.ts`:** unknown channel rejected; `settings:set` with `pollSeconds: 5` rejected; `app:openWeb` with `//evil` → not opened.
  - **`api-client.test.ts`** (fake fetch): `401` → `{ kind: "unauthorized" }`; network throw → `{ kind: "error" }`; a schema mismatch is treated as `error`; the token is sent as `Authorization: Bearer`.
- [ ] **Step 2: Run** `pnpm --filter @testpulse/desktop test:unit`. Expected: FAIL.
- [ ] **Step 3: Implement** main, preload and renderer.
- [ ] **Step 4: Run** the unit tests, then `pnpm --filter @testpulse/desktop build && pnpm --filter @testpulse/desktop pack`. Expected: PASS, and an unpacked app under `apps/desktop/release/`.
- [ ] **Step 5: Commit** `feat(desktop): electron shell with tray, notifications, device login, and settings`

---

### Task 12: Desktop Pact consumer and packaged smoke test

**Files:**
- Create:
  - `apps/desktop/test/contract/{pact.ts,desktop.pact.test.ts}`
  - `apps/desktop/test/smoke/{mock-api.mjs,smoke.spec.ts,playwright.config.ts}`
- Modify:
  - `apps/api/test/contract/provider.pact.test.ts`: add `"testpulse-desktop"` to `CONSUMERS`
  - `apps/api/test/contract/states.ts`: states `desktopConnected` (token for Budi), `deviceCodeApproved`, `feedWithEvents`
  - root `package.json` `test:contract`: run desktop before api

**Interfaces:**
- **Consumes:** the Task 11 `createApiClient`.
- **Produces:**
  - Pact file `pacts/testpulse-desktop-testpulse-api.json`, with one interaction per endpoint and error in spec §10 (Contract row).
  - The `TESTPULSE_DESKTOP_TOKEN = "tpd_" + 43 fixed chars` constant is shared by consumer and provider.
  - `mock-api.mjs` serves fixed responses for codes, token, feed, summary and projects on a free port.

- [ ] **Step 1: Write the Pact tests and the smoke test.** The smoke test launches the packaged executable (path per platform: `release/win-unpacked/TestPulse Desktop.exe`, `release/mac*/TestPulse Desktop.app/Contents/MacOS/TestPulse Desktop`, `release/linux-unpacked/testpulse-desktop`) with test mode on and the mock base URL. It asserts:
  - the window is visible;
  - `__testpulseDesktop.tray` is not null;
  - the status becomes `"connected"` after one poll, using a pre-seeded token through the mock;
  - the process exits with code 0 on `app.quit()`.
- [ ] **Step 2: Run** `pnpm test:contract`. Expected: FAIL until the provider states exist. Add them, then re-run. Expected: PASS.
- [ ] **Step 3: Run** `pnpm --filter @testpulse/desktop pack && pnpm --filter @testpulse/desktop exec playwright test -c test/smoke/playwright.config.ts`. Expected: PASS on Windows locally.
- [ ] **Step 4: Commit** `test(desktop): pact consumer and packaged smoke test`

---

### Task 13: Desktop E2E against the stack

**Files:**
- Create: `tests/desktop/{signin,notifications,security}.spec.ts`, `tests/support/desktop.ts`
- Modify: `tests/playwright.config.ts` (project `{ name: "desktop", testDir: "desktop", workers: 1 }`), `tests/package.json` (devDependency `electron` pinned to the same version as `apps/desktop`)

**Interfaces:**
- **Consumes:** Task 11 test hooks; Task 4 `TestApi` helpers.
- **Produces:** `launchDesktop(opts: { baseUrl: string; userDataDir?: string; token?: string }): Promise<{ app: ElectronApplication; window: Page; recorded(): Promise<{ notifications; tray; opened; status }> }>`. It launches `apps/desktop/out/main/index.js` with `TESTPULSE_DESKTOP_TEST=1`, `TESTPULSE_DESKTOP_POLL_MS=1000` and a temporary `userData`.

- [ ] **Step 1: Write the tests:**
  - **`signin.spec.ts`:**
    - The device code shown in `signin-code` is approved from a second browser context (`/connect?code=`). The desktop then shows the projects list with the user's projects.
    - Revoking from `/account` sends the desktop back to sign-in and records the notification "Sesi desktop dicabut".
  - **`notifications.spec.ts`:**
    - Upload a failing run on `main` with a CI token → a recorded notification titled `CI gagal · <project>`. Then a passing run → `Kembali hijau · <project>`.
    - A failing run on `feature/x` → no notification.
    - A crowd report → the admin desktop records `Laporan crowd baru · <project>`, and a viewer desktop records nothing.
    - 4 crowd reports in one poll → one aggregated notification.
    - Pause → nothing recorded.
    - Clicking a tray item through the recorded model's `open(path)` → `opened` contains `http://localhost:8080/p/<slug>`.
    - Stopping the `api` container → status `offline`, then it recovers after a restart.
  - **`security.spec.ts`:**
    - `webPreferences` are read from the main process through `electronApp.evaluate`.
    - `window.open` and navigation to `https://example.com` are blocked.
    - Review Focus 5: an event whose path is `//evil.test` (inserted directly into `notification_events` through `TestApi` plus SQL is not available, so use a crowd report whose title is benign and assert on `resolveWebUrl` through the IPC `app:openWeb` with `//evil.test`) → `opened` is empty.
    - The renderer has no CSP violations, with the CSP guard attached to the window.
    - axe finds no serious issues in both themes.
- [ ] **Step 2: Run** `pnpm --filter @testpulse/desktop build`, then from `tests/`:
  ```bash
  BASE_URL=http://localhost:8080 npx playwright test --project desktop
  ```
  Expected: PASS (on Windows locally; Linux in CI under `xvfb-run`).
- [ ] **Step 3: Commit** `test(desktop): end-to-end device login, notifications, and electron hardening`

---

### Task 14: CI, release workflow, k6, ZAP, and smoke

**Files:**
- Modify:
  - `.github/workflows/ci.yml`: job `desktop` with matrix `[ubuntu-latest, windows-latest, macos-latest]` running lint, typecheck, `test:unit`, `pack` and smoke. On ubuntu only, a step after `stack-tests` starts the compose stack and runs `xvfb-run pnpm exec playwright test --project desktop`. Results upload to Allure like the other jobs.
  - `tests/perf/setup.mjs`: create 20 desktop tokens through the device flow for the read user and add them to the state.
  - `tests/perf/read.js`: `desktop/feed` with a cursor and `desktop/summary` with the round-robin token, with content checks (`events` is an array, `projects.length >= 1`).
  - `.github/workflows/ci.yml` zap job: add `scan http://web:8080/connect connect -m 1` and include its report in the High gate.
  - `tests/smoke/smoke.spec.ts`: anonymous `/connect` → URL `/login?next=%2Fconnect`.
- Create: `.github/workflows/desktop-release.yml`. On `push` of tags `desktop-v*`:
  1. verify `apps/desktop/package.json` version equals the tag without the `desktop-v` prefix;
  2. matrix build `electron-builder --publish never` on 3 OS;
  3. upload artifacts;
  4. a final job computes `SHA256SUMS` and creates the GitHub Release with `softprops/action-gh-release` pinned by SHA. The workflow has `permissions: contents: write` and only uses `GITHUB_TOKEN`.

- [ ] **Step 1: Validate** both workflows with `rhysd/actionlint:1.7.7`. Expected: exit 0.
- [ ] **Step 2: Run k6 locally:**
  ```bash
  node tests/perf/setup.mjs
  ```
  then the `read.js` docker command from the README. Expected: p95 < 300 ms, 0 failed, all checks pass. Show the gate can fail with a temporary copy using p95 < 5 ms (exit 99), then delete the copy.
- [ ] **Step 3: Run ZAP** for `/connect` locally. Expected: 0 High.
- [ ] **Step 4: Commit** `ci: desktop matrix, desktop release workflow, and k6/ZAP/smoke coverage for desktop endpoints`
- [ ] **Step 5: Push** and wait for CI to finish (one background `gh run watch`). Expected: all jobs green. Fix any failure test-first before the next task.

---

### Task 15: Version 0.6.0, documentation, and landing

**Files:**
- Modify:
  - `package.json` (`"version": "0.6.0"`), `apps/desktop/package.json` (`0.6.0`, already set)
  - `apps/web/src/pages/landing/{Hero,Features,Roadmap,Quality}.tsx`, `tests/e2e/landing.spec.ts`, `tests/pages/LandingPage.ts`
  - `docs/TEST_STRATEGY.md`, `README.md`, `docs/deploy.md`
- Create: `docs/test-plans/tahap-6.md`, `docs/adr/0008-desktop-device-login-feed-kejadian-dan-pengamanan-electron.md`, `docs/images/desktop-{signin,tray}.png` (taken manually from the Windows build; the README says so)

- [ ] **Step 1: Change the landing tests first:**
  - feature `desktop` card says "Tersedia";
  - the roadmap shows Tahap 6 Live, with no "Berikutnya" left;
  - the hero contains "notifikasi desktop";
  - the Quality snapshot matches counted numbers.

  Run on the current stack. Expected: FAIL.
- [ ] **Step 2: Implement:**
  - **Landing:** the hero sentence, a `desktop` feature card (icon `MonitorSmartphone`), the roadmap, and snapshot numbers counted with `vitest`/`playwright --list`, exactly as in Tahap 5 Task 15.
  - **Documents:**
    - ADR 0008: the device flow and token scope, events written in the causing transaction plus cursor polling versus SSE, Electron hardening, and the test-mode hooks.
    - Test plan in the tahap-5 format, with Review Focus 1–5 mapped to tests.
    - `TEST_STRATEGY`: desktop E2E and the three-OS smoke layer, new risks, the mutation scope including desktop core, and the counts.
    - README: Tahap 6 features, download link, how to open unsigned builds on Windows (More info → Run anyway) and macOS (right-click → Open), and roadmap ✅.
    - `deploy.md`: a step for creating the `desktop-v0.6.0` tag.
  - Regenerate the landing visual baselines after inspecting them.
- [ ] **Step 3: Verify:**
  - full chromium E2E (`--workers=2`) on a fresh stack;
  - landing on 3 browsers;
  - `pnpm test:visual`;
  - the link-check script used in Tahap 5 over the README and docs.

  Expected: all PASS, 0 broken links.
- [ ] **Step 4: Commit** `feat: version 0.6.0, desktop documentation, and landing`

---

## After all tasks (controller and user)

1. **Controller:**
   - Push, CI green (including the desktop matrix), deploy 0.6.0, production smoke green.
   - Run `mutation.yml` through `workflow_dispatch`; api, shared and desktop core must each be ≥ 80%.
2. **User:**
   - Create and push tag `desktop-v0.6.0` (`docs/deploy.md`).
   - Check that the GitHub Release has the three installers and `SHA256SUMS`.
   - Install on your own machine, connect to production by device login, and watch project `testpulse`.
