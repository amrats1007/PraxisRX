# Bookings in visit details

Show the same chronological patient history in the date sidebar whether an entry is a registered visit or a booking, including future, cancelled, and unattended bookings. Reuse the existing combined history query so attended bookings appear once as their registered visit and pagination remains globally ordered.

Use an explicit clinical history context, guarded by clinical.read, without changing the existing appointment application permissions. Keep appointment selection separate from visit IDs. Selecting an unattended booking reads its booking event timeline; clinical records and results are loaded only for actual visits. Normalize a selected booking to its visit after attendance, including an exact selection lookup outside loaded pages.

Keep the date-only sidebar and collapsed event presentation. Booking dates use the scheduled day/time, never the booking creation time unless no schedule exists. Preserve canonical patient family reads and original patient anchors; exclude financial data from the clinical history projection.

Work: backend booking timeline/context/exact-selection tests; frontend combined pagination and selection; browser coverage for bookings, linked visits, paging, live attendance, and identity isolation. Verify the build, focused Go/auth and browser checks, then update the existing local development runtime with a verified backup so the new API is available.

## Verification

- Observed the new sidebar regression fail on the earlier bundle: expected four combined entries, received only two visits. The timeline resource-scope regression also failed before its change.
- Current frontend build succeeded (`web/.local/combined-visit-history-build`). All 24 focused Chromium/WebKit checks passed (`web/.local/combined-visit-history-verified`), covering bilingual combined rows, cancelled/future bookings, deduplication, cross-kind pagination, booking-only patients, exact selection, attendance transitions, patient isolation, collapsed event readers, and responsive layouts. Three event visibility/scope model checks also passed.
- Fresh operations/auth verification passed: `go test ./internal/operations ./internal/auth -run 'Test(AppointmentEventTimeline|PatientTimeline|VisitEventTimeline|VisitTimelineRead)' -count=1`. Formatting and diff checks passed. Independent backend/frontend integration review found no substantive issue.
- Rebuilt the local development backend into `.local/booked-visit-history-runtime/runtime/clinic-server.exe` and restarted the verified development process with the same data/backup directories. A consistent online SQLite backup passed quick_check before restart. The new booking timeline endpoint is registered and the process remains running.
- Verified the user's existing patient page now shows seven date rows including future bookings (previously four registered visits), and the selected booking's collapsed creation event loads with its timestamp and actor. No clinical records were fabricated for bookings. No commit, push, installation, or external deployment was performed.
