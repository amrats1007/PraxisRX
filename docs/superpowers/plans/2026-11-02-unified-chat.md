# Unified Chat Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Extend the existing header messaging system with private/group, clinic-wide and role inbox conversations, patient-specific guardian initiation, personal unread state and internal attachments.

**Architecture:** Extend existing SQLite chat tables and introduce a shared core authorization helper used by clinic routes, app files and event projection. Keep existing URLs and legacy conversations private; extend the shared Chat/Conversation UI used by the header and guardian page.

**Tech Stack:** Go, SQLite, React, TypeScript, existing WebSocket updates and Playwright.

**Spec:** `docs/superpowers/specs/2026-11-02-unified-chat-design.md`

## Global Constraints

- Preserve saved threads, messages, members and attachments; legacy threads remain private.
- Messaging remains intrinsic to active unrestricted accounts; clinical and patient-registry authority stay independent.
- Family threads retain their original patient/guardian anchors and current verified-binding checks.
- Use current saved system role identity, including custom roles, for destination membership; reception role ID is `assistant`.
- Existing header icon opens the same unified system; staff select a patient then a currently linked verified guardian.
- No live messages, clinic-data mutations, external services, commits, pushes or runtime replacement.
- Work in the supplied workspace; only task-owned files are changed. Verification uses process-local TEMP/TMP under `.local` because sandbox default TEMP denies vault atomic renames.

## Review Focus

- A role responder changing role must lose thread, file and event access; replying never creates permanent membership.
- A stale read acknowledgement must not clear a later arriving message or regress the read cursor.
- Patient switches must clear the previously selected guardian and prevent a stale submit.
- Empty/deleted role destinations must not silently broaden their audience or reroute a message.
- A retry after an uncertain send must reuse the original idempotency key and retain its original patient/guardian/destination.

## Shared interfaces

- `core.ChatThreadAccess(ctx context.Context, q core.AccessQueryer, actor core.Actor, id string) (core.ChatThreadContext, error)` returns `PatientID`, `GuardianID`, `DestinationKind`, `DestinationRoleID` after checking current account, explicit/dynamic membership and original guardian binding. Used by clinic, app files and app events.
- `POST /{portal}/chat` retains `title,patientId,guardianId,memberIds`; adds `destinationKind` (`private` default, `clinic`, `role`) and `destinationRoleId`.
- `GET /{portal}/chat/destinations[?patientId=...]` returns rows `{id,kind,roleId?,nameAr,nameEn,memberCount}`. Guardian requests require a currently linked patient. IDs are `clinic` or the role ID.
- `GET /{portal}/chat/summary` returns `{unreadCount,unreadThreads}` across all visible threads.
- `GET /{portal}/chat` and detail add `destinationKind,destinationRoleId,destinationNameAr,destinationNameEn,patientName,lastActivityAt,unreadCount,lastMessage` where lastMessage is null or `{id,body,actorName,createdAt,sequence}`.
- Message rows retain existing properties and add integer `sequence`; creation/saving order is stable across equal timestamps.
- `POST /{portal}/chat/{id}/read` body `{messageId}` returns `{lastReadSequence}`. Only an actually loaded message is accepted; cursor is monotonic and scoped to the caller. Emit personal `chat.read` invalidation without exposing message bodies.
- Existing `GET /staff/chat/recipients?patientId=...` supplies verified guardian choices independently of guardians.manage. Directory remains patient-scoped.

### Task 1: Persistence, common access and clinic API

**Owner:** backend worker. Files: `internal/core/chat_access.go` (new), `internal/store/chat_upgrade.go` (new), schema/store initialization, clinic chat/access/authority files and focused Go tests.

- [x] Add failing endpoint/migration tests for dynamic role/clinic recipients, family initiation, unread/preview ordering and monotonic reads.
- [x] Run focused tests and observe missing behavior.
- [x] Add destination columns, stable message sequence storage and personal read cursors, migrating legacy cursors to the latest saved message once.
- [x] Implement the shared access interface and dynamic destination validation. Initiator and original guardian (if present) are explicit members in shared threads; current role responders access dynamically.
- [x] Extend create/list/detail/message routes and add destinations/summary/read. Reject new self-only threads and unroutable shared destinations. Keep replay authority checks.
- [x] Verify new role responders lose access after reassignment; initiator retains explicit access; guardian revocation, equal timestamps and interleaved reads work.
- [x] Run affected core/store/clinic/app messaging checks with workspace TEMP/TMP; report exact results.

### Task 2: Attachments and live-event integration

**Owner:** app worker. Files: `internal/app/files.go`, `internal/app/app.go`, `internal/core/messaging_access.go`, related app tests. Consumes Task 1 common access helper.

