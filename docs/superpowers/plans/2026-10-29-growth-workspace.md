# Growth workspace improvements Implementation Plan

> **For agentic workers:** Implement the bounded tasks below in the current chat. The user delegated development decisions on 2026-10-29; proceed without another design approval.

**Goal:** Help the doctor read current growth measurements, compare saved values and inspect their history quickly during an encounter.

**Architecture:** Keep ordinary visit observations as the only measurement source and retain the existing save path. Add saved-measurement overview cards, a chart-linked history table and explicit chart edit controls around the existing GrowthPanel. Reuse React, TypeScript and the existing offline reference tables.

**Tech Stack:** React 19, TypeScript, CSS, Playwright.

**Spec:** The six improvements proposed in this chat and the user's reply “تفويض”. Decisions below are implementation choices delegated to the agent.

## Global Constraints

- Preserve clinic reference defaults, manual reference selection, patient/actor/visit/metric draft isolation, version checks, permissions, closure gates and observation metadata.
- Use saved BMI values; add no clinical classification, patient percentile/z-score, derived BMI or retired growth endpoint/schema.
- Preserve unrelated existing working-tree changes and avoid live clinic data. Browser verification uses synthetic fixtures.
- Support Arabic/English, RTL, dark mode and narrow screens. Keep chart coordinates left-to-right.
- Overview cards show the selected visit's saved measurement, or clearly state it is missing; patient-file mode uses the latest saved value. Differences compare only earlier measurements with matching posture for height.
- Chart clicks inspect by default. A separate chart-edit toggle enables value preview; numeric editing and explicit save/cancel retain their established contract.

## Review Focus

- A historical selected visit must not be compared against future visits.
- A missing current measurement must not be presented as a current value borrowed from an older visit.
- Draft previews must remain visibly distinct from saved overview values and survive navigation according to the existing contract.
- Selecting a history row outside the displayed range must make the point visible, while out-of-reference/posture points receive an explicit explanation.
- Shared patient-file and administration reference preview uses must continue to work without encounter editing.

### Task 1: Saved measurement overview

**Files:** Create `web/src/growth-overview-model.ts`, `web/src/growth-overview.tsx`, `web/src/growth-overview.css`, `web/tests/growth-overview-model.spec.ts`.

**Interfaces:** `GrowthOverview({ visits, dob, visit, metric, onMetric, lang })`; use `growthPoints` for deduplication/validation and return saved values, earlier comparable values and elapsed days from a pure model helper.

- [x] Add and run failing model tests for earlier comparison, historical selection, missing current values, posture and manual BMI.
- [x] Implement four selectable overview cards with value/unit, timestamp, age and raw change/elapsed-time labels.
- [x] Run model tests and integrate overview into GrowthPanel after history loading finishes.

### Task 2: Chart inspection, ranges and history

**Files:** Modify `web/src/growth.tsx`, `web/src/growth.css`, `web/tests/growth-tab.spec.ts`.

**Interfaces:** Extend `GrowthPlot` with optional selected-visit, draft and display-range props, preserving default behavior for administration previews. New encounter controls operate within GrowthMeasurement and do not alter measurementUpdate.

- [x] Add and run failing browser checks for no accidental chart edit, selected row/point synchronization, ranges, saved-vs-draft presentation and read-only behavior.
- [x] Add range controls (age range, recent 12 months, full reference), differentiated reference lines and point states.
- [x] Add chronological measurement history with explicit current/unsaved/selected states, age/date/unit/posture and unavailable reasons.
- [x] Keep the existing numeric editor and enable chart editing only via an explicit toggle; cancel/save exits chart edit mode.
- [x] Verify the existing draft/version/network/permission tests alongside new behavior.

### Task 3: Review and verification

**Files:** Update `docs/growth-charts.md` and add `docs/superpowers/verification/2026-10-29-growth-workspace.md`.

- [x] Build the frontend and run focused growth models, browser integration, availability and standards tests.
- [x] Inspect Arabic/English wide/narrow screenshots and check shared read-only patient-file/admin preview behavior.
- [x] Obtain an independent code review, fix concrete issues and repeat checks only for changed behavior.
- [x] Record exact validation results and material limitations. Leave unrelated changes intact.
