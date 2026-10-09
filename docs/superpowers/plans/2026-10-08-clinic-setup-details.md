# Clinic setup details implementation plan

> **For agentic workers:** Use the existing parallel task assignments in this chat. Each task owns the listed files and reports its regression evidence before integration.

**Goal:** Implement every clinic-setup request with compatible persisted data and consistent booking, display and printing.

**Architecture:** Extend the existing clinic/schedule JSON models with typed contacts and per-day hours. Use shared frontend editors, a shared public contact presentation helper, and normal-flow flex layout for footer placement.

**Tech Stack:** Go 1.27.1, SQLite settings JSON, React/TypeScript, Vite, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-08-clinic-setup-details.md`

## Global constraints

- Keep existing visit IDs, account permissions, clinical workflow defaults and 1.0.0 version.
- Support legacy singleton phone and global schedule hours.
- Only synthetic `.local` fixtures; rebuild x64 and x86 canonical installers.
- Do not embed external maps or create production defaults/clinic records.

## Review focus

- A weekday with no explicit hours must reject bookings when weekly hours are configured.
- Editing names/phones must not reset visit IDs or lose newline content.
- Existing clinics must open and save their legacy contact/hour values correctly.
- Multiline public/printed fields and long contact links must not overflow or collapse.
- Startup errors and long forms must place the footer correctly in both directions.

### Task 1: Persisted contacts and weekday scheduling

Files: `internal/config/domain.go`, domain tests, `internal/operations/scheduling.go`, weekly schedule HTTP tests, auth roundtrip tests and root-owned public hours projection.

- [x] Add failing validation, persisted slot/boundary and public roundtrip tests.
- [x] Add typed contact/weekly-hour models and `HoursForDay` legacy fallback.
- [x] Project only public schedule hours and verify config/operations/auth tests.

### Task 2: Shared setup/settings editors

Files: `web/src/clinic-setup-fields.tsx`, its CSS, `auth.tsx`, `settings.tsx`, component/contract rendering tests.

- [x] Observe old form failures: single-line fields, absent maps and manual visit names.
- [x] Add shared multiline, phone and weekly editors and compatible payload helpers.
- [x] Create first consultation automatically, swap vitals and clarify labels.
- [x] Verify TypeScript and focused rendering/helper tests.
- [x] Verify actual first setup/settings save and reload with synthetic rich data.

### Task 3: Contact display, print defaults and footer

Files: `web/src/clinic-presentation.tsx`, `main.tsx`, root-owned `style.css`, document renderer/print fields and regression tests.

- [x] Reproduce missing contact display, CR line collapse, missing saved print fields and short-page footer position.
- [x] Preserve multiline content, render typed safe contacts/weekly hours and optional saved print values.
- [x] Apply viewport-filling normal-flow layout without a fixed overlay.
- [x] Verify browser display/geometry and full document suite.

### Task 4: Contracts, review and final artifacts

Files: `internal/app/openapi-v1.json`, relevant browser integration tests, verification record, canonical `bin/installers` outputs.

- [x] Document the new request properties without changing existing endpoint contracts.
- [x] Independently review the combined patch and resolve findings.
- [x] Run full TypeScript/Vite, Go tests/vet for amd64/386 and all browser engines.
- [x] Validate exact installer payloads/manifests/checksums and stop temporary servers.
- [x] Record evidence and return concise Arabic results with screenshots and installer links.
