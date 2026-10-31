# System-wide Permission Independence Verification Plan

**Goal:** Verify the user's existing independence requirement across every application and workspace, including administration, reports, stock, backups and family features.

**Architecture:** Keep the independent Doctor/Reception matrices and existing unique administration/family resource IDs. Check actual request and command admission, rather than inferring authority from shared legacy grant strings. Fix mismatched visible-app owners without changing saved permission values.

**Spec:** `docs/superpowers/specs/2026-10-31-independent-workspace-permissions-design.md`, extended by the user's explicit system-wide verification request.

## Constraints

- Preserve all unrelated workspace changes, live role settings, patient records and open clinical drafts.
- Use synthetic fixtures. Do not reset accounts, expand grants or publish changes.
- An allowed operation in one app must not borrow a higher permission from a sibling with the same legacy grant string.
- Shared data dependencies must retain their own authorization checks; using a saved catalog does not confer permission to change its definitions.

## Tasks

- [x] Audit actual backend and frontend admission across clinical/reception, administration, settings, accounts, inventory, reports, backups and family.
- [x] Add synthetic command/read coverage for higher sibling grants, explicit zero, each operation level, and current-authority replay.
- [x] Reproduce the Collections ownership mismatch, then map its navigation, scope and visible permission label consistently to its existing `report-finance` resource. Keep `report-visits`, queue and clinical reports separate.
- [x] Reproduce and fix any other active own-level UI mismatch found by the audit; do not restore retired screens or change intentional feature semantics without evidence.
- [x] Run affected Go suites, focused Chromium/WebKit regressions and production builds. Review changes and activate the verified development build if product files change.
- [x] Record exact coverage, remaining dependencies and limitations in the verification document.

## Review focus

- Collections read/export must require its own financial-report authority even when another report is allowed.
- Shared settings saves must preserve and protect sibling-owned fields.
- Stock side effects, backup file/network work and account changes must check every affected owner before mutation and on retry.
- Family feature admission must not derive staff administration grants.
- Every visible administration application must resolve to one explicit permission owner, including aliases.

## Additional reproduced read issue

Collections could reject a valid managed financial-report grant because proof reads intersected the obsolete raw permission list. A failing real handler test now covers the valid managed owner and read/export revocation. `proofSnapshot` resolves current managed access, reapplies the originating scope and optionally checks exact owners inside its read transaction.
