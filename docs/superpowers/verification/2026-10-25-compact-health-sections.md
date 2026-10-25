# Compact System-Health Sections

Date: 2026-10-25

The database, backup, certificate and system/connection cards now flow consecutively in two desktop columns instead of sharing fixed grid rows. Cards stay intact with an 18px gap and switch to a single column below 760px. The existing document order, card contents and certificate-renewal behavior are retained.

The production build passed (`index-iw3utUkg.js`, `index-CMp_Bfs3.css`), as did Prettier and the scoped diff check. All 7 existing focused Chromium cases passed (14.4s): bilingual readable metrics, mobile containment, desktop dark theme, and certificate confirmation cancel/focus behavior. The Arabic desktop screenshot was inspected and shows the large inter-card gaps removed. No new tests were added for this small layout change. The local executable built successfully.

Local activation passed isolated and post-start checks for 82 protected tables with no changes: accounts, patients, visits, settings and runtime key retained; integrity OK and zero foreign-key errors. Backup: `.local/compact-health-sections-20261025/pre-restart-20261025191244.db`. Served asset hashes match the verified build, frontend and Vite module returned 200, and unauthenticated staff health returned 401. No sessions were invalidated. Verification is scoped to local development and synthetic browser fixtures.
