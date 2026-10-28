# Saved Profile Dialog Design Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement inline. Steps use checkbox syntax for tracking.

**Goal:** Make the saved allergy and chronic-condition detail windows clearer, more compact and consistent with the clinic identity.

**Architecture:** Add opt-in presentation metadata to ClinicalSummaryValue, reusing the native Modal header and focus handling. Simplify ClinicalHistorySummary cards and apply a scoped stylesheet. Extend the existing responsive summary checks to cover complete saved values, nonduplicated fields, fixed controls and focus return.

**Tech Stack:** Existing React/TypeScript/CSS and production-build Playwright fixtures.

**Spec:** `docs/superpowers/specs/2026-10-27-history-summary-dialog-design.md`.

## Global Constraints

- Preserve all recorded data and permission/assessment handling; no writes from detail windows.
- Scope presentation to the two saved-profile windows; preserve other summary dialogs.
- Support Arabic/English, narrow/wide layouts, dark theme, mixed text and long values.
- Preserve unrelated workspace edits and the prior save-layout fix.

## Review Focus

- Counts must equal visible entries, without deduplicating repeated names.
- Severity/status appears once, with custom recorded values preserved.
- Missing values stay explicit and never imply a negative assessment.
- Long lists scroll inside the window; close controls remain reachable.
- Escape, Done, focus trapping and return focus work without moving the underlying page.

### Task 1: Specify and check the current presentation

**Files:** Existing `web/tests/clinical-overview.spec.ts`; snapshot under `.local/history-summary-dialog-design-20261027/`.

- [x] Extend the four existing Arabic/English 390/1440 px summary cases with header/count, complete data, no duplicate severity/status and Done/focus checks.
- [x] Run a focused baseline case and observe the missing presentation feature.

### Task 2: Implement the scoped presentation

**Files:** `web/src/clinical-summary-value.tsx`, `web/src/clinical-history-summary.tsx`, new `web/src/clinical-history-summary.css`.

- [x] Add opt-in icon/subtitle/class/Done presentation while preserving default summary behavior.
- [x] Consolidate the saved entry count into the modal header; replace duplicate fields with a labeled status/severity badge.
- [x] Style compact cards, multiline content, dates, responsive spacing, dark-theme tokens and fixed header/footer.

### Task 3: Validate and deliver

**Files:** `docs/superpowers/verification/2026-10-27-history-summary-dialog-design.md`.

- [x] Build and run focused Chromium/WebKit responsive and saved-profile permission/assessment regressions.
- [x] Inspect desktop/mobile light/dark screenshots and keyboard/scroll geometry.
- [x] Review the scoped diff, formatting and served development source; record exact verification limits.

## Execution notes

Ruling: implement in the existing dirty workspace with source/build snapshots, rather than creating a checkout that omits the prior authorized UI changes. The user has delegated routine design choices in this session; use the established clinic palette and screenshot-defined scope.

Ruling: use the existing Cairo-aware `fileDate` formatter for numeric dates inside LTR isolation. Visual inspection and a capture assertion exposed the Arabic Intl short-date direction marks reversing part of the date; canonical formatting removes that ambiguity while retaining invalid raw values.

Ruling: the expanded six-dialog summary case receives a 90-second overall budget while retaining all assertions. The first final WebKit phone case exhausted its prior 45-second budget; trace timing showed over 23 seconds in the existing patient/narrative opening clicks. Re-run the four responsive design cases as a clean focused WebKit batch; keep saved-profile regressions in Chromium.
