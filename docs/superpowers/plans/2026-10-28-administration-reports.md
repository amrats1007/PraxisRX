# Administration Reports Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Develop the three administration reports into practical, accurate and responsive reporting screens.

**Architecture:** Extend the existing coherent report snapshot and exporters. Put report presentation, table interactions and date helpers in focused frontend modules, retaining existing report routes/imports.

**Tech Stack:** Go/SQLite, React/TypeScript/CSS, Playwright, existing document exporters.

**Spec:** `docs/superpowers/specs/2026-10-28-administration-reports-design.md`

## Global constraints

- Preserve Cairo dates, independent report access and existing clinic records.
- No financial/stock UI restoration, approval workflow restoration or additional dependencies.
- Work in the existing shared checkout because required current features are uncommitted there; preserve unrelated edits. No commits or pushes.
- Export the applied period in full; label that scope separately from local table search.

## Review focus

- Cairo midnight/DST grouping and zero-filled daily periods.
- Duplicate room entries and absent waiting samples.
- Current diagnosis/vaccine schemas, revisions and outside registrations.
- Stale/custom/invalid periods and export while data is updating.
- Long Arabic names, empty results, pagination and access to sibling report data.

### Task 1: Accurate report aggregates

Files: `internal/clinic/reports.go`, new focused report activity/vaccination helpers, `internal/clinic/application_projection.go`, report regression tests.

- [x] Add failing tests for daily Cairo grouping, current diagnosis snapshots, repeated room entries, and current/revised/outside vaccination reporting.
- [x] Implement `visitsByDay`, `visitsByStatus`, `visitsByType`, `appointmentsByStatus` on the existing snapshot; expose only under report-visits access.
- [x] Add waiting sample count; use first room entry per visit for waiting-time samples.
- [x] Include localized diagnosis snapshot labels and latest vaccination details without mixing units.
- [x] Run focused clinic report/projection tests.

### Task 2: Period-matched exports

Files: `internal/documents/reports.go`, export access/regression tests.

- [x] Test and add `daily-visits` export scoped to report-visits.
- [x] Update vaccine exports for current schema, dose information and separate history totals; show absent queue averages honestly.
- [x] Run focused report export/access tests and existing exporter tests.

### Task 3: Reporting interface

Files: new `web/src/reports.tsx`, report model/table/chart modules and CSS; `web/src/communication.tsx` re-export; focused browser tests.

- [x] Add failing browser/helper checks for period presets/apply/validation, metric display, search/sort/pagination and applied-period export.
- [x] Build the three views with metrics, actual daily activity, breakdowns and clinical tables.
- [x] Add Cairo period presets, custom apply, refresh, localized dates and explicit export scope; prevent invalid/stale exports.
- [x] Verify Arabic/English 390px/1440px rendering, empty/error states and report-specific access.

### Task 4: Verify and activate local development

- [x] Build frontend/server, check formatting/whitespace and run focused backend/browser cases.
- [x] Perform a fresh independent review of the whole change; fix important findings and verify affected behavior.
- [x] Activate only the verified local development service through the established consistent-backup/preflight/retention/rollback workflow.
- [x] Verify served assets and health; record evidence and report the delivered behavior.
