# Current application catalog and retired modules implementation plan

> **For agentic workers:** Use executing-plans for the shared catalog and dispatching-parallel-agents for independently owned finance and inventory retirement work.

**Goal:** Keep role management synchronized with applications that actually exist and remove obsolete business modules, including payment channels and transfers as explicitly confirmed by the user.

**Architecture:** A shared application definition source must feed backend application/role catalogs and frontend role management. Frontend administration permissions derive from the actual administration registry. Remove obsolete routes, commands, settings and unreachable screens rather than hiding their permissions alone. Confirmed historical financial/clinical data remain readable; no production-data purge or installer action.

**Tech stack:** Existing Go/SQLite backend and React/TypeScript frontend.

## Scope and ownership

- Root owns shared catalogs/scopes/permissions, schema compatibility decisions, API contract, shared event/file authorization plumbing, catalog integration tests, final build and isolated development activation.
- Finance retirement owns finance and booking transfer handlers/helpers, workflow settings projection and finance UI. Remove payment-channel/transfer creation/review/selection flows and unused refund-policy configuration. Keep current reception payment/refund behavior and historical confirmed ledger records. Also remove the unreferenced Stock export in the finance UI (inventory owner must not edit that file).
- Inventory retirement owns the legacy stock handlers and unused legacy vaccination composer, related reports and their tests. Keep the current vaccination schedule/documentation workflow and existing saved vaccination history.

## Review focus

- Stored role grants containing removed IDs must no longer grant authority or make account login fail.
- Existing clinical history and confirmed payment/refund records must remain readable.
- Removed endpoints must return 404 and removed settings must be rejected even for an administrator.
- An added/removed administration application must update role editor choices through its actual registry; cross-layer checks must catch missing/extra IDs.
- Operational payments/refunds remain available in their existing reception/patient-file scopes; messages remain intrinsic as previously requested.

## Work

- [x] Reproduce stale role catalog entries and add failing catalog/route/setting retirement checks.
- [x] Define the shared current application catalog and derive role-editor choices from the actual application registry.
- [x] Remove obsolete inventory and transfer business logic in independent file ownership boundaries.
- [x] Remove obsolete permission/default/projection/closure/event/file/OpenAPI branches; tolerate inert historical grant IDs only on stored reads, reject new writes.
- [x] Run affected Go and bilingual browser checks, build and review integrated changes.
- [x] Verify and replace only the isolated development backend, preserving runtime data and rollback metadata.

No commit, push, installer execution or production-data deletion is authorized by this plan.

## Rulings and review fixes

- Historical stock/transfer storage remains inert so confirmed receipts, proofs and saved vaccination labels/provenance remain readable. No obsolete producer, command, configuration or role grant remains active.
- New registration choices are cash or unpaid. Pinned historical transfers are displayed as historical and remain unchanged unless an explicit current choice replaces them.
- Current notification settings omit retired rule selectors while immutable historical policy versions remain unchanged.
- The engine rejects retired actions before both fresh execution and cached-receipt replay.
- All vaccination revisions compare archived inventory references with their source; clinical dose/lot corrections remain editable.
- Guardian messaging files require an actual conversation; generic new standalone financial proof uploads are retired. Existing proof reads retain financial feature/binding checks.
