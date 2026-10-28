# Vitals administration home implementation plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan inline, task by task.

**Goal:** Add the standard application home to complaint/measurement administration, give both sections icons, and rename measurements to «القياسات والعلامات الحيوية» / «Measurements & vital signs».

**Architecture:** Reuse AdministrationApplication's existing home, section cards and URL navigation. Keep the shared vitals editor mounted across the two section routes because both tabs edit one versioned settings document. Standalone legacy editors retain their internal tabs with the same labels and icons.

**Tech stack:** Existing React/TypeScript, Lucide icons, shared administration CSS and Playwright fixtures.

**Constraints:** Preserve permissions, locks, saved setting schema, validation and whole-document saves. No backend or installer rebuild is needed for this UI-only request. Reuse the layout and accessibility behavior of other application home pages.

- [x] Add failing Arabic/English home, icon, URL navigation and draft-preservation regressions to administration-applications.spec.ts.
- [x] Add complaint/measurements section metadata, connect the routed section to VitalsSettings, and stabilize the shared document's React keys across those routes.
- [x] Rename/icon the standalone editor tabs and update existing affected test navigation selectors.
- [x] Build the frontend; verify routed navigation, save preservation, permission behavior and responsive presentation with focused Playwright checks; review and record results.
