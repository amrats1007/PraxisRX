# Clinic Holidays Design Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this presentation change and request a final independent review.

**Goal:** Make holiday configuration and saved-day preview easier to scan in Arabic and English on desktop and mobile.

**Architecture:** Keep the current React state, permission checks, form boundaries, API payloads and conflict handling. Improve the existing component markup and scoped CSS using shared administration components and tokens.

**Tech Stack:** React, TypeScript, CSS, Lucide, Playwright.

**Spec:** Design section below.

## Design

- Use a spacious editor with a separate saved-day preview alongside it on wide screens and below it on narrow screens.
- Give the editor its own heading, concise introduction and a quieter explanation of holiday restrictions.
- Group day basis and preset controls; align the seven action toggles into consistent cards.
- Make registered holiday count and Add action clear in the section heading. Present empty content as an intentional empty state.
- Give each holiday a named heading, type and enabled state, then clear fields, recurrence controls and optional overrides.
- Present preview date, holiday state, action results and affected bookings with distinct hierarchy.

## Global Constraints

- Preserve all existing field names, accessible control names and save/cancel semantics.
- Keep Add/Delete permission checks and preview booking-detail permissions unchanged.
- Keep preview outside CommandForm and use only saved data there.
- Preserve stable entry IDs, optional policy fields, version checks and conflict recovery.
- Use existing bilingual copy and theme tokens; do not alter backend or live clinic data.

## Review Focus

- Long Arabic/English titles and 320–390px screens must not overflow.
- Disabled controls, fieldset locking and create-only accounts must retain their restrictions.
- Range/weekly/annual/customized variants must retain fields and valid state transitions.
- Failed saves and conflicts must retain the draft.
- Preview must remain readable while locked and must not expose bookings to settings-only users.

## Task: Refresh the holiday page presentation

- [x] Inspect source and capture the existing Arabic desktop/mobile page.
- [x] Update `web/src/clinic-holiday-settings.tsx` presentation and accessible section structure.
- [x] Update `web/src/clinic-holiday-settings.css` with responsive layout and shared tokens.
- [x] Run formatting, build and the existing `clinic-holiday-settings.spec.ts` Chromium/WebKit suite.
- [x] Inspect bilingual light/dark desktop/mobile screenshots and obtain an independent review.

No new behavioral tests are needed for this presentation-only change; existing tests cover the state and permission boundaries above. No commit, runtime restart or deployment is part of this request.

## Verification

- Production build, Prettier and scoped diff checks passed.
- Existing holiday suite passed 24 cases across Chromium and WebKit.
- Extended the existing English responsive case to 320px; both browser reruns passed. Arabic retains 390px coverage.
- After reducing nested toggle padding on phones, rebuilt and reran all four bilingual desktop/mobile cases successfully.
- Reviewed Arabic/English desktop and mobile screenshots in light/dark themes; no overflow observed.
- Independent review found no permission, save-state, accessibility or layout defects.
- Review images are available in `.local/clinic-holidays-design-2026-11-02/`.
