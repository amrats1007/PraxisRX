# Measurement comparison drawer implementation plan

> **For agentic workers:** Execute inline using executing-plans and test-driven-development; use one independent final review.

**Goal:** Add the approved read-only measurement comparison drawer inside the doctor's measurements tab.

**Architecture:** A pure model merges saved visit versions, builds measurement columns and typed cells, and produces unit-isolated chart points. A scoped incremental loader reads every authorized visit page only while the drawer is open. A responsive wrapper keeps VisitIntake mounted, uses the existing Modal on narrow screens, and refreshes saved history after confirmed saves.

**Tech Stack:** React, TypeScript, SVG, existing API and Modal, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-23-measurement-comparison-drawer-design.md`, approved by the user's annotated “نفذ” referring to message `msg_018d097ae23b7614016adb737dd3b0819189b5f0858c21da05`.

## Global constraints

- Preserve all preceding dirty work, current checkout and PraxisRX 1.0.0. No commits, publishing or installers are requested; .git is read-only.
- User approval covers implementation now. Continue without another design or plan approval gate.
- No patient history reads before explicit selection and drawer opening. Never expand permissions or add writes for comparison.
- Saved values only; separate visits by id, retain merged-patient visits returned by the server, use the highest saved version, and preserve zero/false/text/retired measurements and saved units.
- Keep the existing VisitIntake instance and draft through drawer toggles. Close on patient/tab change; preserve open state on visit change for the same patient.
- Stay in this checkout because it contains the approved preceding changes; creating another checkout would omit those changes. Worktree and commit instructions are adapted to this existing authorization and filesystem constraints.

## Review focus

- Switching patient/account or losing read authority while a delayed page resolves must immediately remove old data.
- A later page failure retains clearly partial current-patient rows and retries only the failed page; appending never reloads completed pages.
- Clearing a measurement in a newer visit version must not resurrect its older value.
- Same-time visits remain separate chart positions; missing or incompatible typed values create gaps and never become zero.
- Desktop/mobile transitions, save refreshes and live updates must not remount or erase the measurement form.

## Tasks

### Task 1: Saved comparison model

Files: create `web/src/measurement-comparison-model.ts`; test `web/tests/measurement-comparison-model.spec.ts`.

Interfaces: `comparisonVisits(visits, selected?)`, `comparisonColumns(visits, fields)`, `comparisonCell(visit,key,fields,lang)`, `comparisonSeries(visits,key,unit)`. All visits/fields consume existing Row types; cell has display text, saved unit, metadata details; chart returns one ordered position per actual visit with nullable numeric value.

- [x] Write failing model tests covering versions, merged patients, same-time visits, retired/custom fields, saved units, 0/false, text/type reuse, metadata, nonnumeric gaps and stable ordering. Run Playwright Chromium; expect missing-module failure.
- [x] Implement the model with existing parsing, formatting and visit-time helpers. Run the focused suite; expect all green.

### Task 2: Scoped loader and responsive drawer

Files: create `web/src/measurement-comparison-data.ts`, `web/src/measurement-comparison.tsx`, `web/src/measurement-comparison.css`; test `web/tests/measurement-comparison.spec.ts`.

Interfaces: `MeasurementComparison` wraps a stable `children` form, receives `patientId`, `patientName`, `visit`, `draftKey`, `revision`. Loader returns current scoped rows, loading/completeness/errors and retry/refresh. Shared model consumes only confirmed saved snapshots.

- [x] Write failing browser tests for closed/no selection, incremental pagination and retry, stale requests and permissions, read-only table/chart, unit selection, paging/highlights, mobile focus/Escape, and draft preservation. Run to observe missing feature.
- [x] Implement abortable incremental reads with server pagination metadata; scope by actor/access/patient and refresh on visit/settings events, reconnect/focus and confirmed revision. Retain partial data with explicit status; clear on authority failure.
- [x] Implement drawer, scroll-contained grid with sticky visit column/header, 20-row pages and selected-visit page, single unit-isolated SVG chart with keyboard point selection and matching row highlight. Use existing Modal on narrow screens.
- [x] Run the focused suite; expect all green.

### Task 3: Clinical integration and acceptance

Files: modify `web/src/clinical.tsx`; add integration coverage in `web/tests/measurement-comparison.spec.ts` or a dedicated production-build fixture.

Interfaces: wrap existing VisitIntake without changing its key; confirmed `onSaved` increments revision, existing preparation draft supplies dirty warning without duplicating draft state.

- [x] Add failing production integration tests for explicit patient selection, real form draft preservation, successful/failed save behavior, patient switch and tab exit.
- [x] Integrate wrapper and minimal draft-state signal. Preserve all existing save requests, locks and clinical behavior.
- [x] Run TypeScript, Prettier, production build and focused clinical/model/browser checks; inspect Arabic/English desktop/mobile light/dark screenshots.
- [x] Obtain independent final review, reproduce and fix important findings, record verification and complete the approved design.
