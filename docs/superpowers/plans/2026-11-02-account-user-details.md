# Account user details implementation plan

> **For agentic workers:** Use the existing account and role components, preserve concurrent work, and verify each owned change before reporting completion.

**Goal:** Apply the eight account-management changes requested in the annotated screenshot: remove the selected headings/reload toolbar, widen the sidebar, pair search/status, show active/inactive badges and localized names, rename the identity section, support email, and match role-management permission presentation.

**Architecture:** Keep identity edits versioned and separate from inherited permission previews. Reuse `SystemRolePermissions` when the complete role catalog is available, preserving exact configured scope grants and zeros. Keep the existing limited fallback when scope data is unavailable. Use existing `users.name`, `name_en`, and `email` columns without migrations or live-data changes.

**Tech stack:** React/TypeScript/CSS, Go/SQLite, Playwright and Go endpoint tests.

## Constraints and review focus

- The red boxes identify the sidebar card heading and the account card heading plus permanent reload toolbar.
- Localized display names fall back to the other stored language; the login username stays unchanged. A selection must retain both original names.
- Email is optional, trimmed and validated, saved with optimistic access-version checks, and omitted values must preserve existing data.
- Role assignment still sends identity/role fields only, never permission overrides; configured scope zeros must remain exact.
- Expand/collapse must work before entering Edit. Search/status stay adjacent without horizontal overflow on narrow screens.
- Keep read-only authority, data locks, administrator protections, cancellation, conflicts and idempotent replay intact.

## Tasks

### 1. Backend identity fields

- [x] Add focused endpoint tests for create/update/reload of English names and email, invalid/blank/omitted email, versions and unchanged permissions.
- [x] Confirm the tests fail before implementing the missing account input fields.
- [x] Extend `internal/auth/accounts.go` and `internal/auth/managed_access.go` using existing validation and storage.
- [x] Run the focused tests and related account authority/version tests. The full auth package passed as well.

### 2. Account presentation and inherited role preview

- [x] Add/update behavioral UI tests in `web/tests/account-access.spec.ts` and `web/tests/system-role-accounts.spec.ts`; replace selectors relying on removed headings/reload controls.
- [x] Update `web/src/account-access.tsx`, add narrowly scoped `web/src/account-access.css`, and add an optional localized row-label callback in `web/src/ui.tsx`.
- [x] Display and save English name/email for existing and newly created staff accounts; preserve both underlying names when selecting a localized row.
- [x] Render complete role permissions with the shared workspace/application disclosures outside the locked identity form.
- [x] Verify desktop/mobile Arabic/English layouts, status filtering, identity persistence, immutable previews, cancellation and stale-version behavior.

### 3. Final verification

- [x] Review the combined changes against all eight screenshot requests.
- [x] Run frontend build, formatting and diff checks, focused browser coverage and backend account tests.
- [x] Inspect screenshots and report the completed changes and any remaining material limitations.

## Verification results

- Full `internal/auth` package and focused `TestAccountIdentityFields` tests passed.
- Frontend build, scoped Prettier checks, Go formatting and diff checks passed.
- 51 focused Chromium account tests and 12 distinct WebKit cases passed, covering desktop, 320px/390px mobile, names, email, exact scope grants, identity versions, authority and cancellation.
- Independent code review found no material implementation issues; Arabic desktop and mobile screenshots were inspected.
- The broader initial browser run also exercised an unrelated existing test, `closing a saved catalog item blocks its fields while its neighbor remains editable`. It fails waiting for `Close Medicine`, which the current medication editor does not render for an open item. This test and medication behavior were left unchanged; the clean account-focused run excludes unrelated administration feature tests.

## Follow-up: New account pages

Apply the same user-data presentation to creation in both account applications. Keep the creation-only password/temporary-password workflow and existing role/delegation payloads. The account-list sidebar and its filters belong to the account-selection page.

- [x] Remove the duplicate creation-card title and introductory role notice above User data.
- [x] Match the saved-account field order and Role and application levels heading.
- [x] Place the immutable inherited preview outside the identity form, with the linked Save actions below it.
- [x] Verify both applications in Arabic/English on desktop/mobile, including creation payloads, custom roles, delegation failures and temporary-password behavior.

Follow-up verification: full frontend build, formatting and diff checks passed; 13 scoped Chromium cases and four WebKit creation cases passed. Eight Chromium desktop/mobile screenshots were captured, with Arabic Clinic team desktop and English Administrator accounts mobile inspected. WebKit runs the same geometry and behavioral assertions; screenshots are captured only in Chromium because WebKit full-page capture stalled on this host. Independent review found no material issues.
