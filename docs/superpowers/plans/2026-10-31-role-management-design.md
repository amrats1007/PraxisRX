# Role management design implementation plan

**Goal:** Make role selection and permission review clearer in the existing bilingual administration application.

**Architecture:** Retain the shared administration layout, native disclosures, permission selectors and command forms. Scope presentation changes to the role screen and add a permission disclosure toolbar that changes presentation state only.

**Tech stack:** React, TypeScript, existing design tokens, Lucide icons, Playwright.

## Design and constraints

- Use the current teal administration palette and Arabic/English typography.
- Keep the role navigation heading removed, as requested earlier in this chat.
- Give the selected role an icon, a fixed/custom role indicator, concise context and a labeled linked-accounts action.
- Distinguish fixed permissions visually from editable controls; explain the guardian's fixed read-only access.
- Add workspace/application counts and expand/collapse controls while retaining the initial collapsed state.
- Preserve permission values, mutation checks, account visibility and every server authorization rule.
- Keep role selection, creation, editing and account dialogs usable at 390px and on desktop.

## Tasks

- [x] Add and run a failing bilingual test proving expand/collapse leaves grants untouched and resets appropriately on role selection.
- [x] Refine navigation and role details in `web/src/access-roles.tsx`.
- [x] Add disclosure controls and workspace/application summaries in `web/src/system-role-permissions.tsx`.
- [x] Refine responsive screen styling in `web/src/system-roles.css` using existing tokens.
- [x] Build and run the focused role management browser suite, then inspect Arabic/English desktop/mobile previews.

## Review focus

- Fixed administrator/guardian roles must remain immutable.
- Expanding sections must not select applications or alter unsaved permission values.
- Cancel/save and per-workspace grants must retain their current behavior.
- Long English names, Arabic RTL and narrow screens must fit without horizontal overflow.
- The deleted navigation heading must stay absent.

## Verification record

- New bilingual overview tests first failed on the absent expand action, then both passed.
- Read-only independent review found no actionable correctness, accessibility or authorization regressions.
- Arabic and English desktop and Arabic mobile screenshots were inspected; the built-in role label and deletion styling were refined after inspection.
- Final build and verification use a task-specific `.local/role-management-design/` directory to avoid interference with concurrent development.
- Production build (catalog validation, TypeScript, Vite) passed. A final Vite build also passed after the deletion action's CSS specificity was refined.
- Chromium/WebKit role suite: 50 of 52 passed in the broad run; two English WebKit workflows exceeded the 45-second test budget. Both passed on isolated reruns against the final build with a 90-second budget (13.2s and 21.3s respectively). The initial broad run is not represented as fully green.
- Eight final-build overview/mobile tests passed across both languages and both engines. Final screenshots were inspected, including the fixed-role presentation and the red deletion action.
- Prettier and scoped `git diff --check` passed. Authorization and live clinic data were not changed.
- Final screenshots: `.local/role-management-design/overview-ar.png` and `.local/role-management-design/mobile-ar.png`.
