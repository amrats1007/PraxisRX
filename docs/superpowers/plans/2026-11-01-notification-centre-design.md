# Notification centre refinement

**Goal:** Improve the existing Arabic/English bell panel using the application's theme and existing notification API.

**Design:** A compact heading and unread badge, persistent read-all toolbar, date-grouped cards with event icons and readable timestamps, distinct unread/read states, compact individually labelled read controls, and a separate pagination footer. Only the list scrolls. Mobile uses the available width below the system header; desktop stays anchored to the bell. Preserve notification delivery, authorization, unread totals, and cursor pagination.

- [x] Add focused browser coverage for both languages, themes, and mobile/desktop; verify reading, overflow, keyboard closure, pagination, empty/offline/error states.
- [x] Implement the panel and scoped styles; remove superseded panel rules from shared CSS.
- [x] Build, run notification model/delivery/browser coverage, inspect screenshots, and review the scoped diff.

No backend or live notification changes are required. All mutation checks use synthetic fixtures.

## Verification

- Initial RED case confirmed the old panel lacked dialog focus/interaction behavior; the first Arabic mobile layout/read case passed after implementation.
- Inspected Arabic light/dark mobile and English desktop screenshots. Titles wrap, only the list scrolls, and header/actions/pagination fit the viewport.
- Independent review identified a body-portaled tooltip focus issue. A new test reproduced it before the fix. The outside handler now recognizes tooltips owned through an in-panel control's `aria-describedby`; focused re-review found the issue resolved without new findings.
- Final production build passed to `.local/notification-centre-design/final-build`. Scoped formatting, action audit, and diff whitespace checks passed.
- First 46-case run passed 45; one WebKit fixture timed out during initial feed loading at its five-second bootstrap wait. The fixture now allows 15 seconds for initial readiness. Final run: **50 passed** on Chromium and WebKit, including bilingual tooltip keyboard/pointer coverage, all eight language/theme/viewport combinations, feed revocation, empty/offline/error states, cursor paging, read-all, individual reading, and existing sound/popup delivery behavior.
- Final screenshots are under `.local/notification-centre-design/final-regression`; previews: `.local/notification-centre-design/preview-ar.png` and `preview-ar-dark.png`.
- No backend, installer, deployment, live read-status, or clinical data changes. Unrelated working-tree changes were preserved.
