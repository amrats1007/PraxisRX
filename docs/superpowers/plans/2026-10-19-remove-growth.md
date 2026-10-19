# Remove growth business Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan inline. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Remove all growth business, retain an empty doctor Growth tab and four protected measurement definitions.

**Architecture:** Remove both the legacy and automatic growth engines, routes, assets, UI and integrations. Keep ordinary observation capture and the immutable weight, length/height, head circumference and BMI definitions, using a measurement-only catalog migration. Existing clinical records, observation values, stored reports and dormant historical tables are preserved without active growth behavior.

**Tech Stack:** Go, SQLite, React/TypeScript, Playwright.

**Spec:** User request in this chat, quoted: “حذف بيزنس النمو كاملا ... ماعدا تابة النمو ... عايزها فاضية ... تثبيت قياسات الطول / القامة والوزن ومحيط الراس ومؤشر كتلة الجسم”. This document records its complete scope.

## Global Constraints

- Keep PraxisRX version 1.0.0; no commit, push, merge or installer changes.
- Preserve all unrelated dirty source changes and retained development accounts/data.
- Retain canonical measurement identities, labels, units and protection; BMI is ordinary capture, with no growth calculation or derived output.
- Do not destroy historic medical data or signed documents. Fresh databases do not create growth/event tables; existing ones remain inert.
- Keep realtime updates and the notification bell operational.

## Review Focus

- Existing derived-BMI catalog metadata must become ordinary protected input without rewriting saved observations.
- Old signed history containing growth context must remain readable and unmodified.
- Removing growth imports must not undo newer queue compaction or reception UI fixes.
- An empty Growth tab must make no growth/network requests or render a placeholder/card.
- Fresh setup and existing catalogs must retain all four fixed definitions, custom fields and policies.

### Task 1: Retire active growth and restore ordinary capture

**Files:** Remove internal/growth, internal/documents/growth*, automatic_growth*, internal/clinic/growth_context*, measurement event handlers/engine/migration, growth assets and dedicated scripts/tests. Selectively restore pre-growth shared source from the saved task baseline; preserve post-growth queue changes in internal/operations/visits.go. Remove legacy growth routes, permission actions and status metadata.

**Interfaces:** Normal observations remain map[string]Measurement with existing values/history preserved. Growth routes and event routes are absent.

- [x] Add route-absence tests in internal/documents/retired_growth_test.go and observe RED.
- [x] Remove implementation and integrations; retain all non-growth document and clinical routes.
- [x] Run focused Go packages and route tests; expect PASS.

### Task 2: Retain a measurement-only protected catalog

**Files:** internal/measurements/system_catalog.go, definitions.go; internal/store/measurement_catalog_upgrade.go, store.go, schema.sql; internal/auth/auth.go, protected_measurements_test.go.

**Interfaces:** EnsureSystemDefinitions(json.RawMessage) normalizes four protected numeric definitions. No growth engine imports or derived BMI. Migration archives the previous catalog, preserves custom fields/requirement policies, and is idempotent.

- [x] Add ordinary protected BMI and no-new-growth-schema tests and observe RED.
- [x] Retain protection; remove derived computation/rejection; replace growth migration with catalog-only migration.
- [x] Test fresh setup, old automatic catalog upgrade, custom policy retention, ordinary BMI input and repeated opening; expect PASS.

### Task 3: Empty Growth tab and remove frontend business

**Files:** web/src/clinical.tsx, clinical-history.tsx, visit-intake.tsx, registration-dialog.tsx, intake-measurements.ts, measurement-input-group.tsx, vitals-settings.tsx/css; remove growth components/styles/assets/tests; clean admin/access/live/status copy.

**Interfaces:** Growth remains a tab identifier/icon/label only. Catalog displays four protected definitions, with no growth promise or derived label. Ordinary measurement entry remains supported.

- [x] Add compiled-app empty-tab/no-fetch test in web/tests/empty-growth-tab.spec.ts.
- [x] Remove growth UI and source/assets; preserve other tabs and recent reception/patient styling.
- [x] Build frontend and run focused clinical/measurement/admin/reception browser tests; expect PASS.

### Task 4: Verify and activate safely

**Files:** .local/remove-growth-20261019/ baseline, patch, progress, checks and guarded activation artifacts; docs/clinic-api.md, docs/documents-api.md updated retirement scope.

**Interfaces:** Current dev PID/executable/data must match the manifest before stop. Replacement embeds current frontend and serves the same retained database.

- [x] Run relevant Go suite, frontend build and meaningful browser regressions.
- [x] Generate task-only patch, perform one independent final review, resolve material findings.
- [x] Build and activate on the existing data with consistent backups and all-table comparison; allow only the documented catalog migration/history marker.
- [x] Verify setup development=true/required=false, frontend HTTP200, embedded assets and preserved clinical data.
