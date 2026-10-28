# Previous Visit Detail Layout Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans inline; one scoped independent review at the end.

**Goal:** Reorder and pair previous-visit details, promote wrapped values, show true booking creation time and use automatic closure as a missing in-room exit endpoint.

**Architecture:** Add bookingCreatedAt to the existing joined visit-history read. Share one pure effective-room-exit helper between duration and display. Extract responsive detail-row packing into a focused component that measures values at their candidate half-row width, so spanning does not oscillate. Keep the current table/headers and field permissions.

**Tech Stack:** Existing Go/SQLite, React/TypeScript, ResizeObserver and Playwright.

**Spec:** `docs/superpowers/specs/2026-10-27-previous-visit-detail-layout.md`.

## Global Constraints

- Preserve previous workspace changes and stored history; no schema/version/installer changes.
- Exact labels include «وقت الانتظار», «وقت الكشف», «وقت الحجز», «ملاحظة للطبيب».
- Explicit registrationOrigin is authoritative; appointmentId alone does not mean booked.
- Actual recorded room exits win; only valid closure timestamps terminate missing closed/in-room sessions.
- No new access grants or pagination changes; retain zero/false measurements and hidden scrollbars.

## Review Focus

- Multiple room entries exclude time outside the room; closure freezes only the open session.
- Booking creation, appointment schedule and attendance are three distinct timestamps.
- Wrapped-value packing must settle on resizing/fonts/content changes, without duplicates or observer loops.
- Multiline complaint/notes span while short notes pair; duration labels share a row.
- Narrow panels, missing fields, live durations, dates and permission-limited readers retain semantics.

### Task 1: Data and time contracts

- [x] Add failing booking-creation read and closed-session duration cases.
- [x] Expose bookingCreatedAt from appointment.created_at for explicit booking origins.
- [x] Add the effective exit helper; verify current automatic closure persisted/API equality.
- [x] Run focused Go and duration tests, preserving invalid/reversed/date and access cases.

### Task 2: Responsive table details

- [x] Add bilingual browser cases for paired duration rows, booking time, closure exits, short/multiline/wrapped values and resize stability.
- [x] Extract measured detail-row packing; reorder operational fields and share packing with measurements.
- [x] Run focused layout, history and measurement regressions at desktop/mobile widths.

### Task 3: Verify and deliver

- [x] Build, review exact scoped changes independently, and fix actionable findings.
- [x] Verify served source/API integration; if the active development executable needs refresh, use the existing guarded snapshot/preflight/retention workflow.
- [x] Record tests and limits in a verification note.

## Initial findings

`closeWorkday` already updates room_sessions.exited_at and visit_lifecycle.closed_at to the same saved boundary. No change to workday closure is planned unless tests reveal a gap. The history query already joins appointments, so the creation timestamp adds no per-visit requests.
