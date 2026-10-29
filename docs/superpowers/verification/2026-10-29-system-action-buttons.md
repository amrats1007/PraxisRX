# System action button consistency — 2026-10-29

Save, Edit, Cancel, Close and Reopen controls now use `web/src/action-button.tsx` and its shared stylesheet. The base presentation uses the existing action height, control radius, action typography and spacing tokens, with 17px icons, consistent hover/focus/disabled states, primary Save/Edit actions and secondary Cancel/Close/Reopen actions. Icon-only dismiss controls use the same presentation with a square target.

Shared forms, saved-record editing, data locks, custom settings editors, reception forms and menus, clinical controls, patient-file controls, dialogs and notification dismissal controls use this presentation. Local rules that previously changed their typography, padding, radius or height were removed or limited to other controls, including compact registration and coarse-pointer layouts. Responsive container layout remains available.

`PreparationForm` explicitly opts into shared Save presentation through `submitAction`; attendance and restore commands retain their existing single-icon controls. Existing command handlers, permissions, form associations and cancellation logic were retained. An independent code review confirmed the icon, permission and form-association checks.

## Verification

- `npm run audit:actions` — passed. The new source audit detects literal action labels that bypass the shared component.
- `npm run build` — passed. Vite reports its bundle-size advisory.
- Shared presentation and record-state checks: `system-actions.spec.ts`, `form-record-actions.spec.ts`, `form-edit-first.spec.ts` — **48 passed**, across Chromium, Firefox and WebKit.
- Presentation checks cover Arabic/English, light/dark themes, desktop/mobile touch, compact registration, reception rows/menus, doctor home, administration scopes and dialog variants.
- Focused built-frontend workflow checks in `reception-preparation.spec.ts`, `examination-settings.spec.ts` and `vaccination-settings.spec.ts` — **9 passed**, covering partial saves, footer stability, editing, cancellation and independent saves.
- Formatting and whitespace checks — passed for the shared implementation and new verification files.

Final browser evidence is under `.local/system-actions-20261029/verified`; focused workflow evidence is under `.local/system-actions-20261029/workflows-final`. Preliminary runs encountered missing trace artifacts and a Firefox compositor/context-teardown failure. The final run used an isolated output folder, disabled tracing and smaller screenshots, and all 48 checks passed without retries.

Verification used synthetic records and routed browser fixtures with the repository's frontend and styles. Existing unrelated worktree changes were preserved.
