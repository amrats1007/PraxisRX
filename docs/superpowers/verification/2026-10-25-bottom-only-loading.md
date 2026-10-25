# Bottom-Only Loading Feedback

Date: 2026-10-25

All generic loading feedback now uses one fixed viewport-bottom placement, including native dialogs and standalone resource fallbacks. The top-of-dialog slot was removed. Dialog ownership remains inside the native dialog and is registered before content, preserving nested-dialog priority without moving fields or taking focus.

Local ResourceLoadingText labels register with the existing shared ownership mechanism; the existing page/dialog presenter displays the feedback and standalone use has a bottom fallback. Explicit presenter calls do not register again, avoiding self-sustaining loading. Existing delay, concurrent-load accounting, cleanup and quiet background-read policies are unchanged. Notification/reception labels use the wrapper; load-more controls retain their action label and cancellation uses action-specific saving text.

The initial viewport tests failed with loading at y=413/423.5 instead of the viewport bottom. After the change, all 9 shared Chromium cases passed, plus 8 targeted Firefox/WebKit cases. Twelve production-build integration cases passed across reception quiet refresh, drafts, clinical attachments and notification settings. A mobile centering check exposed the stable scrollbar gutter: fixed left50% resolved to187.5px at innerWidth390 while100vw measured390. The shared CSS now uses50vw. The final production build passed (`index-LOCsZGKH.js`, `index-B2vPQCrh.css`), and all 4 bottom/fallback shared Chromium cases passed after that adjustment. The final clinical centering recheck is recorded below. Temporary geometry diagnostics were removed.

Independent read-only review found no critical or important ownership/background/registration defect. It noted unchanged duplicate accessible loading labels in growth.tsx as pre-existing and nonblocking; growth behavior was not restored or expanded.

The final clinical concurrent-read/mobile-center check passed (13.8s), closing the earlier horizontal-centering failure. Together with the 12 previously passed integration cases, all 13 unique integration cases are verified. The final production build again produced `index-LOCsZGKH.js` and `index-B2vPQCrh.css`. Prettier and the scoped diff check passed. Browser tests use synthetic fixtures.

Local activation: an initial live start returned storage_unavailable and automatically recovered the prior executable; a read-only comparison verified retention. A retry started successfully but strict retention caught the existing configured workday rollover at 22:45 Cairo (before day2026-10-25, next boundary19:45Z; after day2026-10-26). No comparison rules were relaxed and no workday settings or stored values were manually changed. A fresh preflight and baseline after that normal transition passed all 82 protected tables with no delta.

Final backup: `.local/bottom-only-loading-20261025/pre-restart-20261025194847.db`. The new executable is active. Final checks retained 2 accounts, 7 patients, 7 visits, settings and runtime key; integrity OK, zero foreign-key errors and no sessions invalidated. Served asset hashes exactly match the verified build, embedded frontend and Vite indicator module returned200, and unauthenticated staff health returned401. This verification is scoped to local development and synthetic browser fixtures.
