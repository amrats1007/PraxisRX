# Fixed Measurement Card Cleanup

Date: 2026-10-25

Removed unit and Required/Optional badges from the four fixed-measurement cards. The read-only details dialog still shows the unit and requirement; fixed definitions and clinical validation are unchanged. Removed the now-unused badge styles.

The production build passed (`index-DWt6gcW9.js`, `index-BBdnHPOB.css`), along with Prettier and the scoped diff check. All 5 existing focused Chromium card cases passed (20.1s), covering Arabic/English, light/dark, desktop and 390px/320px layouts, read-only detail contents, Escape/focus return and zero writes. No new tests were added for this presentation-only removal. The local executable built successfully.

Arabic desktop preview inspected: card badges are absent and the cards compact naturally. Local activation passed isolated and post-start comparison of all 82 protected tables without changes; accounts, patients, visits, settings and runtime key retained, integrity OK, zero foreign-key errors and no session invalidation. Backup: `.local/fixed-measurement-card-cleanup-20261025/pre-restart-20261025195419.db`. The active executable serves exact matching build hashes; frontend and Vite module returned200 and unauthenticated staff health returned401. Validation is scoped to local development and synthetic browser fixtures.
