# Medication Catalog Order Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let administrators save one medicine/dose order used by every physician, and improve catalog navigation.
**Architecture:** Preserve existing array order through the versioned settings API and clinical-master-data projection. Add accessible move controls and searchable medicine cards without changing the catalog schema.
**Tech Stack:** React, TypeScript, existing CSS tokens, Playwright, Go HTTP integration tests.
**Spec:** `docs/superpowers/specs/2026-10-26-medication-catalog-order-design.md` (approved by user).

## Global Constraints

- Keep unrelated working-tree changes intact.
- Preserve label-only doses and historical structured dose fields.
- One shared order managed in Administration and shown to all physicians.
- No new package, database migration or installer build.

## Review Focus

- Filtered lists must not move across hidden medicines.
- Selected medicine identity must remain stable after reordering.
- Read/create-only grants and closed records must not enable reordering.
- Failed saves must retain the draft and saved version must stay authoritative.
- Empty lists and long bilingual names must fit narrow screens.

### Task 1: Catalog ordering and navigation

**Files:** Modify `web/src/medication-settings.tsx`; create `web/src/medication-settings.css` and `web/tests/medication-catalog-order.spec.ts`.
**Interfaces:** Existing `MedicationSettings({values: Row})`, PUT `/staff/settings/clinicalMasterData` with `{version,value}`, nested ordered arrays and stable IDs.

- [x] Add browser scenarios for medicine/dose move boundaries, stable selection, save/reload/physician list order, cancel, search and movement suppression, failure retry, restricted grants, closure and responsive layout in both languages.
- [x] Run `npx playwright test tests/medication-catalog-order.spec.ts --project=chromium --grep "en shared order"`; observed expected failure because reorder controls were missing.
- [x] Add move handlers, search, summary and scoped responsive cards; retain current settings lifecycle and guarded persistence.
- [x] Run the new browser suite and existing medication/prescription regression scenarios; final result 19 passing scenarios per browser on Chromium, Firefox and WebKit.

### Task 2: Verify persisted order through the server

**Files:** Create `internal/app/medication_order_test.go`; create verification note.
**Interfaces:** Existing settings save API and GET `/staff/clinical-master-data`.

- [x] Add an HTTP integration scenario that saves a reversed catalog/dose order, confirms stored order and physician read order with disabled entries omitted, and checks a stale save cannot overwrite it.
- [x] Run `go test ./internal/app ./internal/auth ./internal/config -run 'Medication|PrescriptionCatalog|ScopedSetting' -count=1`; all three packages passed without backend implementation changes.
- [x] Run `npm run build`, focused Playwright regression tests, and scoped diff review. Record evidence and material limits.

## Execution record

- User approved design and explicitly requested execution. Continue in the supplied working directory to preserve the current uncommitted application work; do not create branches, commit or stage unrelated files.
- Native execution in this session. Fresh review inspected only this task's files and found no actionable code defects. Added explicit long-name coverage to address its test-coverage observation.
- Task 1: complete. Task 2: complete. Evidence: `docs/superpowers/verification/2026-10-26-medication-catalog-order.md`.
