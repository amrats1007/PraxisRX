# Stable background loading implementation plan

> **For agentic workers:** Use superpowers:executing-plans for inline implementation and focused final review.

**Goal:** Stop periodic loading flashes while retaining useful initial and command feedback.

**Architecture:** Add explicit background presentation to API reads, classify same-resource refreshes in useResource, and delay visible indicators by 200 ms. Keep modal feedback outside the content's layout flow.

**Tech Stack:** React, TypeScript, Playwright, existing Vite/Go build.

**Spec:** docs/superpowers/specs/2026-10-24-background-loading-design.md

## Global constraints

Preserve version 1.0.0, Arabic copy, freshness checks, permission invalidation, drafts and error/retry behavior. No settings/data migration.

## Review focus

- Background failure must retain its error and authorization handling.
- A pending background read must neither trigger nor prolong command loading.
- New paths, pagination and access changes must still indicate loading.
- Holiday refresh must preserve selection/drafts and fresh-submit restrictions.
- Fast requests and modal indicator ownership must not leave stale timers or move content.

## Task 1: Reproduce and fix background feedback

Files: web/src/api.ts, data-loading.ts, ui.tsx, main.tsx, live.tsx, holiday-availability.tsx; web/tests/data-loading.spec.ts and focused source-component tests.

- [x] Add held-response tests for periodic health checks and live refresh on the production page, including an open modal with text/focus.
- [x] Observe baseline loading flashes in those tests.
- [x] Add API background option and GET helper; classify same-path/same-access/same-page successful resource refreshes as background. Preserve foreground for new paths/pages, initial reads and error retry.
- [x] Use the background helper for health checks and live synchronization. Show holiday loading text only on initial loading.
- [x] Verify background errors and subsequent changed data, and initial/command feedback.

## Task 2: Avoid transient flashes and modal layout shifts

Files: web/src/use-loading-presentation.ts, data-loading-indicator.tsx, data-loading.css; focused loading tests.

- [x] Test fast foreground completion and slow foreground loading, including command overlap with a background read.
- [x] Add a 200 ms indicator delay with cancellation and a modal overlay slot that takes no layout space.
- [x] Assert modal field position, draft and focus are stable while real foreground feedback appears.

## Task 3: Verify and activate

- [x] Run loading, holiday freshness, reception focus and representative permission/transition regressions against a production build.
- [x] Review the complete focused diff with a fresh reviewer, address material findings and rerun affected checks.
- [x] Build the server with stable frontend assets; snapshot and verify current development data, then restart with rollback protection.
- [x] Check the live reception page and modal across periodic refreshes, save screenshot/evidence and report the exact verification boundary.

Implementation uses the current local checkout so the existing development page receives the authorized fix. Preserve unrelated changes. No commit or publication is needed for this request.

