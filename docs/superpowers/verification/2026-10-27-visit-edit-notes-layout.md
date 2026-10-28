# Visit-edit note fields match registration

Matched the two note fields in both existing-visit and booking-edit dialogs to the reference registration forms. “ملاحظات” is now a full-width two-row textarea with the existing registration placeholder “ملاحظات تنظيمية للزيارة”. “ملاحظة للطبيب” follows below as a full-width one-row textarea. Both retain vertical resizing.

The prior edit-specific two-column grid and 128 px minimum height made both textareas appear equally tall and side by side. The edit notes now use one column, the shared control minimum height, registration padding/border radius/font size and the same six-pixel label gap. The Field component accepts an optional `rows` prop through its existing native-prop spread; its default remains three rows for other callers. Saved values, labels, draft keys, permissions and command payloads were retained.

## Verification

- Formatting, scoped whitespace checks and `npm run build` passed. Assets: `index-CiEoEjfO.css`, `index-D0iIIKfP.js`; frozen build and source baselines at `.local/visit-edit-notes-layout-20261027/`.
- Chromium: **nine passed**. Four visit-edit cases cover Arabic/English at 390/1440 px, including view/edit/cancel, save rejection/retry, retained values, payment changes and reachable footer actions. Four registration cases verify independent organizational/doctor notes through drafts and retry in arrival/booking modes. One booking-edit case verifies notes drafts, explicit doctor-note clearing and preservation of the saved complaint.
- WebKit: **five passed**, covering the same four visit-edit language/width combinations and the booking-edit draft/save case.
- Compared the final Arabic desktop edit screenshot with the registration reference screenshot: both now use the same full-width two-row/one-row note pattern. The mobile edit layout retains normal dialog scrolling and a reachable fixed footer. Screenshot evidence is under `web/test-results/visit-edit-notes-{chromium,webkit}/`; the desktop preview is `.local/visit-edit-notes-layout-20261027/preview-ar.png`.
- The existing development frontend serves the updated component and stylesheet at `http://localhost:5173/` with HTTP 200. No new test source, backend change, database/key update, process replacement, version change or installer generation was needed. Checks use synthetic fixtures and do not establish clinic-host installation acceptance. Unrelated workspace changes were preserved.
