# Prescription test selection — verification

Added Current visit tests immediately before prescription instructions. Checkboxes select printable requested tests from the prescription's own visit. Selection is retained in per-patient drafts, saved with the prescription, restored on cancel/reload and applied to authoritative preview and issued-PDF queries. Missing selection preserves include-all compatibility; an explicit empty array prints no tests. Template inclusion and formatting settings still control the output section.

## Verified

- New Go selection regression initially failed because saved selections were ignored and preview overrides were unknown fields. After implementation, `go test ./internal/documents -count=1 -timeout=240s` passed in 50.075s. This verifies real SVG/PDF subset/none behavior, legacy defaults, ineligible IDs and unsaved preview overrides, along with the existing document regressions.
- Bilingual picker regressions initially failed on the absent section. The new Chromium scenarios pass: both languages at 390px; all pages of visit requests; cancelled/restricted exclusion; selection before instructions; draft navigation; save/reload/cancel; none selected; create-only permission; closed-record controls; load error/retry; and authoritative saved-visit context.
- The create-only regression was added after independent review and failed before the permission fix. The final Chromium run passes this case.
- Frontend TypeScript/Vite builds passed, including an isolated build at `web/.tmp/prescription-selection-build` to keep concurrent builds from removing test assets. Existing Vite large-chunk advisory remains.
- Inspected Arabic and English 390px screenshots. The picker is before instructions, labels and instructions wrap, checked state is visible and the page stays within the viewport.
- Targeted whitespace checks passed.
- Prettier checked the changed picker, composer, styles, draft type and browser tests successfully.

## Broader browser results

Full Chromium prescription workflow: **33 passed, 1 skipped, 4 failed** (8.5m). All new selection scenarios passed. Remaining failures:

- `manual prescription lock preserves its draft and allows qualified reopening`: existing test waits for Close while editing, when that action is hidden.
- `closed prescription stays readable without reopen authority`: existing test expects a disabled Edit button; closed records hide it.
- `first history fields use inline actions and blank rows stay unknown`: existing unscoped Save selector matches three history forms.
- `preview rejects more than 100 sheets without retaining URLs or enabling print`: the existing administration preview intentionally uses `showFeedback={false}`, while this older test still expects its alert. Reproduced in isolation; the rejected preview remains unready. The selection change does not modify this component or feedback setting.

WebKit: all six feature/context scenarios passed across targeted runs. Closed-record controls, load error/retry and saved-visit context passed in the first run. Bilingual selection and create-only cases initially hit initial loading assertion timeouts; traces showed successful API responses and loading/pagination still pending. After adding explicit 15-second initial data waits and a 90-second budget for the longer bilingual navigation/save/reload scenarios, these three cases passed on retry (2.1m).

The actual renderer browser case was skipped without `PRAXISRX_PRINT_RENDERER`; actual PDF/SVG behavior is covered by Go document tests. The broader browser suite is not claimed green.

No commit, deployment, installer rebuild or live clinic-data mutation was performed. Existing unrelated workspace changes were preserved.
