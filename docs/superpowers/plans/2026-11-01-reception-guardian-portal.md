# Reception Guardian Portal Implementation Plan

> **For agentic workers:** Follow the existing reception application conventions and verify the scoped workflows before completion.

**Goal:** Add a reception application for in-person guardian linking, child registration requests, guardian access recovery, and clinic-created guardian accounts.

**Architecture:** Reuse the four existing operations components in a dedicated bilingual `guardian-portal` page. Register `reception/guardian-portal` independently with `patients`, `guardians`, and `visits` resources. Permit guardian-only account creation and credential reissue from this scope using its freshly checked permissions.

**Tech Stack:** React, TypeScript, existing CSS tokens, Go, Playwright.

**Spec:** The user's four-item request in this chat; implementation extends the existing guardian workflows without changing identity-verification requirements.

## Constraints

- Preserve concurrent workspace edits and existing patient-file entry points.
- Use existing APIs, application closure checks, and permission levels.
- Actual attended visit, relationship evidence, and explicit in-person confirmation remain mandatory for linking.
- Guardian scope must not authorize staff accounts or global administration.
- Use synthetic test data; do not modify clinic data or runtime installations.

## Tasks

- [x] Register backend scope and test its independent projection and account authorization, including denied reads/writes and other scopes.
- [x] Add reception navigation, translated title/description, role-editor scope, and a responsive page containing the four existing workflows.
- [x] Make guardian lookup searchable and paginated, expose pending child requests with pagination and an empty state, and hide recovery without edit authority.
- [x] Verify Arabic/English navigation, creation, recovery, linking, request processing, closure, independent permissions, and small-screen layout with targeted browser and Go tests.
- [x] Run build, formatting, diff checks, and an independent review; record exact verification results in `docs/superpowers/verification/2026-11-01-reception-guardian-portal.md`.

## Decisions

- Reuse existing workflows to retain server validation and audit behavior.
- Add a reception-only application rather than routing reception staff through account administration.
- Keep existing permission behavior for other application scopes, with the new guardian account routes restricted to this application.
