# System roles verification — 2026-10-31

## Implemented behavior

- Administration displays exactly Doctor, Reception, System administrator and Guardian. Names are fixed; permissions are editable; arbitrary creation/deletion is absent.
- Updated by the user's follow-up: application startup now initializes all four shared roles automatically for existing and future members, preserving already saved profiles. The first-save activation step and migration notices have been removed. See `2026-10-31-system-roles-automatic.md` for follow-up verification.
- Account forms select the system role and display inherited permissions. Shared matrices supersede individual legacy grants/overrides after role configuration.
- Role saves and membership changes check delegation, account/application/data locks, optimistic versions and last-administrator continuity. Legacy inferred memberships are pinned to prevent later permission edits from changing roles implicitly.
- Guardian features use a separate 0/1 namespace. Navigation, direct requests, in-flight commands, child-request projections, attachments, notifications and open event connections observe the current role. Personal profile/policies remain available; documents require medical-record access.

## Verification evidence

- `npm run build`: passed on the final production sources, including TypeScript compilation. Vite reports its existing large-chunk advisory.
- Full `internal/core`, `internal/auth`, `internal/store` package runs passed. A later final full auth run passed after the version/delegation/idempotency refinements.
- New operations child-context projection and existing child/binding isolation regressions passed.
- `go test ./internal/app -run TestGuardianSharedRole -count=1 -timeout=90s`: passed four integration tests for open-client revocation, attachment feature separation, records-only mixed attachment listing, and disabled-feature event projection (including personal-profile availability).
- Chromium account coverage: 29 checks passed in the combined run; the remaining test was corrected to assert the next saved access version rather than obsolete UI text and passed independently.
- Chromium guardian coverage: all 9 new role-permission checks and 17 existing workspace/booking checks passed.
- WebKit guardian/account coverage: all 9 guardian checks and 10 account cases passed across initial and focused recheck runs.
- Mobile Arabic role screen visually inspected; layout contained at 390px. Arabic/English role editing, cancellation, conflict draft retention and fixed role navigation exercised in both browser engines.
- Corrected final role/editor refresh suite: **14/14 passed** in one Chromium/WebKit run (1.2 minutes).
- Scoped `git diff --check`: passed (routine Windows line-ending notices only).

## Verification follow-ups

The broad `go test ./... -timeout=5m` run passed all packages except three under concurrent package/browser load:

- `internal/app`: total five-minute package timeout during `TestDefaultPoliciesPreserveLegacyKindsDraftsAndAcknowledgements` while initializing a temporary backup path (`os.Lstat`).
- `internal/platform`: timing assertion `TestSlowCloudUploadCannotBlockLocalSnapshot` reported `cloud request holds local snapshot lock` after 8.29s.
- `internal/setup`: total five-minute package timeout while `TestNetworkNativeIdentifyingRetryRefusesDriftAndTimesOutWithoutIPv4/id` waited on its mocked PowerShell process.

These broad-run results are not represented as a clean full-suite pass. All affected isolated reruns passed:

- `go test ./internal/app -timeout=10m`: full application package passed in 92.927s.
- `go test ./internal/platform -run TestSlowCloudUploadCannotBlockLocalSnapshot -count=1 -timeout=90s`: passed in 1.239s.
- `go test ./internal/setup -run TestNetworkNativeIdentifyingRetryRefusesDriftAndTimesOutWithoutIPv4 -count=1 -timeout=90s`: passed in 10.307s.

Neither platform nor setup implementation was modified in this task. The broad project command was not rerun after these isolated checks; no assertion failure remains in the tested affected cases.

Early browser failures were corrected fixture/assertion problems: the guardian fixture omitted application-state data; Playwright's disabled matcher did not recognize an `option` element; catalog assertions ran before the mocked resource response. Focused reruns use the real state shape, native disabled attribute and catalog-response readiness.

No live clinic database, installer, network configuration, credentials, commit, push or deployment was changed. Unrelated pre-existing worktree changes were retained.
