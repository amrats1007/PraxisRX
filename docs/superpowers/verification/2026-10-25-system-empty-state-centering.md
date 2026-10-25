# System empty-state centering — 2026-10-25

The requested Arabic placeholder `لا توجد بيانات...` and its English equivalent `No data...` now share explicit screen presentation through `data-empty-state` and `web/src/empty-states.css`.

## Scope

- Direct placeholders in settings, reception, booking review, patient files, merge, notifications, clinical forms/history, collections, refund dialogs and staff/guardian home views use the shared marker.
- The shared `Empty` renderer covers empty `Rows` and its other consumers. `PatientFileEmpty` covers its six direct localized usages. Computed clinical summaries and read-only treatment instructions mark only the actual empty fallback; recorded content retains its existing layout. Pre-selection clinical sections remain blank.
- The source audit found 59 direct `emptyDataText` calls in intrinsic JSX, six shared-component calls and seven computed/prop calls. No direct JSX call remains unmarked. The two `t("empty")` renderers are also marked. The exact translated text is defined only in `i18n.ts`.
- Regions center their content and stretch into available space. Empty-only cards retain their heading and allocate the remaining body to the message. Nested icon/action groups avoid a second minimum-height region. Compact summary values keep their row height, and table cells retain native table display with middle vertical alignment.
- The presentation stylesheet is screen-only. No records, permissions, business rules, loading/error logic, version, printed content or backend code were changed for this request.

## Evidence

- A browser geometry test reproduced the original holiday-settings alignment defect: the message center was 609.7 px away from the region center horizontally. After the fix, both measured offsets are below 2 px in Arabic and English, light/dark mode and 390/1440 px viewports.
- Geometry checks cover settings, the reception waiting list and patient-file empty contacts. The patient-file card is also constrained to a 320 px minimum height by the test, proving that the message fills and centers in the remaining card body instead of centering in a text-height line alone. This constraint exists only in the test.
- **34/34 Playwright cases passed on Chromium and WebKit**. These include the eight new system geometry journeys plus clinical sections before selection, prior-visit empty summaries, registry-only access, responsive patient-file layouts, and centered merge family state with paginated linked visits. Test fixtures perform no application mutations.
- The production frontend build passed. Existing Vite large-chunk advisory remains. Prettier checks for all marked renderers and the shared stylesheet passed; scoped diff checks passed.
- Independent static read-only review found no actionable issue in coverage, compact values, nested groups, table semantics, populated-content handling or print containment.
- Initial fixture failures came from missing availability/preferences payloads and an administrative actor used for an operational page. The fixture was corrected before the final complete passing run; these were not product failures.

Browser artifacts and screenshots are in `.local/system-empty-state-20261025/final-ui/`. Arabic mobile dark and desktop layouts were visually inspected. Verification covers the local frontend build and browser fixtures; no server restart, installer or clinic-host deployment was required or performed.
