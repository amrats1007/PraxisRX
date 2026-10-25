# Patients in the doctor workspace

Expose the existing Patients application in doctor workspace navigation and home cards for accounts with `patients.read`. Reuse the existing `Patients` renderer, its application boundary, directory, registration and editing permissions. Keep the approved home-card style and existing patient-file application.

Give the card the same localized description and Users icon as reception. Patient-profile links must point to an application available in the current workspace. Do not grant permissions or add unrelated applications.

Verify Arabic/English and desktop/mobile card navigation, directory reading, reload/home return, read-only controls and denied direct links. Update obsolete navigation expectations, then run the relevant workspace/browser checks, production build, formatting and diff checks.

Completed. Verification: [doctor Patients application](../verification/2026-10-25-doctor-patients-app.md).
