# Workspace layout stability — 2026-10-25

Switching from administration into reception could first show a short page, then add the operational summary and a vertical scrollbar. With classic Windows scrollbars this reduced the layout width and resized the application cards. Reception also rendered its heading date only after the day request succeeded.

The shared screen stylesheet now reserves the root scrollbar gutter across the system. It leaves overlay scrollbars and print layout to the browser. Reception renders its Cairo calendar date immediately through the existing clock hook, using the server clock when available. This date remains independent of an operational workday that may extend across midnight; workday queries, counts, attendance and permissions retain their existing behavior. Other home headings were inspected for the same conditional-date pattern.

## Verification

- Before-fix browser measurements reproduced a 1280 → 1264px client-width change. The Patients card and its text moved 4px and narrowed 4px; the heading date changed from absent to visible. Evidence: `.local/workspace-layout-stability-20261025/before-fix-layout-metrics.json`.
- The new Chromium regression suite passed **15 tests in 26.4 seconds**. It delays day/dashboard responses, enters each workspace twice from administration, and compares every application card, title and description before and after loading. Reception and doctor are covered in Arabic/English at 390, 1280 and 1920px, with visible classic scrollbars. Maximum measured geometry change was **0px** across the 12 layout scenarios and 24 workspace entries.
- Additional cases cover absent day-read permission, a failed day request, and an overnight workday with a different calendar date. They verify that no unauthorized read or mutation is introduced.
- TypeScript/Vite production build, native embedded-server build, scoped formatting/diff checks, and independent code review passed.
- The existing focused Chromium regression group passed **54 tests in 1.2 minutes**: reception/doctor home data and permissions, responsive light/dark layouts down to 320px, administrator workspace switching, shared header navigation, appearance geometry and print contrast. The first group run had an extra-request timing failure in the existing fake-clock midnight test (53 passed); that test passed in isolation, then the full 54-test group passed without source/test changes.

The local runtime is `.local/workspace-layout-stability-20261025/clinic-server.exe`, activated after isolated preflight and snapshot `pre-restart-20261025125322.db` in the same directory. Both preflight and live checks retained 81 protected tables, two accounts, seven patients, seven visits, settings and the runtime key. Database integrity was `ok` with no foreign-key errors.

Served assets `index-CXmNaTQc.js` and `index-C-RD7zYa.css` matched the tested build. Embedded and Vite frontend probes returned HTTP 200; unauthenticated staff health remained HTTP 401. Runtime evidence is in `.local/workspace-layout-stability-20261025/runtime-verification.json`. Installers were not rebuilt.
