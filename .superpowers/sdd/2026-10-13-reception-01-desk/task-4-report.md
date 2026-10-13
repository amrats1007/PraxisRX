# Stage 01 Task 4 report

Status: DONE_WITH_CONCERNS (intentional unresolved-outcome guard and existing bundle-size advisory; no implementation blocker).

## Scope and immutable implementation

Worktree: `C:\Users\amrat\.codex\worktrees\reception-assistance\PraxisRX-Pediatrics`.
Branch: `codex/reception-assistance`. Verified clean starting HEAD/BASE: `c5945fa51149a0f07d77340f920f762667a54e4f`.
Implementation commit: `cc3b9f3d4d9e0776163b303702dca2eb87354ac3`.
Final queue-only review correction: `d1c7e61128856c6fd53c946834c5dc08820db7b8`.
This report is committed separately so these source revisions are immutable review targets.

Read the task-4 brief first, used the dispatched TDD instructions, and inspected applicable AGENTS sources (the ancestor `.codex/AGENTS.md` is empty). No subagent/reviewer was spawned. All writes, builds, tests and commits used bounded require_escalated commands inside the named worktree. Original product checkout was not edited. Dependencies stayed on their existing locked junction; no install, installer build, deployment, push, real clinic data, backend/schema/version change, or Stage 02 work occurred. Visible PraxisRX and version 1.0.0 remain unchanged.

## Implementation and interfaces

- `PatientSearch({value,onSelect,onNew})` is an actual combobox with 250ms debounce, previous-request abortion, generation checks, Arrow/Enter/Escape handling, listbox/active-descendant ARIA, and explicit selection. Identity rows contain actual canonical/file ID, age, phone and address with LTR bdi identifiers/phones. Shared family phones never trigger a merge or automatic selection.
- `PatientDemographics({patient?,onSubmit,draft?,onDraft?})` extracts the complete original PatientForm contract: name/DOB/gender/phone/address, temporary identity/reason, contacts, existing guardians, registration duplicateReason or edit reason. The legacy callers still convert the original string temporary value to bool; the new dialog does the same. Similar-record search runs while entering identity; the real create API retains the server's final possible_duplicate check and reason requirement. No invented RX ID is generated. Reception input/contact drafts stay in its permitted patient section.
- `RegistrationDialog({clinic,patient?,appointment?,visit?,initialMode,onClose,onSaved})` uses the existing native Modal/focus trap and focus-return behavior. Actual capabilities gate arrival vs booking and patient creation. The desk has direct entry buttons and expected/scheduled row arrival entry. Successful patient creation is retained before an unavailable booking; retries reuse its real patient ID. Arrival is sent to real `/staff/visits`, booking to real `/staff/appointments`, and identity to real `/staff/patients`. Existing capacity override confirmation creates a fresh attempt for the changed body only after the known daily_visit_limit rejection. slot_unavailable is never bypassed.
- `makeReceptionAttempt(path,method,body)` delegates to Task 3 `commandAttempt`; cloned identical path/method/body retains the same nonce. `runReceptionAttempt<T>(attempt)` passes the stable Idempotency-Key through existing api extraHeaders, caches confirmed results, and classifies known HTTP 4xx rejection as pending versus unknown/transport/5xx outcome as uncertain. `isReceptionAttemptRunning` and a WeakMap only coordinate a current promise: they add no durable retry model. Reopening a pending arrival locks body edits and joins its existing promise; an uncertain attempt locks edits/new attempts until identical-key replay resolves it.
- `api` retains its first five arguments and error copy, adds sixth `requestOptions?: {signal?:AbortSignal}`, and preserves requestId diagnostics. Intentional AbortError does not emit an offline connection event. Optional ApiError.httpStatus supports known-rejection classification without changing displayed copy.
- AppContext.receptionDrafts is reused unchanged; ui.tsx/main.tsx did not need edits. No new localStorage/URL/history PII was introduced. The existing opaque history tokens and actor/logout sanitation remain authoritative. A lazy draft initializer and owner/ref guards prevent old modal state from resurrecting a cleared actor's draft. Same-account admin navigation retains allowed inputs; real-shell registration restoration is verified.
- Command stage maps are unchanged. Editable sections stay patient/booking/arrival; selected appointment snapshot is inside the authorized arrival section, not context. Successful stages store patient/visit/appointment context IDs, completedStages and numeric versions; they do not assert payment success. Existing finance/results/task/chat/legacy preparation components remain in place for the later stages.
- Selected appointmentVersion is always pinned and sent for appointment arrival. Live data does not replace the snapshot. After conflict, explicit Review latest appointment / Use reviewed appointment fetches and presents the new type/priority/time/notes/recorded fee before pinning its version. Booking managers use legacy appointments lookup; queue-only managers use their authorized reception-day projection. Both snapshot lookups page with offset, are bounded to 20 pages, and reject a result if authority changed during the read. If no authorized expected row is available, review stays blocked instead of inventing a snapshot. A projection without price uses a recorded-fee label instead of inventing zero.
- Carried Task 3 issues resolved: raw multiword source editing is preserved, with trim at blur/query construction; Arabic/English built-in status/priority/source labels use receptionLabel; visit-type IDs remain raw internally and configured actual labels appear in both panels. Existing fixture enum IDs were not translated to hide rendering errors. UTF-8 replacement-character scan is zero.

