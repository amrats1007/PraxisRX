# Prescription item print overrides implementation plan

> **For agentic workers:** Use superpowers:subagent-driven-development for independent implementation and a focused final review. Preserve the current shared worktree and all existing changes; do not commit or deploy.

**Goal:** Let the prescription author override each medicine/test row layout and each test's printed instructions, while inheriting the selected template by default.

**Architecture:** Medicines carry optional `rowLayout` (`""`, `"with_previous"`, `"alone"`). Prescription bodies carry `testPrintOverrides`, keyed by test-order ID, with optional `rowLayout` and `showInstructions` boolean. Preview test context accepts the same map; absent maps inherit saved values and explicit empty maps clear them. SVG and PDF share the same row grouping and text visibility logic.

**Tech Stack:** React/TypeScript, Go, SQLite, Playwright.

**Spec:** The user's request in this chat: override one/two medicines or tests per row per prescription item, and show/hide individual test notes without editing the template.

## Global constraints

- Empty row choice inherits the template; no template or clinical test-order changes.
- `alone` occupies a full-width row and cannot be joined by the following item.
- `with_previous` pairs with the preceding available item, at most two per row; if that item was in a default pair, move it into the explicit pair. Missing predecessor or a predecessor marked `alone` falls back safely to a new row. Overlapping explicit pairs resolve in favor of the later request.
- Preserve original order, numbering, RTL alignment, clipping limits, and pagination. Default rows retain legacy column widths.
- Test notes inherit the template when `showInstructions` is absent; explicit true/false overrides it.
- Test controls follow the renderer's chronological order (`createdAt`, then ID); unselected/cancelled/restricted/other-visit tests never print.
- Changes persist on create/update, survive draft switching and reload, revert on cancel, refresh preview, and require saving before print.
- Keep existing clinical medication/dose snapshots canonical, including retired items; only presentation fields are editable.
- Preserve concurrent worktree changes. No commit, deployment, live data, or runtime replacement.

## Review focus

- Canonical snapshot normalization must retain editable row overrides on both new and existing medicines.
- An empty preview override map must clear saved test overrides rather than reusing them.
- Explicit pairing can require reshaping the prior item at half width; standalone rows must stay full width.
- Long mixed-width rows paginate identically in SVG and PDF without overlap.
- Legacy prescriptions/templates and protected/read-only records retain their behavior.

### Task 1: Render and issue per-item overrides

**Files:** `internal/documents/prescription_formatting.go`, `prescription_flow.go`, `prescription_tests.go`, `service.go`, focused new Go tests as needed.

**Interfaces:** `PrescriptionMedicine.RowLayout string`; `PrescriptionTest.ID`, `RowLayout`, `ShowInstructions *bool`; `testPrintOverrides` map values `{rowLayout?: string, showInstructions?: boolean}` in saved prescription body and preview `testContext`.

- [x] Write and run failing focused tests for one-column explicit pairing, two-column standalone rows, test note inheritance/overrides, saved-preview/issue consistency and map reset, RTL and long-row pagination.
- [x] Implement shared row grouping for medicines/tests, including bounded legacy medicine fields, and apply saved test overrides only to eligible orders.
- [x] Reject malformed preview row modes/override values; retain all existing permission and selection checks.
- [x] Run focused tests and the documents package suite.

### Task 2: Persist and validate presentation fields

**Files:** `internal/clinic/prescription_catalog.go`, a focused new validation helper, focused Go tests. Avoid modifying `clinical_types.go` if the helper can be invoked by normalization.

**Interfaces:** Same medicine `rowLayout` and top-level `testPrintOverrides` contract as Task 1.

- [x] Write and run failing save/update tests retaining canonical medicine snapshot values while changing/resetting row modes.
- [x] Validate allowed string row modes, object maps, optional boolean note settings, and reasonable map size (250).
- [x] Preserve incoming row mode through canonical snapshot replacement; omitted/empty mode resets to template.
- [x] Run focused clinic tests.

### Task 3: Prescription authoring controls and integration

**Files:** `web/src/prescription-composer.tsx`, `prescription-inputs.tsx`, `prescription-test-picker.tsx`, `prescription.css`, a small reusable row-choice control, `web/tests/prescription-workflow.spec.ts`.

**Interfaces:** Medicine row modes live inside `medicines`; test modes/notes live in `testPrintOverrides`, also sent in `testContext` even when `{}`.

- [x] Add failing bilingual browser coverage for controls, current preview payload, save/reload, draft switching/cancel, template default inheritance, read-only state and mobile layout.
- [x] Add compact per-item selectors with `حسب القالب / Template default`, `مع السابق / With previous`, `صف مستقل / Own row`; first selected item cannot choose with previous.
- [x] Add test note selector with `حسب القالب / Template default`, `إظهار / Show`, `إخفاء / Hide`; keep existing test selection checkbox behavior and accessible labels.
- [x] Wire draft/save/cancel/preview invalidation and stable test order. Preserve previous selector-version and divider fixes.
- [x] Run TypeScript/build, focused Chromium/WebKit tests, formatting/diff checks, and inspect Arabic mobile evidence.

## Execution rulings

- The user supplied the complete feature scope; implementation proceeds with the defaults above in the existing shared worktree, where prior uncommitted print-template work is required.
- Per-test note controls use three states so switching templates continues to affect unoverridden items.

## Final verification

- Clinical persistence: focused regressions and full clinic package passed (59.512s).
- Document rendering: final focused overrides suite passed (11.555s); full documents package passed (55.672s).
- Frontend production build and TypeScript passed; formatting and scoped diff checks passed.
- 22 focused Arabic/English Chromium/WebKit workflow checks passed (2.2m), covering overrides, draft switching, save/cancel/reload, locked records, test selection, and saved preview context.
- Arabic mobile screenshots reviewed in both engines; no horizontal overflow.
- Independent code review and scoped follow-up reviews found no remaining issues.
- Two stale lock-test expectations were aligned with existing production UI behavior; no lock production code changed.
- The overlapping explicit-pair regression restores the residual item's template width in both bounded and flow rendering.
