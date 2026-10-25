# Matching room-patient order — 2026-10-25

The later user request supersedes the earlier append-at-end ordering: the Clinical room panel must follow the Home examination-room list.

- Removed Clinical's ascending room-entry/session sort. It now preserves the server's canonical visit order, newest `created_at` first, then visit ID descending for ties.
- Reception day and visit-list queries already use that order. Added the same explicit order to dashboard room occupants, which supplies Home when reception-day permissions are unavailable.
- Kept the existing open-room filtering, selected patient, vertical scrolling, timer, badges and draft behavior.

Verification:

- The browser red check reproduced the newest room visit being appended instead of following the server's first position.
- The server red check reproduced a different dashboard order. The final server consistency check covers all three endpoints with equal creation timestamps and deliberately different room-entry times.
- Both production frontend builds passed, including an isolated output under `.local/clinical-home-room-order-20261025/isolated-dist/`.
- **26 distinct browser checks passed:** 13 Chromium and 13 WebKit, covering Arabic/English, 390/768/1440 px, server-order retention, new arrivals, re-entry, retained selection/drafts, vertical layout, badges, timer and home previews.
- **2 Go checks passed:** `TestRoomViewsShareNewestVisitOrder` and `TestFlexibleRoomAdmissionWarnsAndRetainsOtherOccupants`.
- Formatting and scoped whitespace checks passed.

Evidence: `.local/clinical-home-room-order-20261025/`. Chromium results are in `final/`; the complete WebKit rerun is in `verified-webkit-final/`. WebKit used the isolated production build after an earlier shared-dist asset disappeared during a run. Selection-dependent assertions wait for the committed patient before inspecting the timer or layout.

All verification was local, using synthetic browser fixtures and the Go HTTP/database harness. No installer or clinic-host deployment was performed.