## Payload-free review-required recovery contract

Sanitation still removes revoked command body/result/nonce at every status. For a known removed stage only, it adds `draft.versions["reviewRequired:" + stage] = 1`. Unknown command keys remain fail closed without acquiring authority. This numeric marker is outcome uncertainty metadata, never permission and never a restored request. completedStages continues to mean completed server stages, not permission.

A missing attempt with a completed stage or reviewRequired marker cannot silently create a new key. The modal exposes Review current records and the following real APIs:

- Identity: authorized `/staff/patients?search=<re-entered/current name>` plus the actual PatientSearch combobox. Staff can explicitly adopt a matching authoritative existing child. This resolves that identity marker, retaining allowed booking/arrival inputs; no old identity body or nonce comes back. Without patient-read access the UI explains that an authorized registry reader is required.
- Arrival with registry-read: `/staff/visits?patientId=<id>&id=<known visitId>` when the retained operational context has a confirmed ID. This server-filtered lookup is independent of day, room exit and list-page position. Without a known ID, read paginated per-child visit history with X-Has-More/X-Page-Limit and offset; Load older current records extends the review. Explicit Use existing record adopts a returned authorized visit, calls onSaved with its ID, and issues zero POSTs.
- Booking: paginated `/staff/appointments?patientId=<id>` and explicit existing appointment adoption.
- Limited queue reader: permitted `/staff/reception/day?search=<name>` projection only. Returned authorized present visits can be adopted; an absent row after Cairo midnight/room exit, a partial page, or any empty projection cannot resolve the marker. The UI explains that a registry reader must review history; it offers no fresh-write escape.

Binding root correction is implemented: unresolved outcomes remain guarded even after visual review. There is no Reviewed records/start-new-request action and no absence-based resolution. If no actual saved record can be identified using the available authorized APIs, the marker remains visible and guarded; same-key replay is available only while the still-authorized original attempt exists. This is the deliberate safety boundary for outcomes whose old request evidence was revoked, not a claim that a current page proves no commit. Authority changes discard in-flight review results. Recovery rows are projected to operational identity/time/status fields before local state storage; old clinical/financial payloads are not reintroduced.

## TDD and verification commands/evidence

All browser tests use synthetic fixtures. Environment for browser commands: `PLAYWRIGHT_BROWSERS_PATH=C:\Users\amrat\AppData\Local\ms-playwright`; real-shell commands additionally set `PRAXISRX_E2E_ORIGIN=http://127.0.0.1:5181`. The owned preview reads worktree web/dist; build was completed before changed real-shell browser checks. Commands below run from web unless prefixed with `--prefix web` from worktree root.

RED:

