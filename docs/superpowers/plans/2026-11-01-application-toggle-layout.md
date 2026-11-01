# Application toggle layout review

**Request:** Review toggles throughout the application after the notification settings spacing fix.

**Approach:** Inspect every shared-toggle usage and its parent layout, then repair concrete spacing and text-grouping defects locally. Preserve state handling, permissions, saved settings, selection checkboxes, and the intentionally specialized clinic-hours grid.

- [x] Inventory administration, clinical, printing, setup, and health toggle controls and distinguish selection/consent checkboxes.
- [x] Add spacing above medicine and dose activation toolbars and the vaccine activation switch; remove the legacy medication checkbox margin that displaced adjacent buttons.
- [x] Separate the quiet-hours toggle from the following time controls.
- [x] Group examination checkbox title/unit/required mark in one wrapping text element and remove the obsolete print-toggle top-alignment override.
- [x] Verify shared tracks, focus/keyboard behavior, save/cancel, responsive containment, Arabic/English, and light/dark themes using existing focused browser suites.
- [x] Review the final patch and record verification results.

Already spaced correctly: clinic services/setup, clinic hours, holiday defaults and entries, examination definition flags, growth standards, registration sources, generic settings rows, vitals, visit types, clinical history, clinical catalogs, requested-test switch groups, and health refresh controls.

Validation will use isolated build/test output under `.local/application-toggle-review-20261101-01a196b5/`. No clinic-data writes, commits, or deployment are part of this task.

## Verification results

- Full `npm run build -- --outDir ../.local/application-toggle-review-20261101-01a196b5/dist-final` passed, including TypeScript and the application catalog check.
- 38 existing focused Chromium/WebKit cases passed across administration toggle styling, typed clinical examination, medication editing and long names, notification settings, print formatting/requested tests, and vaccine switch keyboard/save/cancel behavior.
- The 8 medication cases were rerun against the final build after removing the obsolete checkbox margin; all passed. These are repeat checks, not 8 additional unique cases.
- 8 component inspections confirmed long examination labels retain units and required markers without overflow, 44 by 26 pixel tracks, keyboard interaction, and centred print switches in Arabic/English, light/dark, at widths from 320 to 1440 pixels.
- 8 medication layout inspections confirmed 16 pixel separation from name fields, matching toggle/button centres when they share a row, and spaced wrapping on small screens. Both browser engines reproduced the old 14 pixel displacement against the earlier build and measured zero displacement after the correction.
- A separate code reviewer found no issues in the initial five scoped fixes. Final screenshot inspection caught and resolved the medication margin conflict before completion.
- Prettier and scoped `git diff --check` passed. Screenshots and measurement JSON remain in the isolated output directory.

## Follow-up: notification event selection

The user's screenshot identified event-selection toggles in the Event rules tab touching the preceding category/event card. These wrappers had no leading spacing, while the following rule supplied its own 10 pixel top margin. This was separate from the general notification-channel groups fixed above.

- Give each existing event wrapper a scoped `notification-settings-event` class, grid layout, 16 pixel leading spacing and a 12 pixel internal gap; remove the rule's redundant top margin inside that wrapper.
- Before/after inspection reproduced and corrected all three event rows in six Chromium/WebKit scenarios: Arabic 390px, English 1440px and Arabic dark 320px. Leading gaps changed from zero to 16 pixels, internal gaps from 10 to 12 pixels; tracks remain 44 by 26 pixels. Long labels stayed within the viewport and Space toggled event selection in every scenario.
- Full production build, Prettier and scoped diff checks passed. Artifacts are isolated under `.local/notification-event-toggle-20261101-01a196b5/`.
- Six existing Chromium/WebKit notification cases passed: bilingual independent save/responsive display and bulk event edits with inherited recipient exceptions.
