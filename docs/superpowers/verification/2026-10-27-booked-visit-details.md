# Booked visit details

Booked visits in the patient-file Visits tab now use the same table layout and responsive field packing as registered visits, through `VisitDetailBody`. The table displays the available visit type, booking status, priority, configured registration source, saved payment method, visit fee, creation time, schedule and booking position, arrival time, complaint, organizational notes, doctor note and cancellation reason.

Daily bookings retain their civil date and position without showing their synthetic timed interval. Legacy timed bookings display their actual start/end timestamps. Missing values remain omitted and a saved zero fee remains visible. Existing booking summary metadata, linked-booking deduplication, filters, pagination, live refresh and original identifiers are preserved. The table uses the existing authorized appointment response; it adds no API requests, writes or permission changes.

Verification:

- The updated Arabic desktop regression failed before implementation because booked visits had no details table.
- `npm run build`, scoped Prettier checks and `git diff --check` passed, with the existing bundle-size and line-ending advisories.
- 33 focused Playwright cases passed across Chromium, Firefox and WebKit, including Arabic/English desktop and phone layouts, registered-visit regressions, daily/timed bookings, cancellation details, zero fees, long notes, scheduling-only access, missing fields, linked-booking deduplication and live updates. Fixtures verified no writes and no additional clinical reads for scheduling-only users.
- Inspected the final Arabic desktop and phone booking-card screenshots. Synthetic evidence is under `.local/verification/booked-visit-details/`.

No live patient data, backend service, installer, application version, commit or remote branch was changed.

## Follow-up: remove the visit-card summary

The user requested deleting the summary above the table. Registered and booked visit cards now show their details table directly; registered visits retain the Visit details action. The linked booking schedule and status were moved into the registered visit's table. Booking dates and positions remain available in the booked visit's table, including existing live-update and schedule metadata. The card grid has one column, with no unused icon/header space.

The updated summary-absence regression failed before implementation. The final build, formatting checks and all 33 focused browser cases passed again across Chromium, Firefox and WebKit. Arabic desktop and phone screenshots were inspected under `.local/verification/visit-summary-removed/final/`.
