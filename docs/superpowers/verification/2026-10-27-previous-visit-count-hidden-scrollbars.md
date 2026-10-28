# Previous-visit count and hidden scrollbars

The shared Patients application now shows the selected patient's total visit count beside “Previous visits” / «الزيارات السابقة». The count includes the same canonical/merged patient family as the history list and is independent of its ten-row pagination. Zero is shown explicitly; an unavailable count is not presented as zero. The tab retains its existing accessible name and exposes the count through an accessible description.

The profile and history-list scrollbars are hidden with scoped standard and WebKit CSS. Their existing `overflow: auto` behavior is retained for mouse-wheel and touch scrolling. The history list is also a named, keyboard-focusable region. The earlier intrinsic grid-row sizing that prevents visit-table overlap remains intact. The count cannot shrink or split across lines on a narrow screen.

## Implementation

- `internal/operations/visits.go`: additive `GET /staff/visits?patientId=…&view=count`, using `COUNT(*)` after the existing permission, lifecycle and canonical-patient filtering. It returns a scalar count without downloading all visit records. The normal paginated response remains unchanged.
- `web/src/operations.tsx`: count resource for the selected patient, using the existing visit refresh scope and path/access isolation. The badge is shared by reception and doctor workspaces.
- `web/src/patient-directory.css` and `patient-directory-visits.tsx`: scoped scrollbar suppression and keyboard access, preserving the current bounded history layout.
- No schema migration, patient-profile contract change, installer generation or product-version change.

## Verification

- Red frontend regression: the prior build failed because the count badge did not exist. Red backend regressions failed while the count response was not implemented.
- Backend: `go test ./internal/operations -run '^TestPatientVisitCount|^TestPatientFileClinicalReader|^TestReadOnlyReception' -count=1` passed. New tests cover zero, 17 visits beyond a single page, three visits belonging to another patient, nested merged identities, and unchanged one-row list pagination. Existing clinical-reader and reception-reader permission regressions also passed.
- Final frontend build and formatting checks passed. Assets: `index--QMTR9Yw.css`, `index-C7ssBUV5.js`. Final build copied to `.local/previous-visit-count-20261027/dist-final/` for deterministic browser verification.
- Final browser matrix: **16 passed**, eight Chromium and eight WebKit scenarios across Arabic/English, reception/doctor and 390/1440 px. Assertions cover total 17 before opening history, a single-line badge, ten/seven records across two pages, stable total after pagination, explicit zero after changing patient, no visible scrollbar gutter, and actual wheel movement inside the list. No synthetic write requests occurred.
- Additional Chromium regressions: **19 passed** on the count implementation before the final two badge no-wrap declarations. These cover multiline visit-table boundaries, missing/zero/no measurements, stable panel dimensions, registry-reader access and doctor/reception parity. That final badge-only adjustment was verified by the final 16-scenario matrix.
- Visually inspected final Arabic desktop and mobile screenshots, including the corrected two-digit badge on mobile. Source whitespace checks passed.

## Development runtime and retention

Built `.local/previous-visit-count-20261027/clinic-server.exe` with SHA-256 `09151008EDC0962DAE3CDCC6737498A9CA3F0933DC56885D8016449AE357FFDA`.

Before replacing the development process, verified its recorded executable, `serve --dev` command, initialized-development status, exact data directory and loopback listener ownership. Created a consistent SQLite snapshot and a separate cloned-data preflight on port 18217. Both preflight and live retention checks passed: **82 protected tables**, unchanged schemas, two accounts, nine patients, 12 visits, settings retained, SQLite integrity `ok`, and zero foreign-key errors. The runtime key hash remained unchanged. Recovery to the previous executable was available if startup or retention failed.

The development process now runs the new executable as PID 5984 against the same `.local/dev/accounts-20261015/clinic` data directory. Backend `/` returns the final embedded assets with HTTP 200; the existing frontend at `http://localhost:5173/` serves the updated stylesheet with HTTP 200. Setup confirms initialized development mode. Runtime metadata, snapshots, preflight/runtime retention results and logs are retained under `.local/previous-visit-count-20261027/` and `.local/dev/active-development.json`.

Browser evidence: `web/test-results/previous-visit-count-final/`. Additional regression evidence: `web/test-results/previous-visit-count-regression/`. Browser scenarios use synthetic data; they do not establish installer delivery or acceptance on a clinic host. Existing unrelated workspace changes were preserved.
