# Historical Detail Dialog Design Refresh

**Goal:** Improve the shared previous-visit details experience across every clinical tab, using the existing clinic colors and typography.

**Design calls:** A clear section icon/title, a compact timestamp, lighter content surfaces, consistent label/value hierarchy, full-width narratives, paired short fields, readable measurement cards, and contained tables. A fixed dialog heading/footer surrounds the scrolling content. Phone layouts use one column and preserve access to close controls and all content.

**Constraints:** Preserve actual timestamp selection, immutable data, historical visit isolation, keyboard focus restoration, Arabic/English flow, and test-only attachments. Do not reintroduce removed read-only or latest-recording copy. No backend, data, deployment or installer changes.

- [x] Refine shared dialog heading, body grouping, field types and table access.
- [x] Style all detail types consistently, including measurement, diagnosis, configured examination/vaccine fields, medical history, prescriptions, follow-up and tests.
- [x] Check long narratives and wide prescription tables on phones and desktops in Arabic/English; run existing all-tab/timestamp regressions.
- [x] Inspect rendered screenshots, review the diff and record scoped validation.
