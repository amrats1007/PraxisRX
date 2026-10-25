# Single clinic visit cutoff implementation plan

> Execute inline using the existing Go/SQLite and React/TypeScript architecture and test-driven development.

## Goal and design

Replace the workday start/end inputs with one Cairo closure time and same-day/next-day choice. A booking dated 2026-10-26 with a next-day 06:00 cutoff admits attendance through 2026-10-27 05:59:59; at 06:00 all open waiting, in-room, post-consultation and cancelled visits close independently of their last status. History remains editable under existing permissions.

Use `workday: {closesAt, closesNextDay}` for new writes. Continue reading legacy definitions without silently changing their saved closing instant. Follow-up correction on 2026-10-24: a canonical cutoff edit now applies to the current open date immediately; an already elapsed new cutoff closes it at the save/reconciliation instant. Previously closed dates remain fixed. See [current cutoff correction](2026-10-24-current-visit-cutoff-fix.md). Booking hours, fees, quotas, access rules, and product version stay intact.

Canonical intervals end at the selected date/time. For a next-day cutoff, the interval for D ends at D+1/time; for same-day it ends at D/time. Date D+1 cannot be attended before its calendar date even when its interval starts the evening before. Keep all interval computations in Cairo civil time, including DST. Preserve restart catch-up and idempotent events.

## Approach

Extend the shared workday calculator and existing persisted lifecycle engine rather than creating a second scheduler. A display-only change would retain the wrong deadline and is insufficient. Keep the old definition readable so saved workdays and existing tests remain compatible; no destructive migration is needed.

## Tasks

- [x] Add failing calculator, configuration, lifecycle and attendance tests for next-day 06:00, same-day cutoff, exact boundary, legacy transition, and downtime.
- [x] Implement canonical cutoff calculations, shared lifecycle/holiday transition handling and attendance date guards.
- [x] Update existing UI tests to one time input and one day selector, retain save/version/conflict/permission behavior, and add legacy-read compatibility.
- [x] Replace the workday UI fields and explanation; preserve schedule siblings and active-boundary explanation.
- [x] Run affected Go packages, frontend build, and focused Chromium/WebKit workday/attendance tests; review diff and record evidence.

## Review focus

Exact deadline rejects fresh old-day attendance; identical-key replay remains idempotent. Same-day cutoff cannot admit tomorrow early. Four statuses and room-session end times survive closure. Cutoff changes retain the active deadline and work after restart. Cairo DST, blank/invalid clock values, and legacy schedule preservation are tested.

## Scope

Work stays in the user's current checkout with its existing UI changes preserved. The local development server was rebuilt and restarted on its existing data after verification and a consistent snapshot. Runtime settings and protected data were retained. No installers, version, commits or remote publication were changed.
