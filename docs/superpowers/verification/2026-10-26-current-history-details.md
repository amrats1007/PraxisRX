# Current saved versions in previous-visit details — 2026-10-26

The treatment plan history dialog uses the localized «خطة العلاج» / «Treatment plan» title. Its instructions remain readable with preserved line breaks, without the Instructions field label. A single plan no longer has a redundant record heading or timestamp beneath the modal's recording time.

Previous-visit details now apply the same current-version selection as summaries and recording timestamps: omit superseded records and sources replaced through `sourceId` or legacy `body.amendment.sourceId`. Independent records remain visible. The underlying records and revision metadata are unchanged; no clinical writes were added. This shared selection covers other clinical tabs as well as treatment plans.

Verification:

- Before implementation, watched the Arabic medical-history regression fail with three revisions instead of one, and the treatment-plan regression fail because the localized window title was absent.
- `npm run build` passed on the final frontend source.
- All 21 history-model tests passed, including a new regression for legacy amendment metadata, independent records, superseded records and input preservation.
- All 12 focused Arabic/English browser scenarios passed across Chromium, Firefox and WebKit. They verify the current history correction only, the localized treatment-plan heading, one visible timestamp, preserved instructions, removal of the field label and no writes. Firefox initially failed to launch inside the filesystem sandbox with access denied; all four Firefox cases passed outside that sandbox without code changes.
- Nine Chromium regression scenarios passed: all clinical tabs at 390px and 1440px, long Arabic/English narratives and prescription tables at both widths, diagnosis history with unsaved current input, paged/retry history and external/requested test results with attachments. The pagination test initially expected an old superseded version; updated that obsolete expectation and expanded the fixture to verify that loading it keeps it hidden while an independent record on the following page still appears.
- Visually inspected the final Arabic treatment-plan dialog screenshot. It contains one plan, the localized title, no inner heading or timestamp, and no Instructions label.
- Independent scoped review reported no actionable findings. Scoped `git diff --check` passed apart from line-ending warnings.

Evidence is under `.local/verification/history-latest-records/`. Browser checks use synthetic data; no live patient records were changed. No backend restart, installer rebuild, version change, commit or push was performed for this request.
