# Stable Save Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eliminate transient vertical movement during saving in diagnosis and the shared loading/form paths that produce it.

**Architecture:** Measure every rendered frame around real diagnosis saves and isolated shared loading states. Repair the markup/layout source of displacement; inspect remount-related refreshes and keep the fix shared where the cause is shared.

**Tech Stack:** Existing React/TypeScript, CSS, Playwright production-build fixtures.

**Spec:** `docs/superpowers/specs/2026-10-27-save-layout-stability.md`.

## Global Constraints

- Preserve permissions, locks, validation, draft/patient isolation and request semantics.
- Keep successful and failed request feedback available; retain silent background reads.
- Do not force page scroll positions as a substitute for fixing flow geometry.
- Preserve unrelated edits, clinic data, keys, version and installers.

## Review Focus

- A loading state must not insert a blank padded block before the delayed indicator appears.
- A save-triggered editor refresh must not move the active field or clamp page scroll temporarily.
- Fast and slow requests must both preserve sibling geometry in pages and dialogs.
- Save errors, cancellation, permission revocation and normal navigation must retain existing behavior.
- Legitimate saved content/history changes must not be confused with a transient loading bounce.

### Task 1: Reproduce and measure

**Files:** Create `web/tests/helpers/layout-sampling.ts`; modify `web/tests/clinical-overview.spec.ts`; create `web/tests/save-layout-stability.spec.ts`.

- [x] Add frame sampling for document scroll, active-field geometry and loading placeholders.
- [x] Reproduce create/update diagnosis saves with delayed catalog responses after writes, in Arabic/English and narrow/wide layouts.
- [x] Reproduce the shared State placeholder independently in a page and a dialog before and after the feedback delay.
- [x] Observe relevant failures on the frozen baseline build before changing production code.

### Task 2: Repair the shared cause

**Files:** `web/src/ui.tsx`, with other shared loading/form files only if measured evidence requires them.

- [x] Keep pending loading feedback outside document flow during its entire lifecycle.
- [x] Audit shared loading markup and save-related remounts; address any additional reproduced cause without changing record semantics.
- [x] Rebuild and run the focused stability regressions against the final build.

### Task 3: Verify and deliver

**Files:** Existing loading, form-edit, save-feedback and clinical regression suites; `docs/superpowers/verification/2026-10-27-save-layout-stability.md`.

- [x] Run appropriate loading/error and saved-form regressions plus Chromium/WebKit stability cases.
- [x] Inspect measurements/screenshots and verify the current development frontend serves the final fix.
- [x] Record measured displacement, scenario counts and verification limits. Leave changes reviewable in the existing dirty workspace.
