# Close and reopen controls beside record actions

Implemented and locally verified on 2026-10-23.

## Change

All `DataLockControl` placements now belong to the owning record's action area: saved settings, clinical catalogs and their individual medicines, notifications, accounts, access roles, patient-record cards, examinations, diagnoses, prescriptions, and visit intake/measurements.

`form-action-controls.tsx` carries saved-setting controls into the canonical action row. `CommandForm` also accepts explicit action controls, keeps them outside disabled editing fieldsets, and supplies stable form IDs when actions are portaled. The examination/diagnosis action row remains outside the disabled record fieldset; explicit disabled props preserve editing guards. Intake retains its external submit target and recovery paths. Custom settings footers consume the same setting controls.

The medicine catalog retains both independent locks. The whole-section control has the visible scope `كل إعدادات الأدوية` / `all medication settings` and a contextual accessible button name; the selected medicine's control remains independent. Close/Reopen are still `type="button"`; no API, authorization or closure-policy change was made.

## Verification

- Final TypeScript check and Vite production build: passed, 1,822 modules. The existing large-chunk advisory remains.
- Settings regression suites: examination settings, growth standards, measurement editor, notification settings and registration sources; 55/56 initially passed. The remaining source-registration fixture attempted the now-prohibited past date `2026-10-22`. It now selects the date input's existing minimum, and passed in the final Chromium and WebKit runs. No product booking validation was relaxed.
- Final critical account/role/catalog/prescription closure, reopening, draft and save checks plus source registration: **22/22 passed** across Chromium and WebKit. The initial catalog failures identified two ambiguous Close labels and a locator tied to the old top-of-page location; the scoped label and accessible locator resolved both.
- Clinical examinations, diagnoses, typed measurements, intake drafts and vaccination configuration/layout: **11/11 passed on Chromium**. WebKit passed 10/11 in the parallel run; the long Arabic examination journey exhausted its 45-second case budget during its final reload. The same case passed in isolation in **16.3 seconds**, without product changes, with a 90-second command-level budget.
- Eight synthetic visual captures cover Arabic/English, 1440px light and 390px dark views of the vitals and medication action rows. Document width matched viewport width in every capture. Arabic desktop and mobile action-row images were inspected. Artifacts: `.local/data-lock-actions-visual/`.
- Independent read-only review found no remaining Important/Critical issues, including scope labels, reopening outside fieldsets, generated form association, permission guards and recovery paths.
- Focused whitespace and formatting checks: passed.

Final frontend artifacts:

| Asset | SHA-256 |
| --- | --- |
| `index-opQ6JioL.js` | `AB2A105BA1C7AF86215AE41340902C0A321479DC402B1DC2264D090719502AB1` |
| `index-2Vd_-gqo.css` | `5169B6744099D3ABE9923187E3BA4FC70A268440CBE6DDA14A4F37A4B97C3EA8` |

Test outputs: `.local/data-lock-actions-settings`, `.local/data-lock-actions-final-critical`, `.local/data-lock-actions-clinical`, `.local/data-lock-actions-final-clinical-webkit`, `.local/data-lock-actions-final-examination-recheck`.

These checks exercise the current production frontend bundle with synthetic API/WebSocket fixtures. No installer, version, commit or publication change was made.
