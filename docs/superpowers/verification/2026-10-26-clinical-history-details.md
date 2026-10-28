# Clinical History Details Verification

Date: 2026-10-26

## Delivered

- Removed the Arabic/English read-only copy from the shared previous/all-visits section headings, historical detail dialogs and clinical summary-history dialogs. Historical data and attachments remain immutable.
- Added a shared timestamp renderer that orders date and time by display language and isolates each segment. Numeric dates stay LTR; Arabic time, including the period marker, uses RTL. Cairo timezone and Latin digits are retained.
- Applied the timestamp renderer to history strips, dialog headers, measurement times, test-request times and clinical summary histories.
- Removed the follow-up strip preview containing the visit type and future date. Both values remain available in details; the target date is isolated and formatted consistently.
- Refined detail cards, labels, attachments spacing, duplicate headings and responsive follow-up fields. A single measurement fills its available row.
- Mobile strips wrap their action when date/time and the button cannot share a row.

## Validation

- Initial `npm run build`: passed. Assets at that stage: `index-BKrkqFdA.js` and `index-C2oKuLe_.css`. Existing bundle-size advisory remains.
- Initial browser run: **18 passed**, covering Arabic/English timestamps at 390px and 1440px and immutable details in every clinical tab in Chromium, Firefox and WebKit. The cases verify actual date/time order, numeric direction, absence of the badge, no overlap with the action, retained measurement timestamps and no clinical writes.
- History/model/patient-file regression selection: **24 passed** in Chromium, including revision grouping, historical visit isolation, configured values, patient-file re-entry, test metadata and permission-scoped reads.
- An earlier broader clinical selection also passed 27 cases, including summary histories and diagnosis drafts.
- Prettier check and `git diff --check`: passed.
- Inspected desktop and phone screenshots for timestamps, measurements, follow-up and diagnosis details. Final browser evidence is under `.local/history-details-verified`; regression output is under `.local/history-details-regression`.

## Review and test setup

An independent review found a narrow-screen timestamp/button overlap. A real-page bounding-box assertion reproduced it before the fix and passed afterward in all three browsers. Mobile strips now wrap their action instead of compressing the timestamp.

Firefox initially exited with Windows access denied inside the execution sandbox; the final browser run completed outside the sandbox. The all-tab WebKit case exceeded the default cumulative 45-second test limit in an earlier run; the final run used a 90-second per-test limit and passed. No product timing or browser security settings were changed.

## Scope

UI checks use synthetic routed fixtures. No clinic data, backend, installer, deployment, commit or push was changed. Verification is scoped to the checks above.

## Follow-up: attachment visibility and recording timestamps

- The user requested hiding historical attachment viewers outside Tests. The shared detail component now mounts them only for Tests; stored attachments are retained.
- Root cause of identical clocks: history strips and detail headers displayed `entry.date`, which represents the visit's arrival/slot/creation time. Each clinical section therefore inherited the same visit timestamp.
- The display now separates visit grouping from recording activity. Record-based sections use the latest active saved record; measurement-based sections use relevant measurement times and intake save history. Missing recording metadata falls back to the explicitly labelled visit time. Multiple revisions show their own timestamps.
- Tests include the persisted `test_result` metadata so later result saves/corrections advance the latest recording time. The requested-at and result-recorded-at values are displayed separately. Result records do not repeat the order's result content.
- The added database/API test confirms server-assigned record times, distinct save and correction instants, preserved source timestamps and idempotent retry retention. Another confirms request time is retained while test-result revisions receive their own save timestamps. Production backend code is unchanged.
- Latest production build passed: `index-BwKsqBxx.js`, `index-C2oKuLe_.css`.
- Model checks: **22 passed**. History/isolation/permission/patient-file browser regressions: **13 passed** in Chromium. Five focused Go tests covering timestamp storage, API reads, result revisions and existing visit/record retention passed.
- Final focused browser run: **30 passed** across Chromium, Firefox and WebKit. It covers Arabic/English direction and revision/result times, distinct save times and attachment visibility across all ten clinical tabs at phone and desktop widths. Total follow-up web checks: **65 passed**.
- Prettier and `git diff --check` passed. Desktop and phone screenshots confirm the non-test attachment item is absent and timestamps differ according to the saved metadata.
- Independent review identified the test-result timestamp gap described above; it was corrected and covered by Arabic/English browser and model cases.