- `npm.cmd run test -- tests/reception-registration.spec.ts --project=chromium`: initial missing registration component resolution failed, recorded in task-4-red.txt. Then `npm.cmd run test -- tests/reception-registration.spec.ts --project=chromium --grep 'horizontal match' --timeout=5000` with the minimal empty seam produced an actual behavior RED: waiting for the missing search combobox, 1 failed (task-4-behavior-red.txt). Full behavior tests were written before implementation.
- `npm.cmd run test -- tests/reception-layout.spec.ts --project=chromium --grep 'appointment source preserves' --timeout=15000`: reproduced original per-keystroke trim, expected phone call but editing lost the space, 1 failed (task-4-source-red.txt); raw-edit fix restored after RED.
- `npm.cmd --prefix web run test -- tests/reception-registration.spec.ts --project=chromium --grep 'actor change cannot' --timeout=15000`: expected empty draft ref, received registration:new, 1 failed (task-4-actor-red.txt).
- Corresponding prefix-web focused commands for `'regrant cannot'` and `'sanitized unresolved'` with `--timeout=10000`: duplicate-confirmed guard and missing payload-free review marker each failed before fixes (task-4-regrant-red.txt / task-4-unresolved-red.txt).
- Prefix-web recovery RED with `--grep 'recovery adopts|resume only' --timeout=7000`: missing reachable recovery, 2 failed (task-4-recovery-red.txt). Root then bound unresolved outcomes to remain guarded; final code/tests use adoption only.
- `npm.cmd --prefix web run test -- tests/reception-registration.spec.ts --project=chromium --grep 'remains guarded|server-filtered|pages authoritative|limited queue review' --timeout=7000`: 4 focused failures before corrected guarded/paged recovery (task-4-guard-recovery-red.txt). Limited-reader fixture was corrected from queue.manage to queue.read because queue.manage legitimately retained its command.
- Prefix-web focused `--grep 'reopened pending' --timeout=8000`: enabled body field after reopening in-flight command, 1 failed (task-4-pending-red.txt).
- Prefix-web focused `--grep 'adopting revoked created identity' --timeout=8000`: review marker reappeared after legitimate existing-child adoption, 1 failed (task-4-identity-recovery-red.txt).
- Prefix-web focused `--grep 'queue manager reviews stale' --timeout=8000`: queue-only stale review used bookings GET, 1 failed (task-4-queue-review-red.txt).

GREEN on final behavior:

1. `npm.cmd run test -- tests/reception-registration.spec.ts tests/booking-capacity.spec.ts tests/staff-workflow.spec.ts tests/reception-state.spec.ts tests/reception-workspace.spec.ts tests/reception-layout.spec.ts --project=chromium` -> **67 passed (1.1m)**, task-4-green-final.txt. This covering run preceded only the final narrow identity-adoption/queue-only review corrections and two additional focused assertions.
2. `npm.cmd --prefix web run test -- tests/reception-registration.spec.ts tests/reception-state.spec.ts --project=chromium` -> **19 passed (23.4s)**, task-4-recovery-green-final.txt, after the final recovery corrections. Includes all 18 registration behaviors, pending/uncertain replay, root-bound unresolved guard, paged/id-filtered history, day-change/room-exit limitation, identity adoption and queue-only stale snapshot review.
3. `npm.cmd --prefix web run test -- tests/staff-workflow.spec.ts --project=chromium --grep 'registration draft survives Escape'` -> **1 passed (3.3s)**, task-4-admin-green.txt. The actual shell retains selected child/type/time through Escape focus return and admin round trip, with zero mutations.
4. `npm.cmd --prefix web run build` -> **tsc -b and vite build passed**, `built in 6.22s`, task-4-build.txt. Standard bundle-size advisory remains; no compiler error.
5. `git diff --check` passed before explicit source commits. Changed-source UTF-8 replacement-character count is zero.

## Self-review, limitations and next stage

Self-review caught/fixed actor draft reattachment, revoked confirmed/unresolved duplicate writes, pending reopen body edits, identity-review reappearance, and queue-only stale appointment read authority. No alternative retry state machine, fake pending API, combined registration stage, silent capacity bypass, or payment confirmation is present. Doctor routes/draft refs, frontend version and schema are unchanged. Scoped test evidence is local/synthetic only; this is not clinic-host acceptance.

Unresolved outcomes with revoked evidence can remain guarded until an actual authorized saved record is found; absence must not unblock them. Queue-only staff cannot read historical registry/booking data beyond their projection. Snapshot-review searches are capped at 20 pages; an unlocated record fails closed. Vite reports the pre-existing large-chunk advisory (final main JS approximately 605KB). Stage 02 must preserve these durable attempts/marker semantics when adding preparation/payment/external-result APIs and must never infer settlement from this task's onSaved IDs. Independent review belongs to the controller.

## Shared pre-edit SHA256 snapshot

