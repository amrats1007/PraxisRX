# Shared data-lock focus stability — 2026-10-25

## Cause and change

Returning to the browser starts a background data-lock read. The shared hook previously made `writable` false whenever that read was fetching, and `DataLockControl` disabled Close/Reopen for the same interval. This changed the disabled appearance of Edit and Close even when the confirmed lock state had not changed.

`web/src/data-lock.tsx` now distinguishes routine refreshes from checks that require fresh confirmation. Confirmation belongs to the exact target, data-access epoch, and access revision. Focus and visibility refreshes keep the confirmed state available. Initial/new targets, access changes, known data-close events, read failures, and explicit retries still block controls until a fresh result arrives. Explicit close/reopen commands invalidate confirmation both before the command and when it settles, retaining the command/read guards even if a background GET overlaps the POST.

The nine consumers were audited: visit intake, encounter documentation, prescription composition, patient record cards, scalar settings, medication settings, notification settings, account access, and access roles. Application-wide access already has the same distinction for routine focus checks. Other fetching guards used for booking, finance, pagination, or unfinished data were retained.

## Verification

- The pre-fix Chromium reproduction failed because Edit became disabled while a focus read was held pending.
- The production TypeScript/Vite build, scoped Prettier checks, and diff checks passed.
- **18/18 shared-hook cases passed on Chromium and WebKit.** They cover Arabic/English focus and visibility refreshes across intake/clinical/settings/team forms, zero disabled-attribute mutations on routine checks, active drafts, remote closure, explicit close confirmation, data-change epochs, close events, target/access changes, and failed-read retries.
- **50/50 integration and regression cases passed on Chromium and WebKit.** They cover the actual Arabic doctor measurement Edit/Close controls, focused unsaved measurement preservation, account/catalog/section close and reopen, application closure, read-only access, initial verification, offline editing guards, saved-form state transitions, and background loading.
- The actual measurement-form screenshot was visually inspected. Evidence is under `.local/data-lock-focus-stability-20261025/`; the red reproduction, hook checks, and regression runs use separate output folders.
- Independent read-only review found no actionable issue in the shared hook, its consumers, stale-response handling, GET/POST overlap, or server lock/version enforcement.

These checks use local browser fixtures with controlled focus/visibility events and held network responses. No physical operating-system window-switch acceptance run or clinic-host deployment was performed. Product version and backend lock enforcement remain unchanged.
