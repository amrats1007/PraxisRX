# Requested tests on prescriptions — verification

The user selected tests requested in the current visit. Enable the feature per template under System settings > Print layouts > Requested tests on the prescription, save the revision, and publish it through the existing print-test workflow.

## Checks

- `go test ./internal/documents -count=1 -timeout=240s`: passed (49.784s). This includes actual PDF/SVG rendering, three placement choices, 80 bilingual test lines continuing across sheets, printable-area bounds, visit isolation, cancelled/restricted exclusion, permission checks, missing visit, optional instructions, disabled sections, and retained artifact bytes after an order changes.
- `npm run build`: passed after the final settings CSS change. Vite retains the existing large-chunk advisory.
- Final focused Chromium and WebKit checks: **6 passed (54.0s)**. They cover Arabic settings at 390px, English settings at 1440px, temporary examples, saved visibility/format controls, and saved-record/new-patient clinical preview context. Final desktop/mobile screenshots were inspected after correcting the nested fieldset layout.
- `git diff --check`: passed.

## Broader browser suite findings

The full Chromium prescription workflow attempt stopped after two existing lock tests failed (8 passed, 2 failed, 23 not run). A follow-up excluding those two finished with 29 passed, 1 failed and 1 skipped. The remaining failures are existing assertions outside the requested-tests behavior:

- `manual prescription lock preserves its draft and allows qualified reopening`: expects Close while editing; the existing `DataLockControl` hides that action during editing.
- `closed prescription stays readable without reopen authority`: expects a disabled Edit button; the existing `FormEditButton` hides Edit for closed records.
- `first history fields use inline actions and blank rows stay unknown`: an unscoped Save selector matches the three existing history forms.

The browser test `actual flow renderer shows continuation sheets and downloads their PDF` was skipped because `PRAXISRX_PRINT_RENDERER` was not set. Actual renderer coverage for this feature is supplied by the Go document tests. The browser suite as a whole is not claimed to be green.

No physical printer, installer rebuild, running clinic deployment, or live clinic data was used. Existing unrelated and concurrent worktree changes were preserved.