The following snapshot was recorded before shared product file edits (task-4-before-hashes.txt). ui.tsx/main.tsx remain byte-for-byte unchanged.

```text
web/src/api.ts 51212C073DC1D9833E0A3A08E835927A6AF5DE3A8F44ABB54035534B71BAA817
web/src/operations.tsx 114FF8316ECDCB59E33131DA26F5A8880AB2FFD8AEEA6D5C5BC0CFFF4F46CFB7
web/src/reception-state.ts CFF0FBB9A00185047D9CFF9681CA9BA6EA2B24FF775830DBA3FA5C86DF8857A3
web/src/ui.tsx 687BF03ABA3FF3B2F8F17C03C83B6A4559A5C51305540A1D979D42EA4E6E5B8A
web/src/main.tsx 1E2A69C03C58139615C9A66603863D8DCCE4470D45C08101D470B19651D3BFA3
web/src/reception-desk.tsx 8B55C77ABBC4107835AEDBBFFB1E788F102D545F97AD5B68DDCC8190A2795923
web/src/reception-model.ts 76BC9E91353D07FBA55410084E42DC36FC1CEA15A539F4B1A3447C22C44E39C6
web/src/reception-appointments.tsx 2175B89DB613125DD7BEEE655846AC92B2A4E39AEEAD5DCBC2A13CAA001986BE
web/src/reception-queue.tsx 498B7F4F7FD1D0E9DB70BEAC29CAF642208028C8BB6FE80B6429AA035A93F45A
```

## Final task file SHA256

```text
web/src/api.ts 6B752E5F390D99C62AD3F8CB6BFFC6C6ECA1B82D40DB1CFCB02D8E1D79376349
web/src/operations.tsx 1CA074472DE0689BBA539677E398357D89D0CA1B78004D61B6388EA39CE4C58C
web/src/patient-demographics.tsx 4DDE7A29B217C912F6C31C1C636AA26F5025EE9061C5357798EA12B49E6C6A59
web/src/patient-search.tsx 153F2BEC7684F7AE442450AF2C395C9E6948D661EB11B0E6E7302B537CAA7504
web/src/reception-command.ts 2AAC50F626CD1A2D8988CFAADB27B2B3AB0096DF0154B026F77414538B3D5F4B
web/src/registration-dialog.tsx 9D00E7DA2F9D8341E5C7476F755464F060E4BC310DF7FB1959EA19DDFE4B785D
web/src/reception-state.ts E1EAAF6AC0EA610E24CF7A8773233B90145768197B5CDADB798EF37ECF5E178F
web/src/reception-desk.tsx 01648F8D21B9795DB65FD387645EE2A00E90E21B60DF456BF84E3C1BA5030B9B
web/src/reception-model.ts 2E9E6730B227547180F76C7D254F1059040E4705E19CC300570F1393BD434BF3
web/src/reception-appointments.tsx 7B95402ABAB969F14690EA645FA10050B83232A2396DF4F67B94ADC5E2ECB82C
web/src/reception-queue.tsx BDEE7F6676649949F9C5EC91C90DB080F7D10723DA790678ADD2B40CB02C3127
web/tests/reception-registration.spec.ts 645FA180C064D4CE712B8604C6854D3FB690CB77B2F915EA8BE898A63994BCDA
web/tests/reception-layout.spec.ts A6065BE9C09C050B4359C7D77D2B929ED582A73002FF04AA7228F0BF53E0D36A
web/tests/staff-workflow.spec.ts 71CD235022A95038D550B215AF23A7771F7252C628F6F7454A0E9BD8D66E28C0
web/src/ui.tsx 687BF03ABA3FF3B2F8F17C03C83B6A4559A5C51305540A1D979D42EA4E6E5B8A
web/src/main.tsx 1E2A69C03C58139615C9A66603863D8DCCE4470D45C08101D470B19651D3BFA3
```

Shared test BASE blob SHA256 (reconstructed from immutable BASE, rather than claimed as a live pre-edit file capture):

```text
web/tests/reception-layout.spec.ts 2C0B6DADA16C830D68DBADDCC3A8A459671F52C8732FB74C97CFE5E9A69F38A0
web/tests/staff-workflow.spec.ts 8764E362A700CCC627AC48B6ED7764E27F908B375A7547C1CF1E3E020CD63E70
```
