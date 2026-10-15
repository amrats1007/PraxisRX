# Reception drag and drop implementation plan

**Goal:** Let authorized reception staff reorder waiting patients and swap two booking times by dragging a small handle, with equivalent keyboard control.

**Spec:** The user's request and two clarifications in this chat: booking movement changes appointment times; dropping on an occupied booking swaps only those two appointments.

**Architecture:** Keep the server authoritative. A relative queue command resolves source and anchor over the complete current Cairo-day waiting cohort. A separate atomic appointment command swaps the two starts, preserving each appointment's saved duration, price, identity and financial links. The frontend shares pointer/keyboard interaction and existing durable command/retry infrastructure.

**Tech stack:** React/TypeScript, Pointer Events, Go, SQLite transactions, existing Engine.Command and reception drafts. No new dependencies or schema migration.

## Constraints

- Preserve all existing working-tree changes, exact PraxisRX branding and version 1.0.0.
- No commits, push, installer launch or installed-service changes.
- Queue eligibility: current-day waiting visits, queue-management authority and queue order view.
- Booking eligibility: scheduled, unattended bookings in the selected Cairo day and chronological view.
- Preserve immutable command bodies/keys on uncertain retry; live authorization applies before sending and before cached replay.
- Do not approximate full-list ranks using visible page indexes or use sequential appointment updates.
- A same-day swap consumes no extra quota; a full unchanged cohort may swap.
- Validate swapped intervals against working hours, future-time/grid rules and all remaining appointments. Preserve historical duration and price.
- Pointer dragging applies only to handles; keep row actions and ordinary touch scrolling usable.

## Contracts

- `POST /staff/visits/{id}/queue/reorder`: `{version,operatingDay,anchorVisitId,anchorVersion,placement,reason}`; placement is `before` or `after`; existing `visit.queue` command authority/projection.
- `POST /staff/appointments/{id}/swap`: `{version,targetAppointmentId,targetVersion,day,reason}`; `appointment.swap` command authority; returns `{appointments:[source,target]}`.
- One primary swap audit/outbox plus a transactional target `appointment.update` invalidation; exact retry does not duplicate either.
- Explicit review of a fresh successful list snapshot resolves a payload-free permission-revocation marker; never reconstruct or replay removed bodies.

## Tasks

- [x] Queue backend: first failing test, relative transactional handler/route, full-cohort rank updates, reasoned history, stale/day/state/replay tests.
  - Owner: shell_review.
  - Files: queue_reorder.go, queue_reorder_test.go, visits.go route only.
- [x] Booking backend: first failing test, atomic swap handler/route/authority, final-timeline validation and preserved terms, history and both invalidations, stale/status/financial/replay tests.
  - Owner: workflow_audit.
  - Files: appointment_swap.go, appointment_swap_test.go, scheduling.go route, command_authority.go action.
- [x] Frontend: first failing test, shared handle/hook/status, waiting and booking integration, current-resource/permission guards, frozen retry and explicit review, focused pointer/keyboard/RTL tests.
  - Owner: reception_desk.
  - Files: reception-list-reorder.tsx and focused test, reception-queue.tsx, reception-appointments.tsx, reception-desk.tsx, reception.css, reception-state.ts.
- [x] Integration: add appointment.swap event projection and regression, publish both API contracts and schemas, review all task diffs.
  - Owner: root.
- [x] Verify affected native/browser suites, full required native tests/vet for amd64 and 386, frontend build and real isolated preview.
- [x] Build staged installers using deployment/build-installers.ps1 (old frontend-only helper no longer applies), verify payloads before canonical publication, preserve source ZIPs and prior artifacts, verify installed service unchanged.

## Review focus

- Filtered or paginated views must reference actual source/target IDs and versions.
- Mid-drag resource/day/actor/permission changes cancel the gesture.
- Network uncertainty cannot turn a repeated drop into a second move/swap.
- Moving one appointment must not partially alter either reservation, reprice it or move a financial anchor.
- Both affected patients' authorized clients receive narrow invalidation signals without leaking unrelated metadata.

## Ledger

- User chose actual booking-time changes, then pairwise swaps; no display-only rank storage is needed.
- Ruling: retain existing scheduled-only booking mutation semantics; attended and other historical rows have no active drag handle.
- Ruling: a no-op queue request may retain the standard command audit envelope but does not change visit ranks/versions or create queue-override history.
- Ruling: preserve saved duration and price rather than reuse ordinary rescheduling's current-configuration repricing.
- Gapped-rank regressions require version increments for logical-position changes as well as numeric-rank changes. Unaffected rows and semantic no-ops retain their versions.
- Booking command results apply current financial visibility after both fresh results and cached replay; the immutable cache remains intact.
- Queue tests: 10 top-level and 20 subtests passed, plus affected existing regressions. Booking tests: 21 focused top-level cases passed including 8 new swap tests. Public contract and event projection regressions passed separately.
- Frontend verification: 36 full-app behavior cases across Chromium/Firefox/WebKit and 3 isolated permission/recovery component cases passed in distributed runs. The failed-read then successful-review regression exposed a stale-error race; the final hook waits for the new read to settle before treating its error as final. Six production hashes are frozen in `.local/reception-list-reorder-20261015/verification.json`.
- Packaging uses PowerShell 7 and a fresh normal-user Temp directory. Workspace Temp ownership caused native restore fixtures to fail; both affected native tests passed in normal-user Temp without product/test changes. Earlier failed runs remain archived; canonical artifacts stayed preserved.
- Final native build completed both architecture test/vet passes. Its input guard correctly caught a generated Python verifier cache from preview inspection; removing that exact cache restored every frozen input. `finalize-delivery.py` then verified staging, published all 18 files with rollback protection and verified canonical bytes without rebuilding or changing tested code.
- Both original source ZIPs remain restored. The full verifier reads the exact preserved generated client archive through a narrow source-path mapping; all authored files resolve to the real checkout. Archive path/hash are recorded in canonical-verification.json.
- Final evidence: `.local/reception-drag-drop-20261015/verification.json`. Real HTTP and in-app UI moves/swaps passed against the exact canonical x64 server; preview order/times were restored. Preview PID 27228 serves loopback 8080; installed PraxisRX PID 26348 remains running/automatic and untouched. Version/schema/update protocol remain 1.0.0/1/1. Installers were not launched.
