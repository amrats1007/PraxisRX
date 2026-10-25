# Independent History Sections Implementation Plan

> **For agentic workers:** Use focused parallel work for independent backend history saves and administration settings; implement the clinical forms inline and review the integrated result.

**Goal:** Separate clinical allergy, chronic-condition and general-history management and expose independent administration settings.

**Architecture:** Keep versioned longitudinal-history snapshots and the existing settings document. Partition editing and settings ownership by section. Preserve clinical/settings data and migrate existing application access once for compatibility.

**Tech Stack:** React, TypeScript, Go, SQLite, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-25-independent-history-sections-design.md`

## Constraints and review focus

- Preserve unrelated working-tree changes and existing clinical records, summaries and archives.
- Saving/cancelling one section must preserve saved values and unsaved drafts in the others.
- Enforce required values for the submitted section without blocking on an unfinished sibling section.
- Derive completion metadata on the server; reject invalid sections and stale versions.
- Apply settings projection, closure and permission checks independently to both administration applications.
- Use the existing catalog/defaults and remain compatible with old full-profile clients.

## Tasks

- [x] Backend history: add optional `section` on profile creation and `body.historySection` on record updates, using `allergies`, `chronic_conditions`, `history`; merge only that section into the source snapshot and derive `profile.historySections` completeness. Add failing then passing validation/preservation/conflict tests under `internal/clinic`.
- [x] Administration: add `allergy-conditions`, partition the settings builder, retain sibling fields, and implement per-part permission/projection/closure handling and compatible inherited grants. Add focused Go and browser tests.
- [x] Clinical UI: reuse row editors in three independent forms; scope submission/cancellation and draft clearing; place a separator before general history. Add failing then passing browser tests for independent saves and required fields.
- [x] Integration: build the web app, run focused Go and browser regression checks, visually inspect Arabic desktop and phone layouts, review the full change, and activate the verified local backend with a data-preserving backup if required.
