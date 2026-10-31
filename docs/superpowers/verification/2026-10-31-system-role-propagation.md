# Four-role display and permission propagation — 2026-10-31

The user requested verification that administration displays exactly the four system roles and that edits apply immediately to existing and future accounts.

## Live page observation

Opened a separate Chrome tab at `http://127.0.0.1:5173/staff/admin/roles`, using the current signed-in session for read-only inspection. Observed exactly Doctor, Reception, System administrator and Guardian, selected each, and inspected its rendered permission values. No error alert appeared.

- Doctor: nine applications at level 3 and two read-only reports at level 1.
- Reception: eight applications at level 3, refunds at level 2 and two reports at level 1.
- System administrator: all 46 mutable applications at level 5 and six read-only applications at level 1.
- Guardian: six family-portal features enabled; staff applications are absent from that matrix.

Screenshot: `.local/system-roles-verification-20261031-01a19133/live-roles-guardian.jpg`.

No role was saved and no account was created in the user's running development database during these checks. All permission mutation and account-creation checks below use synthetic fixtures or temporary SQLite databases.

## Real HTTP and SQLite propagation

Added `internal/auth/system_role_propagation_test.go`.

For each role, the regression creates two existing accounts with two independent sessions each, saves the shared role through the real HTTP handler, and checks the complete effective matrix on every original session without logging in again. It also checks real patient-list reads for staff and chat reads for guardians: permission revocation returns 403 immediately, and authorized restoration returns 200.

After revocation, a newly created account and both of its sessions inherit the revoked matrix. Another account created after restoration inherits the restored matrix. Guardian creation, temporary-credential activation, policy acknowledgement and login use their real HTTP handlers.

The tests also verify that sibling roles and their members remain unchanged, stale saves fail atomically, repeated initialization preserves saved versions, and attempts to remove all access administrators roll back without affecting existing sessions. Editing the administrator role uses a separately authorized editor in another role so the test respects the existing delegation ceiling.

## Existing WebSocket connections

Added `internal/app/system_role_refresh_test.go`, using real application startup, the HTTP role-save handler and two already-open WebSocket connections belonging to different accounts of each role. All eight connections received `session.changed` after their role changed, without reconnecting or logging in again. A subsequent identity request on each original session returned the revoked feature level.

Observed refresh notification times were approximately 1.0–1.2 seconds. Server authorization takes effect on the first request after the save; open browser state refreshes through the existing one-second event check.

## Frontend checks

Built current sources into a task-specific output directory to avoid concurrent shared-build interference. Ran the existing role/account/event/guardian browser tests on Chromium and WebKit: **58 passed (2.4 minutes)**.

Added four role-specific save/reload cases to `web/tests/system-roles.spec.ts`. Each selects its role, edits a permission, saves to the correct versioned role endpoint, and reloads the page to confirm the saved value: **8 passed (29.6 seconds)** across Chromium and WebKit.

These automated frontend tests serve the production build with synthetic HTTP fixtures; the server propagation checks above use real handlers and temporary databases. The live-page observation separately checks the running development frontend/backend connection.

## Commands and final results

```powershell
npm run build -- --outDir ../.local/system-roles-verification-20261031-01a19133/web-dist

$env:PRAXISRX_E2E_BUILD_DIR = 'C:\MiskTech\PraxisRX-Pediatrics\.local\system-roles-verification-20261031-01a19133\web-dist'
npx playwright test system-roles.spec.ts system-role-accounts.spec.ts system-role-events.spec.ts guardian-role-permissions.spec.ts --project=chromium --project=webkit --reporter=line --output=C:/MiskTech/PraxisRX-Pediatrics/.local/system-roles-verification-20261031-01a19133/browser-results
npx playwright test system-roles.spec.ts --grep 'permission changes save to the selected role' --project=chromium --project=webkit --reporter=line --output=C:/MiskTech/PraxisRX-Pediatrics/.local/system-roles-verification-20261031-01a19133/role-save-results

go test ./internal/auth -count=1 -timeout=3m
go test -p 1 ./internal/auth ./internal/app -run '^TestSystemRole(ChangesPropagateToAllExistingAndFutureAccounts|RejectedAdministratorChangePreservesEverySession|ChangesRefreshEveryOpenRoleConnection)$' -count=1 -v -timeout=2m
```

Build passed. Full authentication package passed (29.877s). Final independently repeated propagation checks passed: authentication 3.402s, application 5.525s. Formatting/whitespace checks passed. No product implementation change was needed for this verification request; only regression tests and this record were added/updated.
