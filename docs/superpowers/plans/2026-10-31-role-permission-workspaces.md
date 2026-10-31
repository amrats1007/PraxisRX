# Role permission workspaces implementation plan

> **For agentic workers:** Execute inline with superpowers:executing-plans. Preserve concurrent worktree changes.

**Goal:** Remove the highlighted reload toolbar and automatic-propagation callout, and arrange role permissions by workspace, application and detailed permission rows.

**Architecture:** Add a role-specific grouped permissions editor using the current application catalog and numeric levels. Keep server validation, shared role saves, locking, account membership and authority boundaries in place.

**Tech Stack:** React, TypeScript, CSS, Playwright.

**Spec:** User's attached screenshot and Arabic request in this chat.

## Constraints and decisions

- Permission menus contain exactly `الاطلاع فقط`, `إدخال`, `تعديل`, `فتح`, `حذف` (levels 1–5), localized in English.
- Latest user decision: remove the app access switches entirely. Keep five selectable permission levels; saved level 0 appears as a hidden, disabled "Choose permission" placeholder and remains unchanged until a level is explicitly selected.
- Group operational apps under Doctor and Reception workspaces; configuration, stock and reporting under Administration; guardian apps under Family.
- Preserve guardian feature gating and require records before document access. Existing read-only apps retain unavailable mutation levels as disabled options.
- Keep the reusable legacy account matrix unchanged; scope this edit to system roles.
- Work in the current checkout, which contains the existing role implementation and unrelated uncommitted work. No commit, push, deployment or live data access.

## Review focus

- Saving while searching preserves hidden permissions.
- Untouched denied apps remain denied; explicit permission selections save to the correct role and survive reload.
- Delegation limits and read-only apps cannot gain unsupported levels.
- Guardian documents cannot remain enabled without records.
- Arabic RTL and English mobile rows stay within the viewport.

## Task 1: Grouped role permissions

- [x] Update role browser coverage for removed controls, direct permission selection, five menu choices and workspace grouping; run a new test against the existing build and observe failure.
- [x] Implement `SystemRolePermissions({ applications, levels, onChange, guardian })` in `web/src/system-role-permissions.tsx`; integrate into `web/src/access-roles.tsx` and style in `web/src/system-roles.css`.
- [x] Build with `npm run build`, then run `npx playwright test tests/system-roles.spec.ts tests/system-role-accounts.spec.ts tests/system-role-events.spec.ts tests/account-access.spec.ts tests/guardian-role-permissions.spec.ts --project=chromium --project=webkit`.
- [x] Review the scoped changes and screenshots; record observed results under `docs/superpowers/verification/2026-10-31-role-permission-workspaces.md`.

## Follow-up: applications inside Doctor and Reception workspaces

The user explicitly chose application headings with detailed permissions beneath each heading. Use the existing navigation application names, including Booking and registration desk, Clinical workspace, Patients, Patient files, Booking requests and Merge patient files. Show Conversations as the existing shared communication feature.

Represent shared data permissions in every application that uses them, with one shared saved value and a brief explanation. Do not introduce independent application grants or change backend authorization. Keep Administration and Family at their existing permission-row layout.

- [x] Add application grouping/search metadata in `web/src/system-role-permission-groups.ts` and nested sections in `web/src/system-role-permissions.tsx`.
- [x] Style the application headings and rows; preserve all five permission levels, zero placeholders and existing account dialogs.
- [x] Adapt existing bilingual browser coverage for repeated shared controls and test searching by application name, synchronized editing and preservation of hidden grants; observe the missing-application-section failure before implementation.
- [x] Build, run the role suite in Chromium/WebKit, and inspect Arabic desktop/mobile screenshots.

## Follow-up: collapsible applications

- [x] Make application headings native, keyboard-accessible disclosure controls, collapsed by default and independently expandable by workspace/application.
- [x] Keep permission drafts mounted and synchronized while collapsed; opening and closing must work while the surrounding edit form is locked for viewing.
- [x] Automatically expand matching applications on a new search, while allowing each result to be folded manually.
- [x] Verify default collapse, pointer/Enter interaction, draft preservation, search, existing saves and Arabic/English mobile containment. Inspect screenshots and remove inherited generic-details spacing.

## Follow-up: collapsible workspaces

- [x] Wrap every workspace in an independent native disclosure, collapsed by default, with its name as the trigger and a state chevron.
- [x] Preserve child application expansion and permission values across workspace folding, including viewing while the edit form is locked.
- [x] Expand matching workspaces and applications on search, and verify nested pointer/keyboard interaction, saves, Arabic/English rendering and mobile containment.
