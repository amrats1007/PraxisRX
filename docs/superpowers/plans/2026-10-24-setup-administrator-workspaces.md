# Setup administrator account and workspaces

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task by task in the current checkout.

**Goal:** The setup administrator has every existing finite permission, appears under administrator accounts with both names, and can switch between administration, doctor, and reception workspaces. Personal-name fields appear in setup and account management, and are removed from clinic identity settings.

**Architecture:** Keep authenticated account authority and its administrator role separate from the currently displayed operational workspace. Preserve existing routes with an explicit workspace query parameter for administrators. Store the English account name alongside the existing account name. Backfill only a proven original setup account, retaining explicit roles and permission changes.

**Tech stack:** Go, SQLite schema-one compatible migrations, React/TypeScript, Playwright.

**Spec:** User request in this conversation, 24 October 2026, including setup and clinic identity screenshots.

## Constraints

- Preserve existing changes, account credentials, configured grants, clinic metadata, and product version 1.0.0.
- Workspace selection changes presentation only; server permissions remain authoritative.
- Existing doctor, assistant, guardian, and restricted administrator behavior remains permission controlled.
- Keep legacy physician-name metadata when saving other clinic identity fields.

## Tasks

- [x] Add failing setup/account tests for persisted administrator role, all permissions, bilingual name, authenticated reload, and account listing.
- [x] Add compatible English-name storage and provenance-limited migration tests, including repeated opens and explicit role preservation.
- [x] Implement setup account persistence and account read/edit support without granting permissions through roles.
- [x] Add failing browser checks for administrator switching, reload/back navigation, permissions, clinic identity field removal, and account name visibility.
- [x] Implement explicit operational workspace location and shared active-workspace context; keep the authenticated actor unchanged.
- [x] Remove personal-name controls from clinic identity and preserve their saved metadata in sibling updates.
- [x] Build, run focused browser suites and Go auth/store/core checks, inspect screenshots, and record results.

## Review focus

- Query parameters cannot give ordinary or restricted accounts extra authority.
- Administrator switching cannot carry a selected clinical patient into a different workspace.
- Existing personal names and credentials survive migration and clinic updates.
- Initial administrator is classified by the setup event, never by being the oldest account or having a broad role label.
- English account names participate in command idempotency and existing access-version checks.
