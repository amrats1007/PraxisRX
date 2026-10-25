# Independent Medical-History Sections — Verification

Date: 2026-10-25

## Delivered behavior

- Allergies, chronic conditions and general medical history have independent Edit/Save/Cancel controls. Saving or cancelling one section preserves sibling drafts and saved values.
- A visible divider separates the assessment tables from the remaining medical-history fields, including read-only summaries. Arabic/English desktop and phone layouts were inspected.
- New partial profiles validate only the submitted section. Server-derived completion metadata allows create-only clinicians to complete untouched sections, while editing completed or legacy sections still requires write permission. Stale versions and settings changes retain existing protections.
- Administration has a dedicated `allergy-conditions` application for the two assessment definitions. The existing medical-history application owns the remaining fields; the allergen catalog remains separate. Scoped reads/writes, CRUD, application closure and data locks are enforced independently.
- A one-time migration preserves existing access and closures and transfers relevant field locks. It invalidates sessions only for users whose stored legacy application permissions change. Clinical records and settings content are retained.

## Validation

- Web production build passed (JavaScript `index-DP0hlFwn.js`, CSS `index--_tD1r4A.css`). Only the existing bundle-size advisory remained.
- Clinical Chromium regression selection: 34 passed, covering existing required-row/row-add rules, archives, visit isolation, drafts, responsive forms and create-only completion.
- Final keyboard-based patient/tab setup rerun: all 6 new section cases passed in each of Chromium, Firefox and WebKit (18 total), covering Arabic/English at 390px and 1440px plus fresh profiles and create-only completion. Earlier WebKit setup clicks intermittently left the patient/tab unselected; deterministic keyboard activation resolved the test setup without changing product behavior.
- Administration: 40 unique focused browser cases passed across the initial selection and corrected final rerun, including dedicated builder ownership, CRUD and preserved general-history data.
- Backend: full `internal/clinic` suite passed before the final narrow create-only permission correction; focused clinic/core tests passed after that correction, including managed level-2 access, legacy access, independent sections, stale versions and cross-visit privacy. New settings-scope/migration tests and existing scoped settings/access/lock regressions passed in core/auth/store.
- Read-only migration verifier passed positive, idempotence and tamper-rejection synthetic checks.
- Independent review found a create-only completion edge; it was corrected and reviewed again with no remaining critical or important findings.
- Prettier check and `git diff --check` passed.

## Runtime preflight

A consistent isolated clone of the current development database passed the exact migration/data-retention comparison: 82 protected tables verified, 2 accounts, 7 patients and 7 visits retained, settings retained, integrity OK and zero foreign-key errors. Expected changes were the migration marker, legacy application permissions for 2 users, and invalidation of 3 sessions. The live service was unchanged during this probe.

## Local activation

The verified executable is active at `.local/independent-history-20261025/clinic-server.exe` on the existing development backend, with the same data directory and runtime key. A consistent backup was taken at `.local/independent-history-20261025/pre-restart-20261025183628.db`. The post-start exact comparison again verified 82 protected tables, 2 accounts, 7 patients, 7 visits, unchanged settings, integrity OK and zero foreign-key errors, allowing only the expected migration delta.

The embedded dashboard and Vite module both returned 200. Served JavaScript/CSS hashes match the verified production build. Unauthenticated staff health returned 401 as expected. The active-development metadata and runtime-retention/runtime-verification evidence were updated. Three affected sessions were invalidated by the permission migration, so those users must sign in again. The user browser tab was not navigated or reloaded.

## Scope limits

Browser tests use synthetic fixtures. This work does not establish production deployment or clinic-device acceptance. Unrelated installer and certificate work in the shared working tree was preserved.
