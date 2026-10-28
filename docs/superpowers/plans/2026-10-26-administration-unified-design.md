# Administration Unified Design Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Improve every current administration application through a common visual and interaction system (44 at the starting audit; 43 after the concurrent standalone-allergens retirement).

**Architecture:** Keep the existing application registry, route/access boundaries and business logic. Add a React administration design context, reusable content components and scoped styles, then migrate specialized bodies to those patterns. Context also reaches dialogs and form action portals.

**Tech Stack:** React 19, TypeScript, existing CSS tokens, Lucide, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-26-administration-unified-design.md`

## Global Constraints

- Preserve the current application registry, existing child sections, permissions, locks, payloads and saved-setting ownership; retain the independently retired allergen route's existing retirement.
- Preserve current Arabic/English, RTL/LTR, light/dark themes and native paper preview geometry.
- Use existing spacing, typography, radii and colors; scope all presentation changes to administration.
- Preserve pre-existing working-tree changes; no commit, push, installer, account or clinic-data operation.
- User has approved implementation across all apps; proceed without further design/execution confirmation.

## Review Focus

- Portaled dialogs/actions retain administration styling without affecting clinical screens.
- Narrow content/long bilingual names and wide tables remain inside their content region.
- Shared setting keys and vitals sections retain draft/version/hidden fields.
- Read-only, closed, offline and granular create/edit/delete permissions retain their existing behavior.
- Specialist content (paper preview, growth references, financial minor units, inventory adjustments, secrets) retains its existing semantics.

## Task 1: Shared system and shell

**Files:** Create `web/src/administration-design.tsx`, `web/src/administration-design.css`; modify `administration-application.tsx`, `administration-home.tsx`, `ui.tsx`, `modal.tsx`; test administration applications/headings/access.

**Interfaces:** Export `AdministrationDesignScope({children})`, `useAdministrationDesign(): boolean`, `AdministrationToolbar({children,className?})`, `AdministrationSummary({children,className?})`, `AdministrationEditorLayout({navigation,children,className?})`, `AdministrationSection({title,description?,actions?,children,className?})`, `AdministrationStatus({children,tone?})` where children/title/description/actions are ReactNode and tone is `neutral|success|warning|danger`.

- [x] Snapshot starting files and record the pre-existing worktree state.
- [x] Add the context and presentational primitives. Apply common card/table/form/modal classes only within context; use shared tokens and responsive logical properties.
- [x] Improve directory and section cards consistently, preserving navigation semantics.
- [x] Verify headings/navigation/access and inspect representative desktop/mobile screenshots.

## Task 2: Clinical catalogs

**Files:** `clinical-master.tsx`, `medication-settings.tsx/.css`, `vitals-settings.tsx/.css`, `examination-settings.tsx/.css`, `vaccination-settings.tsx`, `growth-standards-settings.tsx/.css`; new focused catalog CSS if needed.

**Consumes:** Task 1 components above. Root owns shared files; this task owns only clinical catalog files.

- [x] Use shared editor layout/summary/toolbar/section/status components where appropriate; normalize list/selection/editor anatomy without changing specialized fields.
- [x] Improve diagnoses/allergens/investigations from undifferentiated rows to searchable, identifiable collection cards while preserving one-form validation and all entries in the save payload.
- [x] Preserve vitals shared draft, catalog/item locks, field partitions, ordering and unknown fields. Do not change growth behavior.
- [x] Verify existing catalog, settings-preservation and narrow-layout tests; capture representative screenshots.

## Task 3: Operations, reports and system

**Files:** `finance.tsx`, `communication.tsx` (Reports only), `print-template-settings.tsx/.css`, `system-health.tsx/.css`; create `administration-operations.css` if needed. Root owns backup and shared files.

**Consumes:** Task 1 primitives. Preserve any non-administration consumers by conditional composition/context.

- [x] Add common toolbars, table/form groups and status/summary components.
- [x] Fix unused single-form inventory grid tracks and report result layout; preserve report auto-fetch/export, resource isolation and units.
- [x] Align print/health chrome with common tokens without touching paper rendering or health semantics.
- [x] Verify operational, print, health, headings and selection/overflow regressions.

## Task 4: Clinic, access, workflow and backups

**Files:** `settings.tsx`, `account-access.tsx`, `access-roles.tsx`, `clinic-workday-settings.tsx`, `clinic-holiday-settings.tsx`, `registration-sources-settings.tsx`, `notification-settings.tsx/.css`; root coordinates with Task 1.

- [x] Use common toolbar/section/summary/status components and meaningful field grouping across all remaining applications and child sections.
- [x] Normalize repeated collection row surfaces and state/action placement; retain form associations and all permission/version checks.
- [x] Preserve cloud secret handling and recovery/backup commands without executing them.
- [x] Verify settings-preservation, accounts/access, notifications, workday/holiday/capacity and backup behavior.

## Task 5: Exhaustive verification and review

**Files:** Extend `web/tests/administration-applications.spec.ts` and relevant existing suites to reuse their fixtures; write `docs/superpowers/verification/2026-10-26-administration-unified-design.md`.

- [x] Add meaningful regressions for all-route overflow, inventory form width, selected catalog navigation, form cancel/preservation, and admin-only modal styling. Reuse synthetic fixtures; no clinic operations.
- [x] Run production build and focused existing suites. Run every route/child in the shared matrix; cover Arabic/English, desktop/mobile and both themes across patterns.
- [x] Inspect screenshots for each app family and specialist dialog, with coverage ledger for all current IDs.
- [x] Obtain independent spec/code review; fix actionable findings and rerun affected checks.
- [x] Record exact passing/failing checks and any limitations; report results without whole-system/deployment claims.

## Execution record

- Approved comprehensive design and execution on 2026-10-26.
- Ruling: Preserve the current source checkout because the requested design builds on substantial existing uncommitted UI work. Snapshot task-owned files for review and leave Git/index state untouched; no new worktree or main-branch commit is needed for this reversible local task.
- Ruling: Use parallel workers only for disjoint owned files; root integrates the shared interfaces and owns all shared imports/context/styles. This avoids overlapping writes and follows the session's proactive delegation requirement.
- Ruling: Existing behavior suites and visual checks verify presentation-only changes. Add new tests for meaningful behavior/layout regressions rather than mirroring presentational component implementation.

- Completion: all 43 current applications and 17 child sections verified in 240 route/viewport/theme checks; 306 distinct Chromium scenarios and 4 WebKit regressions passed. Firefox desktop context cleanup remains an environment limitation recorded in the verification report.

