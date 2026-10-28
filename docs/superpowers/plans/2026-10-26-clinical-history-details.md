# Clinical History Details Implementation Plan

**Goal:** Apply the requested Arabic/English history and detail presentation changes across clinical tabs.

**Design:** Remove the read-only copy from history headings and dialogs, retain immutable viewing, and hide the follow-up strip's type/date preview while preserving both values in details. Separate the displayed date and time into isolated segments ordered by display language. Use compact detail fields, clearer spacing and a responsive two-column follow-up layout within the existing clinic design.

**Architecture:** Keep the shared history/detail components and existing data reads. Reuse a small localized timestamp renderer for history lists, dialogs, test requests and measurement times. Preserve Cairo timezone, Latin digits and numeric date readability.

**Scope:** React/TypeScript/CSS presentation only; no API, clinical data, permissions, installer or deployment changes.

- [x] Verify existing fixtures cover all clinical tabs, completed visits and immutable details.
- [x] Add meaningful Arabic/English direction checks, including narrow screens and measurement timestamps; reproduce before fixing.
- [x] Update shared timestamp display, remove badges and follow-up preview, and refine detail layout.
- [x] Build, run focused browser/model regressions, inspect desktop/phone screenshots and check the final diff.

Execution uses the current workspace and is kept uncommitted for review.

## Follow-up: attachments and recording times

The user requested removing the attachments item from historical details except Tests and checking why all sections display the same time. Investigation found that the shared display used visit arrival; record writes already receive individual server timestamps.

- [x] Limit the historical attachments viewer to the Tests tab.
- [x] Display each section's latest saved timestamp separately from visit grouping. Use relevant measurement/intake timestamps for visit-based data and explicitly label legacy visit-time fallbacks. Retain individual revision times.
- [x] Verify server-side saved/revision timestamps and retry retention through the database and API.
- [x] Verify distinct section timestamps and attachments visibility in all clinical tabs, plus Arabic/English revision details, responsive layouts and history isolation.
