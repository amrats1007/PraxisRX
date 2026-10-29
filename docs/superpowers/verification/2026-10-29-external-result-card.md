# External investigation result card — 29 October 2026

## Delivered

- Reversed the external card symbol and labelled its subtitle in the requested order: category, test date, provider, result source.
- Removed the captured-result badge, duplicated metadata, result preview in the subtitle, and the separate correction/upload controls from compact and clinical cards.
- Reused the requested-test result/attachment layout, filename display, preview/download icons, and result/attachment editing fields.
- Retained historical result identities and the superseded-result badge. Uploads for a corrected result bind to the newly created result id.
- Retained attachment-only access for staff who can create results and upload attachments but cannot correct text.
- Protected partial saves against cancellation/reset, retained upload idempotency on retry, and allowed cancellation following a definite attachment-only rejection.

## Verification

Commands ran from `web/`:

- `npm run build`: passed, including TypeScript. Vite reported the existing large-bundle advisory.
- `npx playwright test tests/external-result-summary.spec.ts --project=chromium --reporter=line --output=test-results/external-result-latest-chromium`: **11 passed**.
- `npx playwright test tests/external-result-summary.spec.ts --project=webkit --grep 'ar 1440px saved external' --reporter=line --max-failures=1 --global-timeout=90000 --output=test-results/external-result-webkit-smoke`: **1 passed**.
- An earlier related Chromium run of `external-result-summary.spec.ts`, `clinical-investigations-groups.spec.ts`, and `reception-results.spec.ts`: **42 passed, 3 failed**. All 22 investigation-group tests passed. The three reception failures target older requested-test upload/recovery UI:
  - `ordered result upload uses its exact order and shared retry attempt`: waits for `Result document` without expanding the visit group; the current requested-test form uses its combined attachment picker.
  - `fix1 result.upload test-upload:order-a restores checked existing outcome only`: waits for the older `Existing record ID` recovery control.
  - `fix1 result.correct results:source-child:test:order-a restores checked existing outcome only`: waits for the same older recovery control.
- The all-browser run passed its 10 Chromium cases before the additional upload-rejection test was added. Its first Firefox case timed out and context teardown also timed out, with SWGL framebuffer and Juggler errors. The run was interrupted; Firefox and a full WebKit suite are **not verified**.

Visual inspection covered Arabic at 390px and 1440px, result/attachment display and editing, multiline text direction, and subtitle separators. All fixtures use synthetic data.

Screenshots are under `web/test-results/external-result-latest-chromium/` and `web/test-results/external-result-webkit-smoke/`.
