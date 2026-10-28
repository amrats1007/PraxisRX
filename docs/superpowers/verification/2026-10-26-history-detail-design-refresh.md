# Historical Detail Dialog Design Refresh — Verification

Date: 2026-10-26

## Delivered

- Shared header with the section icon, a compact timestamp and accessible close control; a consistent primary Done action remains outside the scrolling content.
- Lighter surfaces, consistent labels and values, paired short fields and full-width narrative fields. The follow-up dialog uses a narrower desktop width; rich clinical records retain more room.
- Measurement cards separate values from metadata and isolate value/unit direction. Complaint text has a distinct accent. Saved multiline measurement values and linked details preserve line breaks.
- Diagnosis metadata and narrative now use the same field hierarchy. Configured examination/vaccination fields retain their type so narrative fields span the available width.
- Medical-history narratives and tables, prescription tables and test results use consistent spacing. Wide prescription tables remain inside the dialog and can receive keyboard focus for scrolling.
- Existing timestamp selection, historical visit isolation, immutable details and test-only attachments are preserved. Removed read-only/latest-recording phrases are absent.

## Validation

- Production build passed: `index-QBs9j5mW.js`, `index-VTysXPHn.css`. The existing bundle-size advisory remains.
- Initial Chromium design preview: 6 passed, covering all ten tabs at phone/desktop widths and long Arabic/English diagnosis narratives and prescription tables.
- History, revision, permission and patient-file regression selection: 13 passed in Chromium.
- Final cross-browser run: 42 passed across Chromium, Firefox and WebKit, covering all tabs, Arabic/English, phone/desktop layouts, multiline measurements, long narratives, wide prescription tables, fixed close controls, keyboard focus restoration, timestamps and attachment visibility. Combined with the regression selection: 55 browser checks passed.
- Prettier and `git diff --check` passed.
- Inspected Arabic desktop and phone measurement, diagnosis, follow-up, medical-history and prescription screenshots, plus English long narratives and prescription tables. Final screenshot artifacts are under `.local/history-detail-design-verified`.

## Independent review

The reviewer identified a multiline measurement regression from removing inherited whitespace rules. A real-page test using text range geometry reproduced a single rendered line for `Line A\nLine B`; the fix restores `pre-wrap` on measurement paragraphs. Generic nested record values also preserve whitespace. No other significant findings were reported.

## Scope

These checks use synthetic routed fixtures. No backend logic, clinic data, deployment, installer, commit or push was changed.
