# Previous visit details — 2026-10-27

Implemented the five requested changes in the shared Patients history used by reception and doctor workspaces.

- Waiting and examination durations share one paired row, retaining HH:MM:SS and accumulated in-room intervals only.
- Operational details are ordered as type/status, priority/source/payment, booking creation and registration/attendance, durations, room entry/exit pairs, complaint/visit notes/doctor note, then measurements.
- Short values occupy half a row. Values that wrap at their candidate half-row width, or contain explicit line breaks, span a full row. Short doctor notes can pair; odd compact items leave a decorative empty half. Candidate-width measurements are independent of current span, with resize/font/content updates to avoid oscillation.
- «وقت الحجز» / Booking time comes from appointment.created_at, exposed by the existing joined visit-history read only for explicit booking origins. It is distinct from scheduled start and attendance, and is not invented for direct/unknown origins or an internal direct appointment.
- Core automatic closure already persists room_sessions.exited_at and visit_lifecycle.closed_at at the same saved boundary. Added an API regression pinning their equality. For historical closed/in_room visits lacking an exit, one shared helper uses a valid closedAt for display and duration without rewriting stored history. Recorded exits win; invalid/reversed boundaries are ignored and closed durations stay frozen.

No schema, permission, pagination, workday-clock, lifecycle, route, version or installer changes. Existing labels, measurements/order/zero/false values, dividers, global hidden scrollbars, and prior workspace changes were preserved.

## Verification

- RED: missing booking-creation response and missing closed-session duration contribution reproduced before implementation. Browser baseline also reproduced separate duration rows.
- Go: focused operations history, linked-booking, read-only reception and automatic workday closure integration tests passed. `go test ./internal/core -run '^TestWorkday' -count=1` passed. No core closure implementation changed.
- Duration suite: **10 passed**, including re-entry gaps, offsets, zero, malformed/reversed dates, long intervals, active ticking and closure freeze.
- Final production-build browser matrix: **48 passed** on Chromium/WebKit, Arabic/English, 390px/1440px, reception/doctor where applicable. Covers new booking/closure/packing behavior and resize back-and-forth, multiline overlap, patient profile/edit workflow, missing/zero/no measurements, completed room re-entry totals and active-session stop.
- Earlier regression runs exposed outdated row-wide selectors and the decorative empty-cell assumption. Existing tests now target the value associated with its header and permit only empty, unlabelled half-row spacers. The complete final matrix passed.
- `npm run build`, Prettier and scoped whitespace checks passed. Final assets: `index-Dlv7DCzD.css`, `index-Clhn7_FD.js`. Existing bundle-size advisory remains.
- Arabic desktop screenshot visually reviewed; previous visit rows do not overlap. Artifacts: `web/test-results/previous-visit-details-confirmed/` and `visit-details-duration/`. Frozen build/source baselines: `.local/previous-visit-detail-layout-20261027/`.
- Independent review compared the exact pre-task snapshots and found no actionable issue in data/time semantics, access, adaptive measurement or observers.
- Development source returned HTTP 200 with the adaptive body, bookingCreatedAt and shared exit helper.

## Development integration

Rebuilt the development executable at `.local/previous-visit-detail-layout-20261027/clinic-server.exe`. Verified the previously recorded executable, `serve --dev` command, exact data directory and sole loopback listener before replacing it. Created consistent SQLite snapshots, then tested the new executable on a cloned data directory before stopping the original service.

Preflight and live retention checks both passed: **82 protected tables**, unchanged schemas and protected rows/accounts/patients/visits/settings, retained runtime key, SQLite integrity `ok`, and zero foreign-key errors. No historical data repair was performed. The guarded workflow retained the previous executable and recovery procedure.

The active development process is now PID 20472 using the same development data directory. Backend `/` returns the final embedded assets with HTTP 200, setup remains initialized development mode, and runtime metadata was updated. Snapshots, clone, logs and retention reports are retained in the task evidence directory.

Browser checks use synthetic data. This verifies local source/build/runtime integration, not installer delivery, physical-device behavior, or clinic-host acceptance. Firefox was not included in this task's layout matrix.
