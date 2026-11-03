# Unified chat verification

## Implemented scope

The existing header messaging icon and dialog now host the unified chat. Existing conversations remain private with their saved participants. New conversations support named staff groups, the clinic inbox and exact saved staff-role inboxes, including custom roles. Staff can select a patient and a currently verified guardian without account-administration access. Guardians can choose named staff, clinic or role destinations for their verified linked patient.

Chat includes sender/participant context, latest-message previews, activity ordering, personal unread counts and a complete header total, chronological paginated messages, personal read cursors, and ordinary thread attachments without a patient requirement for internal staff conversations.

Shared inbox membership follows current active unrestricted staff and saved role identity. The creator and original guardian remain explicit members. Replies do not grant permanent membership. A shared destination becoming unavailable blocks new text/file sends and cached file replay while history and downloads remain readable. Family access still requires its original verified binding; messaging never grants independent clinical access.

## Verification environment

- Synthetic temporary Go databases, vault files and browser API fixtures only; no actual messages sent to users.
- Process-local TEMP/TMP point under `.local` because sandbox default temporary directories deny atomic vault renames.
- Process-local GOCACHE uses existing `.local/go-cache`; installed browsers use `C:/Users/amrat/AppData/Local/ms-playwright`.
- Full app tests initially reproduced loopback socket denial under sandbox and a unit fixture using `App{}` without its now-required database. The fixture now initializes a test app. Final app verification runs with local-loopback access and the same synthetic temporary data.

## Completed checks

- Full affected Go packages passed: core `124.800s`, store `81.939s`, clinic `150.677s`, auth `178.523s`, notifications `3.488s`. The full app suite passed after the backend refinements with local-loopback access (`188.663s`). New send-availability and private-filter refinements additionally passed their focused clinic/app regressions.
- Initial focused backend tests proved missing destination schema/routes and then passed. Later tests cover private filter behavior, role changes, literal JSON text, equal-timestamp order, independent monotonic read state, cross-thread read rejection, summary totals beyond one page, migration preservation and dynamic lock reads without maintenance grants.
- App file/event tests first reproduced patientless-file rejection, revoked-author event leakage and managed outsider event visibility, then passed (16 focused cases, `22.299s`). Existing-database unread index migration and history regressions passed.
- Empty/deleted destination file sends and successful-command replays first incorrectly succeeded, then all three destination scenarios passed with preserved history/downloads and restoration.
- Final header totals/event updates passed in Chromium and WebKit (14 checks, `41.3s`), including both languages and portals, totals above the loaded first-page size, WebSocket and local-read updates, zero state and unavailable summary.
- Guardian/unified creation draft retention and restricted-account clearing passed 14 Chromium/WebKit checks (`4.8s`). The existing messaging/reception sanitizer suite also passed all 19 checks after correcting the retired-command assertion.
- The expanded 74-case Chromium/WebKit run passed the new chat and existing guardian/profile/messaging cases. The final scoped reconciliation correction then passed all 32 affected retry/settlement/validation scenarios on both engines (`2.3m`), including delayed K/L settlement, cleared keys, deferred edits across remounts, deterministic validation correction and Arabic byte limits.

## Review refinements

Independent review found and drove fixes for unavailable-destination uploads, creation retries across remounts, visible messages arriving during an in-flight read acknowledgement, guardian draft retention across same-account authentication refresh and deterministic validation rejection leaving fields frozen. Tests reproduce each applicable behavior before its correction. The upload availability fix passed scoped independent re-review. Review also reproduced a stale local attempt when guardian page/header chat forms are mounted simultaneously. Final source fixes use authoritative shared attempts, persist deferred edited drafts across remounts and condition settlement on the matching command key; all passed scoped re-review without remaining findings.

The sanitizer regression suite also exposed a stale expectation that retired `transfer.report` and `payment.verify` stages retain review markers. Its assertion now matches the existing retired-command policy; no payment behavior changed.

## Final build and review

- Final frontend build passed: `index-B83uKpPU.js`, CSS `index-C1tQo4MV.css`.
- Go server build passed at `.local/unified-chat-build-20261102/clinic-server.exe`; a binary-content check confirmed it embeds `index-B83uKpPU.js`.
- English desktop and Arabic mobile creation/conversation screenshots were inspected. Layout and patient/guardian controls remain inside the shared header dialog with its existing scrolling behavior.
- All material review findings passed scoped source re-review, including the final local UI synchronization after late responses. No remaining review finding.
- Changed-file formatting and final `git diff --check` passed.

No commits, pushes, installer runs, runtime replacements or clinic-data mutations are part of this implementation.
