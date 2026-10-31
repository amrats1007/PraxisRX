# Requested tests on prescriptions implementation plan

**Goal:** Add visit-scoped requested tests to prescriptions with controls in existing print-layout settings.

**Architecture:** Resolve authoritative visit orders in document preview/issuance. Format them with optional prescription test style, then allocate them with medicines and instructions in the shared PDF/SVG flow.

**Tech stack:** Go, SQLite, React/TypeScript, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-31-prescription-requested-tests-design.md`

## Constraints and review focus

- Preserve existing published layouts and unrelated worktree edits.
- Verify visit/patient isolation, cancelled/restricted exclusion, missing visit, and immutable artifacts.
- Check empty sections, long bilingual text and pagination, visibility/format controls, saved settings, and preview authorization.

## Tasks

- [x] Add document HTTP regression tests for authoritative visit orders, formatting, opt-out and authorization, plus flow ordering/pagination tests.
- [x] Add `PrescriptionTestStyle` and `PrescriptionTest` in `internal/documents/prescription_tests.go`; extend style validation and shared flow allocation for an optional tests section.
- [x] Extend document previews with temporary test examples or an authorized clinical context. Resolve the prescription's stored visit on print issuance and retain immutable PDF snapshots.
- [x] Add a focused `web/src/print-test-controls.tsx` section to existing formatting controls, preserve old defaults, and add temporary test examples to administration previews.
- [x] Supply clinical preview context from `PrescriptionComposer`, refresh when visit orders change, and keep readiness dependent on current context.
- [x] Add bilingual browser coverage for saved controls and clinical context. Run document package tests, prescription workflow browser checks and the frontend build; review the final diff. Results and unrelated browser-suite failures are recorded in `docs/superpowers/verification/2026-10-31-prescription-requested-tests.md`.
