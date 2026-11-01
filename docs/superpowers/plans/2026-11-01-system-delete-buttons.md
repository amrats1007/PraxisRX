# System deletion button presentation

**Goal:** Apply the role management delete button's red text, border, soft background, hover and keyboard-focus presentation to deletion controls throughout the existing application.

**Approach:** Use the existing `data-action="delete"` presentation contract for shared and native controls. Preserve compact button dimensions, labels, disabled conditions and handlers. Centralize the visual rules in the shared action stylesheet, covering legacy dialog selectors as well as the light and dark themes.

## Tasks

- [x] Extend shared-action visual checks for native, primary, compact, disabled and API deletion buttons under existing workspace/dialog selectors; confirm the old presentation fails.
- [x] Mark the 34 identified native deletion/removal controls across 28 files and automatically classify delete/remove API actions.
- [x] Promote role-local deletion appearance to shared styles; leave role-specific placement in the role stylesheet.
- [x] Extend the action audit to catch deletion controls missing their shared semantic marker.
- [x] Run focused visual checks, action audit, build and representative role/registration checks; inspect screenshots.

## Constraints

- Preserve all unrelated and concurrent edits.
- Do not alter mutation permissions, deletion handlers, confirmation behavior or clinic data.
- Preserve text versus icon-only controls and the layout of compact selectors.

## Verification

- The extended visual test failed against the old teal primary deletion style, then Arabic/light desktop and mobile checks passed after centralizing the style.
- Production build and action audit passed. The audit finds 34 marked native deletion controls.
- Independent read-only review reported no actionable correctness, accessibility or regression findings.
- Final style matrix: all 16 Chromium/WebKit cases passed across Arabic/English, light/dark and desktop/mobile. These include the existing shared save/edit/cancel/close and dialog checks.
- Representative functional checks: all 7 passed, covering role creation/deletion, visit-request deletion, saved attachment removal/cancellation and narrow-screen patient registration.
- Prettier and scoped `git diff --check` passed. Inspected the shared-control capture and the real role editor's mobile capture.
- The action audit's two existing NewRole findings were resolved by making the existing default save action explicit and using the existing shared cancel component; handlers were preserved.
- No clinic data, permission rules, deletion handlers or confirmation behavior were changed.
