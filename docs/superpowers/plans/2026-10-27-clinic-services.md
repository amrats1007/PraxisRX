# Clinic Services Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the clinic's existing service collection clearer and easier to maintain.

**Architecture:** Add a focused controlled collection editor and scoped stylesheet, reuse AdministrationSection/Summary/Status and the existing CommandForm, and replace only the Services branch of SettingEditor. Preserve the existing payload and permission contracts.

**Tech Stack:** React, TypeScript, existing CSS tokens, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-27-clinic-services-design.md`.

## Global Constraints

- Preserve all current uncommitted work in this shared development workspace; user authorized direct execution and delegated implementation choices.
- No backend/schema/version/dependency/installer change and no real clinic writes.
- New services omit generated UI IDs; existing service IDs and extension metadata remain intact.
- Existing Edit/Save/Cancel, optimistic versions, application/resource locks and create/edit/delete permissions remain authoritative.

## Review Focus

- Empty collection: descriptive empty state, first addition focused and editable.
- Persisted IDs and extension fields: preserved while adding, toggling visibility or removing another draft row.
- Partial permission grants: create-only cannot edit/delete stored rows; edit-only cannot add/delete stored rows.
- Saved/closed views: controls cannot mutate until permitted, and changes stay local before Save.
- Long bilingual names and narrow screens: no document overflow; correct input direction and stable drafts.

### Task 1: Develop and integrate the services editor

**Files:** Create `web/src/clinic-services-settings.tsx` and `web/src/clinic-services-settings.css`; modify the Services branch of `web/src/settings.tsx`; extend `web/tests/administration-settings-preservation.spec.ts`.

**Interfaces:** `ClinicServicesSettings({ services: Row[], existingServices: Row[], onChange: (services: Row[]) => void })` consumes current drafts and authoritative stored services, and returns updated plain service records through onChange. The parent retains the existing versioned services-only save.

- [x] Add focused behavioral tests for empty/add/focus/visibility/save metadata, permission boundaries, locked views and narrow bilingual layouts. Update the old generic Add label expectation to the descriptive Add service label.
- [x] Run the new focused test against the current production build; expect failure on the new empty-state/Add service contract.
- [x] Implement the dedicated editor and scoped responsive CSS; replace the generic service rows without modifying other setting editors.
- [x] Build the current frontend to a task-local directory and run the focused plus relevant preservation, application navigation and layout suites; expect all selected scenarios to pass.
- [x] Inspect desktop/mobile screenshots in Arabic/English and light/dark, review the final diff and request a fresh focused reviewer as required by the execution skill.
- [x] Record final verification and decisions. Keep changes reviewable in the shared workspace without staging unrelated work.
