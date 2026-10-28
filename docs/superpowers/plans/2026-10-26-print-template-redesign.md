# Print-template redesign implementation plan

> **For agentic workers:** Use superpowers:executing-plans for inline implementation and verification.

**Goal:** Improve the administration template library, editing controls and live preview while retaining the existing save, physical-test and publication behavior.

**Architecture:** Keep PrintLayouts as the workflow owner and PrintFormattingControls as the formatting editor. Add a dedicated stylesheet scoped to `.print-template-settings`. Reuse CommandForm's existing external actions target for accessible header actions rather than adding a second submit mechanism.

**Tech Stack:** React, TypeScript, Lucide, CSS, existing Playwright fixtures.

**Spec:** `docs/superpowers/specs/2026-10-26-print-template-design.md`

## Constraints and review focus

- Preserve endpoint paths, payloads, draft versions, reference images and published revisions.
- Preview samples remain temporary and separate from the layout form; saved layouts can be tried without enabling editing.
- Header actions submit the correct form and retain cancel, permission, offline and closed-application behavior.
- New/revised layouts must still require the existing physical-test and publish flow.
- Long names, Arabic/English, small screens, preview failures and multiple sheets must remain usable without page overflow.

## Implementation

- [x] Strengthen the existing template-save regression to verify the selected template remains identifiable.
- [x] Redesign the library and editor in `web/src/print-template-settings.tsx`; group formatting controls in `web/src/print-formatting-controls.tsx` and style through a new `web/src/print-template-settings.css`.
- [x] Build and run the existing save/cancel/upload, localization, live-preview, publication, failure/retry, permission and responsive prescription regressions. Inspect desktop/mobile screenshots, then review the scoped diff.

Results and broader-suite failures: `docs/superpowers/verification/2026-10-26-print-template-redesign.md`.
