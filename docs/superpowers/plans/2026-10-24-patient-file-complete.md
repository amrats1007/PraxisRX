# Complete Patient File Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task by task. User approved the design and requested execution in this chat.

**Goal:** Implement the approved vertical patient file with complete visit and section history, alongside the requested identity and shell fixes.

**Architecture:** Reuse existing authorized visit, appointment, clinical record, result, attachment and finance readers. Extend the shared clinical history viewer to support all visits without changing doctor-workspace filtering. Keep patient file content read only.

**Tech Stack:** Go, SQLite, React, TypeScript, CSS, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-24-patient-file-complete-design.md` (approved by user).

## Global Constraints

- Arabic first, RTL and English, light and dark; version remains 1.0.0.
- Preserve existing authorization and application access boundaries.
- No clinical editors in patient file. Display saved data from open and closed visits.
- New order: details, visits/bookings, visit details, doctor clinical sections, fees. Remove results/attachments tab.

## Review Focus

- Switch patient: discard previous patient visit selection and fetch only current patient.
- Multi-page history: load older visits, records and bookings without dropping or duplicating entries.
- Appointment with linked visit: show once while retaining appointment date and lifecycle.
- Restricted actor: no unauthorized clinical, registry or finance requests.
- Old data: show unlinked saved records with their actual dates, never assign them to guessed visits.

### Task 1: Identity and shell

**Files:** operations national-ID validation/registry/tests, core messages, main/header/profile and tests.

- [x] Reproduce duplicate bypass and profile/header defects with meaningful behavior tests.
- [x] Enforce unique national ID inside serialized command transactions, restore header controls, and use workspace marker to leave profile.
- [x] Run backend and shell/profile checks and independent review.

### Task 2: Vertical file navigation and patient identity

**Files:** `web/src/patient-file.tsx`, `patient-file-sections.tsx`, `patient-file-design.css`, `web/tests/patient-file.spec.ts`.

- [x] Adapt patient-file tests for required tab labels, order, keyboard navigation and patient isolation.
- [x] Add grouped vertical tabs and clear patient identity, responsive layout and improved demographics.
- [x] Verify registry-only and clinical-only actors retain their scope.

### Task 3: Visits and full visit details

**Files:** `web/src/patient-file-sections.tsx`, `patient-file-visits.tsx`, new `patient-file-visit-details.tsx`, tests.

- [x] Cover direct visits, bookings, linked appointments, closed visits and history pagination.
- [x] Combine visit and booking rows using visit/appointment IDs; retain pagination and authorized requests.
- [x] Render selected visit metadata, saved observations, all records, test orders, external results and associated attachments.

### Task 4: All clinical section histories and fees

**Files:** `web/src/clinical-tab-history.tsx`, `patient-file-clinical.tsx`, `patient-file.tsx`, `patient-file-design.css`, `patient-file-sections.tsx`.

- [x] Add an opt-in all-visits mode to existing history reader, preserving current doctor-workspace behavior.
- [x] Wire all doctor tab names/order after visit details and display open/closed visit labels and section details.
- [x] Restyle fees indicators, charges and receipts, preserving exact money and permission handling.

### Task 5: Verification

- [x] Production build, format and diff checks; Go tests for affected packages and application integration.
- [x] Patient-file, clinical history and header/profile Playwright suites; Arabic/English and mobile/dark screenshots.
- [x] Independent review and fix material findings; report local verification boundaries accurately.

## Execution notes

The existing visit-details component was extended instead of creating a second detail viewer. Final local checks and all resolved intermediate failures are recorded in `docs/superpowers/verification/2026-10-24-patient-file-complete.md`. Work remains in the requested checkout; no publishing or installer work was requested.
