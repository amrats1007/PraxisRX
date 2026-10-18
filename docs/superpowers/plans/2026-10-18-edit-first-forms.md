# Edit-first Forms Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan inline, task by task.

**Goal:** Require an explicit Edit action before changing saved information across PraxisRX, including independently saved clinic sections.

**Architecture:** Add explicit edit-state lifecycle to the existing shared form components. Classify callers by whether they edit persisted data or create new data; retain permission, concurrency and draft safeguards at each boundary. Avoid blanket DOM mutation or global disabling of navigation/search.

**Tech Stack:** React 19, TypeScript, native fieldsets, Playwright, existing Go APIs.

**Spec:** docs/superpowers/specs/2026-10-18-edit-first-forms-design.md

## Global Constraints

- Preserve version 1.0.0, authorization, command idempotency and optimistic versions.
- Clinic identity, contact and services continue saving separately.
- Errors and unresolved commands preserve meaningful drafts.
- New-data forms remain immediately editable, as explicitly confirmed by the user.

## Review Focus

- Controlled nested widgets must remain disabled along with text fields.
- Portaled reception save buttons must honor the same edit state.
- Edit authorization must not carry across patients/accounts/sections.
- Save failure must not reset input or make its retry impossible.
- No disabled-field FormData submission may clear persisted data.

## Tasks

- [x] Add and test shared edit-state lifecycle and CommandForm controls.
- [x] Apply it to all persisted administration settings, starting with independent clinic sections.
- [x] Apply it to saved patient, guardian, history, record and account editors.
- [x] Add the same lifecycle to PreparationForm and persisted reception editors, preserving retry/version guards and portaled buttons.
- [x] Audit remaining manual forms and reconcile new-data policy with the user's answer.
- [x] Run builds, focused behavioral tests, cross-browser visuals and an isolated live clinic-section save; verify current development delivery.

## Execution rulings and evidence

- Scope confirmed by the user: saved data only. New patient, booking, visit, result and message creation remain immediately editable.
- Persisted settings use explicit edit state; a genuinely empty clinic configuration remains a new-data form. Clinic section whitelists and independent requests remain unchanged.
- Payment allocation, ledger adjustments, refunds, stock movements, approvals, cancellation/room confirmations, searches, authentication and recovery inputs record new operations rather than replacing saved field values. They keep their existing direct entry and safeguards.
- Saved editors use native disabled fieldsets plus submission guards. Controls in submit hints and portaled reception actions are covered. Edit state is scoped to record, section and access revision; failed saves keep it open, successful saves relock it.
- Initial browser test reproduced enabled saved fields before implementation. Shared lifecycle, settings preservation and reception retry tests then verified the intended behavior. Test selectors were narrowed to the relevant editor so adjacent new-operation forms are not incorrectly expected to lock.
- An isolated live server and newly created synthetic database accepted four real clinic writes (new identity, edited identity, contact and services), each HTTP 200. Locked submission produced no write; independent sections and relocking were verified. Evidence: `.local/edit-first-20261018/live-0fcddb25-dfcd-4fae-85f3-79eeb343f2f5/results.json`.
- Fresh read-only review of shared forms, callers and manual forms found no actionable regression. The follow-up clinical lifecycle review was also completed, including the authoritative-version correction below.

- Follow-up lifecycle coverage: a newly saved longitudinal-history draft becomes a saved editor immediately; later edits update that exact draft. Review identified a newer-authoritative-version edge, reproduced by a failing test and fixed by preferring a same-ID current record with a newer/equal version. The record scope and signature version follow the effective saved record.
- Final targeted rerun: 12/12 cases passed across Chromium, Firefox and WebKit, covering the clinical first-save/new-version lifecycle plus Arabic/English reception editor routing. Booking draft edit coverage passed 3/3 across the same engines.
- Formatting check passed for every source/test file touched by this edit-first change. Current Vite source endpoints for shared forms, settings and registration all returned HTTP 200 with the edit gate present.

- Final production build passed (`tsc -b && vite build`, version 1.0.0). The final additional clinical regression run passed 5/5 cases, covering patient switching, retained drafts, room-event context and read/write permissions. No installer was rebuilt and no development patient data was changed.
- Cross-browser batch: 158/162 cases passed in the initial run; four Chromium/Firefox cases used an ambiguous whole-dialog Edit selector where two independently editable forms were present. The selector was scoped to its own form/footer; the final 12/12 rerun includes all six language/browser variants of that case plus six profile lifecycle variants. No production issue remains from those selector failures.
