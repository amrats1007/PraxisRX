# Patient-file main tabs — 2026-10-25

Patient details, Visits, Visit details and Fees are now horizontal main tabs, followed by Medical data. Medical data contains the existing ten medical subsections in their original order and vertical layout. The main strip scrolls horizontally on narrow screens.

Permission filtering and application scope still follow the actual active section. Medical reads remain lazy; a results-only account receives only the Tests subsection. Selecting another patient resets both tab levels, while switching between main tabs retains the current medical subsection. Keyboard navigation follows horizontal RTL/LTR directions in the main strip and Up/Down in the medical rail, with distinct ARIA tab/panel relationships.

## Verification

- Updated navigation regression first failed against the old vertical main tab list.
- TypeScript/Vite production build and native embedded-server build passed.
- Full patient-file Chromium suite passed: **49 tests in 2.3 minutes**. Coverage includes the two navigation levels, Arabic/English keyboard operation, restricted accounts, lazy reads, visit selection, fees, alias ownership, live updates, retry behavior and responsive layouts down to 320px in light/dark themes.
- Desktop patient details, desktop medical data and mobile medical data screenshots were visually inspected and retained in `.local/patient-file-main-tabs-20261025/`.
- Scoped diff checks and independent review passed.

The local runtime is `.local/patient-file-main-tabs-20261025/clinic-server.exe`, activated after isolated preflight and snapshot `pre-restart-20261025123404.db` in the same directory. Preflight and live checks retained 81 protected tables, two accounts, seven patients, seven visits, settings and the runtime key; database integrity was `ok`, with no foreign-key errors.

The served `index-DdCQbmjF.js` and `index-DaAaXqmK.css` matched the verified build. Embedded frontend and Vite probes returned HTTP 200; unauthenticated staff health remained HTTP 401. Runtime evidence is in `.local/patient-file-main-tabs-20261025/runtime-verification.json`. Installers were not rebuilt.
