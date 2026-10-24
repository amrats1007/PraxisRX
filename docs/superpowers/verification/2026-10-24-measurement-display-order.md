# Consistent measurement display order

The administration catalog is the display reference: height, weight, BMI, head circumference, followed by custom measurements in their settings order. Historical observations whose definitions were retired remain visible after the current catalog. Linked values follow their configured field order, with retired linked details retained.

`web/src/measurement-order.ts` supplies the ordering used by administration, registration, intake forms, current patient summaries, visit details, historical previews and details, amendment-history display, and comparison columns. Growth metric selectors use the same fixed order. Existing observations, units, types, posture, timestamps, linked values, permissions, and draft definitions are retained; no data migration or settings write is needed.

## Verification

- Four new regression tests first failed on the previous inconsistent comparison/history/summary/linked-field order, then passed after the change.
- 74 focused Playwright cases passed in Chromium and WebKit, including Arabic and English registration, administration, reception, doctor, patient summary, and visit-history rendering; model cases cover custom field order, retired observations, zero/false values, saved units, and nonmutation.
- Command (from `web`): `npx playwright test tests/measurement-order.spec.ts tests/typed-measurements.spec.ts tests/measurement-comparison-model.spec.ts tests/clinical-summary-history-model.spec.ts tests/clinical-tab-history-model.spec.ts --project=chromium --project=webkit --reporter=line --output=../.local/measurement-order/final`
- `npm run build` and scoped `git diff --check` passed. The only build advisory concerns the existing large JavaScript chunk.
- Source and browser fixtures were verified locally. Installers were not rebuilt for this frontend change.
