# Stable patient-merge review — 2026-10-25

Pressing “Review selected files” previously changed the preview and linked-visit resource paths to `null` while busy. Restoring the paths recreated two foreground loading blocks and reset visit pagination, changing page height and scroll position. Those reads now retain their identity during review; access, unresolved-command and completion gates remain in place.

A successful manual review also acknowledges the exact cached preview object captured when that review started. This prevents a temporary stale warning while the follow-up background preview catches up. Every later resource snapshot still participates in stale detection, and fresh pre-submit/server token checks remain intact.

## Verification

- The original delayed-response regression reproduced two transient loading blocks. After stabilizing resource paths, a second regression reproduced the stale-warning flash when the manual review returned a newer token.
- Final TypeScript/Vite and native embedded-server builds passed.
- The full Chromium patient-merge suite passed: **37 tests in 2.1 minutes**.
- Four new delayed-response cases cover desktop/mobile and unchanged/new manual snapshots. They retain all 26 loaded visits, perform no visit re-fetch, and keep document height, visit-section height, reason-card position and scroll offset within one pixel while the background response is pending.
- Advancing the background revision again after the successful manual review still displays the stale warning and disables confirmation. Existing permission, merge-conflict, live-update, retry, receipt and responsive checks also passed.
- Scoped diff checks and independent review passed.

The local runtime is `.local/merge-review-stability-20261025/clinic-server.exe`, activated after isolated preflight and snapshot `pre-restart-20261025122152.db` in the same directory. Preflight and live checks retained 81 protected tables, two accounts, seven patients, seven visits, settings and the runtime key; integrity was `ok`, with no foreign-key errors.

The served `index-Cke-rgop.js` and `index-DTCs1-Wi.css` matched the verified build. Frontend probes returned HTTP 200 and unauthenticated staff health remained HTTP 401. Evidence is in `.local/merge-review-stability-20261025/runtime-verification.json`. Installers were not rebuilt.
