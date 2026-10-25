# Patient terminology — 2026-10-25

System-authored patient references now use «مريض/مرضى» and “patient/patients” across search, registration, clinical care, patient files, finance, notifications, family messaging and guardian screens. The requested patient-file prompt is now:

> اختر مريضًا لعرض أقسام ملفه حسب صلاحيات حسابك

Default policy templates use patient terminology while retaining the privacy distinction for minors. Existing published policies and user-entered names, branding and records were not rewritten. The specialty «طب الأطفال», API paths, identifiers, CSS classes and WHO reference URLs remain intact.

## Verification

- `npm run build` passed TypeScript and Vite production compilation (1,843 modules).
- Focused native Go tests for core, notification catalog and default policies passed; `go vet ./internal/core ./internal/notifications ./internal/auth` passed.
- Eleven Chromium checks passed for patient-file re-entry, clinical-only access, guardian home and responsive empty messages in Arabic and English.
- The reception search suite initially could not find its registration controls because its fixture omitted the current granular create permissions. The fixture now supplies `visits.create`, `appointments.create` and conditional `patients.create`; all six selected Arabic/English matching-search, empty-search and new-patient checks then passed in 13.6 seconds.
- A TypeScript AST comparison against saved pre-task sources confirmed unchanged syntax, identifiers, routes and technical string values in all 29 modified production frontend files. Only display text changed.
- Production-source Arabic terminology audit leaves only the specialty label «عيادة طب الأطفال». Remaining English child/children literals are technical paths/classes/keys or WHO URLs.
- Scoped `git diff --check` passed.

## Local development runtime

The new embedded build was activated on the existing loopback development service after an isolated preflight and consistent SQLite snapshot. Both preflight and live retention checks confirmed 81 protected tables, two accounts, seven patients, seven visits, unchanged settings, database integrity `ok` and no foreign-key errors. The runtime key was retained.

- Executable: `.local/patient-terminology-20261025/clinic-server.exe`
- Snapshot: `.local/patient-terminology-20261025/pre-restart-20261025114640.db`
- Served bundle: `index-BsYgpaaZ.js`
- SHA-256: `22F134E922552A78EE6D0ED479275208A6BB9B5A076E81A36E573778A353AB14`
- Embedded frontend and Vite patient-file module returned HTTP 200; the served bundle matched the verified local build; unauthenticated staff health remained HTTP 401.

This verification covers local development. Installers were not rebuilt.
