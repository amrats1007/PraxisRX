# Patient application entry selection reset

Date: 2026-10-25

## Behavior

Ordinary entry into Patient files or Merge patient files starts without the
previous patient selection, including return from the home page, browser history,
and administration workspace. Navigation that explicitly supplies a patient still
passes that patient to the destination.

## Changes

- `PatientFile` keeps its selection and active section in component state instead
  of the shared reception draft store.
- `PatientMerge` keeps the displayed source and reference selections in component
  state. Pair-specific reviews, reasons, command receipts, and uncertain outcome
  recovery remain in the draft store.
- Application navigation, browser history, and workspace return clear incidental
  patient context when entering either application.

## Evidence

- Before the fix, the new Chromium home re-entry regression failed: the patient
  search displayed `Maya Hassan` when it should have been empty.
- TypeScript and the Vite production build passed with output isolated under
  `.local/patient-app-entry-reset-20261025/isolated-dist`.
- The first focused Chromium run passed all 14 navigation and merge recovery
  tests. The lost-outcome test leaves the application, reselects the same pair,
  and verifies the original receipt with exactly one merge POST.
- The complete Chromium patient-file and patient-merge suites passed: 74 tests.
- WebKit passed 14 of the 15 focused tests on the initial run. One longer
  cross-application scenario exceeded the 45-second overall budget while both
  browser suites ran concurrently; its trace showed the final empty-source,
  empty-reference, and absent-comparison checks completing. The same unchanged
  test passed alone in 9.7 seconds (13 seconds including startup), with a bounded
  90-second overall budget. Assertion timeouts and application code were unchanged.
- Prettier and `git diff --check` passed for the affected source and tests.
- Browser tests use synthetic intercepted API responses; no clinic records or
  installed packages are changed by these checks.
