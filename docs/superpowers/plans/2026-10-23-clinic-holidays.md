# Clinic holiday controls implementation plan

> **For agentic workers:** Execute the approved design task by task, using isolated file ownership for parallel work and a fresh final review.

**Goal:** Configure clinic holidays in Administration / Hours and enforce seven independent holiday permissions across booking and attendance.

**Architecture:** Store an optional typed `schedule.holidayCalendar`; a pure Go rules engine resolves matching holidays and inherited overrides. Operational guards read the current schedule within command transactions. Shared read-only availability and a calendar field inform staff and guardians without exposing administrative settings.

**Tech Stack:** Go, SQLite, React/TypeScript, existing command/settings/lock mechanisms, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-23-clinic-holidays-design.md` (approved by the user's annotated “نفذ”).

## Global constraints

- Preserve all existing dirty work and current `PraxisRX` / `1.0.0`; no publishing, installer work or commits requested.
- Native execution authorization covers implementation now; do not request the same design approval again. Current checkout contains the authorized preceding changes, so retain it rather than creating a checkout that omits them.
- Cairo server time; saved clinic workday intervals take precedence over newly edited workday definitions for instants inside those intervals.
- Allowing an action only removes the holiday restriction. Existing authority, lock, capacity, past-date and booking-hour checks still apply.
- The earliest new booking date remains Cairo calendar today, even while the previous operating day is active; actual attendance and direct-registration holiday checks still use the selected holiday day basis.
- All denied mutations must roll back; existing appointments remain unchanged until an allowed user action.
- Go build/test caches must use untracked normal-user temporary directories, never the tracked `.cache/go-build`.

## Shared contracts

`holidayCalendar`: `{ dayBasis: "workday" | "calendar", defaults: Rules, entries: Holiday[] }`.

`Rules` maps these action keys to booleans: `directVisit`, `receptionBooking`, `attendance`, `guardianRequest`, `followupBooking`, `bookingApproval`, `reschedule`.

`Holiday`: `{ id, name, enabled, kind: "date" | "range" | "weekly", startDate?, endDate?, weekdays?: number[], annual?: boolean, customized?: boolean, overrides?: Record<Action,"inherit"|"allow"|"deny"> }`.

`internal/holidays` exports `Action`, the seven PascalCase action constants, `Actions`, `Rules`, `Calendar`, `Entry`, and `Calendar.Evaluate(day) (Result,error)`. `Result` contains `date`, `holiday`, `allowed` (Rules), and `matches` (id/name). Missing defaults deny on matching holidays; no matching holidays allow all; overlap requires every match to allow.

Operational helper contracts owned by root: `requireHolidayDay(ctx, q, action, day) error`, `requireHolidayInterval(ctx, q, action, start, end) error`, `requireHolidayNow(ctx, q, action) error`. Here `q` is the existing `queryer`, times are `time.Time`, and actions are `holidays.Action`.

Availability: `GET /{staff|guardian}/holidays/availability?from=YYYY-MM-DD&to=YYYY-MM-DD&action=<key>`, maximum 93 inclusive days. Staff route requires any relevant read/write booking/clinical/settings permission; guardian route requires existing guardian appointment authority and only accepts `guardianRequest`. Response envelope `data` contains `{action,dayBasis,workdayConfigured,today,operatingDay,days:[{date,holiday,allowed,holidayNames?,actions?}]}`. Staff gets holiday names and effective action rules; guardian gets only its requested availability. Read failures remain explicit and do not erase drafts. Existing settings events invalidate availability.

Optional `mode=timed` makes a civil date selectable if any portion allows the action. `startAt` also selects timed mode; the full interval is checked separately using the saved workday boundaries. `startAt` plus `visitType`/`priority` infers the configured duration.

Denial: HTTP 409 `clinic_holiday`, with `details: {action,day,holidayNames}` for staff and no internal names for guardians. Localized messages identify the action and date. Never classify a write by the editable source string.

## Review focus

- Mutable booking source cannot select a more permissive rule, including restoration.
- A timed interval crossing a holiday boundary is denied; an end exactly on the boundary is allowed.
- Workday definition transitions preserve saved intervals for current-day registration and timed bookings.
- Updating notes alone remains possible on an existing holiday booking; failed approval leaves its request pending.
- Opening/switching calendars, live policy changes and permission loss preserve the form draft and do not expose administrative settings to guardians.

## Tasks

### 1. Rules, settings and workday-aware guards (root)

- [x] Add failing tests for recurring dates/ranges, leap days, disabled entries, invalid input, overrides and overlap.
- [x] Implement `internal/holidays/calendar.go`; add the optional config field and strict settings validation.
- [x] Classify `holidayCalendar` under `hours` in both settings authority maps; test existing-field preservation and independent locks.
- [x] Implement transactional day/instant/interval guards and bounded availability, including saved workday transitions and localized denial details.
- [x] Run the relevant Go packages in an untracked cache and record results.

### 2. Mutation enforcement (backend worker)

- [x] Add failing integration tests for all seven actions, server-derived provenance, restore/swap, note-only edits, stale policy, rollback and confirmed-command replay.
- [x] Add explicit holiday action to server-owned reservation options; guard requests, approvals, direct visits, attendance, followup bookings, reschedules, restore and swap.
- [x] Verify both daily and timed bookings, workday/civil basis and existing-booking behavior. Keep medical followup documentation independent.

### 3. Administration editor (administration worker)

- [x] Add `hours?section=holidays`, a versioned edit-first editor, independent general rules, presets, dated/range/weekly/annual entries, enable/disable and inherited per-action overrides.
- [x] Add server-backed day preview with effective rules/overlap explanation and affected booking counts/details only with appointment read authority.
- [x] Verify create/edit/delete/cancel/save, conflict and failed-save draft preservation, unrelated schedule fields, hours locks, Arabic/English and phone layout.

### 4. Shared calendar and workflow integration (calendar worker)

- [x] Add shared localized calendar/availability components that disable past/forbidden booking days, clearly mark holidays and refresh after settings changes/reconnection.
- [x] Integrate reception/followup booking, approval, reschedule and guardian requests. Clinical followup dates show a warning while allowing documentation.
- [x] Keep existing field names, form context, safe command behavior and drafts. Booking attendance shows current holiday prohibition without hiding existing bookings.
- [x] Add focused model/browser coverage including independent actions, failed availability, policy refresh, native form submission and guardian privacy.

### 5. Integration, API and final verification (root)

- [x] Document new config/availability/error contracts in existing OpenAPI.
- [x] Stabilize production assets, run TypeScript/format/Go checks and focused browser suites.
- [x] Inspect Arabic/English desktop/mobile screenshots and review whole feature against the approved spec with a fresh reviewer.
- [x] Fix important findings with a reproducing test; record any remaining concrete limitation. Complete all authorized work without another approval gate.

Results and known unrelated test mismatches: `docs/superpowers/verification/2026-10-23-clinic-holidays.md`.
