# Role permission workspaces — 2026-10-31

## Scope

- Removed the highlighted saved-values reload toolbar and automatic role-propagation callout.
- System role editor groups permissions under Doctor, Reception, Administration and Family workspaces. Updated by the latest user clarification: Doctor and Reception have application headings and detailed permission rows beneath each application; Administration and Family retain their existing rows.
- Each permission menu contains the five requested labels: الاطلاع فقط، إدخال، تعديل، فتح، حذف. Updated by the latest user request: the separate access switch is removed; saved level 0 is represented by a nonselectable "Choose permission" placeholder until a permission is selected explicitly.
- Existing read-only/guardian constraints and delegation limits keep unsupported menu options disabled. Guardian documents require medical-record access.
- Search filters the displayed rows without filtering the saved permission draft. Save, cancel, versioning and data lock controls retain their existing behavior.
- Changes are confined to the role editor and its browser tests. Backend permissions and live clinic data are unchanged.

## Evidence

- RED: new English workspace grouping regression failed on the previous production UI because the Doctor workspace region did not exist.
- `npm run build`: passed after implementation (TypeScript and Vite production build). Vite emitted its existing large-chunk advisory.
- Browser tools initially looked for browsers in the sandbox profile. Reused the installed binaries with `PLAYWRIGHT_BROWSERS_PATH=C:/Users/amrat/AppData/Local/ms-playwright`; no browser installation was required.
- Scoped independent review: no actionable findings. The reviewer checked hidden-grant preservation, denied apps, delegation/read-only limits, guardian dependency and form lock containment.
- Arabic desktop (1280px) and mobile (390px) grouped-editor screenshots visually inspected. Workspace headings and permission rows remain readable; mobile layout has no horizontal overflow.
- `npx prettier --check src/access-roles.tsx src/system-role-permissions.tsx src/system-roles.css tests/system-roles.spec.ts`: passed. Scoped `git diff --check`: passed (Windows line-ending notice only).
- Combined Chromium/WebKit verification: `npx playwright test tests/system-roles.spec.ts tests/system-role-accounts.spec.ts tests/system-role-events.spec.ts tests/account-access.spec.ts tests/guardian-role-permissions.spec.ts --project=chromium --project=webkit --reporter=line` completed with **111 passed, 1 failed** (8.4 minutes). All grouped-role editor tests passed in both browsers, including bilingual desktop/mobile containment, save/reload, hidden grants, disabled options, explicit enable/disable, cancellation and guardian dependencies.
- The sole initial failure was WebKit `account-access.spec.ts:317`, `record close blocks account edits and offers only reopen for closed data`: its 5-second expectation expired while the existing Reopen control was still disabled. The account screen and data-lock implementation are outside this patch; Chromium passed the same case. Repeated this test alone with `--project=webkit --grep 'record close blocks account edits' --repeat-each=2 --output=test-results-role-recheck`: **2/2 passed** (19.4 seconds), without source or test changes. The initial failure is recorded rather than presented as a clean combined-suite pass.

No commit, push, installer rebuild, deployment, clinic-data access or runtime configuration change is part of this task.

## Follow-up: linked accounts dialog

- Moved linked accounts from the role editor body to an icon opposite the role-permissions title. The icon opens the existing shared modal component, showing the selected role's account names and usernames, or the existing empty-state message.
- The icon remains available while permissions are being edited. Closing the dialog by its Close button or Escape restores focus without changing the permission draft. Names and usernames use bidirectional isolation; the two-column table wraps long values, and the modal scrolls for longer lists.
- Updated the existing bilingual role tests to exercise desktop/mobile dialogs, selected-role contents, empty accounts, button/Escape dismissal, focus return and draft preservation.
- RED: the revised English test failed on the previous build because the Linked accounts trigger did not exist.
- `npm run build`: passed after implementation (existing Vite chunk-size advisory only).
- `node node_modules/@playwright/test/cli.js test tests/system-roles.spec.ts --project=chromium --project=webkit --output=test-results-role-accounts --reporter=line`: **26/26 passed** (1.6 minutes).
- Arabic desktop/mobile screenshots visually inspected. Formatting and scoped whitespace checks passed.

## Follow-up: remove Allowed / Not allowed controls

