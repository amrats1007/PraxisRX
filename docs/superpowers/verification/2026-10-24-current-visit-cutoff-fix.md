# Current visit cutoff correction — 2026-10-24

The saved `22:45` same-day definition was version 5, while the active 2026-10-24 date still used `04:14` next day, version 3. The new definition was already observed but remained pending. One open waiting visit therefore remained operational after the requested cutoff.

Canonical closure-time edits now update the current open date immediately, including pending edits persisted by an older runtime. The date's ID and start remain stable. A future cutoff closes at its exact boundary; an elapsed new cutoff closes at the save/reconciliation instant, avoiding a fabricated room exit before an existing arrival. Already expired or journaled closed dates retain their saved history. The existing Cairo calculator, server scheduler, lifecycle/status separation, permissions and event invalidation are retained.

## Verification

- Reproduced failing core cases for the future edited deadline and an already-observed pending edit; reproduced the outdated UI explanation before the fix.
- `go test ./internal/workday ./internal/core ./internal/operations -count=1 -timeout=300s` passed. Coverage includes all four statuses, repeated reconciliation, room exits, legacy-to-canonical edits, extending the current date, unchanged closed history, empty reception waiting results and retained patient history.
- `go test ./internal/app -run 'TestWorkday' -count=1 -timeout=120s` passed.
- `go test ./internal/store -count=1 -timeout=180s` and `go test ./internal/app -run 'Test.*(Notification|Unread|Workday)' -count=1 -timeout=180s` passed after the runtime comparison identified the existing notification-index migration.
- Frontend production builds passed to both `.local/current-cutoff-fix-20261024/web-build` and `web/dist`; the latter was built before rebuilding the embedded server. Vite reported the existing bundle-size advisory.
- All 40 `clinic-workday.spec.ts` cases passed across Chromium and WebKit verification runs using the fixed `.local/current-cutoff-fix-20261024/web-build` build. The initial full run passed 36; four history-navigation cases used the obsolete patient-file tab label. After updating that selector to the approved `تفاصيل الزيارات` / `Visit details` label, all four passed on rerun. No product behavior changed for this selector correction.
- Prettier checks for the changed workday UI/test and `git diff --check` passed.
- Independent static review approved the cutoff changes with no actionable finding. The review covered interval continuity, pending arrivals, retroactive timestamps, closed history, idempotency, Cairo/DST reuse and authorization order; it did not claim runtime or browser acceptance.

## Local runtime result

Built and activated `.local/current-cutoff-fix-20261024/clinic-server.exe`, version `1.0.0`, against the recorded development data directory. The running process matches the recorded executable and `serve --dev`; setup confirms an initialized development service. The Vite frontend and source respond with HTTP 200, and the served workday source contains the immediate-application explanation.

A consistent SQLite backup was taken before each restart. The first retention check rejected an unexpected table addition and automatically recovered the previous executable without restoring or discarding the database. Inspection proved this was the existing `notification_unread` derived index and its two known migration markers, not a change to patient contents. Existing notification decisions were unchanged; the one new decision delivered the workday rollover event, cursors advanced normally, and the unread projection exactly matched source delivery/read state. Migration tests passed. The verifier was narrowed to recognize only these reviewed additions and to continue checking the original business data exactly, then activation succeeded.

Comparison against the original pre-restart snapshot confirms:

- 73 protected business tables retained exactly; settings, accounts, clinical and financial contents retained. Notification history and migration markers were checked separately.
- Both accounts and the existing visit retained; runtime key unchanged.
- The original open visit is now lifecycle `closed`, retaining its last operational status `waiting` for history. Operational waiting count is `0`.
- Saved schedule remains `22:45`, same day, version `5`; pending cutoff is cleared.
- The next active visit date is `2026-10-25`, with cutoff `2026-10-25T19:45:00Z` (`22:45` Cairo).
- SQLite integrity is `ok`; zero foreign-key errors.

Local evidence is in `.local/current-cutoff-fix-20261024/`, including the snapshots, retention comparisons, runtime logs and isolated browser results. Unrelated patient-file/header/national-ID changes were preserved. This verification covers source, local browsers and the recorded local development runtime; installers and clinic-host acceptance were outside this correction.
