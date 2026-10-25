# Contextual empty messages implementation plan

> **For agentic workers:** Use the dispatching-parallel-agents skill for independent message domains and verify the integrated frontend before completion.

**Goal:** Replace the system-wide generic no-data message with Arabic and English copy that explains the actual empty state at each location.

**Architecture:** Keep a typed bilingual message catalogue split into clinical, patient, operational, and shared domains. Require callers of `emptyDataText`, `Empty`, and `Rows` to select a message context. Preserve the existing empty-state markers, geometry, loading/errors, saved clinical content, permissions, and all data operations.

**Tech Stack:** Existing React, TypeScript, i18n helpers, Playwright and Vite. No dependencies or version changes.

## Tasks

- [x] Inventory direct placeholders and shared `Empty`/`Rows` consumers, including configuration failures and filtered lists.
- [x] Replace clinical messages, distinguishing unrecorded content, previous visits, unavailable configuration, and empty catalogues.
- [x] Replace patient-file, family and guardian messages with section-specific copy.
- [x] Replace reception, operational, home and notification messages, accounting for active filters.
- [x] Require context in shared renderers and replace administration, communication, finance and account list messages.
- [x] Update existing browser assertions for the new contextual messages; retain geometry and populated-content checks.
- [x] Build, format, audit for old visible generic copy and missing contexts, then run representative Arabic/English browser regressions.

## Review focus

- A message must describe the collection or missing configuration actually being displayed.
- Empty searches/filters must not claim that the underlying collection has no records.
- Missing history must not imply a negative medical assessment.
- Compact clinical summaries and full empty panels must retain their existing geometry.
- Copy changes must not alter drafts, patient selection, access checks, loading/errors, printed or saved record content.

## Interface for parallel work

Each domain owns `web/src/empty-messages-<domain>.ts`, exporting `<domain>EmptyMessages` as an `as const` map of unique camelCase keys to `[Arabic, English]` tuples. The root integrates the maps in `empty-messages.ts` and exposes `EmptyMessageContext`.

Use `emptyDataText(ar, "contextKey")`, `<Empty context="contextKey" />`, and `<Rows emptyContext="contextKey" ... />`. Domain workers own only their assigned components and existing assertions; shared `ui.tsx`, `i18n.ts`, and `clinical-summary-value.tsx` belong to the root. Preserve existing dirty changes. Do not run concurrent frontend builds or browser suites; report relevant tests for the root to run after integration.
