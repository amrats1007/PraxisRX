# Editable staff roles

**Goal:** Rename, add and delete clinic staff roles. The administrator and guardian names and identities remain protected. Existing permission editing remains available.

**Architecture:** Keep workspace kinds independent from role identities. Preserve the existing four roles and grants; add metadata, custom grants and explicit custom memberships through additive schema tables. New staff roles use a doctor or reception workspace kind and start with no permissions. A used role cannot be deleted. Deleted built-in staff roles remain removed after initialization.

**Constraints:** Preserve all concurrent work and existing accounts. No live clinic database actions, commits or publishing. Per the user's later adjustment, keep administrator first and guardian immediately second, followed by staff roles. Preserve the UI removals requested earlier in this chat.

- [x] Add API regression tests for names, protected roles, create/assign/propagate/delete, authorization, versions, locks and restart persistence.
- [x] Implement additive role storage and dynamic role resolution, CRUD with transaction authority, delegation and data-lock checks.
- [x] Expose role selection in staff account creation/editing; preserve base workspace classification and independent application scopes.
- [x] Add name fields, new role form and delete action to role management. Prevent protected name changes and deletion on the server and in the UI.
- [x] Update browser coverage for role lifecycle and account selection; build and run affected Go/browser checks, then review final changes.

**User clarification:** Custom roles are for clinic staff only. Both administrator and guardian are exempt from rename/delete. Existing roles with linked accounts require reassignment before deletion.

**Verification:** API and browser checks use synthetic data. Run focused auth/core/store/app checks, TypeScript/Vite production build and bilingual role/account browser cases. Record any unrelated failures explicitly.

**Review:** An independent reviewer identified the need for account managers without role-read permission to choose custom roles. Added a separate delegation-filtered name/workspace-only catalog and a fallback retaining the current custom identity when catalog reads fail. Regression tests reproduced the missing catalog (HTTP 404) and absent selector option before the fix. Follow-up review found no remaining important issue.

**Ruling:** Activating the new API requires restarting the current isolated development backend. The recorded PID was independently checked against its executable, explicit development flag and expected `.local/dev/accounts-20261015/clinic` data directory. Build and verify the replacement first, then restart this development process only; do not change accounts or clinic records.

**Completed:** All 55 Chromium checks, full auth/core/store suites, focused app startup/role tests and production builds passed. The verified isolated development backend was activated with the replacement executable; its authenticated role-option endpoint and Vite frontend were checked afterward. No commit or push was performed.
