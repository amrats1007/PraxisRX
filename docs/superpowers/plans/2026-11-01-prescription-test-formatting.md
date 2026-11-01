# Prescription test formatting implementation plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan inline, with focused verification.

**Goal:** Add tests per row and test-name language to the existing requested-tests print settings.

**Architecture:** Extend the existing tests style with `testsPerRow` (one or two; omitted means one) and `nameLanguage` (display language, Arabic, English). Resolve bilingual names from the existing investigation catalog by an unambiguous name/category match, retaining manual or unmatched names. Carry structured test items to the shared PDF/SVG renderer so instructions stay with their test across columns and pages.

**Tech Stack:** React/TypeScript, Go, SQLite, Playwright.

**Spec:** User request in this chat: add settings for the number of tests in a row and test-name language to the requested-tests section in administration print templates.

## Global constraints

- Preserve current defaults, order selection, visibility, instructions, and existing templates.
- Use the medication controls' conventions: one or two columns; display language, Arabic, or English.
- Preserve unrelated workspace changes and clinic data.
- Keep preview and issued PDF consistent, including RTL and pagination.

## Review focus

- Old templates without either setting remain valid and use one column.
- Missing/ambiguous catalog translations retain the recorded name.
- Long test instructions do not overlap the next row or leave the printable area.
- Template reload retains both settings; examples retain both localized names.
- Explicit test-name language overrides the UI language in preview and issued output.

### Task 1: Persist settings and render localized test rows

**Files:** `internal/documents/prescription_tests.go`, `prescription_flow.go`, `prescription_flow_limits.go`, `render.go`, `service.go`, plus focused tests in the same package.

- [x] Add failing HTTP/render tests for settings validation, language selection, RTL paired rows, long-item pagination, and persisted revisions.
- [x] Run focused tests and confirm failures caused by missing behavior.
- [x] Add style validation/defaults and catalog-name resolution without changing saved clinical records.
- [x] Pass structured test content into the shared renderer and reuse row pagination for tests and medicines.
- [x] Run the documents package tests.

### Task 2: Expose both settings in the existing UI

**Files:** `web/src/print-test-controls.tsx`, `web/src/print-template-settings.tsx`, `web/tests/prescription-workflow.spec.ts`.

- [x] Extend the existing bilingual print-settings browser test with both controls, preview payload, and reload assertions.
- [x] Confirm the new control assertion fails before adding controls.
- [x] Add both selects with existing defaults and retain bilingual preview examples.
- [x] Build the frontend and run targeted Chromium/WebKit print-settings tests, formatting, and diff checks.

No commit, publishing, or runtime replacement is part of this request.

## Verification

- Red: the existing UI had no tests-per-row control; Go tests showed dropped settings, untranslated catalog names, and tests remaining in one column.
- Green: `go test ./internal/documents -count=1 -timeout=180s` passed (127.309s).
- Additional display-language/header and formatting checks passed (19.270s).
- Arabic/English settings and persistence tests passed in Chromium (2) and WebKit (2); reviewed the Arabic settings screenshot.
- `npm run build`, targeted Prettier checks, and diff checks passed.
- Used the existing workspace Go cache after the sandbox default cache made the initial compilation slow. No application runtime or clinic database was changed.
