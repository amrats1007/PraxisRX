# Remove product Tasks implementation plan

**Goal:** Remove the Tasks product feature end to end and show room occupancy in its former home counter.

**Spec:** docs/superpowers/specs/2026-10-20-remove-product-tasks-design.md

**Execution:** The user authorized the removal. Work in the current shared dirty checkout and preserve earlier changes. Use separate frontend, clinic, and core/auth/store ownership; root owns operations, app, contracts, docs, integration and final review. Do not reset, commit or push unrelated work.

## 1. Frontend

- Remove task-only components and all task UI, rules, permissions, routes, events and draft state in web/src, preserving independent clinical, vaccination, registration and booking flows.
- Replace home counter with counts.inRoom and a room/clinical icon.
- Update affected existing tests and add focused retired-route/no-task-request coverage where valuable.
- Validate with TypeScript, Prettier, production build, and affected Playwright cases.

## 2. Clinic backend

- Delete post_tasks, followup_booking, assistant_task_reads and task-only route/completion code.
- Remove generation/cancellation during signing, finalization and amendments while preserving those clinical operations.
- Keep direct vaccine administration/stock accounting and historical clinical provenance.
- Adapt mixed tests, retire task-only tests, and prove clinical operations work without task tables.

## 3. Core, authorization and storage

- Remove task permissions, applications, scope effects, task-rule validation and defaults.
- Add an atomic idempotent legacy retirement migration and regression coverage preserving ordinary data and replay authority.
- Remove task schema definitions for fresh installations. Keep historical audit/receipts/clinical JSON.
- Validate fresh/legacy upgrades, settings rejection, access catalogs and core/auth/store tests.

## 4. Operations, app and contracts

- Remove task booking route/file, room-exit emission, cancellation/reopening/restore hooks, dashboard payload, merge preview counts and task event projection.
- Adapt affected booking/restore/merge/pagination tests to ordinary workflows. Remove task-only app tests; add removed-endpoint and task-free ordinary workflow regressions.
- Update active API/OpenAPI/workspace docs; historical implementation records remain historical.
- Run affected Go packages serially with fresh normal-user temporary directories, then frontend checks and remaining relevant suites.

## 5. Review and development activation

- Review task-related residue and all task-only changes against the pre-existing patch.
- Obtain an independent full-change review and fix actionable regressions.
- Create a consistent full development database snapshot before loading the retirement migration, build the current server, restart the recorded development process with retained paths, and compare preserved clinical/appointment/financial/inventory data and credentials.
- Report the replacement counter, feature removal and verification limits concisely.

## Completion evidence

- Implemented all five sections. Independent review found no actionable regressions in the Tasks removal.
- Frontend production build, TypeScript and formatting passed. The 264-case Chromium run passed 251 initially; its 13 failures were stale application-count, growth-request and explicit-permission fixtures. Focused reruns passed all 31 administration cases, the growth-loading case and all five reception-state cases after updating those fixtures. No product behavior was weakened for those tests.
- All 14 focused Firefox/WebKit retirement and room-counter cases passed outside the browser-launch sandbox. The sandbox run's Firefox launch failures and one WebKit timing failure did not reproduce.
- All Go packages passed across the full run and the unchanged setup-package rerun. The first full run hit the 300-second cumulative setup-package limit; its isolated rerun passed in 210.909 seconds with a 15-minute bound. `go vet ./...` passed.
- A real isolated browser flow passed clinical signing, doctor and guardian visibility, guardian attachment upload/download and pixel integrity, restricted-record hiding and receptionist intake viewing. Its owned development origin was explicitly configured; production CSRF behavior was unchanged.
- One older full booking/arrival/finalization/refund browser journey remains stale against earlier reception/clinical UI changes and failed before its clinical actions. Its assertions were preserved rather than replaced with weaker checks. Current ordinary workflow backend tests passed.
- Development was activated with the recorded existing data and backup paths. A consistent complete SQLite snapshot was saved before the retirement migration. All 66 protected-table fingerprints matched; task tables, taskRules and retired application entries were absent, the retirement marker was present once, schema version stayed 1, integrity_check returned ok and foreign_key_check was empty. Frontend HTTP status was 200 and the embedded API contract matched the final source with no retired task endpoints.
- The isolated synthetic server was stopped after its process/configuration identity was verified. The updated development backend remains running on port 8080, with Vite on port 5173. No commit, push, installer build or installation was performed.

Detailed local evidence: `.local/remove-product-tasks/`, including `runtime-verification.json`, `runtime-retirement-check.json` and the pre-upgrade snapshot.
