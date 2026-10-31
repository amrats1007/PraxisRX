# System Roles Implementation Plan

> **For agentic workers:** Use the relevant implementation and verification skills; independent frontend/backend work may run in parallel.

**Goal:** Display exactly four system roles with shared editable authority for all their accounts.

**Architecture:** Central role resolution applies shared authority automatically at application startup. Saved role definitions are preserved, and missing profiles receive current defaults. A fixed bilingual editor uses existing cumulative application levels; guardian features have a separate scoped catalog. Automatic initialization supersedes the original first-save activation design.

**Tech Stack:** Go, SQLite, React, TypeScript, Playwright.

**Spec:** docs/superpowers/specs/2026-10-31-system-roles-design.md

## Global constraints

- Initialize all four roles automatically; preserve saved role definitions and administrative continuity.
- No independent account overrides in the new UI; no arbitrary role creation/deletion.
- Never bypass delegation, last-administrator protection, bindings, data locks or version conflicts.
- Preserve unrelated changes and do not access live clinic data.

## Review focus

- Open sessions and commands must observe revocation.
- A guardian setting must never grant staff or another family's data.
- Role changes cannot elevate the editor or disable the last access administrator.
- Legacy and per-account overrides must stop taking precedence after a shared role save.
- Arabic mobile layouts and cancellation/reload must retain correct saved values.

## Task 1: Server authority

- [x] Write and observe failing tests for fixed role catalog, shared saves/overrides and guardian restrictions.
- [x] Implement GET /staff/system-roles and PUT /staff/system-roles/{id}; entries expose id, nameAr, nameEn, description, version, configured, levels, applications, assignedAccounts.
- [x] Resolve saved authority centrally for authentication and transaction revalidation; wire new account defaults and protect assignment/delegation.
- [x] Run focused auth/core/store tests.

## Task 2: Administration UI

- [x] Write bilingual failing browser tests for exactly four roles, edit/save and missing custom-role controls.
- [x] Replace AccessRoles with a fixed system-role navigation and versioned permission editor.
- [x] Replace per-account permission editors with inherited role information and assign defaults at account creation.
- [x] Filter guardian navigation according to saved role access.
- [x] Build and run targeted Chromium/WebKit UI checks, including mobile.

## Task 3: Review and verification

- [x] Request independent review of the scoped changes and resolve actionable defects.
- [x] Record verified commands and any remaining limitations in the verification document.

