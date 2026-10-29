# System button icon review — 2026-10-29

## Result

Sign in now uses LogIn. Shared forms accept a typed submitAction so their glyph reflects the operation rather than always defaulting to Save. Corrections cover account registration and deactivation, continue/confirmation, deletion, download, printing, sending, upload, unlinking, publication, credentials, financial register locks, and cancellation. Actual record saves retain Save.

Navigation Open uses FolderOpen; dismissal Close uses X. DataLockControl explicitly uses lock/unlock. Direct result upload uses Upload, appointment cancellation uses CalendarX2 (RotateCcw on uncertain retry), and pinned appointment arrival confirmation uses UserCheck. Back/Continue navigation respects language direction.

Existing handlers, payloads, permissions, labels, primary submit styling, busy spinners, and disabled states are preserved. Unrelated in-progress growth and clinical UI work was retained.

## Review coverage

- Independent source reviews covered all 181 TSX files, 355 native button declarations, 60 ActionButton controls, 7 Action wrappers, 13 PreparationForm uses, and 72 CommandForm instances.
- All 22 CommandForm instances with custom submit labels declare explicit action semantics. The source audit now requires submitAction or submitIcon for custom submitLabel.
- Native text-only tabs and mode selectors remain intentional; aria-pressed mode selectors are excluded from record-action enforcement.
- Both independent reviewers reported no actionable residual icon issues after the corrections. This is a source-wide review plus focused runtime validation, not an assertion that every application screen was manually rendered.

## Verification

- Initial failing tests reproduced the Save fallback on Sign in before the correction.
- Production build: `npm run build` passed (`tsc -b && vite build`, 1904 modules).
- `npm run audit:actions` passed with the coverage counts above.
- Prettier checks on the scoped modified source, audit, and test files passed.
- `git -c core.safecrlf=false diff --check` passed.
- 17 Chromium tests passed:
  - 2 semantic action/icon tests in Arabic and English.
  - 8 shared presentation tests across desktop/mobile, Arabic/English, and light/dark themes.
  - 4 actual staff/guardian login workflow tests in Arabic and English, including failed and successful login and desktop/mobile captures.
  - 3 affected workflow tests: arrival confirmation, appointment cancellation, and external-result document upload. These assert the actual glyph and retain request/version checks.
- The cancellation regression contained a stale expectation that the cancelled row's cancellation command disappears. The current source and HEAD both retain it disabled. The test now asserts disabled after successful cancellation; application behavior was not changed.
- Arabic staff login desktop capture was visually inspected and shows LogIn on the submit button.

Playwright evidence directories:

- `web/test-results/system-icon-contract-20261029/` — 10 passed.
- `web/test-results/login-icon-fixed-20261029/` — 4 passed.
- `web/test-results/native-action-icons-20261029/` — 3 passed after correcting the stale expectation.

Runtime tests used mocked fixtures. No clinic data, installer, commit, or push was changed by this work.

## Separate existing audit findings

The additional tooltip audit still reports native titles at `report-components.tsx:125,171` and `vaccination-settings.tsx:397,408`. Both files are unchanged from HEAD. These preexisting tooltip findings are outside this button icon correction; the button icon audit and scoped verification pass.
