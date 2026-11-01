# Selected visit event timeline

**Request:** Replace the selected visit's static presentation with a chronological journey: booking, every saved booking amendment and its before/after values, attendance, intake, room entries/exits, clinical activity, and visit closure. Each step shows its actual timestamp and responsible person. The user clarified the final milestone is closing the visit, not leaving the clinic.

**Implementation:** Reconstruct a safe event projection from existing immutable command receipts, registry before/after snapshots, room sessions, clinical record metadata and lifecycle closure. Add a clinical-read-only paginated endpoint for a single original visit. Do not invent unavailable historic data or use today's mutable booking as its original snapshot. Keep financial information outside this projection. Render an oldest-first semantic timeline with bilingual labels, explicit Before/After changes, read-only record details, retry and pagination. Move current registration/intake summaries into a disclosure; retain rich current clinical records and test/attachment readers.

## Work

- [x] Backend projection and tests: chronology, actor/time, immutable snapshots and diffs, legacy gaps, direct-vs-booked visits, repeat room sessions, consultation/closure deduplication, authorization, original anchors, pagination and financial redaction.
- [x] Frontend model/component/tests: event descriptions and data, before/after values, unknown actors/details, record reader, live changes, retry, pagination, visit switching and responsive Arabic/English rendering.
- [x] Integrate into Visit details; scope live invalidation and read access; add resource lookup indexes for historical sources.
- [x] Production build, appropriate Go/model/browser checks, visual inspection and independent review.

**Execution:** Backend and frontend work in parallel with distinct file ownership. Main agent integrates, handles read-scope/invalidation changes and verifies the combined result. No live clinic-data edits, deployment or commit requested.

## Verification

- Initial frontend red build succeeded; the three new browser tests failed on the absent timeline UI before implementation (`web/.local/visit-timeline-red-tests.log`).
- Timeline invalidation and clinical-only read-scope regressions were observed failing, then passed after implementation. Four event/model checks passed.
- Nine backend timeline tests and existing history/reader cases passed. A separate real-workflow test passed through booking, private complaint/notes correction, attendance, room entry/exit, command replay and automatic closure.
- Independent backend/frontend review found no remaining actionable issues after fixing proven snapshot matching, private corrections, source/amendment ordering and closure-last ties.
- Final TypeScript/production build succeeded (`web/.local/visit-event-final-build`), formatting and diff checks passed. English complete-event and Arabic 320 px screenshots were inspected.
- Initial browser run: 38/42 passed; four WebKit viewport cases timed out while fixture data was still loading. Trace inspection found successful mocked responses arriving after the default 5-second text assertion, with no console, authorization, missing-asset or geometry errors. Layout checks now use fixed wall time with live timers and an explicit loading budget. All eight final WebKit viewport/language/theme checks passed (`web/.local/visit-event-webkit-verified`); Chromium and all six new timeline workflow browser cases passed in the initial run.
- Broad Go verification needed isolated workspace TEMP/TMP/GOTMPDIR to avoid Windows sandbox temporary-file rename denials in unrelated certificate/export checks. The sandbox then blocked local HTTP/WebSocket connections in four existing `internal/app` tests. All of `internal/app` passed outside the sandbox (87.636s).
- Final `go test ./...` outside the sandbox passed every package except two existing native update tests in `internal/setup` with the custom workspace TEMP (`.local/visit-timeline-go-verified.log`). Both `TestUpdateNativeRestorePublisherResumesBothPublicationCuts` and `TestUpdateNativeTransactionRestoresCheckpointAfterFailedTargetWrites`, including all eight subcases, then passed with the normal Windows system temporary directory (8.186s; `.local/visit-timeline-setup-recheck.log`). No setup code changes were made.
- Final rebuilt UI passed all six new Chromium/WebKit timeline workflow checks again after refining the registration-amendment label (`web/.local/visit-event-final-workflows`). All requested feature, model, access, real-workflow and responsive checks have passing evidence; no review finding remains unresolved.
