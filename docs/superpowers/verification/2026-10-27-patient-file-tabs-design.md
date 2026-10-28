# Patient-file details, visits and fees design

## Delivered

- Patient details use clearer label/value tiles, a wider identity area and a separate contact/family card on desktop. Narrow layouts stack the sections. Original fields and contact values remain present; numeric identifiers, birth dates and phone numbers have explicit LTR isolation. Contact count reflects the displayed contacts.
- Visits retain the existing combined visit/booking source and linked-booking deduplication, with filters for All, Registered visits and Bookings when both sources are authorized. Counts refer to loaded results; the Currently displayed badge follows the selected filter. Dates, linked schedules and booking positions remain visible. Closed lifecycle takes precedence in the status badge, with the workflow phase retained. The existing Visit details callback and original identifiers are preserved.
- Fees show the four existing server-summary values prominently. Desktop ledgers remain native, keyboard-scrollable tables; phone ledgers use a single labeled card representation through matchMedia/useSyncExternalStore. The same column renderers preserve adjusted charges, zero values, allocations, outstanding amounts, refunds and references. Resizing swaps representations without duplicating values or issuing financial commands.
- Styles are scoped to the three requested areas and use existing theme tokens. Other file tabs retain their behavior. No backend calculation, access rule, query shape or data mutation was introduced.

## Verification

- The initial combined-visits regression failed against the frozen baseline because its filter group was absent.
- Independent review found an incorrect filtered-count badge. The added assertion failed with expected 1 / received 3 against the initial redesign; the implementation now uses displayed.length, and final tests verify one booking and two registered visits.
- **Final build: 12 Chromium tests and 8 WebKit tests passed in complete batches.** Coverage includes all three tabs at 320/390/1440 px, Arabic/English, light/dark presentation, contacts and all identity fields, exact financial summary values, adjusted charges including an adjusted zero, desktop-to-phone-to-desktop ledger changes, filters, linked booking schedules and detail navigation. Every responsive scenario checks page overflow and absence of writes.
- Chromium also covers scheduling-only access without visit queries, registry-only access without clinical/financial queries, finance-only access without clinical reads, and lazy loading of unopened tabs.
- An earlier WebKit batch had seven passes and one timeout in the existing Visit details tab click under clock.install, before reaching the redesigned tab checks. The responsive fixture now fixes only Date and retains native timers; other fixtures retain their clock behavior. The final eight-case WebKit batch passed. No product wait, forced click or relaxed content assertion was added.
- Inspected final Arabic desktop details and visits, Arabic phone fees, English dark fees, and narrow-screen artifacts. Refined desktop detail columns and reset inherited dl field layout in mobile ledgers after visual inspection. Final previews are in `.local/patient-file-tabs-design-20261027/previews/`.
- Independent re-review reported no actionable findings after the count repair and scoped layout refinements.
- `npm run build`, scoped Prettier checks and `git diff --check` passed. Final assets: `index-DbZEk0jQ.css`, `index-gmY1oDT8.js`. The existing large-bundle advisory remains. Original/final frontend builds and source snapshots are under `.local/patient-file-tabs-design-20261027/`.
- The existing development frontend serves the updated timeline, responsive ledger and scoped stylesheet with HTTP 200.

## Evidence and limits

Final browser artifacts are under `web/test-results/patient-file-tabs-design-final-chromium/` and `web/test-results/patient-file-tabs-design-final-webkit/`. These are synthetic browser fixtures, not clinic-host acceptance or a financial reconciliation audit. Counts deliberately describe the records currently loaded, not an unqueried historical total. No backend restart, stored-data/key update, installer rebuild, product version change, commit or push was performed. The preceding authorized changes remain in the working tree.

## Follow-up: Fees tab order

Moved Fees after Medical data in the shared tab array. The expected order and existing Arabic/English keyboard checks now verify End selects Fees and the previous arrow returns to Medical data. Build, formatting and scoped whitespace checks passed; all three focused Chromium navigation scenarios passed. The development module returns HTTP 200 with the new order. Follow-up JavaScript asset: `index-CD88CcJf.js`; stylesheet unchanged. Evidence: `web/test-results/patient-file-fees-tab-order/`.
