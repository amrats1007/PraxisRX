# Investigation settings development

**Goal:** Improve the existing administration application for investigations, keeping clinical ordering/results unchanged.

**Design:** Replace the long bulk editor at `/staff/admin/investigations` with a searchable list and a single selected-record editor. Filter by localized category and enabled status; display bilingual names and clear saved/draft states. Each save changes only one row in the existing versioned clinical-master document. Retain category creation and the existing Other/custom-name flow, confirm deletion, and preserve entered data on failed writes or background changes. Reuse the administration layout, native controls, action buttons, toasts, and lock controls.

**Constraints:** Keep IDs and supported optional row fields; preserve sibling catalogs and saved categories. Respect separate create/edit/delete grants, item/document/application locks, offline state and optimistic version checks. Names are required in both languages and limited to 300 UTF-8 bytes; category names to 200 bytes. At most 2,000 rows and 200 registered categories. Category additions require create authority. Historical requests retain their existing snapshots.

**Files:** New `web/src/investigation-settings-model.ts`, `investigation-settings.tsx`, `investigation-settings.css`; route integration in `web/src/settings.tsx`; model/browser coverage in `web/tests/investigation-settings-model.spec.ts` and `investigation-settings.spec.ts`; update existing administration category cases for the selected-record editor.

- [x] Write and run failing tests for individual saves, sibling/optional-field preservation, category normalization, filters, validation, cancel, errors, conflicts, locks and permissions.
- [x] Implement the catalog model and the selected-record UI with independent save/cancel and confirmed delete.
- [x] Integrate the application without remounting an active draft when settings refresh.
- [x] Run focused model/browser suites, shared-toggle/category/clinical-catalog regressions, build, formatting and diff checks.
- [x] Inspect Arabic/English mobile/desktop screenshots and complete independent review.

The user confirmed comprehensive improvement of the existing administration application. No new medical content, patient-data changes, deployment or commit is part of this work.

## Review corrections

- Distinct Edit/Save button identities prevent a native click from submitting the form immediately when entering edit mode; trace verification reproduced the unwanted write and then verified both language flows after correction.
- Validate settings and save receipts before replacing a retained snapshot. Confirmed absent documents use version zero; malformed/null responses retain the draft and require recovery.
- Keep the last confirmed settings response across failed or malformed refreshes, scoped by actor and access revision.
- A focused backend correction in `internal/auth/scoped_reads.go` exposes an empty investigation-owned projection with the shared document version when only hidden sibling catalogs exist. It exposes no denied fields and lets create-only users save their first investigation. `internal/auth/investigation_categories_test.go` reproduces the missing-version failure before the correction.
- The independent review identified recovery/first-partition cases; the browser fixture's legacy delete-only scenario now omits managed application levels, since managed level five already includes create and edit.

## Verification results

- The final full production build passed (`npm run build -- --outDir ../.local/investigation-settings-20261101-01a196b5/dist-verified`), including TypeScript and the administration catalog check.
- Eight focused catalog-model cases passed.
- All 42 investigation browser cases passed across Chromium and WebKit. The first full run passed 39 and hit three WebKit timing limits during concurrent checks; the three isolated retries passed in 14.6 seconds without relaxing interaction assertions. Initial fixture readiness now allows 20 seconds, matching existing fixtures; its final Arabic WebKit check passed. The 45-second case limit is unchanged.
- Twenty related Chromium/WebKit regression cases passed, covering shared toggles, catalog/category preservation, Other/custom categories and filtered catalog entries.
- `go test ./internal/auth ./internal/core ./internal/config -count=1` passed, including the first-creation version regression that failed before the scoped-read correction.
- Arabic/English screenshots were inspected at 320, 390 and 1440 pixels; keyboard, containment and long-label assertions passed.
- Prettier, scoped `git diff --check`, the action-button audit and all 461 field-placeholder declarations passed. Broader tooltip auditing still reports four existing report/vaccination issues; feedback auditing flags local model-validation catches in this editor and two existing editors. These intentionally use inline validation, while network-operation failures use the shared error reporter.
- Build and browser artifacts are isolated under `.local/investigation-settings-20261101-01a196b5/`.
