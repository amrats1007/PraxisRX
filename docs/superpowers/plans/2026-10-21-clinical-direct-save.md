# Clinical Direct Save Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development and focused task review. Preserve existing uncommitted work; do not commit, push, deploy or modify live clinic data.

**Goal:** Remove internal clinical signing/approval while preserving ordinary saving, editing, results, printing and operational visit finish.

**Architecture:** Adopt saved clinical records and direct captured/resulted test results. Versioned replacements preserve history. Retire signing authority and endpoints, using a separate operational finish permission. Migrate existing data and grants transactionally.

**Tech Stack:** Go, SQLite, React/TypeScript, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-21-clinical-direct-save-design.md`

## Global Constraints

- Work in the existing authorized checkout, preserving prior dirty changes; checkpoint is `.local/clinical-direct-save-checkpoint/`.
- Version stays 1.0.0; no package publication or live database mutation.
- Retain exact identity anchors, restrictions, versions, stock facts and historical record contents.
- Ordinary local unsaved drafts, security audit, finance, login/TLS and template configuration remain independent.

## Review Focus

- Read-only and legacy sign-only accounts must not gain clinical editing through migration or replay.
- Former private drafts/results must not become visible to guardians during migration.
- Corrections, uploads and issued artifacts retain original patient/visit/source identities.
- Finish closes one active room session, works after re-entry, and does not modify records.
- Previous visits on matching dates/times remain separate and saved revisions do not erase their content.

## Tasks

- [x] Task 1 — `internal/clinic`: direct create/edit/profile/vaccination/result saves, retired sign/review routes, operational finish, saved visibility/report predicates; focused new and adapted tests.
- [x] Task 2 — `internal/core`, `internal/auth`, `internal/app`, `internal/documents`, `internal/operations`: permission/route/application contracts, original-identity guardian/file/event/artifact safeguards, printing from saved rows, operational finish grants and saved reporting; focused tests. Root owns store migration.
- [x] Task 3 — `web/src`, `web/tests`: saved-state selectors and ordinary PUT edits, no sign/review controls/clinical.sign catalog, operational finish, direct results and printing, all clinical copy and historical metadata; meaningful Arabic/English browser regressions. Root owns browser execution under Task 5.
- [x] Task 4 — `internal/store`: one-shot transactional legacy-state/grant/derived-command-metadata migration, new default saved state, legacy-private restrictions, current-revision normalization and idempotent/rollback tests.
- [x] Task 5 — Integration: compile/test Go domains, production frontend build, focused Chromium/WebKit save/edit/result/finish/history/permissions/print regressions, static scan of active signing references, independent final review and repairs.

## Progress

2026-10-21: Read-only audits dispatched for clinic lifecycle, frontend and cross-package permissions. User authorization covers internal removal. Full-width patient edit button and its four layout/edit tests are complete. No clinical lifecycle implementation has started at plan creation.

2026-10-21: Store migration implemented and all `internal/store` tests passed. Fixtures verify private legacy records/results, unchanged content/source/version/file/PDF/visit/command anchors, narrowly migrated grants, revoked affected sessions, same-visit revision normalization, same-time separate visits, idempotence and rollback. Clinic, cross-package and frontend implementation/adaptation are in progress.

2026-10-21: Full clinic suite passed (19.778s). Frontend source/fixtures formatted and TypeScript passed; production `npm run build` passed. Controlled Chromium/WebKit coverage is running against `.local/qa-clinical-direct-save-build-1`. A fresh read-only reviewer is auditing integration and migration. Cross-package full suites and API docs are in progress.

2026-10-21: Independent review repairs completed: source-linked private history copies, independent merged-file history, guardian save/restriction/attachment invalidations, direct vaccine events, optional result-upload correction reasons, terminal recommendation attachment privacy, inert visit metadata omission, explicit equal-time visit identity, and response-only legacy clinical receipt adaptation. Stored receipts remain immutable; current saved/captured snapshots keep normal replay semantics. Fresh source review reports no remaining actionable issue.

Backend verification passed across core, auth, documents, app, operations, store and clinic. Final clinic suite after legacy adapter: 50.031s. Final store suite: 21.534s. Operations full rerun: 219.149s. Direct-vaccine event regression: 7.441s. API JSON/local references and diff checks passed. Production build 3 passed. Final browser integration and isolated retries of stale-label/asynchronous-readiness expectations are still running; earlier interrupted or failing diagnostic runs are not acceptance evidence.

2026-10-21 final integration: fixed the independent result-visibility stage and results application mutation gates for `results.read + clinical.restrict`; correction and creation still require their own grants. The browser form and a permission matrix verify both authority boundaries. Independent review closed the finding.

Production build 5 passed with the final clinical copy cleanup and unused signing badge selector removal. Landing, portal and existing-record recovery text no longer describes clinical documentation/approval. Recovery remains identity checked and does not resend the original request; finance/booking/template/security workflows retain their own meanings.

Final focused Chromium/WebKit verification covered Arabic/English direct saves and prescription printing, hidden signing controls, result visibility, guardian saved records/results/files, same-visit vaccination replacement/removal/conflicts, first history labels, overflow summaries and application-entry presentation. The 36-case final regression batch passed 35 cases; its sole cumulative 60-second WebKit timeout was the Arabic desktop follow-up scenario, which subsequently passed in both projects using the established 180-second multi-step harness budget. No product assertion was removed. The guardian and retired-stage fixture corrections also passed their separate six-case rerun.

The final build's recovery/copy batch passed 24/26 checks, exercising exact external/order identities and request reuse, Arabic/English landing and portal screens, and the desktop follow-up scenario. Its only failures were the shared refund recovery fixture, which initially omitted the application-access provider and therefore correctly rendered disabled fields; its fixture now supplies explicit open application states while retaining exact actor grants. Both Chromium and WebKit then passed that recovery case (2/2, 20.1s). These were fixture corrections, without changing financial behavior. Diagnostic batches with stale selectors or missing providers are not represented as wholly passing suites.

All affected Go package checks, production frontend compilation, final formatting/diff checks and targeted failed-case reruns passed. Independent source reviews report no remaining actionable findings. Test evidence is source/local browser verification; no clinic-host installation or new installer/package acceptance is claimed. Version remains 1.0.0.
