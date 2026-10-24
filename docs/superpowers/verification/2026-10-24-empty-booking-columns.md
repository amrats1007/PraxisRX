# Hide booking columns for empty lists, 2026-10-24

`AppointmentsPanel` now renders its table and horizontal scroll container only when the current response contains rows. An empty response renders only the existing localized empty-state paragraph, matching the waiting list. Headers return with the table when rows are available. Filtering, counts, paging, loading/error handling, column preferences and booking actions are unchanged.

Production TypeScript/Vite build passed (`index-DCEPevsV.js`, existing `index-IwQ3S8DW.css`); only the existing large-chunk advisory remains. Scoped Prettier and `git diff --check` passed.

The production app was rendered using synthetic data on Chromium and WebKit, Arabic and English, in stacked/ledger and split/compact layouts. Thirty-two recorded states covered initial empty desktop, empty phone at 390 px, populated desktop and empty again. All 24 empty states had zero tables, headers and table scroll containers plus one empty-state message. All eight populated states had one table, a header and one booking row, with no empty-state paragraph. No real clinic data was changed and no persistent tests were added for this bounded presentation change.

Evidence: `.local/reception-empty-columns/results.json`. Opened and inspected `empty-1440.png` and `populated-1440.png` from that directory. Screenshots show both reception lists with matching empty presentation and the booking columns returning with a synthetic booking.

No installer was rebuilt. PraxisRX remains `1.0.0`.
