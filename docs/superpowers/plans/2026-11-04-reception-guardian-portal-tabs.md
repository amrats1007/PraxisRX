# Reception Guardian Portal Tabs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Organize reception's Guardian portal into four focused, bilingual tabs.

**Architecture:** Extend the existing `ReceptionGuardianPortal` component with accessible tab navigation and four persistent panels. Reuse the current search state and data in the linking and recovery panels, and style the tabs with the existing application tokens.

**Tech Stack:** React, TypeScript, CSS, Vite.

**Spec:** `docs/superpowers/specs/2026-11-04-reception-guardian-portal-tabs-design.md`

## Global Constraints

- Preserve current guardian workflow behavior, API requests, and permission checks.
- Keep inactive panels mounted so switching tabs preserves form and credential state.
- Support Arabic and English and avoid horizontal page overflow on narrow screens.
- Do not add or run tests in this task.

## Review Focus

- Arabic right-to-left tab order and keyboard navigation — inspect arrow, Home, and End handling against the existing patient-file tab pattern.
- English labels and tab order — confirm all four function labels remain clear and keyboard navigation follows the existing LTR pattern.
- Limited permissions — confirm recovery and account creation tabs use existing gates and linking retains its current disabled explanation.
- State across tab switches — confirm panels stay mounted and only inactive panels are hidden.
- Narrow layouts — confirm the tab row wraps and hidden panels do not create page overflow.

---

### Task 1: Add accessible function tabs to the reception Guardian portal

**Files:**
- Modify: `web/src/reception-guardian-portal.tsx`
- Modify: `web/src/reception-guardian-portal.css`

**Interfaces:**
- Consumes: Existing `allowed`, `canCreate`, `canRecover`, guardian search state/resource, and four existing workflow components.
- Produces: An access-filtered tab list using IDs `bindings`, `requests`, `recovery`, and `create`; matching persistent panels for available workflows; bilingual labels; and tab switching that preserves existing child state.

- [x] **Step 1: Replace the two-column all-sections layout with the four-tab structure**

  - Default to `bindings`.
  - Label the tabs in Arabic and English: guardian linking, child requests, access recovery, and account creation.
  - Keep each available panel mounted with `hidden` on inactive panels and ensure the portal CSS explicitly hides those panels. Do not render panels for workflows whose existing permission checks hide them.
  - Keep guardian lookup visible in the linking and recovery panels, backed by the same controlled search value, debounced query, and paginated `guardians` resource.
  - Preserve the current access conditions: the page-level access guard, the binding explanation when creation is unavailable, and the existing `canRecover` / `canCreate` gates.
  - Add `role="tablist"`, `role="tab"`, `role="tabpanel"`, `aria-selected`, `aria-controls`, `aria-labelledby`, roving `tabIndex`, and arrow/Home/End navigation following the existing `patient-file-tabs.tsx` pattern.

- [x] **Step 2: Style the tab row and panels**

  - Add a wrapping tab row with selected-state styling using existing theme tokens, matching the notification-settings tab style.
  - Keep the panel and tab children `min-width: 0` so translated labels and workflow fields remain within the viewport.

- [x] **Step 3: Verify the implementation without running tests**

  Run from `web`: `npm run build`

  Expected: application catalog validation, TypeScript compilation, and the Vite production build complete successfully.

  Then run from the repository root: `git diff --check`

  Expected: no whitespace errors. Review the changed component and stylesheet for the five Review Focus items above.
