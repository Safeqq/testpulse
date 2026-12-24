# Tahap 6: decisions and deferred findings

Copied from the execution ledger of [the plan](./2026-11-30-testpulse-tahap6.md), in the order they were made. Each line ends with what it costs if the decision was wrong. The Task 7 ruling about empty feed pages was overturned by the final review: the cursor now advances to the newest event on the server.

## Rulings

- T11 → T13: Ruling: test hooks also expose `openWeb(path)` on globalThis.__testpulseDesktop (T13 "click a tray item through the recorded model's open(path)" needs a callable; T11 listed only recorders) — cost if wrong: one extra test-only function.
- T11 → T12/T13: Ruling: in test mode the main process accepts `TESTPULSE_DESKTOP_TOKEN` as an initial in-memory token (T12 "pre-seeded token" and T13 launchDesktop({token}) need it; safeStorage is not usable for seeding) — cost if wrong: test-only env, ignored outside test mode.
- Task 1: Ruling: deviceTokenBody.deviceCode capped at 200 chars (plan named only the field) — bounds input on an anonymous endpoint — cost if wrong: none (real codes are 43 chars)
- Task 2: Ruling: device_codes gets an extra index on created_at (for the 24 h purge) and notification_events.id is bigint mode — cost if wrong: none
- Task 3: Ruling: plan said bytes >= 224 are re-sampled to avoid modulo bias, but the 32-char alphabet divides 256 exactly, so byte % 32 is already uniform; generator maps every byte and the test pins that mapping instead — cost if wrong: none (uniformity is exact)
- Task 4: Ruling: POST /devices/token is NOT rate limited per IP — the desktop polls every 5 s (12/min) which exceeds the production default of 10/min, and the 32-byte device code is unguessable; only POST /devices/codes is IP-limited — cost if wrong: an attacker can hammer the exchange endpoint, still bounded by the global proxy and unguessable codes
- Task 4: Ruling: the per-user 20/hour limit counts lookups, approvals and denials of codes (GET /devices/codes/:code also reveals whether a code exists, so it is part of the guessing surface) — a legitimate connect costs 2 attempts — cost if wrong: a user retrying many times in an hour waits
- Task 4: Ruling: the 10-token limit is checked at approval time against active tokens + approved-but-unexchanged codes, under a per-user advisory lock, so two parallel approvals at 9 cannot both pass — plan only said "11th approval → 409" — cost if wrong: none
- Task 4: Ruling: app gains `app.now()` (BuildAppOptions.now) used only by the devices module; the token-auth unit test was written after the code (pure pattern checks, also covered by the integration RED run) — cost if wrong: none
- Task 4: Ruling: three more Tahap 3/4 read-timeout tests (manual-cases, manual-runs, results-read) widened from 200 ms to 1 s after one flaked under full-suite load — same pattern fixed in bugs earlier — cost if wrong: none
- Task 5: Ruling: newFlakyTests de-duplicates a test that appears twice in one run (plan silent) — cost if wrong: none
- Task 6: Ruling: runs.created_at is now set with statement_timestamp() after the branch lock instead of the transaction start time — with now() a transaction that waited on the lock kept an earlier created_at than a run that committed before it, so "previous run" and later ordering would disagree with commit order (Review Focus 2) — cost if wrong: run timestamps shift by the lock wait (milliseconds)
- Task 6: Ruling: purge and the 30-day flaky window use database time (now() / the run's created_at) instead of a JS `now` parameter (plan signature had `now: Date`) — keeps all comparisons on one clock — cost if wrong: none
- Task 6: Ruling: atomicity is proven with a temporary BEFORE INSERT trigger on notification_events that raises for branch 'boom' (plan said "forced with an invalid result", which fails before the transaction) — cost if wrong: none
- Task 7: Ruling: a run event whose run was deleted by retention gets path `/p/<slug>/runs` (run_id is set null); flaky without branch → `/p/<slug>/flaky` — spec only gave the happy-path forms — cost if wrong: one less precise link
- Task 7: Ruling: when a feed page is empty, nextCursor keeps the same id with `at = now`, so an old cursor stops reporting `gap` once the client has caught up — cost if wrong: a gap is reported only once
- Task 7: Ruling: summary lists projects ordered by name and runs per-project queries sequentially inside one statement-timeout transaction (no N+1 batching); flakyCount reuses listFlakyTests (cap 50) — cost if wrong: summary latency grows with project count; k6 in Task 14 measures it
- Task 8: Ruling: the desktop endpoints get their own matrix (DESKTOP_MATRIX with actors anonymous / session / desktopToken / ciToken) instead of rows in the project MATRIX, because they are not project-scoped; the tpd_ replay runs over every MATRIX row with the project owner's own desktop token (the strongest form of Review Focus 3) — cost if wrong: none
- Task 8: Ruling: tests package has no zod dependency, so desktop.spec.ts wraps shared element schemas in a small arrayOf() parser — cost if wrong: none
- Task 9: Ruling: no tests/pages/ConnectPage.ts page object — the spec uses testids directly like the crowd specs, a page object would only wrap getByTestId — cost if wrong: none
- Task 9: Ruling: extra testids connect-not-found, connect-code-submit, connect-account-link, desktop-tokens-empty, desktop-token-revoke-confirm beyond spec §9's minimum — cost if wrong: none
- Task 9: Ruling: /account shows the signed-in user's own email in the header (it is their own data); no crowd/desktop DTO gains email — cost if wrong: none
- Task 9: Ruling: Pact provider beforeEach now also truncates device_codes (it has no FK to users while pending, so the cascade from users does not clear it) — cost if wrong: none
- Task 10: Ruling: pinned electron 45.3.2 (newest release older than two weeks; 45.5.0 is too fresh), electron-vite ^5 (peer vite ^7 like web), electron-builder 26.18.0 — cost if wrong: a version bump
- Task 10: Ruling: every desktop dependency is a devDependency and electron-vite bundles them (externalizeDeps: false), so the packaged app ships no node_modules; preload is emitted as CJS because sandboxed preloads cannot be ESM — cost if wrong: config change in Task 11/12
- Task 10: Ruling: no onlyBuiltDependencies entry — Electron 45 has no postinstall and downloads its binary lazily on first use (install.js); CI must warm it before Playwright/packaging (Task 14) — cost if wrong: one CI step
- Task 10: Ruling: createPoller deps gain pollSeconds(): number (re-read every tick) because the brief's deps had no interval source — cost if wrong: none
- Task 10: Ruling: Review Focus 5 "different port" case tested as an absolute URL to the same host on another port; a relative "/p/a" always lands on the base origin by construction — cost if wrong: none
- Task 10: Ruling: run events are not branch-filtered while the project's default branch is unknown (summary branch null = no runs yet, so the event's branch becomes the default) — cost if wrong: one extra notification for a brand-new project
- Task 10: Ruling: run notification body omits "<branch>: " when the event has no branch; aggregated body is "Buka TestPulse untuk melihat semuanya." (spec fixes only the titles); 429 on /devices/token maps to slow_down — cost if wrong: copy tweak
- Task 10: Ruling: settings warning names the invalid fields (never their values); baseUrl stored as its origin — cost if wrong: none
- Task 11: Ruling: extra IPC channel state:get (initial ViewState) plus main→renderer events "state" and "open-settings"; the preload exposes a narrow per-channel API (window.testpulse) rather than a generic invoke — cost if wrong: none
- Task 11: Ruling: sign-in starts from a button (extra testid signin-start), not automatically, so a revoked session does not pop a browser on its own; signin-retry covers expired/denied/error — cost if wrong: Task 13 clicks one more button
- Task 11: Ruling: test mode for a packaged app needs TESTPULSE_DESKTOP_SMOKE=1 besides TESTPULSE_DESKTOP_TEST=1 (spec §8.4 "set explicitly by the smoke test"); test mode never touches login items; backoff capped at 5 s in test mode so the api-restart E2E stays short — cost if wrong: test-only
- Task 11: Ruling: events from one poll are buffered and notified after the summary refresh, so the default-branch filter uses the newest summary; status starts "offline" when a token exists and flips to "connected" after the first successful poll — cost if wrong: none
- Task 11: Ruling: changing baseUrl while signed in signs out (the token belongs to the old server); the form shows an inline warning instead of a blocking confirm dialog — cost if wrong: one re-login
- Task 11: Ruling: feed 400 (cursor rejected) retries once without a cursor so a corrupt state.json cannot wedge polling; cursor and user name persist in userData/state.json so events during downtime are delivered (spec "no event lost") — cost if wrong: a burst of aggregated notifications after a long downtime
- Task 11: Ruling: the script stays named "pack" but must be run as `pnpm run pack` (bare `pnpm pack` is pnpm's tarball command); renderer minified; window shown after load resolves because ready-to-show did not fire on Windows; extra @2x tray icons and build/icon.png generated by scripts/make-icons.mjs — cost if wrong: none
- Task 12: Ruling: provider states are deviceCodePolledJustNow (SLOW_DOWN) and deviceCodeDenied (ACCESS_DENIED) besides the brief's desktopConnected/deviceCodeApproved/feedWithEvents, so every devices/token error in spec §10 has an interaction; desktopConnected also makes Budi admin of pact-project — cost if wrong: none
- Task 12: Ruling: the feed-with-cursor interaction lists two fixed events (run_failed, crowd_report_submitted) instead of eachLike, because the event union has per-kind data shapes; the consumer cursor is a fixed tagged cursor with id 0 and gap uses a boolean type matcher (the fixed time ages past 30 days) — cost if wrong: none
- Task 12: Ruling: no interaction for the feed 400 → retry-without-cursor path (PactV4 executeTest covers one interaction); that path is covered by api-client.test.ts — cost if wrong: an untested provider response shape for a rare path
- Task 12: Ruling: added script test:smoke (= playwright test -c test/smoke/playwright.config.ts) and @playwright/test ^1.55.0 to apps/desktop; smoke passes --no-sandbox on Linux only (chrome-sandbox setuid is missing on CI runners; the renderer sandbox flag stays on) — cost if wrong: none
- Task 13: Ruling: launchDesktop passes the apps/desktop directory instead of out/main/index.js so app.getVersion()/getAppPath() come from the desktop package.json — cost if wrong: none
- Task 13: Ruling: recorder gains togglePause() (test-only) because the pause test cannot click a real tray menu in test mode — cost if wrong: none
- Task 13: Ruling: in test mode the window opens off-screen with showInactive (user asked for headless runs; Electron has no true headless mode) — cost if wrong: test-only
- Task 13: Ruling: axe runs in legacy mode for the Electron window (Target.createTarget is unsupported there); legacy only skips cross-origin iframes, and the renderer has none — cost if wrong: none
- Task 13: Ruling: extra signin test for the deny path (spec §8.2 "ditolak") — cost if wrong: none
- Task 14: Ruling: the 20 k6 desktop tokens belong to two members of the read project (10 each) because a user may hold at most 10; the feed cursor is taken before seeding so the feed reads real events — cost if wrong: none
- Task 14: Ruling: the desktop E2E runs in its own job (desktop-e2e, after stack-tests) instead of inside the OS matrix, so packaging feedback comes early and one failure does not hide the other — cost if wrong: one extra runner
- Task 14: Ruling: macOS builds use free ad-hoc signing (identity "-", hardenedRuntime false) and ship arm64 + x64 dmgs; fully unsigned bundles are reported as "damaged" on Apple Silicon. CI checks the signature with codesign. Spec said "no signing" meaning no paid certificate — cost if wrong: config change
- Task 14: Ruling: softprops/action-gh-release pinned to v3.0.5 (3+ weeks old) rather than v3.1.0 (4 days old); contents: write only on the release job — cost if wrong: version bump
- Task 14: Ruling: mutation.yml and its index page now include desktop core (plan "after all tasks" requires its score) — cost if wrong: none
- Task 14: Ruling: patched 31 new high/critical advisories in a separate commit because the CI audit gate would fail; overrides for dev/build tools (axios, cross-spawn, dompurify, plist 5, tar 8), react-router-dom 7.18.7 in web, vite 7.3.8/8.4.2; only versions >= 14 days old were accepted — cost if wrong: plist 5 is only exercised on macOS packaging, checked by CI
- Task 15: Ruling: docs/images has desktop-signin.png and desktop-projects.png taken from the Windows build by script instead of a manual desktop-tray.png (the user asked for headless work; an OS tray menu cannot be captured that way) — cost if wrong: the user adds a tray screenshot
- Task 15: Ruling: README tells macOS 15+ users to use System Settings → Privacy & Security → Open Anyway; right-click → Open (plan text) only works up to macOS 14 — cost if wrong: copy tweak
- Task 15: Ruling: Roadmap lost its "not live" rendering branch because every stage is live — cost if wrong: re-add when a stage 7 is planned
- Task 15: Ruling: added token-store.test.ts (spec §8.2 promises the token is never written as plain text; proof: storing plain text fails the test) — cost if wrong: none
- Final: Ruling: I8 does not use Notification.handleActivation (Windows): it also fires for live objects and needs custom toast XML to carry the path; unverifiable headlessly — cost if wrong: clicks on notifications from before a restart do nothing
- Final: Ruling: request timeout 65 s makes a dead server take about a minute to show as offline; needed for Render cold starts — cost if wrong: tune one constant

## Deferred minor findings (final review)

Update 2026-12-24: M5, M6, M7, M8, M11 and M12 are fixed, and so is the base URL half of M10. The macOS parts of M5 (hidden start at login) and M12 (Dock click) have not been checked on a real Mac.

Update 2026-12-24 (after the 0.6.0 release): M1 and the rest of M10 are fixed.

- M1: Ruling: when retention has deleted every earlier run of a branch, its status comes from the last `run_failed`/`run_recovered` event of the last 30 days; run retention itself is unchanged — keeping the newest run per branch would let storage grow with the number of branches — cost if wrong: a branch quiet for more than 30 days whose runs are gone still starts over as a new branch. `flaky_new` can still repeat for such a branch (events keep only five test names).
- M10: Ruling: fuses turn off `ELECTRON_RUN_AS_NODE` and `NODE_OPTIONS` and load code only from an integrity-checked app.asar; `--inspect` stays on because the smoke test drives the released file through it, and the extra `file://` privileges stay on because the UI is loaded from a file — cost if wrong: someone who can already start programs as the user can still attach a debugger. In installers from the release after 0.6.0.

- M1 retention of 200 runs can break fail/recover pairing on a quiet branch
- M5 auto-start checkbox does nothing on Linux; on macOS the window opens at every login
- M6 signing out offline leaves the server token active without telling the user
- M7 user-code collision retry never runs (drizzle wraps the error) → 500, extremely rare
- M8 /connect shows a code typed with a space unformatted
- M10 test-mode env in a packaged app skips base URL validation; no Electron fuses
- M11 test-mode base URL is persisted to settings.json
- M12 clicking the macOS Dock icon after closing the window probably does nothing
