# Clinic workday and visit closure implementation plan

> **For agentic workers:** Use superpowers:executing-plans, with independent clock/storage and frontend tasks dispatched using superpowers:dispatching-parallel-agents. Steps use checkbox syntax.

**Goal:** Administration controls a daily clinic workday; its next start closes prior visits without locking their medical records.

**Architecture:** A pure `internal/workday` calculator defines Cairo civil boundaries. Core owns persisted workdays and visit lifecycle, serialized with existing commands; operations consumes the authoritative current day. Existing administration and patient history screens expose the definition and historical editing.

**Tech Stack:** Go, SQLite, React/TypeScript, Playwright. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-10-23-clinic-workday-visit-closure-design.md`.

## Global constraints

- Visible name `PraxisRX`, version `1.0.0`, offline operation.
- Preserve unrelated dirty files. Work in the user's current checkout; no worktree is created without user consent.
- User explicitly requested execution with "نفذ" after reviewing the spec and administration amendment. Continue implementation and testing without another approval round.
- Clinical history remains editable under existing permissions; closure never fabricates completed clinical records or alters financial data.

## Review focus

- A command at rollover must not reopen a closed visit, including idempotent stale requests.
- Historical visits still carrying `in_room` must be absent from every active room reader.
- Booking civil dates must stay independent from the operating date before noon.
- First activation and later definition changes must preserve saved boundaries and record IDs.
- Cairo DST and a server stopped across multiple days must not duplicate closure events.

## Task 1: Clock, persistence, and command boundary

Files: new `internal/workday/*.go`, `internal/core/workday*.go`, `internal/store/workday*.go`; targeted `internal/config/domain.go`, `internal/auth/settings_validation.go`, `internal/core/core.go`, `internal/core/application_scopes.go`, `internal/store/store.go`.

Interfaces:
- `workday.Definition{StartsAt string, EndsAt string, EndsNextDay bool}` JSON `startsAt`, `endsAt`, `endsNextDay`; optional `config.Schedule.Workday *workday.Definition`.
- `core.Workday{ID, Day, StartsAt, EndsAt, NextDayAt string}` with JSON camelCase.
- `(*core.Engine).SyncWorkday(context.Context) error` serializes and commits reconciliation.
- `core.ReadWorkday(context.Context, queryer, time.Time) (*core.Workday,error)` reads current persisted snapshot; nil means unconfigured. Compatible queryer has QueryContext and QueryRowContext.
- `core.OpenVisitSQL(alias string) string` identifies visits with no persisted closed lifecycle.
- `core.VisitLifecycleFields(alias string) string` SQL projection for `lifecycle`, `closed_at`, `operating_day` (use distinct projection name if registration already supplies operating_day).
- Existing commands reconcile before mutation; operational room/restore/reorder commands reject closed visits without disabling medical edits.

- [x] Write failing calculator/config tests for same-day and 24-hour periods, midnight, exact boundary, DST.
- [x] Write failing persistence tests for all four states, room release without status rewrite, first activation, pending definition, downtime, idempotency, closed operational command rejection.
- [x] Implement pure calculator, sidecar schema, lifecycle reconciliation, shared command synchronization, and settings application classification (`workday` belongs to `hours`).
- [x] Run `go test ./internal/workday ./internal/config ./internal/core ./internal/store ./internal/auth`; inspect failures and correct within scope.

## Task 2: Operations, rooms, and historical medical editing

Files: targeted `internal/operations/{queue,visits,reception_day,visit_registration,visit_restore,service}.go`, other visit action/readers as required, `internal/clinic/service.go`, `internal/auth/auth.go`, `internal/app/app.go`, focused tests.

- [x] Add operations regression proving four states survive midnight then disappear from queue/rooms at next noon while history retains status and lifecycle.
- [x] Add actual finish/room-exit regression and closed-history medical edit regression.
- [x] Reconcile before operational reads; use ReadWorkday in transaction-safe queue day resolution and arrival metadata; exclude closed visits from ordering, active-patient duplicates, room checks and dashboard.
- [x] Preserve historical ID/patient reads; add lifecycle fields to visit responses. Preserve calendar appointment dates.
- [x] Start a cancellation-aware rollover worker in app lifetime, respecting maintenance barriers; sync before serving requests after startup.
- [x] Expose current `_workday` in staff settings for administration preview. Run appropriate Go operations/clinic/app tests.

## Task 3: Administration and existing frontend flows

Files: `web/src/administration-model.ts`, `settings.tsx`, new `clinic-workday-settings.tsx`, `reception-desk.tsx`, `reception-model.ts`, `patient-file-visits.tsx`, `clinical.tsx`, relevant room UI and focused tests. No ownership of previously dirty general styles/main.tsx.

- [x] Write failing browser tests for administration hours sections, versioned save/preservation, permissions, absent queue date, historical closed visit editing.
- [x] Implement `/staff/admin/hours?section=workday` and booking-hours section using existing edit/save/cancel patterns. Preserve whole schedule on save.
- [x] Remove queue date selector and selected-date state; keep booking date on Cairo civil today. Show lifecycle separately in history and hide operational buttons for closed visits.
- [x] Run `npm run build` and focused Playwright tests using a built local preview; inspect screenshots for Arabic/English forms and queue header.

## Task 4: Contract and whole-change verification

- [x] Update `internal/app/openapi-v1.json` and user workflow documentation for optional definition and lifecycle metadata.
- [x] Run touched Go suites, frontend build and focused browser integration; broaden only when changed interfaces or failures require it.
- [x] Review all changed files for clock/authorization/maintenance/queue/history regressions; fix actionable findings and rerun affected checks.
- [x] Record exact verification and any remaining limitations. Do not build installers or claim clinic-device acceptance.

## Execution ledger

Ruling: Proceed from the user's explicit execution instruction without another plan approval round; the scope is the approved written spec plus the administration amendment. The current checkout contains unrelated work, so only owned files/edits will be included and no destructive reset will be used.

Ruling: Independent implementation tasks have disjoint file ownership and fixed interfaces above; delegation follows the dispatching-parallel-agents skill. Integration remains in the primary agent.


### Final local verification (2026-10-23)

- All planned tasks implemented. The definition remains optional until saved by administration; no clinic workday was activated in retained development data.
- Final Go suites passed: `internal/workday`, `internal/config`, `internal/core`, `internal/store`, `internal/operations`, `internal/clinic`, `internal/auth`, `internal/app`, and `internal/documents`. The operations/clinic full suites passed after the last queue/report fixes; the other seven suites passed after integration. `go vet` passed for all eight changed backend packages.
- `npm.cmd run build` passed. Focused Playwright suite passed 57/57 (19 each Chromium, Firefox, WebKit). Selected existing runs passed 9/9 and 3/3. Screenshots of Arabic administration and queue header were inspected.
- Independent review findings were fixed with regressions: staff rollover events, lifecycle-based legacy queue cohort, historical selection surviving live room updates/reconnects, and automatic room release excluded from completed-consultation totals. Focused rereview found no remaining confirmed issue.
- Added an actual settings HTTP round-trip test covering read-only rights, stale versions, complete booking preservation, the authoritative workday snapshot, and refusal to silently remove an activated definition.
- Development server rebuilt and restarted from `.local/clinic-workday-20261023/clinic-server.exe`; initialized development setup and frontend/Vite/new module all returned HTTP 200. Retained content in 69 original protected tables, runtime key, integrity and foreign keys verified against a consistent SQLite snapshot and independently upgraded source snapshot. Six additive workday tables were created.
- The older development executable had not run the already-committed `clinical-direct-save-v1` migration. Its documented record metadata/grant updates were verified against the independent migrated snapshot; original record contents, IDs, versions and account data were retained. One prior session was invalidated by that existing migration, so signing in again may be needed.
- Evidence is under `.local/clinic-workday-20261023` and `.local/workday-ui-tests/review-final`. No installers were rebuilt and no clinic-device acceptance is claimed. Product code remains reviewable in the current working tree; unrelated preexisting edits were preserved.
