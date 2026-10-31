# Independent Workspace Application Permissions Implementation Plan

**Goal:** Separate resource permissions for every application and workspace while retaining shared role membership.

**Spec:** `docs/superpowers/specs/2026-10-31-independent-workspace-permissions-design.md`

**Architecture:** Add separately persisted application scopes, resolve a request's scope on the server and project the same scope in the frontend. Initially seed every scope from current role levels.

## Constraints

- Preserve concurrent changes, unsaved drafts, existing zero grants, five permission choices, locks and delegation.
- Do not silently expand any permission or change stored live role settings while testing.
- Work in the current checkout for Go; stage frontend edits in `.local/independent-workspace-permissions-20261031/web`.

## Review focus

- A grant in clinical cannot authorize an operation in patient-file, including transaction retries.
- Doctor and reception copies of patient-file and patients remain independent after saving/reloading.
- Missing scope headers, unknown scope IDs and unknown resource keys fail safely for configured roles.
- Migration preserves current values and does not replace explicit zero with a sibling value.
- Role delegation, account changes, read-only catalogs and guardian rules remain bounded.

## Tasks

- [x] Core: write failing model/projection tests, add schema/model/catalog/seed/projection, and apply the selected scope during fresh actor resolution.
- [x] Auth: write failing persistence and real request isolation tests; save scoped matrices and enforce scope before HTTP and transactional authority.
- [x] Frontend: write failing independent-control tests; separate role controls, contextual actor/navigation, API/preview/download headers; build and run focused bilingual browser regressions.
- [x] Review combined behavior, fix important findings with regressions, and run affected Go packages plus frontend build/tests.
- [x] Integrate staged frontend while protecting any open draft; record final verification and remaining limitations.

## Review fixes

- Go review: Reception result capture needs its own clinical permission dependency. Reproduced missing authority with `TestReceptionResultCaptureKeepsItsOwnClinicalDependency`, added the independent row, and passed the entire core suite afterward.
- Frontend review: administrators with only Reception chat can now reach that workspace and its allowed Chat context. A failing regression passed after the navigation/context fix.
- Frontend review: global Chat staff-member lookup now explicitly uses global account-read authority rather than its operational chat context. A failing browser regression passed after the request/cache override fix.

## Activation

Root frontend build and development-server build passed. The updated server is running on the existing loopback address with the same development data/backup directories. API health and the embedded frontend asset hash were verified. Current saved role values were preserved.
