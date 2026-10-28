# Vaccination schedule implementation plan

**Goal:** Make administration schedule-only and let clinicians confirm age-highlighted schedule doses with actual product and lot.

**Architecture:** Add a compatible composite age representation to the existing schedule. Reuse clinical master data and paginated records for the visit table; canonicalize scheduled confirmations in the existing record transaction.

**Spec:** `docs/superpowers/specs/2026-10-28-vaccination-schedule-design.md`

## Constraints and review focus

- Preserve unrelated uncommitted work and existing clinic data; no deployment or installer changes.
- Highlight only the current age stage; older unrecorded entries have no highlight.
- Preserve calendar month-end behavior, legacy week offsets, saved snapshots and original administration dates.
- Enforce clinical create/edit permissions, settings versions, duplicate prevention across merged identities and receipt replay.
- Require product and lot; handle missing birth dates, all history pages, failures, drafts and Arabic/English mobile layouts.

## Tasks

- [x] Add failing age-model, configuration and confirmation API tests; observe failures.
- [x] Add composite ages; replace administration navigation and age-unit fields; verify setting preservation.
- [x] Canonicalize scheduled confirmations and reject duplicates in the transaction; verify API tests and existing vaccination cases.
- [x] Implement the patient schedule table, current-stage highlighting, explicit confirmation and historical details; verify UI tests.
- [x] Run production build, formatting, scoped Go suites and Chromium/WebKit checks; review final diff and record verification.

Commits are not part of this task; all requested changes remain reviewable in the current working directory.
