# Single clinic visit cutoff verification

Date: 2026-10-24. Implementation and local development runtime verified; no installer build or clinic-host acceptance was performed.

## Implemented behavior

- One closure clock with same-day/next-day selection; canonical schedule value is `{closesAt, closesNextDay}`.
- A 2026-10-26 booking with next-day 06:00 Cairo closure can attend through 2026-10-27 05:59:59 and cannot freshly attend at 06:00.
- Waiting, in-room, post-consultation, and cancelled visits close independently of their last status. Room sessions receive the actual saved cutoff; history remains editable with the existing permissions.
- Legacy definitions preserve their actual next-start deadline. Current saved bounds remain fixed; a changed cutoff starts a transition after that boundary without reusing a closed booking date.
- Same-day closure cannot admit tomorrow's booking or direct attendance before its calendar date. The UI enables it after Cairo midnight.
- Holiday projections and actual lifecycle reconciliation share the transition calculator.

## Red/green evidence

New calculator and lifecycle tests failed with `invalid workday time` before the new definition was implemented. New attendance cases also failed before the backend recognized that definition. The first UI test failed because the single closure field did not exist. The same-day UI regression observed tomorrow's attendance incorrectly enabled before midnight, then passed after the calendar guard.

Independent code review found the holiday projection still consuming the old start clock. Three new transition tests reproduced that failure/wrong holiday date, then passed after both consumers used `workday.Transition`. Follow-up static review found no remaining actionable issue.

## Checks and resolved failures

- `npm run build` passed (TypeScript and Vite). Existing bundle-size warning remains.
- Full Go suites passed for `internal/workday`, `internal/core`, `internal/config`, `internal/operations`, `internal/auth`, `internal/clinic`, and `internal/store`.
- Full `internal/app` initially failed two local socket checks under sandbox networking: `TestGuardianPolicyReadReturnsPromptlyAfterTemporaryPasswordReplacement` and `TestGuardianPortalDisableClosesExistingEventConnection`. Those two and the workday application tests passed outside the sandbox. Other app cases in the original full run did not fail.
- After transition changes, full core/operations suites passed again. The final shared calculator/holiday follow-up passed focused workday/core/operations tests (`TestSingleCutoff|TestSameDayCutoff|TestChangedCutoff|TestHoliday`).
- Chromium/WebKit ran 56 workday/attendance cases: 49 initially passed, seven failed due to outdated existing test navigation/default-date expectations. Tests were updated to the operating booking date, explicit Clinical visits tab, and action buttons outside the form. All eight affected cross-language/cross-browser compatibility cases then passed. No product history/editor behavior was changed for those fixture repairs.
- `git diff --check` passed. Existing unrelated dirty UI work was preserved.

Logs: `.local/single-cutoff-go-results.txt`, `.local/single-cutoff-go-final-core-operations.txt`, `.local/single-cutoff-transition-results.txt`, `.local/single-cutoff-browser-results.txt`, `.local/single-cutoff-browser-compat-final.txt`, `.local/single-cutoff-web-build.txt`.

## Local runtime

Built `.local/single-cutoff-20261024/clinic-server.exe` with `go build -buildvcs=false`. Restarted the recorded development service against the same existing data and backup directories after a SQLite-consistent snapshot. Startup reported PraxisRX 1.0.0 and listeners ready. Setup confirms `development:true, required:false`; frontend, Vite, and the updated source return HTTP 200.

Retention verification: 84 protected tables unchanged, two accounts retained, no schema additions, no automatic account conversions or record locks, runtime key retained, SQLite integrity `ok`, zero foreign-key errors. No workday setting was automatically saved or activated.

Runtime evidence: `.local/single-cutoff-20261024/runtime-retention.json`, `runtime-stderr.log`, `restart-development.ps1` and the pre-restart snapshot. Screenshots use synthetic test data: `.local/verification/single-workday-cutoff/workday-desktop.png` and `workday-phone.png`.
