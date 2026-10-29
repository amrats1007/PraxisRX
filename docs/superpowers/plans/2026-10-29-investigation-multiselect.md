# Investigation selection implementation plan

> **For agentic workers:** Use superpowers:executing-plans to implement the tasks below in the current, user-authorized workspace.

**Goal:** Group the test catalog by category and allow several selected tests as removable badges inside the Test field.

**Architecture:** Extend the existing picker with a controlled multiple-selection mode for new orders, retaining single selection for editing one existing order. Submit one existing test-order command per chosen test with its category and the shared notes. Remove confirmed saves from the pending selection so a failed submission can be retried without recreating confirmed orders.

**Tech Stack:** React, TypeScript, CSS, existing clinic API, Playwright.

**Spec:** The user's five requirements captured below.

## Requirements

- Remove the catalog title/result-count row.
- Render a category heading followed by that category's tests.
- Label the field `الفحص` / `Test`.
- Support multiple selections represented by removable badges inside the field.
- Keep the popover exactly as wide as the field during resizing and selection changes.
- Keep manual entry, keyboard selection, language changes, catalog refresh, and existing-order editing usable.

## Review focus

- Partial save failure retains only unconfirmed tests and the notes.
- Duplicate selection does not create duplicate orders.
- Long bilingual names wrap inside the field without horizontal overflow.
- Category grouping and keyboard navigation use the same option ordering.
- Selection and popover geometry stay correct when the catalog, language, viewport, or field height changes.

## Tasks

### 1. Picker and order creation

Files: `web/src/investigation-picker.tsx`, `web/src/investigation-picker.css`, `web/src/clinical-investigations.tsx`, `web/tests/clinical-overview.spec.ts`.

- [x] Add meaningful selection/submission and partial-failure checks; observe a failing check before implementation.
- [x] Implement category groups, Test label, controlled selected badges, removal, keyboard/manual input, and exact popover width.
- [x] Create separate orders with their original categories and shared notes; retain pending selections on failure.
- [x] Update existing picker expectations and exercise existing-order editing.
- [x] Run the production build and focused UI checks in Arabic and English at desktop/mobile widths.

### 2. Final review

- [x] Review the scoped change for selection, reset, permission, retry, localization, and geometry regressions.
- [x] Resolve material findings and verify affected checks.

## Execution notes

- Continue in the existing workspace to preserve all earlier user-requested changes; do not commit or publish as part of this request.
- The existing single-order API remains the persistence contract. This change does not require a database migration.
- Review found a duplicate-order retry case when uncommitted query text repeated a selected test. A failing check reproduced it; consume normalized redundant query text before saving, while preserving independent manual drafts.
- Final validation: production build passed; 10 focused clinical/picker UI checks and 5 existing-order edit/access checks passed in Chromium. Arabic and English, mobile/desktop widths, long-name wrapping, exact popup width, catalog refresh, badge removal, manual input, and partial-save retries were exercised. Prettier and `git diff --check` passed. Independent review found no remaining actionable issues after the retry correction.
