# Approved administration application heading banners

**Goal:** Apply the approved outer heading box to administration applications, preserving each title, description and icon and showing `العودة إلى الرئيسية` opposite the title.

**Approved reference:** `C:/Users/amrat/.codex/generated_images/01a16b1d-0f8c-7dd2-9641-f93a6c537eb0/exec-07e1cde8-00e4-4fe8-985e-31c7182b34c6.png`. The user's annotated approval supersedes the earlier pending-preview status.

**Implementation:** Opt only the existing parent application heading into the shared `PageHeadingScope` banner. Extend the existing reception/doctor CSS scope to administration's banner opt-in. Reuse the same home-button style and existing return-to-administration handler. Keep breadcrumbs and tabs outside the box and preserve administration home and child-heading suppression.

- [x] Update the existing heading/navigation assertions for administration application banners, retaining checks for flat administration home and guardian headings.
- [x] Apply the shared appearance and localized return label to administration application headings.
- [x] Build, run affected Chromium/WebKit browser checks, and inspect desktop/mobile/light/dark renders against the approved reference.

**Scope:** Presentation only; preserve routes, forms, permissions, data, existing dirty work and PraxisRX `1.0.0`.

**Verification:** See `docs/superpowers/verification/2026-10-24-administration-heading-banners.md` for the aggregate browser results, rendered evidence and current development-module checks.
