# Clinical tab loading text — 2026-10-25

## Delivered

- Clinical tabs use a scoped loading-text setting. The loading sentence is omitted from intake, growth, data-lock checks, date availability, shared resource states and detail dialogs. Pagination keeps its normal button label while loading.
- The setting follows React portals and is inherited by nested resource boundaries. Other applications and the page-level loading indicator outside the tab retain their existing presentation.
- Loading counters, request classification, error rendering, retry actions and panel-height release remain unchanged. Spinner/status accessible names remain available through `aria-label`; errors retain their visible text.

## Verification

- The existing gated intake test first reproduced the reported sentence before the change.
- Existing all-tab geometry tests now sample every animation frame while each of the ten tabs loads. They assert no loading sentence inside the tab in Arabic/English at 390/1440 px, alongside stable scroll and panel-height release.
- The initial focused browser run passed 50 cases. Two detail-dialog assertions still expected the removed visible sentence; they were updated to require its absence and a named loading indicator. The targeted final run passed all 20 cases, including both updated checks and regressions for default loading presentation. Across these runs, 52 distinct Chromium/WebKit cases were validated.
- The final frontend build, formatting and scoped diff checks pass.
- Independent read-only review confirmed loading-source coverage, portal inheritance and unchanged readiness logic. Its intake accessible-name suggestion was applied only to clinical intake presentation.

Evidence is under `.local/clinical-loading-text-20261025/`. Verification uses local frontend builds and synthetic browser fixtures; no database, installer or clinic-host change was made.
