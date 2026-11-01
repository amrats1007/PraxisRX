# Visit-event snapshot table

Replace the expanded event's vertical definition list with the existing visit-data table layout: two label/value pairs per row, shaded labels, compact borders, and full-width long values. Reuse VisitDetailBody and the shared table CSS, while formatting historical values through the existing event value renderer. Keep native collapsed events, metadata, before/after changes, reasons, and the read-only clinical modal.

Order registration fields like the existing visit table. Omit unavailable/empty historical fields; retain valid zero/false values. Expose only original snapshot creation time and non-monetary registration payment method/subtype where the saved receipt contains them. Never backfill old events with today's booking/visit values. Continue excluding monetary amounts and financial objects.

Verify immutable snapshot/method projection, table field associations, empty fields, before/after preservation, Arabic/English layouts and long notes at narrow widths, then inspect the reference-matched table visually.

## Verification

- The existing timeline regression failed against the earlier bundle because the expanded event had no table. Historical values, row-header associations, missing fields, and table screenshots are now covered in the existing tests.
- Current frontend build passed. Fourteen functional/desktop browser checks passed initially; six narrow layout checks identified datetime overflow. Scoped wrapping now uses the same ancestor for real cells and the shared layout probes, allowing the booking-time cell to span the row while keeping each date token whole. All eight final desktop/narrow Chromium/WebKit layout checks passed, including Arabic/English320px and Arabic390px. Final narrow and desktop screenshots were inspected (`web/.local/visit-event-snapshot-table-layout-final`).
- All 13 focused Go timeline tests passed, including immutable booking/registration creation times and method changes, actual command replay, and financial amount/object redaction. Formatting and diff checks passed; independent implementation review found no substantive issue.
- The existing local development backend was updated with the same data/backup paths after a consistent SQLite backup passed quick_check. The live patient page shows the paired visit table with original booking time, method, notes and actor; no clinic records were changed by this work. No commit, push, installation or external deployment was requested.
