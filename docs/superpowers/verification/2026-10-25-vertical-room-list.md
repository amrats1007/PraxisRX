# Vertical room patient list — 2026-10-25

Ordering note: the append-at-end policy recorded below was superseded by a later request to match Home. See [the current room-order verification](2026-10-25-clinical-home-room-order.md). The vertical layout behavior remains in place.

## Delivered

- The room panel matches the actual patient-summary height on adjacent desktop columns and stacked mobile layouts. A ResizeObserver watches only the independently sized summary and updates the sibling panel height without additional React state.
- Patient cards fill the panel width and stack vertically. Wheel, touch, and keyboard scrolling use an internal vertical viewport with its scrollbar hidden. Outer patient-navigation arrows and horizontal card navigation were removed.
- Active room visits sort by the latest valid open room-session entry, ascending. New transfers and re-entries therefore appear at the end. Legacy rows without a valid active session use their recorded arrival/creation time. The resource array, backend ordering, pagination, and load-more behavior are unchanged.
- Patient selection, drafts, finish controls, timer semantics, and exclusion of closed visits retain their existing behavior.

## Verification

- A pre-change browser check reproduced unequal panel heights with a 124.36 px difference.
- Production TypeScript/Vite build, scoped Prettier checks, and diff checks passed.
- **55 distinct focused cases were validated across Chromium and WebKit:** 27 Chromium cases and 28 WebKit cases. Coverage includes Arabic/English at 390/768/1440 px, height matching before and after patient selection and resizing, vertically separated cards, no horizontal viewport overflow, hidden scrollbars, wheel scrolling without document movement, new-entry/re-entry order, retained selection/drafts, timer behavior, detail paging, finish controls, empty states, and long content.
- One WebKit Arabic mobile empty-selection check timed out before the clinical content mounted during the concurrent run. It then passed twice in isolated rechecks without changing assertions or timeouts.
- Desktop and mobile paired-panel screenshots were visually inspected. Evidence is under `.local/vertical-room-list-20261025/` in separate red, green, Chromium regression, WebKit, and startup-recheck folders.
- Independent read-only review found no actionable issue in height synchronization, scrolling accessibility, entry ordering, or preserved clinical actions.

Verification covers the local frontend build and browser fixtures. Existing server pagination above the initially fetched room page was not redesigned. No clinic-host deployment, installer build, backend/data change, or version change was performed.

## Subsequent badge wrapping request

- Room-card detail badges now render directly in a wrapping flex layout. All badges remain visible, long text wraps within its badge, and the inner badge-navigation arrows were removed. The shared reception badge pager is unchanged.
- The updated visibility check first failed against the old pager because the gender badge was hidden. After the change, the production build, scoped formatting and diff checks, and all 24 focused Chromium/WebKit cases passed. The cases cover Arabic/English wrapping, long text, no horizontal overflow, retained clinical actions, panel-height matching, internal vertical scrolling, and room-entry ordering.
- Desktop and mobile screenshots were visually inspected. Evidence is under `.local/room-badge-wrapping-20261025/`.
