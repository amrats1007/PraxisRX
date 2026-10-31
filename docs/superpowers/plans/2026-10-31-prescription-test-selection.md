# Prescription Test Selection Implementation Plan

> **For agentic workers:** Use native execution in this session. Steps use checkbox syntax for tracking.

**Goal:** Let the doctor choose which requests from the current visit appear on a prescription.

**Architecture:** Store `selectedTestOrderIds` in the prescription and draft. Add a picker before instructions and apply the same authoritative visit-order filter during preview and issuance.

**Tech Stack:** React, TypeScript, Go, SQLite, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-31-prescription-test-selection-design.md`

## Global Constraints

- Preserve existing concurrent changes and do not commit or publish this workspace.
- Missing selection means all eligible visit tests; `[]` means none.
- Names/instructions come from visit orders, excluding cancelled/restricted orders.
- Preserve template formatting, draft isolation, permissions and record locks.

## Review Focus

- Explicit empty selection must remain empty after reload, preview and print.
- A saved prescription must use its stored visit, including in historical views.
- Selecting foreign, cancelled or restricted IDs must never include those orders.
- Loading failures must not overwrite the saved selection with an empty list.
- Checkbox edits must survive draft navigation and restore correctly on cancel.

### Task 1: Persist and apply the server selection

Files: `internal/documents/prescription_tests.go`, `internal/documents/service.go`, `internal/documents/prescription_tests_test.go`.

- [x] Add integration tests for a saved subset, explicit none, foreign/restricted/cancelled IDs, legacy defaults and an unsaved preview override.
- [x] Run the new tests and confirm failure on ignored selections.
- [x] Add `selectedTestOrderIds` to preview context; load stored selection for saved records when no override exists; filter the existing visit query for both preview and issued output.
- [x] Run `go test ./internal/documents`.

### Task 2: Add the clinical test picker

Files: `web/src/prescription-composer.tsx`, `web/src/prescription-test-picker.tsx`, `web/src/prescription.css`, `web/tests/prescription-workflow.spec.ts`.

- [x] Add bilingual browser coverage for visit filtering, selection before instructions, draft navigation, save/reload/cancel, no selection and lock behavior.
- [x] Run the new browser tests and confirm failure on the missing picker.
- [x] Fetch all pages of visit orders, render printable request checkboxes, retain selection with the draft and include it in preview and save payloads.
- [x] Run the prescription workflow browser tests, the frontend build and whitespace checks. Inspect narrow Arabic/English screenshots.

## Review

A read-only reviewer identified missing `clinical.create` handling in the order-read gate. Added a regression, observed the missing-picker failure, included the existing create grant and preserved absent selections when orders cannot be read. The regression passes in Chromium and WebKit. See the verification record for the broader suite's remaining failures.
