# Visit types and fees implementation plan

**Goal:** Improve the bilingual visit-type application with searchable navigation, clear duration/fee fields and independent add/edit/save/cancel/delete operations.

**Authorization:** The user delegated the design and requested execution: "نفذ الأنسب". Continue in the current workspace and preserve existing changes; no commit, deployment or clinic-data mutation is part of this work.

**Architecture:** Add a dedicated settings screen and a small pure draft/payload model. Continue using the versioned schedule endpoint and existing application, operation and item-lock checks. Mount the screen with a stable identity so a background refresh cannot discard an active draft.

**Tech stack:** Existing React/TypeScript, shared administration components and tokens, Lucide, Playwright.

## Constraints and design

- Sidebar search covers Arabic and English names, with activation filtering and saved duration/normal/urgent fees.
- Editing concerns one selected visit type. Preserve its ID and unknown metadata, sibling types and unrelated schedule settings.
- Keep normal/urgent fees independent, allow zero and require non-negative amounts with at most two decimal places. Use integer minor units.
- Keep one common integer duration of 5–240 minutes for normal and urgent visits.
- Activation and doctor-follow-up availability remain independent.
- Creation requires create permission, saved edits require edit permission, deletion requires delete permission. Respect application/document/item locks and offline state.
- Confirm deletion and remove only the deleted type's daily/portal limit references; retain the other limits and their metadata.
- Preserve drafts after failed saves and version conflicts. Display refresh/conflict state; never retry a stale overwrite automatically.
- Keep all current functionality available in legacy grouped settings; change the dedicated application only.
- Fit Arabic/English desktop and 390px mobile layouts. Avoid repeating the application heading or exposing internal IDs.

## Tasks

- [x] Add and run a failing browser regression for dedicated navigation and independent saving.
- [x] Implement and verify the pure draft/payload model with exact fee conversion, validation and linked-limit preservation.
- [x] Implement the dedicated responsive screen and route it from Settings; verify edit/create/cancel/delete/failure/permissions/conflict behavior.
- [x] Adapt affected older visit-type tests to the new interaction and run focused browser/backend checks and production build.
- [x] Inspect desktop/mobile screenshots, obtain a read-only independent review, resolve material findings and run final checks.

## Review focus

- Zero urgent prices must not fall back to normal prices.
- Editing or filtering one type must not drop sibling records or retained fields.
- Cancel/delete/error behavior must keep the intended selection and draft.
- Revoked permissions, closed records, failed lock reads and offline state must prevent writes.
- Background refreshes and conflicting versions must not silently replace an active draft.

## Verification

- Initial browser regression failed on the former screen's missing search/navigation.
- Fixed Edit/Save DOM reuse found during initial UI checks by assigning distinct button keys; opening Edit is asserted to perform no write.
- Independent review identified background-error unmounting and missing 409 recovery. Both were corrected and re-reviewed; the refresh regression first failed against the earlier build and passed against the fix.
- Production build passed (catalog validation, TypeScript, Vite; existing chunk-size advisory only).
- Pure model: 15/15 passed.
- Chromium/WebKit dedicated UI and setup/capacity workflow tests: 34/34 passed, including 390px Arabic, conflicts without live events, background refresh failure/retry, offline drafts, zero fees and create-only access.
- Chromium/WebKit preservation tests: final 8/8 passed. An earlier run exposed the old helper's assumption that a test makes only one save; it now counts each independent save correctly.
- Five targeted Go tests passed across internal/auth and internal/config for follow-up eligibility, scoped-setting preservation and daily/portal limits.
- Prettier and scoped whitespace checks passed; desktop and Arabic mobile screenshots inspected.
- Final mobile QA found grid rows compressing the fee summaries in WebKit. A bounds regression failed on the old CSS, then passed after list rows were sized to their content. Four final-build Arabic/English Chromium/WebKit layout-and-save checks passed; the corrected mobile screenshot was inspected.
- Updated the live-server UUID integration scenario to the per-item interaction. It was not run against clinic data; equivalent create/rename/ID/limits behavior was checked in isolated browser fixtures.
- Evidence is under `.local/visit-types-settings/`. No live clinic data, commit, push, installer, deployment or runtime configuration was changed.
