# Workspace heading banners implementation plan

**Goal:** Apply the approved administration-style outer banner to reception and doctor page headings, with “العودة إلى الرئيسية” opposite the page title.

**Architecture:** Extend the existing heading scope with optional presentation and home navigation settings. Keep page content, icons, descriptions and existing heading actions. Reuse the current workspace navigation handler and theme tokens.

**Tech stack:** React, TypeScript, CSS, Lucide, Playwright.

**Spec:** User-approved preview in this chat, 2026-10-24.

## Constraints

- Apply the banner only to reception and doctor workspaces; preserve administration and guardian headings.
- Use the approved rounded outline, petrol top border and subtle surface gradient.
- Keep existing title/description/icon content and actions. Do not copy administration content.
- Show the home button on inner pages; the home page keeps its date action without a redundant home button.
- Preserve RTL/LTR, dark theme, responsive layout, permissions, drafts and version 1.0.0.

## Implementation and verification

- [x] Extend `web/src/page-heading.tsx` and its scope in `web/src/main.tsx` with banner appearance and optional localized home navigation.
- [x] Apply scoped banner/button rules in `web/src/page-heading.css`; make the clinical banner occupy its own full-width row.
- [x] Update existing `web/tests/page-heading.spec.ts` and `web/tests/doctor-workspace.spec.ts` expectations for the approved banner and verify inner-page home navigation, desktop/phone layouts, draft retention and dark mode.
- [x] Build the frontend, run affected browser tests, inspect rendered reception and doctor captures, and review the final diff. Chromium/WebKit passed; Firefox could not launch in the sandbox. See the verification record below.

## Review focus

- Internal headings still render once and retain all existing actions.
- The clinical banner spans the workspace without covering room selection.
- The home button returns to the same role's dashboard via existing navigation.
- Phone layouts wrap without horizontal overflow; Arabic and English remain readable.
- Theme tokens preserve contrast in dark mode, and other workspaces keep their prior heading appearance.

## Verification

See `docs/superpowers/verification/2026-10-24-workspace-heading-banners.md` for completed checks and the Firefox environment limitation.
