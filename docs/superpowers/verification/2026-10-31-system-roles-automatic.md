# Automatic system-role initialization — 2026-10-31

The user explicitly replaced manual first-save activation with automatic shared permissions for all four roles and all existing/new accounts.

## Implementation

- `auth.Service.InitializeSystemRoles` runs before application request admission through the existing startup/deferred-defaults initializer and update-maintenance gate.
- One transaction pins inferred staff memberships, inserts only missing role profiles using current defaults, and advances affected account access versions once. Existing role versions and permissions are retained.
- Existing administrative authority is checked before/after adoption. An existing capable account can retain administration through the administrator role within its prior authority; impossible continuity rolls back atomically. No account is created by initialization.
- Repeat startup does not overwrite edited role grants, re-version accounts, or require a manual save. New accounts inherit saved role definitions immediately.
- Role/account screens explain current automatic inheritance and omit all first-save activation copy. Account identity editing still works without role-catalog access.
- The existing legacy authorization test fixture explicitly constructs unconverted state after startup for old per-grant tests. New bootstrap integration tests exercise real startup/restart without that reset.

## Verification

- Observed new real-startup tests fail before implementation because roles were still `configured=false, version=0` and existing accounts did not inherit shared authority.
- Startup, restart preservation, version replay, current/future inheritance and administrator-continuity tests passed after implementation.
- Added explicit regression for former doctor-workspace administrators with wildcard and finite full authority. Both initially failed due nominal legacy level gaps; both pass with an actual full-grant ceiling check.
- Production TypeScript/Vite build passed. Vite retains the existing large-chunk advisory.
- Independent review examined concurrency, update maintenance, initialization replay, administrator recovery and UI previews. Its two actionable findings were addressed with focused regressions.

## Final browser/package results

- Full authentication package passed (70.769s). Subsequent final bootstrap regressions, including all four future-account creation paths and full legacy administrator recovery, passed (6.106s).
- Initial browser batch: 69/74 passed. Five WebKit cases encountered missing build/font/artifact files or timeouts. The task then used a dedicated production build and absolute results directory; all five cases passed in the focused recheck (28.6s).
- All six unchanged-role fallback/new-role preview checks passed on the final isolated build across Chromium and WebKit (38.8s).
- Both final regular and isolated production builds passed, bundle `index-DEb7_Qnl.js`. TypeScript and scoped whitespace checks passed.
- The first full application-package run exceeded its five-minute package deadline under concurrent browser load near the final startup tests. It also found one old state-directory recovery fixture that still supplied individual `backup.manage` grants to a user now inheriting the Reception role. The fixture now uses the actual shared Administrator role and resolved actor. This was a test-data update; recovery implementation was unchanged.
- A full application-package clean pass is not claimed from that timed-out run; final focused startup/policy/maintenance/role/recovery results are recorded below.
- Final `go test -p 1 ./internal/auth ./internal/app -run 'Test(Initialize|Initialized|ApplicationAutomatically|ApplicationRestartUnifies|AutomaticSystemRoles|RecoveryDownloadReadsPackageFromStateDirectory|DefaultPolicies|Startup|GuardianSharedRole|UpdateMaintenance)' -count=1 -timeout=3m`: passed, auth 1.921s and app 14.217s. This includes the corrected recovery fixture, current startup/restart implementation, maintenance release and existing policy/session regressions.

The implementation checks above used temporary test databases. No live clinic database, installation, networking, credentials, commit or push was changed.

## Follow-up: roles page returned `not_found`

- Reproduced the screenshot on the existing Vite development page. Its proxy reached a stale isolated development executable from the prescription-template repair: `GET /api/v1/staff/system-roles` returned 404 `not_found`, while the older access-role route returned 401 as expected without authentication.
- A current build exposed an additional startup compatibility case: old full finite-permission administrators in doctor/reception workspaces predated `applications.roles.open` and `applications.system-health.open`. Requiring those newer navigation keys in the full-administrator continuity check aborted adoption with `last_administrator_required`.
- Added the historical-preset regression and observed it fail with that error before the fix. The continuity check now omits only those two entry keys for unmanaged legacy candidates who already administered access and hold every other active grant. Other legacy grants and managed application ceilings remain enforced; unavailable administrative continuity still rolls back.
- Added negative regressions for missing clinical/user-deletion authority and for complete raw legacy permissions constrained by managed application access. The legacy-administrator regression also verifies HTTP 200 from the role catalog and four configured version-1 roles without any manual save.
- Full authentication package passed after the production change: `go test -p 1 ./internal/auth -count=1 -timeout=3m` (48.416s). Focused initialization/catalog/startup/restart checks were repeated after the HTTP assertions were added.
- Saved a consistent SQLite backup, built the current workspace, and replaced only the confirmed `--dev` loopback process. The running executable is `.local/system-roles-runtime-20261031-01a19133/clinic-server.exe`, with the same development data/backup directories and port 8080. Active-development metadata records the executable and snapshot.
- Health returned 200. Both the backend and Vite proxy now return 401 `unauthorized` for an unauthenticated role-catalog request rather than 404. The development database contains exactly the four initialized roles at version 1; SQLite `quick_check` passed.
- Compared complete rows in `users`, `patients`, `visits`, `appointments`, `records`, `print_templates`, `print_artifacts`, `payments` and `bindings` against the snapshot: unchanged.
- Independent code review found no actionable issue. Whitespace validation passed. Native browser input failed with `GetCursorPos failed: Access is denied`; the browser connection was also unavailable, so a refreshed visual result is not claimed. The existing browser page needs reloading.

This follow-up updated only the local development runtime and the migration compatibility code/tests; no installer, production service, credentials, commit or push was changed.
