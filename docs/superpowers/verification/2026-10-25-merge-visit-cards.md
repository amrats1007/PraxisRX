# Compact linked-visit cards — 2026-10-25

Removed the marked decorative icons from the linked-visits heading, individual visit card headings, and empty family-links state. Linked-visit cards now use an inline title and status, a combined original-file side/number pill, a subtle source/reference border, smaller spacing, and responsive metadata columns. Original dates, booking/visit positions, lifecycle, priority and pagination remain visible and retain their existing behavior.

- TypeScript/Vite production build and native embedded-server build passed.
- Fourteen existing Chromium checks passed in 38.4 seconds, covering linked visits, pagination, empty-family alignment, merge permissions/conflicts, and responsive layouts at 1487, 768, 390 and 320 pixels in Arabic/English and light/dark themes.
- Arabic desktop/mobile screenshots were visually inspected and saved under `.local/merge-visit-cards-20261025/merge-cards-ar-desktop.png` and `merge-cards-ar-mobile.png`.
- Scoped diff checks and independent code review passed. No backend workflow changes were introduced.

The local development executable is `.local/merge-visit-cards-20261025/clinic-server.exe`. Activation used an isolated preflight and a consistent snapshot at `pre-restart-20261025120856.db` in the same directory. Both retention checks preserved 81 protected tables, two accounts, seven patients, seven visits, settings and the runtime key; integrity was `ok`, with no foreign-key errors.

The served JavaScript (`index-DJ5e3YCi.js`) and CSS (`index-DTCs1-Wi.css`) matched the verified build. Embedded frontend and Vite module requests returned HTTP 200; unauthenticated staff health remained HTTP 401. Full runtime evidence is in `.local/merge-visit-cards-20261025/runtime-verification.json`. Installers were not rebuilt.
