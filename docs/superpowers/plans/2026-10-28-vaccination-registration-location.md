# Vaccination Registration Location Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for inline implementation.

**Goal:** Register scheduled vaccinations with an explicit clinic/outside location.

**Architecture:** Extend canonical schedule normalization and use existing administration/history record kinds. Keep the dialog and drafts scoped to the selected dose.

**Tech Stack:** Go, React, TypeScript, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-28-vaccination-registration-location.md`

## Global Constraints

- Preserve existing saved data and unrelated working changes.
- Clinic product and lot remain required; outside records carry no invented administration date.
- No dependency or schema change.

## Review Focus

- Invalid location/mode combinations must be rejected.
- Outside records and clinic records must share duplicate protection.
- Switching location or closing/reopening must preserve clinic drafts.
- Hidden clinic drafts must not enter an outside record.
- Existing administration requests, revisions, schedule conflicts and access guards must remain valid.

## Task 1: Registration persistence

**Files:** `internal/clinic/vaccination_schedule.go`, `vaccination_encounter.go`, `service.go`, and `vaccination_schedule_confirmation_test.go`.

- [x] Add and run failing API cases for outside registration and invalid location/mode combinations.
- [x] Normalize location and conditional canonical fields; share duplicate checks for scheduled history records while retaining clinic administration timestamps.
- [x] Run focused registration and existing vaccination tests.

## Task 2: Dialog and presentation

**Files:** `web/src/vaccination-schedule-encounter.tsx`, `vaccination.css`, `vaccination-print.ts`, and `web/tests/vaccination-settings.spec.ts`.

- [x] Run failing bilingual registration cases against the existing build.
- [x] Rename actions/dialog, add required location radios, conditional clinic fields and dose-specific draft restoration.
- [x] Include the saved location in record details and schedule printing.
- [x] Build and run focused Chromium/WebKit cases for registration, drafts, failures, conflicts, printing and mobile layout; inspect screenshots.
