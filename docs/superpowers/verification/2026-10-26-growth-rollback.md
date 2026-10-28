# Requested Growth rollback — 2026-10-26

The user explicitly cancelled both changes: automatic patient-based chart selection, and the per-visit reference-only history display/removal of View details (including the subsequent reference persistence clarification).

## Reverted scope

- Removed patient-based automatic selection, its session override store and Automatic selection control. Growth opens with the configured clinic reference/measurement and allows manual selection as before.
- Removed Save reference, atomic reference capture, the new endpoint, reference command/permission/lock/event/projection additions and the added OpenAPI shapes.
- Restored previous Growth measurement summaries and View details, including its existing detail design, complaint exclusion, localized date/time and height-posture labels.
- Removed dedicated helper/test/spec/plan/verification files for the cancelled changes. Historical local verification artifacts and consistent database backups remain available under `.local`.
- Kept unrelated improvements, including diagnosis/history data and design changes, prescriptions, print templates, measurements administration and installer layout.

## Safeguards

The first proposed whole-file Git restoration was rejected by automatic review because it could discard unrelated edits. It was not executed. The applied alternative reversed reviewed feature hunks, edited shared files at the specific feature branches, and removed only the dedicated feature files. A snapshot of the existing dirty work preceded the reversal. SHA-256 comparison verified 66 other dirty files stayed byte-for-byte unchanged.

The obsolete reference table is removed only when empty, in a checked transaction, first on an isolated clone and then after stopping the verified old development process. Nonempty reference rows must be preserved. No patient measurements, clinical records or other saved data are deleted.

## Verification

- Frontend production build passed (`index-CIaSo6GI.css`, `index-DNcrgyWv.js`); the existing bundle-size advisory remains.
- Chromium Growth/browser/model checks: 96 passed, including Arabic/English configured defaults, manual changes, absence of Automatic selection and Save reference, explicit measurement saves and draft/version/network safeguards.
- Chromium shared history/detail checks: 6 passed at 390px/1440px and in Arabic/English completed-visit history. Growth details are restored and other sections remain intact.
- Arabic restored Growth details screenshot inspected; measurement cards, posture label, complaint exclusion and localized visit-time fallback remain correct.
- Core, store and operations package tests passed (21.292s, 29.233s, 161.756s respectively).

- Selected application HTTP/contract/patient-file/event regressions passed (8.535s), and `go vet ./internal/core ./internal/store ./internal/operations ./internal/app` passed.
- Server build passed. The verified development executable is now `.local/verification/growth-rollback/clinic-server.exe`, PID 16512.
- Isolated-clone and active-runtime checks both verified 82 protected tables unchanged, retaining 2 accounts, 7 patients, 8 visits, settings and the runtime key. Only the empty `visit_growth_references` table was removed. Integrity was `ok`, with zero foreign-key errors.
- Backend and Vite both returned HTTP 200. The backend serves the rollback bundle `index-DNcrgyWv.js`, setup remains initialized in development mode, and POST to the removed reference endpoint returns HTTP 404.

Evidence and pre-change snapshots are under `.local/verification/growth-rollback/`. No existing user browser was reloaded. No commit, push or installer rebuild was performed. Checks establish local development behavior and data retention, not installer or clinic-device acceptance.
