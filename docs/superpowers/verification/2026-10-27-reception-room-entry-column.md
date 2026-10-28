# Separate room-entry column in reception

The ledger presentation of the waiting/visit list now places **Room entry time / وقت دخول الغرفة** directly after Registration / arrival time. Entry time appears once in its own cell, with the recorded Cairo date and time. Missing or invalid entry values show a dash. On mobile, the entry field uses its own full-width labeled row. Compact badge strips retain their existing presentation and order; exit and cancellation badges retain their existing placement.

The event-time badge accepts an explicit entry presentation and can exclude entry from its ordinary status-selected presentation. The existing queue ledger builds the extra column without changing saved column preferences, commands, or actions.

The reception query previously omitted `roomEnteredAt` for every status except `in_room`. It now returns the latest recorded entry after leaving the room as well. Current `in_room` rows still select their active session. Exit and cancellation projection rules are unchanged. The query does not infer entry from attendance or mutate session/visit history.

## Verification

- Browser regression first failed on the missing column. Backend regression first failed on the omitted historical entry.
- `npm run build`, Prettier, Go build, and scoped whitespace checks passed.
- **12 browser cases passed** across Chromium/WebKit, Arabic/English, compact/ledger, and 390/1440px. Checks include independent adjacent columns, exact recorded timestamps, no duplicated entry in the registration cell, historical entry, missing/invalid values, unchanged compact/booking events, no writes, and no viewport overflow.
- Focused operations tests passed: `go test ./internal/operations -run 'TestReception(EventTimes|RoomEntry|Day)|TestCancelledBookingTime' -count=1`. These cover latest/current-session selection, entry after exit, and absence without a recorded session.
- Reviewed the Arabic desktop ledger screenshot.
- Refreshed only the initialized loopback development backend after a consistent backup and clone preflight. New process: **18380**. The verification compared 82 protected tables and existing schema, confirmed runtime-key retention, SQLite integrity `ok`, and zero foreign-key errors. Existing patients, visits, accounts, and settings were retained.
- The running backend serves JS/CSS assets containing the room-entry column, each with HTTP 200. Setup remains initialized in development mode.

Evidence: `.local/reception-room-entry-column-20261027/` contains frozen UI assets, pre-change source copies, test/build logs, backup snapshots, guarded activation/rollback scripts, and retention reports. Browser artifacts: `web/test-results/reception-room-entry-column/`.

No clinic records were rewritten. Installers and version 1.0.0 were unchanged. Browser behavior uses fixtures; backend tests exercise synthetic databases, while local startup retention was checked against the active development data.
