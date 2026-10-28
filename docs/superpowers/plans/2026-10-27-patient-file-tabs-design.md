# Patient File Tabs Design Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans inline, with one scoped independent review at the end.

**Goal:** Improve information hierarchy, visit browsing and fee readability in the three requested Patient files tabs.

**Architecture:** Enrich existing tab markup and add scoped CSS after the current file stylesheet. Introduce a small responsive ledger component that reuses Rows on desktop and renders a single labeled card list on phones. Filter the existing combined visit/booking rows without changing their source queries or deduplication.

**Tech Stack:** Existing React/TypeScript/CSS, native matchMedia through useSyncExternalStore, production-build Playwright fixtures.

**Spec:** `docs/superpowers/specs/2026-10-27-patient-file-tabs-design.md`.

## Global Constraints

- Preserve exact saved values, financial summary/adjustment semantics, role gates and lazy API reads.
- Preserve original patient/visit anchors and all previously authorized UI changes.
- Support Arabic/English, mobile/desktop, dark theme, long mixed text and keyboard access.
- No clinic-data writes, new financial commands, backend restart or release changes.

## Review Focus

- Loaded counts must not masquerade as historical totals.
- Booking-only accounts must not query visits; finance-only access must not query clinical data.
- Responsive changes must retain every amount/reference once, including adjusted zero and unknown allocations.
- Visit filters must retain linked bookings, pagination access and the original Visit details action.
- Phone/ID/date direction, multiline contacts and narrow phone layouts must remain readable.

### Task 1: Specify and verify the baseline

**Files:** `web/tests/patient-file.spec.ts`; snapshots under `.local/patient-file-tabs-design-20261027/`.

- [x] Extend the existing combined visits check for filters and detail navigation.
- [x] Extend adjusted-fee and responsive-tab checks for single mobile ledgers, exact amounts, identity direction and contact counts.
- [x] Observe the missing filter in the baseline before changing production code.

### Task 2: Implement the three scoped tab improvements

**Files:** `web/src/patient-file-sections.tsx`, `web/src/patient-file-timeline.tsx`, new `web/src/patient-file-ledger.tsx`, new `web/src/patient-file-tabs-design.css`, `web/src/patient-file.tsx`.

- [x] Improve identity/contact field hierarchy with stable data keys and numeric direction.
- [x] Add loaded-record filters and clearer timeline cards using the existing schedules and callback.
- [x] Introduce a single responsive ledger representation; improve summary cards and monetary/date presentation.
- [x] Scope responsive/theme styling to the requested tabs and build the final frontend.

### Task 3: Verify and deliver

**Files:** `docs/superpowers/verification/2026-10-27-patient-file-tabs-design.md`.

- [x] Run focused browser scenarios for the three tabs, linked/direct visits, adjusted amounts and role/lazy-read behavior.
- [x] Inspect desktop/phone light/dark screenshots, resize behavior and overflow.
- [x] Complete independent scoped review, formatting/diff checks and served-source verification; record exact limits.

## Rulings

Implement in the existing dirty workspace with targeted source/build snapshots so the earlier authorized work remains present. Routine design choices are delegated in the current session. Keep the distinct Visit details and Medical data tabs outside this redesign.

Use the active-filter result for the Currently displayed count. Independent review identified that the initial count used all loaded rows; a new assertion reproduced 3 instead of 1 before the fix, and the final filter checks pass.

Use Date-only fixed time with native timers in the responsive screenshot scenarios. An earlier WebKit run stalled during the existing Visit details tab click under clock.install. Other scenarios retain their existing clock installation; all final browser batches passed after this scoped fixture adjustment.