- Removed the access switch and its label from the shared editor for all four system roles, including the guardian role. Removed the toggle-specific CSS and changed permission rows to two desktop columns and one mobile column.
- Permission selection now works directly. The five selectable levels remain 1–5. Stored zero/missing permissions display "اختر الصلاحية / Choose permission" as a hidden, disabled placeholder; opening/editing/saving other fields does not grant those applications access. Backend authorization and saved clinic permissions are unchanged by this UI edit.
- Read-only applications and delegation ceilings remain enforced. Guardian document permissions become selectable only after medical records have a permission.
- Updated existing tests for direct selection, all four role save routes, preserved zero permissions, cancellation, guardian dependency, five levels, account dialogs, filtering and mobile containment.
- RED: the revised unset-application regression failed against the previous build because a stored zero was displayed as level 1 instead of an empty choice.
- `npm run build`: passed (existing Vite chunk-size advisory only).
- `node node_modules/@playwright/test/cli.js test tests/system-roles.spec.ts --project=chromium --project=webkit --output=test-results-role-no-toggle --reporter=line`: **26/26 passed** (1.7 minutes).
- Arabic desktop/mobile screenshots visually inspected. Formatting checks passed, and source search found no remaining Allowed / Not allowed toggle markup or toggle-specific styles in the role editor.

## Follow-up: workspace → application → detailed permissions

- User explicitly selected detailed function permissions beneath application headings rather than a single aggregate permission for each application.
- Doctor applications: Clinical workspace, Patients, Patient files and Conversations. Reception applications: Booking and registration desk, Booking requests, Patients, Patient files, Merge patient files and Conversations. Display names come from the existing navigation title function; Arabic headings carry the application prefix.
- Added application-to-permission grouping metadata and nested application sections. Administration and Family retain their previous presentation. Every catalog entry remains represented through operational mappings, the Family namespace or the Administration fallback.
- Shared underlying permissions appear in the applications that use them and update the same saved draft entry. The editor explains that these shared values update together; no new grants, default access or independent backend authority was introduced.
- Search includes application titles and workspace/permission names. Filtering never changes the full save payload.
- RED: English grouped-editor regression failed against the previous build because the Clinical workspace application region was absent inside Doctor workspace.
- `npm run build`: passed (TypeScript and Vite; existing chunk-size advisory only).
- `node node_modules/@playwright/test/cli.js test tests/system-roles.spec.ts --project=chromium --project=webkit --output=test-results-role-app-groups --reporter=line`: **26/26 passed**. Updated bilingual coverage verifies application headings, searching by desk title, synchronization of seven copies of the Patients permission, preserved hidden values, all four role save routes and existing account dialogs/constraints.
- Arabic desktop/mobile screenshots visually inspected. Formatting checks passed. Independent scoped review found no actionable issue in grouping completeness, shared state, filtering, constraints or heading IDs.

## Follow-up: collapsible application headings

- Application sections now start collapsed. Clicking an application name or activating its focused summary with Enter expands/collapses its detailed permission rows. A chevron indicates the state; each workspace/application has its own expansion state, so multiple applications may stay open.
- Native details/summary controls remain usable while the form is locked for viewing. Permission selections remain mounted and retain their values when folded, including shared copies; folding never submits or changes a permission.
- A new search expands matching applications automatically. Search results remain manually collapsible; clearing the search returns to the collapsed overview.
- RED: the revised English role regression failed on the previous build because the first application's select remained visible instead of starting collapsed.
- Full role suite in Chromium and WebKit: **26/26 passed** (2.6 minutes). Coverage includes default collapse, independent opening, pointer/Enter toggling, draft retention, existing versioned saves and account dialogs, search and constraints.
- Visual review found the global details style adding unwanted border/padding/margins. A local CSS reset keeps collapsed applications compact. Rebuilt the final source successfully and repeated bilingual desktop/mobile grouping checks on both engines: **4/4 passed** (33.9 seconds).
- Final Arabic collapsed-desktop screenshot inspected; Arabic expanded-mobile screenshot inspected. Formatting checks passed. No backend permission rules, stored role grants, runtime or clinic data were changed.

## Follow-up: collapsible workspaces

- Every workspace, including Administration and Family, now starts collapsed. Its name is a native summary control that reveals/hides the applications or permission rows beneath it. Workspaces expand independently and use the same keyboard/focus/chevron presentation as application disclosures.
- Collapsing a workspace preserves both the expansion state of its child applications and the selected permission values. Viewing disclosures still works while the surrounding form is locked for reading. Search expands the matching workspace/application path; clearing search restores the collapsed overview.
- RED: the revised English role regression failed against the prior build because the first workspace's application remained visible instead of starting hidden.
- `npm run build`: passed on final production sources (existing Vite chunk-size advisory only).
- `node node_modules/@playwright/test/cli.js test tests/system-roles.spec.ts --project=chromium --project=webkit --output=test-results-workspace-collapse --reporter=line`: **26/26 passed** (3.6 minutes). Tests cover workspace and application toggling with pointer/Enter, independent disclosure state, preserved drafts and child expansion, filtered saves, constraints and existing dialogs.
- Arabic collapsed-desktop and nested expanded-mobile screenshots visually inspected. Formatting and scoped whitespace checks passed. Backend authorization, stored grants, runtime and clinic data were not changed.