- [x] Add failing tests for staff-only files without patient, dynamic role file/event access and changed-role revocation.
- [x] Route pure-thread files through common access while continuing to enforce unrelated clinical-file restrictions and guardian anchors.
- [x] Make attachment patient storage nullable and list scans use empty-string projection for patientless threads. Require a thread for patientless requests.
- [x] Project chat creation/message events through common access, including shared recipients. A read event is visible only to its actor.
- [x] Verify legacy private/family files, consent/closed-resource behavior and no privilege expansion.

### Task 3: Unified chat UI and patient/guardian composer

**Owner:** frontend worker. Files: chat-related portions of `web/src/communication.tsx`, new focused chat components/styles if useful, focused Playwright tests. Do not edit `main.tsx` or header CSS.

- [x] Add and run failing UI scenarios for named/group, clinic/role selection and staff selecting patient then verified guardian without guardians.manage.
- [x] Keep exports `Chat` and `Conversation` compatible with existing consumers; preserve remaining communication exports.
- [x] Add explicit conversation kind (staff/family for staff) and destination choice (people/clinic/role), paginated recipients, dependent guardian reset and clear unavailable states.
- [x] Render latest activity, previews, sender identity and personal unread filters; maintain old conversation visibility.
- [x] Display messages chronologically and load older messages preserving scroll; mark only a visible loaded head read while document is visible.
- [x] Preserve failed/uncertain message drafts and retry identity; respect application/data closures; use existing live epochs for refresh.
- [x] Permit the existing Attachments component for thread-only files, with compatible patient-based clinical consumers.
- [x] Verify bilingual desktop/mobile flows and existing guardian/header messaging tests against the fresh build.

### Task 4: Header unread badge and API contract

**Owner:** root. Files: new `web/src/chat-unread-badge.tsx`, `web/src/main.tsx`, `web/src/system-header.css`, OpenAPI JSON, focused header tests.

- [x] Add failing header badge test with summary total larger than first page; test zero/unavailable state.
- [x] Mount badge within AppContext using explicit chat application scope and existing resource refresh; keep icon/dialog ID and permissions compatible.
- [x] Extend registered OpenAPI route contracts and chat payload fields.
- [x] Build, format changed files and run focused contract/header tests.

### Task 5: Independent review and final verification

- [x] Review implementation against spec with a fresh reviewer; resolve material findings.
- [x] Run affected Go package tests and targeted app messaging, role, file, event and contract cases.
- [x] Run production frontend build and focused Chromium/WebKit chat, guardian and header scenarios; inspect screenshots.
- [x] Run formatting and `git diff --check`, then record results and any remaining limitations in verification notes.

## Execution rulings and progress

- The latest user instruction adds mandatory integration with existing header messaging and patient-specific guardian initiation. It steers the existing implementation request; no additional product-choice confirmation is needed.
- Implementation is split across non-overlapping files in the current supplied workspace. No Git branch or history mutations are needed to make the result reviewable.
- Baseline: four focused app messaging/file tests pass unchanged with workspace TEMP/TMP (`2.070s`). Default sandbox TEMP reproduced a vault rename denial; no product fix is warranted for that environment issue.
- Shared family ruling: persist the original guardian as an explicit member even when a staff member initiates to a clinic/role destination. This preserves original family/member integrity; responding staff do not acquire membership.
- Test environment ruling: use existing `.local/go-cache` as process-local GOCACHE to avoid rebuilding the entire Go dependency graph in each ephemeral sandbox cache.
- Tasks 1, 2 and 4 implemented and verified. Full core/store/clinic/auth/notifications passed; final full app suite passed (`188.663s`) with synthetic local-loopback access.
- Independent review's unavailable-destination attachment finding is fixed and its scoped re-review passed. The four UI retry/read/validation findings and restricted-account sanitizer behavior have focused regressions.
- Header checks passed 14 Chromium/WebKit cases, including local-read refresh. Draft retention passed 14 additional cases. Desktop and Arabic mobile creation/conversation screenshots were inspected.
- Final integration correction: simultaneous page/header mounts now reconcile the shared pending creation/message attempt before assigning a new idempotency key. Equal payloads replay it; different edited drafts are retained and shown after the pending original is confirmed. Focused final checks and scoped re-review passed.
- Final scoped source review accepted authoritative shared attempts, persisted deferred drafts and key-matched settlement; no material finding remains. Browser regression confirmation of that final correction passed on both engines.

- Final result: frontend B83uKpPU, complete affected Go package checks, final32 scoped Chromium/WebKit scenarios and embedded server build passed. Verification is recorded in docs/superpowers/verification/2026-11-02-unified-chat.md. No runtime activation or clinic-data changes.
