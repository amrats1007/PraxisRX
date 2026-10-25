# Patients application in doctor workspace — 2026-10-25

## Result

- Doctor home/navigation now includes the existing `patients` application with the same Users icon, localized title and description as reception. Visibility uses the identical `patients.read` condition.
- The existing `Content` route, `Patients` renderer and `ApplicationBoundary id="patients"` are reused. Search, patient details, registration and editing keep their existing permission checks. Patient files remain a separate application.
- Profile links are shown only when their destination is available in the active workspace. This prevents the newly exposed doctor directory from offering an unavailable appointment route or a clinical route to a registry-only reader.
- Administrators entering their doctor workspace retain `workspace=doctor` when opening or refreshing Patients. No account permissions, data or backend rules changed; PraxisRX version remains `1.0.0`.

## Verification

- The initial browser test reproduced the missing Arabic Patients card before implementation.
- `npm run build` passed (TypeScript and Vite). The existing Vite chunk-size advisory remains. Prettier and scoped diff checks passed.
- **10 new focused browser cases passed** on Chromium and WebKit: Arabic/English at 390/1440 px, directory selection, reload/home return, read-only controls, search requests and creation/editing grants.
- **38 additional regression cases passed** for doctor card navigation/layout from 390 to 1920 px, granted patient-file sections, denied registry deep links, separate patient-file navigation, and administrator workspace switching in both languages and engines.
- The first regression run also contained eight stale reception assertions that incorrectly treated the existing global page heading as a duplicate directory heading. The assertion now checks the directory heading specifically and verifies the shared page heading. The complete reception file was rerun: **10/10 passed**, including all eight corrected cases and two denied-read cases. These were test-expectation corrections; reception page behavior was retained.
- Thus 58 distinct browser cases have passing outcomes across the completed focused runs. No test performed an application mutation.
- Independent read-only review found no actionable issue in permission gating, route handling, administrator workspace queries or available profile actions.
- Arabic desktop/mobile directory screenshots were visually inspected. Artifacts are in `.local/doctor-patients-app-20261025/ui/`, `regression-ui/` and `reception-verified/`.

This verifies the local frontend build and browser fixtures. No server restart, database update, installer build or clinic-host deployment was performed for this navigation change.
